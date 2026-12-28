# Production over the link (#3062 slice 4)

A dedicated store does the producer flow on JYT, acting as itself: find
makers, design, ask makers for estimates, accept, pay, then quality check,
choose where the pieces go, and receive them. The making and the maker's pay
stay on JYT. JYT answers on `/link/production/*`. The store has thin
`/partners/production/*` routes that forward there, a mirror of each job, a
sync, events and a buyer email.

## Who is calling

- Every route sits under `/link*`. `requireJytLink` checks the instance's
  ES256 token (60 s, single-use jti) against its own registry entry
  (`JYT_DEDICATED_INSTANCES`).
- The producer is that entry's `partner_id`. If the token's `sub` names
  another partner, it is refused with 401. No route reads a partner id from
  the body.
- Every POST also runs `requireSignedLinkBody`: the token carries a hash of
  the body, so a body swapped under a fresh token gets a 401. Withdraw and
  pay send `{}`.
- Another instance's token reaches none of these jobs. Each design, request,
  bill, job and run is checked as the caller's own, and anything else
  returns 404 (never 403, so we don't confirm the record exists).

## Routes (JYT)

| Method | Path | Does | Repeat-safe by |
|---|---|---|---|
| GET | `/link/production/makers?technique=…` | `searchMakers` (needs the producer plan on JYT) | read |
| POST | `/link/production/designs` | `createDesignWorkflow` + link to the partner | `reference_id` |
| GET | `/link/production/designs/:designId/estimate-requests` | the requests and each maker's answer, job and bill | read |
| POST | `/link/production/estimate-requests` | `createEstimateRequestWorkflow` (one stage; `after_request_id` for the next) | `reference_id` |
| POST | `/link/production/estimate-requests/:id/accept` | `acceptEstimateWorkflow` | same response already accepted → same bill |
| POST | `/link/production/estimate-requests/:id/withdraw` | `withdrawEstimateAcceptanceWorkflow` | the workflow |
| POST | `/link/production/bills/:billId/pay` | house: ledger charge; otherwise `payPurchaseBillWorkflow` (PayU link) | ledger `source_ref`; open link reused |
| POST | `/link/production/jobs/:jobId/quality-check` | `decideEstimateJobCheck` | `reference_id` |
| GET/POST | `/link/production/runs/:runId/send-to` | point the maker's run at one of the partner's own warehouses | no change → `changed: false` |
| GET | `/link/production/runs/:runId/transfers` | the maker's shipments of the pieces | read |
| POST | `/link/production/runs/:runId/transfers/:transferId/receive` | `producerReceiveGoodsWorkflow` | a second receipt returns the first |
| GET | `/link/production/status` | every request sent over the link, with a one-word `state` | read |

`state` is one of `asking_makers`, `estimates_in`, `awaiting_payment`,
`with_maker`, `awaiting_check`, `rework`, `checked`, `shipped`, `received`,
`cancelled`. It comes from the pure `productionJobState()` in
`src/lib/jyt-link-production.ts`.

## Idempotency

`link_production_job` (module `jyt_link`) has one row per write the instance
makes: `(partner_id, kind, reference_id)`, unique among live rows, where kind
is `design`, `estimate_request` or `quality_check`. The work runs under a
lock on that key. A repeat returns the stored answer with `replayed: true`
and writes nothing.

The `estimate_request` rows are also how `/status` knows which jobs belong to
the instance.

## Money

**Choice: a house store's maker jobs are charged to the house ledger, not
paid through a JYT bill.** sila.you is JYT's own store, so making the
founder pay JYT through PayU would only move money in a circle and add the
gateway fee. It would also hold the job back until a deposit cleared.

For a house store (`link_account.house = true`):

1. The bill is still made, exactly as for any producer (same price,
   `commission_bps` frozen, same job).
2. `pay` waives the whole bill on JYT (`waiveNextBillStep`, `whole: true`,
   `waived_by = "jyt-link:house"`). Any open PayU link is switched off. The
   bill then moves the same way a paid one does: the job goes to the maker
   now.
3. The same amount is written once to `link_deposit_entry` as a `charge`
   with `source_ref = house:pbill:<bill id>`. The amount is "waived for the
   house minus already charged" (`houseChargeDue`), so a repeat writes 0. If
   a crash lands between the waiver and the charge, the next call writes
   the charge.
4. The maker is paid by JYT's normal payout when the run completes, exactly
   as for any other job. The house ledger shows what the house store owes
   JYT.

For a paying store: `pay` returns the bill's PayU link, made by JYT with
JYT's keys. PayU's own record must name the payment in `udf1` (#3108), and
only then does the bill settle and the maker get the job. No ledger entry is
written.

Watch-outs:

- A house bill whose job is later cancelled or refunded is NOT given back to
  the house ledger automatically. Staff add an `adjustment` entry.
- A paying store needs PayU configured on JYT; in tests the link URL is
  empty and paying again replaces the open payment.
- The partner needs the **producer plan on JYT**. Without it, makers come
  back empty and the request workflow refuses.

## The store's side

**Routes** (`/partners/production/*`, partner auth). Each answers 404 unless
the link is set up (a dedicated store; JYT never holds a link key) and the
caller is the store's own partner (`JYT_LINK_PARTNER_ID`). Most just
forward to the same path under `/link/production`, and JYT's status and
error come back as JYT sent them. The exceptions:

- `POST /partners/production/estimate-requests` also writes the store's
  mirror row. It accepts `order_id`, which stays on the store and is never
  sent to JYT. Without a `reference_id`, a new one is made (`req_<uuid>`).
- `GET /partners/production` lists the mirror: each job's state, job, bill,
  maker run and buyer order.
- `POST /partners/production/sync` reads JYT's status now.
- `POST /partners/production/tracking/:referenceId/order` sets
  `{ order_id }` to tie a job to a buyer order, or null to untie it.

These routes are not network routes, so the store profile's guard does not
block them. The matcher is `/partners/production` plus
`/partners/production/*`, never `/partners/production*`: that would also
match `/partners/production-runs`.

**Mirror.** The `network_production_job` table (module `jyt_network`) has
one row per `reference_id`, the same key JYT's `link_production_job` holds.

**Sync.** It runs every 10 minutes as a part of the `sync-jyt-maker-orders`
job, and on demand through `/sync`. It reads `GET /link/production/status`,
writes what changed, and adds rows for jobs the store had lost. For each
change of state it emits:

- `production.status_changed` every time;
- `production.quality_check_due` when the state becomes `awaiting_check`;
- `production.goods_shipped` when it becomes `shipped`, or when it jumps
  straight from `checked` to `received`;
- `production.goods_received` when it becomes `received`.

**Buyer emails.**

- When a job tied to an order reaches `with_maker`, the buyer gets the
  store's new `order-in-production` template. The mirror row is claimed
  before sending, so the buyer gets it once.
- There is no separate "shipped" email for this. The maker ships to the
  store's warehouse, and the store's own fulfilment sends
  `order-shipment-created` when it ships to the buyer.
- If an order is tied to a job after the job already reached `with_maker`,
  no "in production" email is sent.

**Partner MCP.** The `production_*` tools: find makers, create design, send
an estimate request, list requests, accept, withdraw, pay bill, quality
check, get and set send-to, list transfers, receive goods, list jobs, sync,
and link an order. They work only on a dedicated store.

## Verify

```bash
pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/production-over-link-scenario.spec.ts
```

The third test runs the whole flow through the store's own routes. It checks
the mirror and the events at each step, and that the buyer's email is sent
once.

## Hardening (adversarial round 3)

**Link tokens are bound to their request.** The token now carries `rq` =
`"<METHOD> <path?query>"`, and JYT refuses it on any other route or method
(`linkRequestRefusal` in `src/lib/jyt-link.ts`). Before, the token only
covered the body, so an empty-body token for "pay" was accepted on
"withdraw" and cancelled the bill.

Older instance images sign no `rq`. Those tokens are still accepted only
where they cannot be aimed at another route: a GET, or a POST with a
non-empty body, and never under `/link/production`. sila's trial image
(`exp-store-trim-arm64`) calls only `/link/shipping/*` and `/link/payu/*`,
so it keeps working. Once every instance is rebuilt, set
`LINK_LEGACY_TOKENS = false`.

**A reused reference must be the same request.** Every idempotent write
over the link (design, estimate request, quality check) stores a hash of
what was asked (`link_production_job.request_hash`). Same reference + same
request → the first answer again. Same reference + different request → 409
"This reference_id was already used for a different request". An accept
replayed with other payment terms, and a receive replayed with another count,
are also 409. Rows written before the hash existed replay as before.

**House money back.** `src/lib/house-ledger.ts` keeps a house store's ledger
in step with each bill. The ledger's net charge for a bill = what the bill
still owes for work, capped at what JYT waived for the house. A cancelled
bill owes nothing. Only the difference is written (`charge` or `refund`,
same `source_ref`), under a lock per bill, so retries never double it.

It runs on pay, on a house withdraw, on every status read from the store, and
when a maker run is cancelled.

- **JYT cancels a maker's run** (`subscribers/estimate-run-cancelled-credit.ts`):
  the job leaves `sent` once (conditional update). The unmade share comes off
  the bill as a `run_cancelled` credit: pieces produced or arrived stay paid.
  The admin is told if money is now owed back. The house ledger is
  reconciled. A maker *declining* is still handled by
  `releaseDeclinedEstimateRun`.
- **A house store withdraws after paying** (`POST /link/production/estimate-requests/:id/withdraw`):
  allowed until the maker starts. JYT cancels the run, credits the job,
  cancels the bill, reopens the request, and writes the ledger refund. Once the
  maker has started, it is refused: ask JYT to cancel, and what was made stays
  paid.
## Store sync rules

`syncProductionJobs` (store side) follows these rules:

- **One sync at a time.** A lock covers the whole sync. Each state change is also a conditional update ("only if the state is still what I read"), so a second writer changes nothing and fires nothing.
- **Steps never go backwards once the maker has the job.** A read that says shipped → with_maker is kept in `metadata.ignored_regression` and not applied, and no events fire. Rework may go back to a check. A move back to before payment is a new round (the store withdrew), and it is applied.
- **Cancelled on JYT is mirrored as `cancelled`.**
- **Gone on JYT becomes `gone_on_jyt`.** That covers a request deleted there, and a job JYT no longer returns at all. Missing jobs are judged only when JYT's list came back complete, so an old job past the end of a full page is never marked gone.
