# monobank acquiring: card, Apple Pay and Google Pay payments in hryvnia

Takes payments on your site through monobank: the buyer pays on monobank's page by card, Apple Pay, Google Pay or the monobank app, and your server learns about it from a webhook with a checked signature. Refunds included.
Plain Node.js 22, no framework and no dependencies.

Built by CMO Partners.

## When to use it

- You are a Ukrainian company or ФОП with a monobank account and want to be paid on your site. Stripe does not open accounts for companies from Ukraine.
- You want the bank to host the payment page, so card numbers never touch your server.

For statements and outgoing payments of a business account use [monobank corporate API](https://github.com/cmo-partners-as/studio-integration-monobank): it is another API with another token.

## What is in it

| File | What it does |
|---|---|
| `server.js` | The web server: `POST /api/checkout`, `POST /webhooks/monobank`, `GET /api/order`, `GET /health`. |
| `lib/orders.js` | **What you sell**, with prices on the server, and the orders (in memory). |
| `lib/payments.js` | **Your code goes here**: what happens when an order is paid, refunded or failed. |
| `lib/mono.js` | A small client with `fetch`, and the signature check of webhooks. |
| `cli.js` | Look at a payment and give money back, from the terminal. |
| `public/` | A test page and the result page, in Ukrainian. |
| `test/mono.test.js` | Tests: signature, repeated and late webhooks, wrong amounts, refunds. |

## Try it without a contract

monobank has a test mode for every client of the bank, no terminal needed:

1. Get a token at https://api.monobank.ua/ and put it in `MONO_ACQUIRING_TOKEN`. This is a personal token: it can also read your own statement, so use it only on your computer and never on a server.
2. Start the app and pay with any card number that passes the Luhn check, e.g. 4242 4242 4242 4242, any date and CVV. No money moves.

```
export MONO_ACQUIRING_TOKEN=...
npm start
```

Open http://localhost:8000. On a laptop monobank cannot reach your webhook, so the result page asks the bank for the status. Run the tests with `npm test`.

## Go live

1. Connect acquiring in https://web.monobank.ua/ and create the acquiring token there.
2. Set `MONO_ACQUIRING_TOKEN` and `PUBLIC_URL` (https). The webhook address is sent with every invoice, there is nothing to set up in the bank.
3. Ask your accountant about fiscal receipts (ПРРО). When a register is connected in web.monobank.ua, `basketOrder` with the `code` of every product is required: this example already sends it.

## Refunds

```
node cli.js status <invoiceId>
node cli.js refund <invoiceId>          # everything
node cli.js refund <invoiceId> 5000     # 50.00 UAH
```

There is no refund address on the server on purpose. If you add one, put it behind your admin sign-in.

## For AI agents

- **Adapt:** `lib/orders.js` (products, and keep the orders in the app's database) and `actions` in `lib/payments.js` (send the goods, open access, write to the customer). The pages in `public/` are only a demo.
- **Variables to set** with `request_env_values` in CMO Studio: `MONO_ACQUIRING_TOKEN` (web.monobank.ua) and `PUBLIC_URL`. Never ask for the token in chat and never put it in the repository.
- **Pitfalls:**
  - Amounts are whole kopiykas: 4200 is 42.00 UAH. Never take an amount from the browser.
  - Check `X-Sign` over the raw body, before parsing it. Keep the bank's public key and load it again only when a signature stops fitting.
  - Webhooks can come twice and out of order. Compare `modifiedDate`, and make "paid" safe to run twice.
  - The bank tries a webhook 3 times at most and never sends one for `expired`: check open orders with `invoice/status` too.
  - A **partial** refund also turns the status into `reversed`. Look at `finalAmount`: that is what you still have.
  - The buyer returns to `redirectUrl` after a failure as well. That page must ask your server, never assume success.
- **Subscriptions:** send `saveCardData: { saveCard: true, walletId }` with the first invoice and charge later with `POST /api/merchant/wallet/payment` and `initiationKind: "merchant"`. monobank switches card saving on only on request to its support; it already works in test mode.

Documentation of the bank: https://api.monobank.ua/docs/acquiring.html

## License

MIT, CMO Partners AS.
