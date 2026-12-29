# Ask JYT to pay me

The partner finished work or delivered goods and wants to be paid, or asks what they are still owed.

## Before you start

- Goods can be claimed only up to what the receiver has counted in, not what was sent.
- One claim for each piece of work. Look at open claims first.
- This is a request. JYT checks it, then pays to the account already on file. Never ask for bank details here.

## Steps

1. `list_payment_submissions`: See claims already made. JYT often prepares a Draft when a job completes, and that one should be sent, not a new one.
   - Send: `status`, `limit`
   - Use next: A Draft's id is the submissionId for submit_payment_submission.
2. `submit_payment_submission`: Send the prepared claim.
   - Only if: There is a Draft for this work. Then skip to the last step.
   - Send: `submissionId`, `notes`
   - Ask first: Show what it is for and the amount.
3. `list_payable_runs`: Find finished work that is not claimed yet, with what it is worth.
   - Use next: `design_id` goes in design_ids, `run_id` in production_run_ids. When cost_type is 'total' send `amount` in cost_overrides. When it is 'per_unit' send unit_amount in unit_amounts and payable_quantity in quantities.
4. `list_payable_inventory_orders`: Find delivered goods that are not claimed yet, with what was received and what remains.
   - Use next: The order's id is `inventory_order_id` in inventory_order_lines.
5. `create_payment_submission`: Ask for the money.
   - Only if: There is something to claim and no Draft or open claim covers it.
   - Send: `design_ids`, `production_run_ids`, `quantities`, `unit_amounts`, `cost_overrides`, `inventory_order_lines`, `notes`
   - Ask first: Show each line with its amount, and the total. Say that this goes to JYT to be checked and paid.
   - If refused: It says why: already claimed, more than was received, or the design is not approved yet. Tell the partner that reason. Do not send a different number to get past it.
6. `get_payment_submission`: Read the claim back with its total and status.
   - Send: `submissionId`

## Done when

get_payment_submission shows the claim as Pending with the amount the partner agreed.
