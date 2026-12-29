# Put a product in my shop

The partner wants to sell something in their store: name, photos, options, price, stock and customs code.

## Before you start

- Ask for the price in each currency the store sells in. Never choose a price for the partner.
- A new product is a draft with no stock. Nothing is in the shop until the last write.

## Steps

1. `list_stores`: Find the store, its currencies and its stock location.
   - Use next: `id` is the store id below. `default_location_id` is the locationId for stock.
2. `list_media`: Find the uploaded product photos.
   - Only if: The partner has photos.
   - Send: `q`
   - Use next: Use each file's address in the product's `images`.
3. `create_product`: Save the product as a draft, with its options and a price for each variant.
   - Needs: Title, description, the choices a buyer makes (size, colour), and a price for each.
   - Send: `store_id`, `product`
   - Ask first: Show the title, the variants and every price with its currency.
   - Use next: `product.id` is the productId below. Each variant's inventory item id is used for stock.
   - If refused: It names the field. Correct that one and send it again.
4. `list_missing_hs_codes`: Find which level needs the customs (HS) code.
   - Only if: The store sells to other countries.
   - Send: `id`
   - Use next: Use its `suggested_target` in the next step.
5. `bulk_set_hs_codes`: Save the HS code.
   - Only if: The product has no HS code and the store sells to other countries.
   - Send: `id`, `assignments`
   - Ask first: Show the code and what it covers. Say that it is printed on customs papers.
6. `set_inventory_level`: Set how many are in stock. Repeat for each variant.
   - Needs: The real number on the shelf for each variant.
   - Send: `id`, `locationId`, `stocked_quantity`
7. `get_store_product`: Read the draft back to the partner before buyers can see it.
   - Send: `id`, `productId`
8. `update_store_product`: Put it in the shop, by setting product.status to 'published'.
   - Send: `id`, `productId`, `product`
   - Ask first: Show the title, price and stock. Say that buyers can order it at once.
9. `get_store_product`: Read it back: published, with the right price and stock.
   - Send: `id`, `productId`

## Done when

get_store_product shows it as published with the price the partner gave.
