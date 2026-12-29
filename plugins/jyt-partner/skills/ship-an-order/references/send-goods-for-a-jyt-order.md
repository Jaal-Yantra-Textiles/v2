# Send goods for a JYT order, with a label

JYT (or a maker through JYT) ordered goods from the partner, and they are ready to send: record what is going, and book the courier.

## Before you start

- Count what is packed. It may be less than was ordered.
- One courier booking at a time. A second one is refused while the first is not picked up.
- Sending is not being paid. Payment follows what the receiver counts. See get_paid.

## Steps

1. `get_inventory_order`: Check the order: its lines, amounts, where it goes, its status, and any courier already booked.
   - Needs: The order. list_inventory_orders finds it.
   - Send: `orderId`
   - Use next: `id` is the orderId below. Each line's id is used in complete_inventory_order.
2. `start_inventory_order`: Say the partner has taken the order on. A courier cannot be booked before that.
   - Only if: It has not been started yet.
   - Send: `orderId`
3. `get_inventory_order_shiprocket_rates`: Get courier prices for the packed weight.
   - Needs: The packed weight in grams, and the box size.
   - Send: `orderId`, `weight_grams`, `length`, `breadth`, `height`
   - Use next: The chosen courier's id is `preferred_courier_id` in the next step.
   - If refused: If it says the source location has no PIN code, the place the goods leave from has no full address. The partner completes it in the app, or asks JYT to set it.
4. `create_inventory_order_shipment`: Book the courier and get the label and tracking number.
   - Needs: The chosen courier, weight and box size. The value of the goods in the parcel. Above 50,000 rupees a GST e-way bill number is needed.
   - Send: `orderId`, `preferred_courier_id`, `weight_grams`, `dimensions_cm`, `pickup_date`, `pickup_time`, `declared_value`, `eway_bill`
   - Ask first: Show the courier, price, weight, pickup address and where it goes. Say that this books a real pickup.
   - If refused: If it says a booking is already open, use that one. If it says the order is not in progress, start it first. After a timeout read get_inventory_order before trying again.
5. `complete_inventory_order`: Record how much of each line was sent.
   - Needs: The amount packed for each line, as counted.
   - Send: `orderId`, `lines`, `tracking_number`
   - Ask first: Show the amount for each line. Say that JYT counts the goods when they arrive, and that count is what gets paid.
6. `get_inventory_order`: Read it back: the status, the tracking number and the label.
   - Send: `orderId`

## Done when

get_inventory_order shows the shipment with its tracking number, and the amounts sent on each line.
