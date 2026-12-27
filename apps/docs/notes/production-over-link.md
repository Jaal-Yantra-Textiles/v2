# Production over the link (#3062 slice 4)

A dedicated store does the producer flow on JYT, acting as itself: find
makers, design, ask makers for estimates, accept, pay, then quality check,
choose where the pieces go, and receive them. The making and the maker's pay
stay on JYT. This note covers the JYT side, `/link/production/*`. The
instance side (forwarding routes, sync job, events, buyer emails) is a
separate PR.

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

## Verify

```bash
pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/production-over-link-scenario.spec.ts
```
