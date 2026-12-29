# Buy stock from a maker

The partner has an agreement with a maker and wants more pieces sent to their own address.

## Before you start

- This works only for items the partner already has an agreement for. India only for now.
- It spends money: the maker's price for each piece, and the courier from the JYT balance.

## Steps

1. `list_maker_stock_orders`: See what can be bought, the price for one piece, who pays the maker, and stock already on its way.
   - Use next: An entry in `items` gives the item_id and unit_price.
2. `get_jyt_balance`: Check that the balance covers it.
3. `order_stock_from_maker`: Place the order.
   - Needs: How many, and the full address with a phone number.
   - Send: `item_id`, `quantity`, `to`, `reference`
   - Ask first: Show the item, how many, the price for one, the total, who pays the maker, and the address.
   - If refused: Nothing was ordered. Fix what it names.
4. `list_maker_stock_orders`: Read the order back. 'awaiting_funds' means the maker has not been told yet. The partner has to top up in the partner app.
5. `set_inventory_level`: Add the pieces to the partner's stock. It is not added by itself.
   - Only if: The pieces have arrived and the partner has counted them.
   - Needs: The new total on the shelf, not only the pieces that came.
   - Send: `id`, `locationId`, `stocked_quantity`

## Done when

list_maker_stock_orders shows the order, and the partner knows whether it is waiting for money.
