# Ship a customer's order

A customer bought from the partner's store and the parcel is ready: check the address, choose a courier, get the label, and tell the customer it is on its way.

## Before you start

- Have the PACKED parcel weighed. Couriers charge by weight, and a wrong weight is billed again later.
- Do not call create_order_fulfillment first. book_order_label makes the fulfilment itself, and doing both can book two parcels.
- Booking twice costs twice. After any error or timeout read the order again before trying again.
- For an order another seller took and the partner only ships, use list_seller_shipments, not this recipe.

## Steps

1. `get_order`: Check what is being sent, that it is paid, and the address: name, phone, street, city, PIN and country. Stop if a fulfilment that is not cancelled already has a tracking number.
   - Needs: The order. list_orders finds it by number or name.
   - Send: `id`
   - Use next: `order.id` is the id in every step below.
2. `list_missing_hs_codes`: See whether an item in this order has no customs (HS) code.
   - Only if: The parcel goes to another country.
   - Needs: The store id, from list_stores.
   - Send: `id`
3. `bulk_set_hs_codes`: Save the missing codes at the level the list suggests.
   - Only if: An item in this order has no HS code.
   - Needs: The code for each item. Propose one, and let the partner decide.
   - Send: `id`, `assignments`
   - Ask first: Show each item and its code. Say that the code is printed on customs papers and a wrong one can hold the parcel.
4. `list_order_courier_rates`: Get each courier's price and days for this parcel.
   - Needs: The packed weight in grams, and the box size if known.
   - Send: `id`, `weight_grams`, `length_cm`, `width_cm`, `height_cm`
   - Use next: The chosen courier's id is `preferred_courier_id` in the next step.
   - If refused: It names what is missing, usually a pickup address or a PIN. Fix that first.
5. `book_order_label`: Book the courier and get the label and tracking number.
   - Needs: The courier the partner chose, with the same weight as the prices.
   - Send: `id`, `preferred_courier_id`, `weight_grams`, `dimensions_cm`
   - Ask first: Show the courier, the price, the weight, and the name and address it goes to. Say that this books a real parcel and costs that amount.
   - Use next: `shiprocket_label.fulfillment_id` is the fulfillmentId below. Give the partner `label_url` to print.
   - If refused: Nothing was booked when it says so in words: fix what it names. On a timeout or an unclear error, call get_order first and book again only if there is no tracking number.
6. `book_order_pickup`: Ask the courier to collect it.
   - Only if: The partner is not dropping it off and wants a pickup time.
   - Needs: The day and time.
   - Send: `id`, `fulfillmentId`, `pickup_date`, `pickup_time`
   - Ask first: Show the day, the time and the pickup address.
7. `create_fulfillment_shipment`: Mark the order shipped. This is what emails the customer the tracking link.
   - Needs: The parcel is packed and labelled.
   - Send: `id`, `fulfillmentId`, `no_notification`
   - Ask first: Show the tracking number and the customer's email. Say that the customer is emailed now.
8. `get_fulfillment_tracking`: Read the tracking number and link back.
   - Send: `id`, `fulfillmentId`

## Done when

get_order shows the order as shipped with one tracking number, and the partner has the label.
