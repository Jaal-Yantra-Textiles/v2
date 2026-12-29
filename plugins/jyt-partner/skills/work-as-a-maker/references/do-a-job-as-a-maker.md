# Do a job I was given, from yes to finished

The partner was given a job (a production run) and wants to accept it, record the material used, and close it with the count and the price.

## Before you start

- The counts come from the partner. Never fill in the ordered number as the made number.
- Closing a job cannot be undone.

## Steps

1. `get_production_run`: Read the job: what, how many, by when, at what price, and which materials it may use.
   - Needs: The job. list_production_runs finds it.
   - Send: `id`
   - Use next: `id` is the job id below. Material ids are used in log_production_run_consumption.
2. `accept_production_run`: Take the job.
   - Only if: It is waiting for an answer. If the partner does not want it, use decline_production_run instead.
   - Send: `id`
   - Ask first: Show the design, the pieces, the price and the date. Say that this is a promise to make it.
3. `start_production_run`: Say that work has begun.
   - Only if: Work has begun and it is not marked started.
   - Send: `id`
   - If refused: It says what the job is waiting for, for example material that has not been counted in.
4. `log_production_run_consumption`: Record each material used.
   - Only if: Material was used.
   - Needs: The real amount used, wastage included.
   - Send: `id`, `inventoryItemId`, `quantity`, `unitOfMeasure`
   - If refused: A material that is not on the job's list is refused. Use one that is.
5. `finish_production_run`: Say that the making is done.
   - Only if: All the work is done.
   - Send: `id`
6. `complete_production_run`: Close the job with the good pieces, the failed ones and the price.
   - Needs: How many good pieces, and how many failed and why. The price, and whether it is for one piece or for the whole job. For several sizes or colours: how many good pieces of each.
   - Send: `id`, `produced_quantity`, `rejected_quantity`, `rejection_reason`, `partner_cost_estimate`, `cost_type`, `allow_shortfall`, `notes`, `produced_output`
   - Ask first: Read back the good count, the failed count and the price, saying clearly 'per piece' or 'for the whole job'. Say that this closes the job for good.
   - If refused: If it says pieces are missing, ask the partner what happened to them. Only then send allow_shortfall with their reason in notes.
7. `get_production_run`: Read the counts and the price back.
   - Send: `id`

## Done when

get_production_run shows the job as completed with the counts the partner gave. To ask for the money, follow get_paid.
