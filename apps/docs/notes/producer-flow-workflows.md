# Producer ↔ maker flow: workflows, locks and the last hop

Founder ask (2026-12-27): put the shared producer ↔ maker flow on Medusa
workflows "using the types of workflows, reversal and their primitives", battle
test the maker side, and close the delivery gap. This note is the map: which
write is a workflow, what undoes it, what stops a double tap, and the APIs that
were added.

Rule kept from before: a workflow where a write spans records, moves money or
stock, or needs undo — not one per function.

## The flow, end to end

```
producer                         JYT                      maker
────────                         ───                      ─────
estimate request ──────────────────────────────────────▶ answers (rate / price)
accept ──▶ bill + job (awaiting_payment)
pay (PayU link) ──▶ settle ──▶ job claimed ─────────────▶ maker run (sent_to_partner)
  (JYT fabric: paid + counted in at the maker, else the job waits)
                                                          accept → start → finish → complete
quality check ◀──────────────────────────────────────────  (maker's payout drafted, held)
set send-to (own warehouse) ─────────────────────────────▶ transfer the pieces
receive the pieces ◀─────────────────────────────────────  told: "producer received"
```

## Which writes are workflows

| Write | Workflow | Undo (compensation) | Double-tap guard |
|---|---|---|---|
| Ask makers | `create-estimate-request` | delete the request | — |
| Accept an estimate | `accept-estimate` | bill, job, acceptance rolled back | conditional claim on the response |
| Withdraw (unpaid) | `withdraw-estimate-acceptance` — 6 steps since #3109's follow-up | job back to `awaiting_payment`, bill to its old status, acceptance back at its original time, request to its old status. **Not undone:** the PayU link cancel (last step, an outside system) | job `awaiting_payment → cancelled` claim; pending payments cancelled only while still pending (#3108) |
| Third failed check (money back) | `estimate-job-money-back` (new) | job back to `sent` with its check open, written-off stock put back, check row and `replacements_exhausted` credit deleted, task and bill to their old status, maker payouts back to their old status and reason. **Not undone:** the PayU link cancel, the admin alert, the two messages (all after the last record change) | conditional claim on the open check task |
| Maker declines a paid job | `release-declined-estimate-run` (new) | acceptance back (original time and metadata), request status, job back to `sent`, `maker_declined` credit deleted, bill status. **Not undone:** the run cancel cascade — run LAST, so its failure undoes everything before it; held later stages and messages run after the workflow | conditional release: only while the response still names this run |
| Create bill / pay | `create-purchase-bill-workflow`, `pay-purchase-bill-workflow` | bill + order links removed | `acquireLockStep` per buyer / per bill (#3108) |
| Record a refund | `record-purchase-bill-refund-workflow` | refund row cancelled | `acquireLockStep` per bill (#3108) |
| Start the paid job | `start-estimate-job` | job back to `awaiting_payment`, maker run deleted, acceptance link undone, re-pointed later stages put back (#3108) | job `awaiting_payment → sent` claim (PayU sends twice) |
| Producer receives the pieces | `producer-receive-run-goods` (new) | none needed: the only write is the nested receive | `acquireLockStep` per transfer; already received → first receipt returned |
| Receive a run transfer (staff) | `receive-goods-transfer` | — | refuses a second receipt |

Plain functions on purpose (one record, or a conditional UPDATE already decides):
the JYT-fabric count-in (`applyMaterialReceipt`, under a lock per line since
#3107), withdraw / lapse of a JYT line (one conditional flip), the PayU settle
(verification is owned by `fix/payu-txn-binding`; not refactored here).

## Medusa primitives used

- `createStep(…, compensate)` with the record id passed to `StepResponse`'s
  second argument; a failed step's own compensation gets `undefined`, so every
  compensation checks its input first.
- `acquireLockStep` / `releaseLockStep` (`@medusajs/medusa/core-flows`):
  released automatically by the step's compensation on failure.
- `when(…).then(…)` is avoided where a skipped branch sits between two
  dependent compensations: Medusa issue #18259 (open on 2.22–2.23) reverses
  their order. The pass / rework / money-back paths are separate code paths,
  not branches of one workflow.
- `run({ throwOnError: false })` + re-throw the first error: the money-back
  and decline callers rely on a failure surfacing, so they read `errors`
  explicitly rather than trusting `run()` to throw.
- `when(…).then(…)`: the producer receipt runs the receive workflow only when
  the transfer is not received yet.
- `workflow.runAsStep`: the producer receipt nests the existing
  `receive-goods-transfer` (one receipt implementation, not two).
- `emitEventStep`: `production_run.goods_received_by_producer` is emitted only
  after the workflow succeeds; the maker's notice is its subscriber
  (`subscribers/producer-received-goods.ts`).

## New APIs (the last hop)

### `GET|POST /partners/production-runs/:id/send-to` — producer

Where the maker sends the finished pieces. Producer of the run only (the
partner on `metadata.producer_partner_id`, or the partner of the parent run);
anyone else gets 404.

- `POST { location_id }` — one of the producer's own warehouses (else 400).
- `POST { location_id: null }` — clear it.
- Refused when JYT set a customer delivery.
- Answer: `{ production_run_id, send_to_kind, send_to_location_id, your_location_ids, changed }`.

The maker's `POST /partners/production-runs/:id/transfers` then goes there; a
different destination is refused, exactly as with a staff-set one.

### `POST /partners/production-runs/:id/transfers/:transferId/receive` — producer

The producer counts the pieces in. Moves the stock into their warehouse (only a
receiver's count does), repoints reservations, stamps the transfer delivered.

- Body: `{ received_quantity?, notes? }` (default: what was sent).
- Only a transfer coming to one of the producer's own warehouses; else 404.
- Twice (or two taps at once): `already_received: true`, nothing moves again.
- Answer: `{ receipt: { transfer_id, run_id, already_received, received_quantity, moved } }`.

`GET /partners/production-runs/:id/transfers` is now readable by the producer too.

## Supplier → maker: a purchase delivered straight to the maker (#3062 slice 3)

The case: sila buys silk from Woven (a supplier partner), Woven ships it to
maker B, and maker B stitches sila's design. Before this, the purchase went to
sila's own warehouse and a second hop (`material-handoffs`) carried it on.

```
producer (buyer, owner)          supplier                 maker
───────────────────────          ────────                 ─────
POST /partners/purchases
  deliver_to {maker, design} ──▶ (order Pending, unseen)
pay the purchase bill ─────────▶ order sent  ───────────▶ told: "Fabric is coming to you from <supplier> for <design>"
                                 ship_to = maker name + city
                                 start → complete (sends)
told: "on its way" ◀──────────── supplier stock −sent
                                                          counts it in (Incoming deliveries)
told: "counted in, set aside" ◀────────────────────────── stock +counted at the maker, held for the job
JYT quality check ──▶ what the supplier may bill (existing rule)
                                                          the job uses it; leftovers stay at the maker
```

- **API.** `POST /partners/purchases` takes an optional
  `deliver_to: { maker_partner_id, design_id, run_id? }`. The server checks the
  caller owns the design (`assertPartnerOwnsDesign`) and finds the maker's open
  run of the caller's on it (`pickMakerJobRun`: run `partner_id` = maker and
  `metadata.producer_partner_id` = caller, or a run under the caller's parent
  run; status approved / sent_to_partner / in_progress). The destination is the
  maker's home warehouse (`resolvePartnerHomeLocationById`), never a body field.
  No job → 404, finished/cancelled job → 404 in plain words, two open jobs → 400
  asking for `run_id`. The purchase response (and `GET /partners/purchases`)
  carries `deliver_to { maker_partner_id, maker_name, production_run_id }`.
- **Columns, not metadata.** `inventory_orders.deliver_to_partner_id` and
  `for_production_run_id` (migration `Migration20261228093000`).
- **Count-in reuses Incoming deliveries.** The order's destination is the
  maker's warehouse, so it is on the maker's `/partners/incoming-deliveries`
  and only the maker can receive it (anyone else 404). A Pending (unpaid)
  delivered-to-maker order is hidden from that screen. The receive route now
  runs under a `Modules.LOCKING` lock per order, so a double tap counts once
  (the second sees the first receipt and is refused as over-receipt).
- **Held for the job.** `readRunLoans` also returns the counted-in lines of
  orders with `for_production_run_id` as loan rows (`return_to_origin` false),
  so the run's reservation reconciler holds them for the job and releases them
  as consumption is applied; the consumption apply licenses that shelf for the
  run the same way it does a loan. After count-in the receive route calls
  `afterSupplierToMakerReceipt` (sync the hold, tell the producer).
- **Job ended before delivery.** The stock still lands at the maker (the maker
  counts what arrived), nothing holds it, and the producer (and the admin feed)
  is told the fabric is at the maker with no job to use it — point it at
  another job or have JYT bring it back. No automatic return.
- **Supplier stock.** On these orders only, the supplier's Complete takes what
  they sent off their own warehouse (`takeSupplierStockForMakerDeliveryStep`
  in `partner-complete-inventory-order`, undone if a later step fails).
  Ordinary purchases keep the #2289 rule (the supplier's Complete moves no
  stock).
- **Double-tap create.** One create per producer + job at a time
  (`Modules.LOCKING`); within that lock an identical unpaid order made in the
  last two minutes is returned (`200`, `duplicate: true`) instead of a second.
- **Money.** Unchanged: the producer pays the purchase bill as usual; the
  supplier may bill the lower of (received × price) and (ordered total − JYT's
  quality credit).
- **Messages (each once).** Maker: "Fabric is coming…" when the paid order goes
  to the supplier (feed + WhatsApp, idempotency key per order). Producer: "on
  its way" on the supplier's Complete; "counted in" on each count (keyed by the
  quantity counted so far). Supplier: `ship_to { name, city }` of the maker on
  `GET /partners/inventory-orders/:id`.
- **Partner MCP.** `buy_materials` (`POST /partners/purchases`) with
  `deliver_to` in its `bodyParams`.

## Production over the link: a dedicated store as the producer (#3062 slice 4)

A dedicated store (sila.you) runs this whole flow on JYT as itself, through
`/link/production/*`. Each route calls the same workflow or function as the
partner route above, with the producer set to the registry entry's partner,
never to a value from the body. See `production-over-link.md` for routes,
idempotency and money.

- A house store's bill is waived whole on JYT (`waived_by = jyt-link:house`)
  and the same amount is written once as a `charge` on its JYT ledger. No
  PayU, no wait; the maker's payout is unchanged.
- A paying store gets the bill's PayU link made by JYT; PayU's udf1-bound
  answer settles it (#3108).
- `listEstimateRequests` moved from the partner route to
  `src/lib/producer-estimate-requests.ts` (a route file is never imported).

## #3109's gaps, closed

| Gap | Rule now | Where |
|---|---|---|
| Failed courier booking left a `draft` that blocked every later hop | A booking that fails before the courier confirms cancels its own draft (`metadata.booking_failed` says why). The maker or the producer can also cancel any never-booked hop: `DELETE /partners/production-runs/:id/transfers/:transferId` (conditional on `draft`; a booked hop is refused, a cancelled one answers "Already cancelled") | `create-production-run-transfer.ts` `cancelUnbookedDraft`, `lib/producer-run-sends.ts` |
| Only staff could replace a stalled maker | The producer (or staff) swaps the maker themselves once the run has had no change for **10 days** — see "Swapping a stalled maker" below. The older ask-staff route (`POST /partners/production-runs/:id/request-replacement`) stays, on the same 10 days, and now points staff at the swap | `swap-estimate-maker.ts`, `lib/producer-run-sends.ts` |
| A maker could send output anywhere, any number of times | On a producer's job: with no send-to set, only to one of the producer's own warehouses (the next stage goes through the stage handover); with send-to set, only there (#3111). Every partner send (any run) and handover is capped: all hops not cancelled, summed, never exceed the pieces made (or ordered, before a count; unknown = no cap) — round 2 sent 60 of 6, and 6 twice | `assertMakerSendAllowed`, `assertWithinSendable` |
| Stage 2 waited on a declined stage 1 | Already closed by #3110 (`later-stage-hold.ts`): held on decline, re-pointed when a new stage-1 maker starts; tested in `producer-money-hardening.spec.ts` | — |

Test: `integration-tests/http/producer-gaps-scenario.spec.ts`.

## Swapping a stalled maker (founder 2026-12-28)

`POST /partners/production-runs/:id/swap-maker` (producer, own job only — anyone
else gets 404) and `POST /admin/production-runs/:id/swap-maker` (staff). Body
`{ new_maker_id, reason }`. Partner MCP tool: `swap_job_maker`.

Rules:

- Only the run that currently holds the job (`job.production_run_id`), only
  while `sent_to_partner` or `in_progress`, and only after **10 days** with no
  change. A swapped-in run gets its own 10 days before it can be swapped again.
- The new maker must be active, and not the old maker or the producer.
- **Same price (shape A).** The job's agreed total does not change: the old
  maker is paid for the pieces made and handed over (#3095), and the new maker
  gets the rest at the same per-piece rate. The producer pays nothing more,
  and JYT tops nothing up. The new maker sees "accept at the agreed rate" and
  must accept the run.
- "Made" = the highest of produced, arrived, and pieces on hops in transit or
  delivered, capped at the run size. If all pieces are made, the swap is refused.
- **Made 0:** the old run is cancelled with no money moving (a direct status
  write, so the cancel-credit subscriber does not fire), and the old maker is
  told "Job moved to another maker".
- **The new maker declines:** the job is NOT released. There is no credit, the
  parent run is not cancelled, and the job stays `sent`. The producer gets
  "The new maker turned the job down" and can swap again straight away, with no
  10-day wait (`release-declined-estimate-run.ts` returns `swapped_run_declined`).
- Notifications (bell, push and WhatsApp text, `estimate_maker_swapped`) go to
  the old maker, the new maker and the producer.

Workflow `swap-estimate-maker` (lock `swap-estimate-maker:<run_id>`):

| Step | Does | Compensation |
|---|---|---|
| `planSwapStep` | Reads and checks everything; works out the split | — (read-only) |
| `closeOldRunStep` | Made > 0: the run shrinks to `made` at `old_amount`. Made 0: cancelled | Restores the old run exactly |
| `createNewMakerRunStep` | A copy for the new maker: `remaining` pieces at `new_amount`, `sent_to_partner`, `metadata.swapped_from_run_id` | Deletes it |
| `repointJobStep` | The job and the response point at the new run, the parent's `sub_partner_id` changes, and later stages' `depends_on` gain (made > 0) or swap to the new run | Restores all of them |

Money after a swap reads typed columns only (`lib/estimate-job-share.ts`
`runJobShare = run.quantity / job.quantity`):

- The payout cap for each run = what the maker is owed for the job × that run's share.
- The cancel credit is limited to the run that currently holds the job.
- The swapped-out run never opens the job's quality check (`not_current_run`)
  and does not hold the maker payout.

After the swap (fix, 2026-12-29):

- The job's `maker_partner_id` moves to the new maker (undo restores the old
  one). Rework and check tasks, their notices, the material hold and the job
  and bill reads follow it. No payout reads it: each run is paid by its own
  partner and share.
- The admin job row's `maker_owed` is the current run's share, not the whole job.
- The new maker's run carries on the old run's steps (`attach-production-run-tasks`
  with `copy_from_run_id`), JYT Quality Check last. If that fails the swap
  stands and staff get a feed item to add the steps.
- A replacement job for pieces lost in transit copies the original job's
  picked steps (`task_template_ids`); JYT Quality Check is added last when it starts.

Tests: `producer-maker-swap-scenario.spec.ts`, plus
`__tests__/swap-estimate-maker.unit.spec.ts` (split and compensation).

## Producer photos

Producers can upload or attach photos to the runs of their own jobs, as the
maker can: `POST /partners/production-runs/:id/media`, `.../media/attach`, and
the media library attach (`target_type: production_run`, MCP `attach_media`).
All three check access with `retrieveRunForMakerOrProducer`
(`lib/producer-run-access.ts`). Anyone else gets 404. Tested in
`producer-gaps-scenario.spec.ts`.

## Bugs found while battle-testing (fixed, each with a test that went red on main)

- #3107 (JYT fabric): withdraw while in use at the maker / after a free
  replacement; lapse of a line paid in between; jobs held forever after a line
  lapsed; parallel recounts booking the short credit 3×; courier Delivered scan
  bypassing the bill line; maker route taking any partner id.
- #3108 (money): payments cancelled under the money; refunds on a cancelled
  bill unrecordable; double refund / double pay link; maker restating an
  estimate job's price; payout cap only for one estimate run; money back
  promising the full job price instead of what was paid; paid later stage
  stranded when the earlier maker declined; every estimate-job payout refused
  as "Designs missing cost" since #3098.

## Verify

```bash
pnpm test:integration:http:shared ./integration-tests/http/producer-receives-maker-goods
pnpm test:integration:http:shared ./integration-tests/http/producer-material-hardening
pnpm test:integration:http:shared ./integration-tests/http/producer-money-hardening
pnpm test:integration:http:shared ./integration-tests/http/supplier-to-maker-scenario
pnpm test:integration:http:shared ./integration-tests/http/production-over-link-scenario
pnpm test:integration:http:shared ./integration-tests/http/producer-gaps-scenario
pnpm test:integration:http:shared ./integration-tests/http/producer-maker-swap-scenario
```
