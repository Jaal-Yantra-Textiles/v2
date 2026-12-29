# Send a customer a quote

A business buyer wants a price for a number of pieces, delivered. The partner wants to send a quote the buyer can accept.

## Before you start

- A quote is a promise. It fixes the prices and emails the buyer at once.
- Ask for the buyer's email, country and PIN or postal code. Delivery cannot be worked out without them.

## Steps

1. `list_quotable_designs`: Find the item, and check that it can be quoted.
   - Needs: What the buyer wants, and how many.
   - Send: `q`
   - Use next: Use the design_id or the variant_id in `lines`.
2. `check_quote_readiness`: Work out the price, the delivery and the tax without sending anything. It lists every problem at once.
   - Send: `lines`, `destination_country_code`, `destination_postal_code`, `destination_city`, `currency_code`
   - If refused: Fix each problem it lists, then check again. Do not go on while one is left.
3. `mint_quote`: Fix the prices and email the buyer.
   - Needs: The buyer's email and name, the deposit, and how many days the quote stays open.
   - Send: `buyer_email`, `recipient_name`, `recipient_company`, `lines`, `destination_country_code`, `destination_postal_code`, `destination_city`, `currency_code`, `deposit_pct`, `ttl_days`, `partner_note`
   - Ask first: Show the buyer's email, each line with its price, delivery, tax, the total, the deposit and the last day. Say that the buyer is emailed now.
   - Use next: The quote's id is the id below.
   - If refused: Nothing was sent. Fix what it names.
4. `get_quote`: Read the quote back, and later see whether the buyer opened or accepted it.
   - Send: `id`

## Done when

get_quote shows the quote with the agreed total. If a mistake is found, use revoke_quote, with the partner's yes, before making a new one.
