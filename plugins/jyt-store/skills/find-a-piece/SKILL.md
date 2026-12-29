---
name: find-a-piece
description: "Search JYT and its partner shops for clothing, stoles, fabric and home textiles, and give the link to buy. Use when someone wants to find, browse or buy handmade or handwoven pieces from JYT, or asks which JYT shops there are."
---

# Find a piece

This skill uses the tools of the JYT Store connector. It reads public shops. It cannot take an order or a payment.

1. Know what they want: the kind of piece, and if they said it, the price limit, size, colour and country. Ask only when the request is too open to search.
2. If they named a shop, pass it as `store` in every call. `list_stores` shows the shops and their web addresses. With no shop named, the main JYT shop is searched.
3. Call `semantic_search` with their own words. If it finds nothing useful, call `list_products` with one plain word in `q`.
4. For prices, call `detect_region` with their two-letter country code first, and pass the region's id as `region_id` to `list_products` or `get_product`. If there is no region for their country, say so.
5. Show up to five pieces: name, one line about it, price with currency, and the sizes.
6. Call `get_product` for the one they choose, and give the link: the shop's domain, then `/<country code>/products/<handle>`.

Say only what the tools returned. If a price, size or stock number is not there, say it is not listed. When nothing fits, say so and offer the closest piece, naming how it differs.

Buying happens on the shop's page. Never ask for card details, and if someone types them, do not use or repeat them.
