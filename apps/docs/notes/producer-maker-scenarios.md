# Producer ↔ maker scenarios — what the end-to-end specs prove

The shared producer flow, as a producer and their makers use it, run through the
real HTTP routes against a real database. Each spec tells one story from the
first ask to the last piece, and reads the results back as rows: bills, runs,
stock levels, goods transfers, notifications and WhatsApp messages.

All three live in `apps/backend/integration-tests/http/` and share one helper,
`integration-tests/helpers/producer-scenario.ts`. Their names end in
`-scenario.spec.ts`, so CI runs them whenever money or maker code changes.

```bash
pnpm test:integration:http:shared ./integration-tests/http/producer-stages-stall-scenario.spec.ts
pnpm test:integration:http:shared ./integration-tests/http/producer-maker-responses-edge-scenario.spec.ts
pnpm test:integration:http:shared ./integration-tests/http/producer-transfers-locations-scenario.spec.ts
```

Locally they need a Docker Postgres. Pass `DB_HOST=localhost`, not
`127.0.0.1`: Medusa forces SSL on any host other than localhost, and the test
Postgres has no SSL.

## The flow they walk

| Step | Route | Who |
|---|---|---|
| Ask makers for a price (stage 1) | `POST /partners/designs/:designId/estimate-requests` | producer |
| Ask for a later stage | same, with `after_request_id` | producer |
| Fill in what the ask left out | `POST …/estimate-requests/:requestId` (refused once anyone has priced) | producer |
| Answer: `can_make` / `with_changes` / `cannot_make` | `POST /partners/inquiries/:id/submit` | maker |
| Accept one estimate (deposit 50%, or `payment_mode: "full"`) | `POST …/:requestId/accept` | producer |
| Take it back before paying | `POST …/:requestId/withdraw` | producer |
| Pay (PayU link; webhook settles) | `POST /partners/purchase-bills/:id/pay` | producer |
| Turn a paid job down (before starting) | `POST /partners/production-runs/:id/decline` | maker |
| What is this stage waiting for | `GET /partners/production-runs/:id/stage` | maker, producer |
| Hand pieces to the next stage | `POST …/:id/stage/handover` | earlier maker, producer |
| Count pieces in (`received_quantity` when short) | `POST …/:id/stage/receive` | next maker, producer |
| JYT fabric counted in at a maker | `POST /partners/incoming-materials/:lineId/receive` | maker |
| Send finished goods on | `POST /partners/production-runs/:id/transfers` | maker |
| Quality check | `POST /partners/estimate-jobs/:jobId/quality-check` | producer |

## 1. `producer-stages-stall-scenario` — Oshen-top shaped

Stage 1 is stitching. Makers A and C are asked; C never answers. Stage 2 is
embroidery by maker B. The prices are the real Oshen ones: Sharlho at
₹800 × 6, Raja Shawls at ₹1,500 × 6.

- The producer fills in the ask before anyone prices it: both makers get one
  in-app notice. Once A has priced, the ask cannot change.
- A's ₹4,800 on a deposit: ₹2,400 now. B's ₹9,000: ₹4,500 now.
- C, who never answered, hears once that someone else got the job.
- B's paid job waits (`approved`, depends on A's run). B is told "accepted"
  once, but not "pieces arrived". B cannot start.
- A starts, then stalls. A cannot decline a started job, and the stage view
  shows B is waiting on `not_finished`.
- A finishes 6 and hands them to B (from A's warehouse to B's, 6 pieces). B
  counts 5: one top lost. B's job starts once, with ONE "the pieces have
  reached you" message (bell + WhatsApp) to B and nobody else.
- B's job still says 6 ordered. Completing with 5 is refused until B accounts
  for the lost one (`allow_shortfall` with a note).
- Both checks pass: one "check the work" message per job to the producer.
- Both balances are paid.
- A is owed ₹4,080 (₹4,800 less 15%). B is owed ₹7,650: a fixed-total job pays
  the agreed total even with a piece lost (`run-payable.ts`, #1596).
- C, the producer and the outsider are owed nothing. The outsider was never
  messaged.

## 2. `producer-maker-responses-edge-scenario`

- `cannot_make` cannot be accepted. `with_changes` can, at its price
  (₹900 × 6 = ₹5,400). Accepting a second estimate is refused.
- A withdraw before paying cancels the bill and reopens the request. A second
  withdraw is refused.
- Another maker is then paid in full. PayU's duplicate webhook still makes one
  job, one run and one "accepted" WhatsApp. Once paid, withdraw is refused.
- A maker who answers after the job went elsewhere does not get it.
- Someone else's design, request, bill, run, stage or quality check is refused.
  Mostly that is a 404. The design-owner check answers 400 "You can only modify
  designs you created", which names no data.
- The stage-2 maker turns down its paid, waiting job. The producer hears it
  once, with ₹4,500 back; stage 2's request reopens; stage 1 carries on. The
  turned-down estimate cannot be accepted again.
- The stage-1 maker turns down its paid job while stage 2 waits. Stage 2's view
  says `cancelled`. The producer hears it once, with ₹2,400 back, and can accept
  the other stitcher.

## 3. `producer-transfers-locations-scenario`

- 10 m of JYT silk is sent from a JYT shelf to maker A, on account
  (₹4,000 + ₹400 fee + ₹220 GST = ₹4,620).
- A's stitching job is paid but waits: no run exists until the silk is counted
  in at A.
- A counts 9 m (1 m stained). The bill gets ₹462 back. The 9 m sit at A, held
  for the producer; nothing stays held on the JYT shelf. A second count is
  refused. Only now does A's job go out.
- The 6 tops go from A's warehouse to B's. B counts them in once; a second
  count is refused. The silk does not move with the pieces.
- B has no later stage: a stage handover is refused. B addresses the 6 tops to
  the producer's warehouse with the generic transfer route.

## Bugs and gaps these specs found

Each is an `it.todo` in the spec, naming the file and line.

1. **No maker payout is drafted for any producer estimate job.** This came in
   with #3098.
   - Since #3098 the auto-draft passes no `unit_amounts`.
   - `create-payment-submission.ts:651-673` refuses any design with no
     `estimated_cost`/`production_cost` as "Designs missing cost". Producer
     designs never have one.
   - Staff get "⚠️ A finished, priced run got no payout" instead.
   - `partner-estimate-requests.spec.ts` still expects ₹8,160 drafted. It has
     not run since #3098, because CI runs only changed specs.
2. **A failed carrier booking blocks every later handover.**
   - The `draft` transfer is written before the carrier call and never removed
     (`create-production-run-transfer.ts:419-433`).
   - `stage/handover/route.ts:71` counts a draft as live.
   - A partner has no cancel route.
3. **A replacement stage-1 maker never releases stage 2.**
   - `start-estimate-job.ts:189` sets `depends_on_run_ids` only on the new run.
   - Nothing re-points the waiting stage 2. It waits on the cancelled run
     forever, and the new maker's handover finds no next stage.
4. **A maker who stalls after starting cannot be replaced by the producer.**
   Decline refuses a started run, and there is no producer cancel or reassign.
   Only JYT staff can act.
5. **The producer cannot count in the finished goods.** The last stage's goods
   addressed to the producer's warehouse can only be received by admin
   (`api/admin/production-runs/[id]/transfers/[transferId]/receive`).
6. **A short count at a handover does not lower the next stage's order.** B
   received 5, but its job stays at 6, so B must explain the shortfall again
   when completing.

## Not covered here

- Rework rounds and money back after three failed checks. These are covered in
  `producer-maker-estimate-messages-scenario.spec.ts` and
  `partner-estimate-requests.spec.ts`.
- Carrier-booked handovers that succeed. No carrier credentials exist in tests.
- The dedicated store instance reaching makers over the JYT link (#3062).
