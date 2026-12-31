# Take a return and refund the customer

A customer is sending something back: open the return, count it when it arrives, and give the money back.

## Before you start

- Money goes back last, after the goods are counted, unless the partner decides otherwise.
- JYT does not write to the customer about the return. The partner tells them where to send it.
- If refund_payment is not offered on this connection, stop before it and say the refund is made in the partner app, on the order.

## Steps

1. `get_order`: Check what was bought, what was sent, and what was paid.
   - Needs: The order. list_orders finds it.
   - Send: `id`
   - Use next: Each item's id is used in `items`. The paid amount and the payment id are used for the refund.
2. `list_returns`: Check that no return is open on this order already.
   - Send: `order_id`
3. `create_return`: Open the return.
   - Send: `order_id`, `description`
   - Ask first: Show the order and what is coming back.
   - Use next: `return.id` is the id in the return steps below.
4. `add_return_items`: Put the items and how many on it.
   - Needs: Which items, and how many. Only what was sent can come back.
   - Send: `id`, `items`
   - If refused: Use cancel_return_request to drop the opened return, so the order is free again.
5. `confirm_return`: Make the return, so the order expects the goods.
   - Send: `id`
   - Ask first: Show the items and the number of each.
6. `start_return_receipt`: Open the count.
   - Only if: The goods have arrived. Until then stop here and come back later.
   - Send: `id`
7. `add_received_return_items`: Record what came back and can be sold again.
   - Only if: The goods have arrived.
   - Needs: What the partner counted.
   - Send: `id`, `items`
8. `confirm_return_receipt`: Finish the count. The pieces go back in stock and the order's total drops.
   - Only if: The goods have arrived.
   - Send: `id`
   - Ask first: Show the count. Say that it goes back into stock.
9. `get_order`: Read how much is now owed to the customer, and the payment id.
   - Send: `id`
10. `refund_payment`: Give the money back.
   - Needs: The payment id, and the exact amount.
   - Send: `id`, `amount`, `note`
   - Ask first: Show the customer, the exact amount with its currency, and the payment it goes back to. Say that it cannot be taken back.
   - If refused: Do not try again with another amount. Call get_order to see whether the money already went back.

## Done when

get_return shows the goods as received, and get_order shows the refund the partner agreed to.
