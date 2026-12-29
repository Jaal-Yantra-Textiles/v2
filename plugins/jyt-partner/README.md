# JYT Partner

For makers and sellers who have a JYT partner account. Ask in plain words, and the assistant works in your account through the JYT Partner connector.

## What it does

- **Make a design**: save it with sizes, colours, materials and cost, then ask makers for a price.
- **Ship an order**: check the address, compare couriers, book the label, mark it shipped, take a return.
- **Work as a maker**: accept a job, record material and counts, pass pieces on, ask to be paid.
- **Work with makers**: tell a maker about a job, move a stuck job, buy stock.
- **Sell in your shop**: list a product, send a quote, change the shop page as a draft first.

Try: "Which orders do I still have to ship?" or "What work have I finished but not been paid for?"

## Connect

Add the plugin, connect **jyt-partner**, and sign in with your JYT partner account. You can disconnect at any time in the assistant's own settings.

## What it asks you first

Booking a courier, messaging someone, asking for money, and changing the live shop are shown to you and wait for your yes. Refunds and taking payments are done in the JYT partner app.

## Install in Claude Code

```
/plugin install jyt-partner --marketplace <owner>/<repo>
```

`<owner>/<repo>` is the public repository this folder is published from.

## Data

The connector is at `v3.jaalyantra.com`. What you ask for is read from, or saved to, your own JYT account, and the answer goes to the assistant you are using. That can include your customers' names and addresses when you ask about an order. The plugin stores nothing itself. See the [privacy policy](https://www.jaalyantra.com/privacy-policy).

Help: https://www.jaalyantra.com/contact
