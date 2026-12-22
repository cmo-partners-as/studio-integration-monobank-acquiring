// Turns what monobank says about an invoice into the state of your order. The webhook and the status check both end here.
import { UAH } from './mono.js';
import { findOrder, saveOrder } from './orders.js';

/** WHAT TO ADAPT: your product reacts to money here (send the goods, open access, write to the customer). */
export const actions = {
  async paid(order) { console.log('paid', { order: order.id, invoice: order.invoiceId, amount: order.amount }); },
  async refunded(order, left) { console.log('refunded', { order: order.id, invoice: order.invoiceId, left }); },
  async failed(order, reason) { console.log('payment failed', { order: order.id, reason }); },
};

/**
 * Webhooks can come twice and out of order ("success" before "processing"), so an older state never replaces a newer one,
 * and an order is paid only once. Throws when an action fails: the server then answers 500 and monobank sends the webhook again.
 */
export function applyInvoice(inv, on = actions) {
  // One at a time per order: the webhook and the status check can bring the same payment at the same moment.
  const before = queue.get(inv.reference) ?? Promise.resolve();
  const mine = before.catch(() => {}).then(() => apply(inv, on));
  queue.set(inv.reference, mine);
  const done = () => { if (queue.get(inv.reference) === mine) queue.delete(inv.reference); };
  mine.then(done, done);
  return mine;
}
const queue = new Map();
export const FINAL = new Set(['success', 'failure', 'reversed', 'expired']);

async function apply(inv, on) {
  const order = findOrder(inv.reference);
  if (!order || order.invoiceId !== inv.invoiceId) { console.warn('invoice without an order', inv.invoiceId); return null; }
  const modifiedAt = Date.parse(inv.modifiedDate) || 0;
  if (modifiedAt < order.modifiedAt) return order;
  // Dates have whole seconds: within one second a finished state wins over an unfinished one.
  if (modifiedAt === order.modifiedAt && FINAL.has(order.status) && !FINAL.has(inv.status)) return order;

  const status = inv.status;
  // "reversed" is the status of a partial refund too (seen in test mode, 22.12.2026): finalAmount says what you still have.
  const left = inv.finalAmount ?? (status === 'reversed' ? 0 : inv.amount);
  if (status === 'success' || (status === 'reversed' && left > 0)) {
    if (inv.amount !== order.amount || inv.ccy !== UAH) { console.error('amount does not match the order', { order: order.id, got: inv.amount, ccy: inv.ccy }); return order; }
    if (!order.paid) await on.paid(order);
    order.paid = true;
  }
  if (['success', 'reversed'].includes(status) && order.paid && left < (order.left ?? order.amount)) { await on.refunded(order, left); order.left = left; }
  if (status === 'failure' && order.status !== 'failure' && !order.paid) await on.failed(order, inv.failureReason || inv.errCode || 'unknown');

  saveOrder(Object.assign(order, { status, modifiedAt }));
  return order;
}
