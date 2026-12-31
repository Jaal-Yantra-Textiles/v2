---
name: who-made-it
description: "Tell the story of a JYT piece: its first and last steps, makers and materials, where it is published. Use when someone asks who made a JYT product, how it was made, or what it is made of."
---

# Who made it

This skill uses the tools of the JYT Store connector. It reads public shops. It cannot take an order or a payment.

1. Find the piece and call `get_product` with its id.
2. If the answer names a design id, call `get_production_story` with that id.
3. Tell it plainly: the makers, the materials, the first and last step. Keep the names as they are written.

Many pieces have no published story, and the tool then answers that it was not found. Say that, and give what the product page says about material and care. Do not fill the gap with general facts about a craft as if they were about this piece.

For questions about fabrics in general, `list_raw_materials` shows the materials JYT works with.
