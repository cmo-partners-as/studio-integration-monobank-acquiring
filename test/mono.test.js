import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { signatureFits, webhookVerifier } from '../lib/mono.js';
import { createOrder, saveOrder } from '../lib/orders.js';
import { applyInvoice } from '../lib/payments.js';

const pair = () => { const k = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }); return { ...k, base64: Buffer.from(k.publicKey.export({ type: 'spki', format: 'pem' })).toString('base64') }; };
const bank = pair();
const body = Buffer.from('{"invoiceId":"i1","status":"success"}');
const signed = (raw, k = bank) => sign('sha256', raw, k.privateKey).toString('base64');

test('accepts the bank\'s signature and nothing else', () => {
  assert.equal(signatureFits(body, signed(body), bank.base64), true);
  assert.equal(signatureFits(Buffer.from('{"invoiceId":"i1","status":"reversed"}'), signed(body), bank.base64), false);
  assert.equal(signatureFits(body, signed(body, pair()), bank.base64), false);
  for (const bad of [undefined, '', 'not base64!', 'AAAA']) assert.equal(signatureFits(body, bad, bank.base64), false);
});

test('loads a new key when the bank changed it, at most once a minute', async () => {
  const old = pair(); let current = old.base64, loads = 0, now = 0;
  const check = webhookVerifier(async () => { loads++; return current; }, () => now);
  assert.equal(await check(body, signed(body, old)), true);
  current = bank.base64;
  assert.equal(await check(body, signed(body)), false);   // too early to ask again
  for (let i = 0; i < 20; i++) await check(body, 'AAAA');
  assert.equal(loads, 1);
  now = 61_000;
  assert.equal(await check(body, signed(body)), true);
  assert.equal(loads, 2);
});

let order, calls, on;
beforeEach(() => {
  order = createOrder('course'); order.invoiceId = 'inv-1'; saveOrder(order);
  calls = [];
  on = { paid: async () => calls.push('paid'), refunded: async (o, left) => calls.push(`refunded ${left}`), failed: async () => calls.push('failed') };
});
const inv = (status, sec, more) => ({ invoiceId: 'inv-1', reference: order.id, status, amount: 49900, ccy: 980, modifiedDate: new Date(sec * 1000).toISOString(), ...more });

test('a repeated webhook pays the order once, and a late "processing" does not undo it', async () => {
  await applyInvoice(inv('success', 20), on);
  await applyInvoice(inv('success', 20), on);
  await applyInvoice(inv('processing', 10), on);
  await applyInvoice(inv('processing', 20), on);
  assert.deepEqual(calls, ['paid']);
  assert.equal(order.status, 'success');
});

test('the webhook and the status check at the same moment pay once', async () => {
  const slow = { ...on, paid: async () => { await new Promise((r) => setTimeout(r, 20)); calls.push('paid'); } };
  await Promise.all([1, 2, 3].map(() => applyInvoice(inv('success', 20), slow)));
  assert.deepEqual(calls, ['paid']);
});

test('does not accept another amount, currency or invoice', async () => {
  await applyInvoice(inv('success', 20, { amount: 1 }), on);
  await applyInvoice(inv('success', 20, { ccy: 978 }), on);
  await applyInvoice({ ...inv('success', 20), invoiceId: 'inv-2' }, on);
  assert.deepEqual(calls, []);
  assert.ok(!order.paid);
});

test('reports a partial and then a full refund once each (both come as "reversed")', async () => {
  await applyInvoice(inv('success', 20), on);
  await applyInvoice(inv('reversed', 30, { finalAmount: 40000 }), on);
  await applyInvoice(inv('reversed', 30, { finalAmount: 40000 }), on);
  await applyInvoice(inv('reversed', 40, { finalAmount: 0 }), on);
  assert.deepEqual(calls, ['paid', 'refunded 40000', 'refunded 0']);
});

test('a partial refund is understood also when the "success" webhook was lost', async () => {
  await applyInvoice(inv('reversed', 30, { finalAmount: 40000 }), on);
  assert.deepEqual(calls, ['paid', 'refunded 40000']);
});

test('a failed action leaves the order unpaid, so the next webhook tries again', async () => {
  await assert.rejects(applyInvoice(inv('success', 20), { ...on, paid: async () => { throw new Error('mail is down'); } }));
  await applyInvoice(inv('success', 20), on);
  assert.deepEqual(calls, ['paid']);
});

test('the browser cannot invent a product', () => {
  for (const id of ['', 'nope', '__proto__', 'constructor']) assert.equal(createOrder(id), null);
});
