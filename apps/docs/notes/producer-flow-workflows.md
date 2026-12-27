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
| Withdraw (unpaid) | `withdraw-estimate-acceptance` | — (one conditional claim decides) | job `awaiting_payment → cancelled` claim; pending payments cancelled only while still pending (#3108) |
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
```
