// For you, never for the browser: look at a payment and give money back.
//   node cli.js status <invoiceId>
//   node cli.js refund <invoiceId> [amount in kopiykas]
import { invoiceStatus, refund } from './lib/mono.js';

const [cmd, id, amount] = process.argv.slice(2);
if (!id || !['status', 'refund'].includes(cmd) || (amount !== undefined && !/^[1-9]\d*$/.test(amount))) {
  console.error('node cli.js status <invoiceId>\nnode cli.js refund <invoiceId> [amount in kopiykas]');
  process.exit(1);
}
try {
  console.log(cmd === 'status' ? await invoiceStatus(id) : await refund(id, { amount: amount && Number(amount), extRef: `refund-${Date.now()}` }));
} catch (e) { console.error(e.message); process.exit(1); }
