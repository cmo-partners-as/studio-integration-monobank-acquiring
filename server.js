// monobank acquiring: payment page, verified webhook, status check. Node 22, no framework, no dependencies.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createInvoice, invoiceStatus, webhookVerifier } from './lib/mono.js';
import { createOrder, findOrder, saveOrder } from './lib/orders.js';
import { applyInvoice, FINAL } from './lib/payments.js';

const PORT = Number(process.env.PORT) || 8000;
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

async function readBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('body too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function checkout(req, res) {
  let body;
  try { body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'bad request' }); }
  const order = createOrder(String(body?.product ?? ''));
  if (!order) return send(res, 400, { error: 'unknown product' });
  const invoice = await createInvoice({
    amount: order.amount,
    merchantPaymInfo: {
      reference: order.id,            // your order id: the webhook brings it back
      destination: `Оплата: ${order.name}`,
      // Shown on the payment page, and required when a fiscal register (ПРРО) is connected in web.monobank.ua.
      basketOrder: [{ name: order.name, qty: 1, sum: order.amount, total: order.amount, code: order.productId, unit: 'шт.' }],
    },
    redirectUrl: `${PUBLIC_URL}/result.html?order=${order.id}`,
    // monobank calls this address itself, so it must be public https; on a laptop the status check below does the work.
    webHookUrl: PUBLIC_URL.startsWith('https://') ? `${PUBLIC_URL}/webhooks/monobank` : undefined,
    validity: 3600,
  });
  saveOrder(Object.assign(order, { invoiceId: invoice.invoiceId, status: 'created' }));
  send(res, 200, { url: invoice.pageUrl, order: order.id });
}

const fromMonobank = webhookVerifier();
async function webhook(req, res) {
  const raw = await readBody(req);      // the RAW bytes: parsing first breaks the signature
  if (!(await fromMonobank(raw, req.headers['x-sign']))) { console.warn('webhook rejected: bad signature'); return send(res, 400, { error: 'bad signature' }); }
  await applyInvoice(JSON.parse(raw.toString('utf8')));
  send(res, 200, { ok: true });         // anything but 200 makes monobank try again, up to 3 times in all
}

/** The result page asks here. Webhooks can be lost, and "expired" never comes as one, so an open order is checked at the bank. */
async function orderState(id, res) {
  let order = findOrder(id);
  if (!order) return send(res, 404, { error: 'not found' });
  if (order.invoiceId && !FINAL.has(order.status) && !(order.checkedAt > Date.now() - 2000)) {
    order.checkedAt = Date.now();
    order = (await applyInvoice(await invoiceStatus(order.invoiceId))) ?? order;
  }
  send(res, 200, { status: order.status, paid: Boolean(order.paid), name: order.name, amount: order.amount });
}

export const server = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && pathname === '/health') return send(res, 200, { ok: true });
    if (req.method === 'POST' && pathname === '/api/checkout') return await checkout(req, res);
    if (req.method === 'GET' && pathname === '/api/order') return await orderState(searchParams.get('id') ?? '', res);
    if (req.method === 'POST' && pathname === '/webhooks/monobank') return await webhook(req, res);
    if (req.method === 'GET' && (pathname === '/' || pathname === '/result.html')) {
      const file = pathname === '/' ? 'index.html' : 'result.html';
      return send(res, 200, await readFile(new URL(`./public/${file}`, import.meta.url), 'utf8'), 'text/html; charset=utf-8');
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e.message);
    send(res, 500, { error: 'server error' });
  }
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) server.listen(PORT, () => console.log(`Listening on :${PORT}`));
