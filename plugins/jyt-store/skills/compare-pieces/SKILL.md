---
name: compare-pieces
description: "Compare two or more JYT pieces by price, size, material and options, and help someone choose. Use when a shopper is deciding between JYT products, asks which size to take, or wants prices for their country."
---

# Compare pieces

This skill uses the tools of the JYT Store connector. It reads public shops. It cannot take an order or a payment.

1. Get the pieces: from earlier in the conversation, or find each with `list_products` and `q`.
2. Ask for the country if prices matter and it is not known. Call `detect_region` with the two-letter code and use its region id for every piece, so the currencies match.
3. Call `get_product` for each piece with the same `region_id` and the same `store` it was found in.
4. Show a small table: price, sizes, material, options. Leave a cell as "not listed" when the product does not say.
5. Say which one fits what they told you, and why, in two sentences.

On size: use only measurements in the product. If there are none, say so and point to the shop's page or its contact. Do not work out a size from other brands.

Do not add up delivery, tax or customs. Those are shown at the shop's checkout.
