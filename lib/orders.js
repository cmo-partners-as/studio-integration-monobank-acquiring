// Orders. In memory only: they are forgotten on restart. For real use keep them in your database,
// with the invoice id as a unique column; the four functions below are all the server needs.
import { randomUUID } from 'node:crypto';

/** WHAT YOU SELL. Prices live on the server: the browser sends only a product id, never an amount. In kopiykas. */
export const products = {
  coffee: { name: 'Кава', price: 100 },
  course: { name: 'Онлайн-курс', price: 49900 },
};

const orders = new Map();

export function createOrder(productId) {
  const product = Object.hasOwn(products, productId) ? products[productId] : null;
  if (!product) return null;
  const order = { id: randomUUID(), productId, name: product.name, amount: product.price, status: 'new', invoiceId: null, modifiedAt: 0 };
  orders.set(order.id, order);
  return order;
}
export const findOrder = (id) => orders.get(id) ?? null;
export const saveOrder = (order) => void orders.set(order.id, order);
