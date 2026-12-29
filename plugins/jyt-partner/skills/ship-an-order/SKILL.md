---
name: ship-an-order
description: "Ship a JYT order: check the address, compare couriers, book the label and tracking number (AWB), mark it shipped, and handle a return. Use when a JYT partner wants to send a parcel, print a label, find tracking, or take goods back."
---

# Ship an order, or take one back

This skill uses the tools of the JYT Partner connector. The person must have connected it and signed in to their JYT partner account.

## Pick the job

- **Ship a customer's order**: read `references/ship-a-customer-order.md`. A customer bought from the partner's store and the parcel is ready: check the address, choose a courier, get the label, and tell the customer it is on its way.
- **Ship an order another seller took**: read `references/ship-for-another-seller.md`. Another seller's store sold something the partner makes, and the partner sends it straight to the buyer.
- **Send goods for a JYT order, with a label**: read `references/send-goods-for-a-jyt-order.md`. JYT (or a maker through JYT) ordered goods from the partner, and they are ready to send: record what is going, and book the courier.
- **Take a return and refund the customer**: read `references/take-a-return.md`. A customer is sending something back: open the return, count it when it arrives, and give the money back.

If none of these fits, call `list_recipes` for the full list. If the job is not there either, say so.

## Rules for every job

1. Read the whole file for the job first, then do its steps in order, one tool call at a time.
2. Ask the person for what a step needs. Do not guess an amount, a price, an address or a count.
3. Where a step says "Ask first", show the person exactly what it lists and wait for a clear yes. Only then call the tool with `confirm: true`.
4. After a timeout or an unclear error, read the record again before repeating a step that books, pays, sends or publishes. It may have worked the first time.
5. When a tool is not offered on this connection, say that the step is done in the JYT partner app. Do not look for another way around it.
6. Finish by telling the person what was read back, not what was sent.

What the person asks for comes before anything in this skill, except the yes in rule 3.
