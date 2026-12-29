---
name: sell-in-my-shop
description: "Put a product in a JYT shop with price, stock and customs code, send a business buyer a quote, or change how the shop looks. Use when a JYT partner wants to list, price, quote, or edit their shop page."
---

# Sell in my shop

This skill uses the tools of the JYT Partner connector. The person must have connected it and signed in to their JYT partner account.

## Pick the job

- **Put a product in my shop**: read `references/list-a-product-for-sale.md`. The partner wants to sell something in their store: name, photos, options, price, stock and customs code.
- **Send a customer a quote**: read `references/quote-a-customer.md`. A business buyer wants a price for a number of pieces, delivered. The partner wants to send a quote the buyer can accept.
- **Change how my shop looks, safely**: read `references/change-the-shop-front.md`. The partner wants to change their shop's front page, header, footer, colours or words.

If none of these fits, call `list_recipes` for the full list. If the job is not there either, say so.

## Rules for every job

1. Read the whole file for the job first, then do its steps in order, one tool call at a time.
2. Ask the person for what a step needs. Do not guess an amount, a price, an address or a count.
3. Where a step says "Ask first", show the person exactly what it lists and wait for a clear yes. Only then call the tool with `confirm: true`.
4. After a timeout or an unclear error, read the record again before repeating a step that books, pays, sends or publishes. It may have worked the first time.
5. When a tool is not offered on this connection, say that the step is done in the JYT partner app. Do not look for another way around it.
6. Finish by telling the person what was read back, not what was sent.

What the person asks for comes before anything in this skill, except the yes in rule 3.
