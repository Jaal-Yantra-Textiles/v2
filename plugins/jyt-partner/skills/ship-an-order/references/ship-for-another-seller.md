# Ship an order another seller took

Another seller's store sold something the partner makes, and the partner sends it straight to the buyer.

## Before you start

- Read who pays for the work first. When the seller pays the partner directly, book the label only after the money has arrived.
- Weigh the packed parcel.

## Steps

1. `list_seller_shipments`: Find the order, its items, where it goes, what the partner earns and who pays.
   - Use next: The order's id is the orderId below.
2. `accept_seller_shipment`: Tell the seller the partner will pack it.
   - Only if: Its status is new.
   - Send: `orderId`
   - Ask first: Show the items and the pay. Say that the seller sees it as accepted.
3. `book_seller_shipment_label`: Book the courier and get the label.
   - Only if: `can_book` is true.
   - Needs: The packed weight, and the courier. If the seller pays directly: that the money has arrived in full.
   - Send: `orderId`, `carrier`, `weight_grams`, `dimensions_cm`
   - Ask first: Show the courier, the weight and the buyer's address. If the seller pays directly, ask: have you been paid in full? Booking tells the seller and JYT that you have.
   - If refused: If the seller's balance does not cover the courier, nothing was booked. The seller has to top up.
4. `get_seller_shipment`: Read the label and tracking number back.
   - Send: `orderId`

## Done when

get_seller_shipment shows a label and a tracking number.
