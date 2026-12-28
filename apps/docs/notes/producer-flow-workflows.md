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
| Only staff could replace a stalled maker | **Conservative version:** the producer asks (`POST /partners/production-runs/:id/request-replacement`, reason required) once the run has had no change for **5 days**; once per run; staff get an admin feed item and act (cancel or short-close — the maker is paid for what was made, #3095 — then the producer re-asks for the rest). Nothing about the run changes on the request | `lib/producer-run-sends.ts` `requestMakerReplacement` |
| A maker could send output anywhere, any number of times | On a producer's job: with no send-to set, only to one of the producer's own warehouses (the next stage goes through the stage handover); with send-to set, only there (#3111). Every partner send (any run) and handover is capped: all hops not cancelled, summed, never exceed the pieces made (or ordered, before a count; unknown = no cap) — round 2 sent 60 of 6, and 6 twice | `assertMakerSendAllowed`, `assertWithinSendable` |
| Stage 2 waited on a declined stage 1 | Already closed by #3110 (`later-stage-hold.ts`): held on decline, re-pointed when a new stage-1 maker starts; tested in `producer-money-hardening.spec.ts` | — |

Test: `integration-tests/http/producer-gaps-scenario.spec.ts`.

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
```
