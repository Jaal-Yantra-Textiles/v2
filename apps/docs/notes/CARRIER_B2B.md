# B2B couriers: above 10 kg, and every inventory order (#2949)

DTDC B2B account and Delhivery B2B (LTL). Chosen by parcel weight, except inventory orders, which are always B2B.

## The rule

- Chargeable weight = the higher of actual weight and volumetric weight (L x B x H in cm / 5000).
- Above 10 kg chargeable: the parcel is B2B, whatever the order kind.
- **An inventory order is B2B whatever it weighs** (founder, 2026-12-21). A 2 kg inventory-order parcel is B2B; a 2 kg order label is B2C.
- At or below 10 kg: today's retail (B2C) rails, unchanged. Exactly 10.00 kg is B2C; 10.01 kg is B2B.
- Weight is rounded to 10 g before the comparison.
- One helper decides it for both the quote and the booking: `laneForShipment` in `apps/backend/src/modules/shipping-providers/shipment-lane.ts`. It takes the weight, the box and `shipment_kind`. The inventory-order booking and rate flows pass `shipment_kind: "inventory_order"`; nothing else does. Its answer says what decided it (`decided_by: "weight" | "inventory_order"`).
- Material transfers and production-run transfers are not inventory orders in the code (they have their own booking flows), so they stay on the weight rule.

## How it is wired

- `resolveShippingProvider(container, "dtdc" | "delhivery")` returns the B2C client wrapped by `lane-router.ts`.
- `getRates` and `createShipment` pick the account from the parcel's weight, box and kind.
- A B2B booking is stamped `provider_refs.carrier_lane = "b2b"`. Label, tracking, cancel and pickup follow that stamp.
- The carrier id stays `dtdc` / `delhivery` on every row. No list row changes shape, so shipped apps keep decoding them.
- No B2B account set up → a parcel on the B2B lane (above 10 kg, or any inventory order) is refused with the reason. It is never sent on the B2C account.
- For Delhivery B2B the "AWB" is the LR number (9 digits).

Every flow that books through the resolver gets this: inventory-order shipments, order labels (including scheduled label bookings), material transfers, production-run transfers.

## Routing is OFF until switched on

`CARRIER_B2B_ROUTING=1` turns routing on (the weight rule and the inventory-order rule together). Without it, DTDC and Delhivery book exactly as they do today, at any weight, for any order kind. This is so the merge changes nothing in prod, and the first real B2B booking is a deliberate step.

## Inventory orders: what a caller sees

Routes: `GET /admin/inventory-orders/:id/shiprocket-rates` and `GET /partners/inventory-orders/:orderId/shiprocket-rates`.

| | Routing OFF | Routing ON |
|---|---|---|
| No `carrier`, no `include_lane` (what the screens and apps send today) | Exactly today's response: `origin_pincode`, `destination_pincode`, `weight_grams`, `cod`, `rates` (Shiprocket's rows). No new keys. | `rates` lists the **B2B options only**, in the same row shape. Shiprocket is not asked. `lane` and `b2b_options` are added beside it. |
| `carrier=shiprocket` (asked for by name) | Shiprocket's rows. | Shiprocket's rows, plus `lane` and `b2b_options`. Shiprocket can still be booked on purpose. |
| `carrier=delhivery` or `dtdc` | As today (these do not quote on this route). | That carrier is asked on its B2B account. |
| `include_lane=1` | Today's rows plus `lane` and `b2b_options`. | Same as the first row. |

The B2B rows, with routing on:

- Same fields as every rate row (`courier_id`, `courier_name`, `amount`, `currency_code`, `estimated_days`, `is_recommended`), plus two added fields: `carrier` and `account: "b2b"`. No existing field changes type or meaning.
- Delhivery B2B: `courier_id: "delhivery_b2b"`, the live freight estimate.
- DTDC B2B: `courier_id: "dtdc_b2b"`, only when a B2B rate card is loaded (DTDC has no rate API); the row then also has `is_estimate: true`.
- No B2B account can quote → `rates: []` and `rates_error` says why for each account. Retail rows are not listed instead.

Booking (`POST .../inventory-orders/:id/shipment`), with routing on:

- `preferred_courier_id: "delhivery_b2b"` or `"dtdc_b2b"` books on that carrier, whatever `carrier` says. So a screen that lists the rows and books the chosen `courier_id` ends up on the right carrier with no change.
- `carrier: "delhivery"` or `"dtdc"` goes on the B2B account, at any weight.
- `carrier: "shiprocket"` with a Shiprocket courier id still books on Shiprocket. B2B is the default listing, not a block on other carriers.

## Rate screens

The four rate routes accept `?include_lane=1`:

- `GET /admin/inventory-orders/:id/shiprocket-rates`
- `GET /partners/inventory-orders/:orderId/shiprocket-rates`
- `GET /admin/orders/:id/shiprocket-rates` (and `/fulfillment-rates`)
- `GET /partners/orders/:id/shiprocket-rates`

For order labels, without the parameter the response is what it has always been (routing on or off). Inventory orders are described above. With it, two keys are added beside `rates`:

- `lane`: `{ lane, decided_by, actual_kg, volumetric_kg, chargeable_kg, threshold_kg, routing_enabled }`
- `b2b_options`: empty on the B2C lane. On the B2B lane, one entry per B2B account: `{ carrier, account: "b2b", label, available, reason, service?, rates[], card_estimates[] }`.
  - Delhivery B2B: `rates` holds its live freight estimate.
  - DTDC B2B: DTDC has no rate API. `card_estimates` holds our estimate from the rate cards in the DB (slice 1), when a B2B card is loaded and both addresses have a state.
  - An account that is not set up is still listed, with `available: false` and the reason.

On inventory orders, when the parcel is B2B and the chosen carrier (default Shiprocket) cannot quote it, the response still comes back with `rates: []` and `rates_error`, so the B2B options are not lost.

The admin MCP tools `list_inventory_order_shipping_rates` and `list_order_shipping_rates` take `include_lane`.

## Env vars

| Var | Needed | What |
|---|---|---|
| `CARRIER_B2B_ROUTING` | to go live | `1` turns weight-based routing on. Default off. |
| `CARRIER_B2B_THRESHOLD_KG` | no | Default 10. |
| `CARRIER_VOLUMETRIC_DIVISOR` | no | Default 5000 (cm³ per kg). Used for the lane decision only. |
| `DTDC_B2B_API_KEY` | DTDC B2B | Key of the B2B account. |
| `DTDC_B2B_CUSTOMER_CODE` | DTDC B2B | Optional. DTDC uses ONE customer code for both accounts, read from `DTDC_CUSTOMER_CODE` (founder, 2026-12-21). Set this only if DTDC ever issues a separate B2B code. |
| `DTDC_B2B_SERVICE_TYPE` | no | Default `GROUND_EXPRESS` (the contract's surface product). An unknown value disables DTDC B2B with a reason, because the DTDC client would otherwise fall back to an air service. |
| `DTDC_B2B_TRACKING_USERNAME` / `_PASSWORD` / `_ACCESS_TOKEN` | no | Tracking login for the B2B account. Without them the existing DTDC tracking login is used (read-only). |
| `DTDC_B2B_SANDBOX` | no | `true` for DTDC's sandbox host. |
| `DELHIVERY_B2B_USERNAME` / `DELHIVERY_B2B_PASSWORD` | Delhivery B2B | The B2B login. |
| `DELHIVERY_B2B_FREIGHT_MODE` | no | Default `fod`. The live account refuses `fop`. |
| `DELHIVERY_B2B_LABEL_SIZE` | no | Default `a4`. |
| `DELHIVERY_B2B_SANDBOX` | no | `true` for Delhivery's dev host. |
| `DTDC_B2B_STUB`, `DELHIVERY_B2B_STUB` | tests / local | `1` swaps in a fake transport. Nothing is booked. Never set in prod. |

B2B accounts are read from env only. They are not read from the shipping platform records.

## Local runs

Set `DTDC_B2B_STUB=1` and `DELHIVERY_B2B_STUB=1` (inline on the command) before booking anything locally. With the stubs on, bookings return made-up numbers (`B2BSTUB000001`, LR `900000001`).

## Tracking

No new job. The existing hourly polls cover B2B bookings:

- `poll-dtdc-tracking` and `poll-delhivery-tracking` list open shipments by carrier id (unchanged), and now hand the booking's `provider_refs` to the provider, which sends a B2B booking to the B2B account.
- A lookup with only an AWB (the public tracking page) asks the B2C account first, then the B2B one. Reads only.

## What is live and what is not

Delhivery B2B (`https://ltl-clients-api.delhivery.com`). Its API docs sit behind the Delhivery One login and are not in the Delhivery docs MCP, so the client was built from read-only calls on the real account (2026-12-21) plus memory of the docs:

| Call | Endpoint | Status |
|---|---|---|
| Login (24 h JWT, `Authorization: Bearer`) | `POST /ums/login` | Confirmed live |
| Pincode | `GET /pincode-service/{pin}` | Confirmed live |
| Freight estimate | `POST /freight/estimate` | Confirmed live (request and response) |
| Transit days | `GET /tat/estimate` | Confirmed live |
| Booking status | `GET /manifest?job_id=` | Path confirmed; success shape assumed |
| Tracking | `GET /lrn/track?lrnum=` | Path and the 9-digit rule confirmed; success shape assumed |
| Label links | `GET /label/get_urls/{size}/{lr}` | Path confirmed; success shape assumed |
| Booking | `POST /manifest` (multipart) | Assumed. Never called live |
| Cancel | `DELETE /lrn/cancel/{lr}` | Assumed. Never called live |
| Pickup request | `POST /pickup_requests` | Assumed. Never called live |
| Register warehouse | `POST /client-warehouse/create/` | Assumed. Never called live |

DTDC B2B: same API and client as B2C, with the B2B customer code and key. Not called live at all: DTDC has no read-only call that takes the booking key. Covered by the stub only.

**Sample booking not run yet.** One real sample booking with an immediate cancel per carrier is the next step for replacing the "assumed" rows above. It was not run from the dev machine: the local database holds only test locations, so there is no real ship-from address and phone of ours to book with, and prod was off limits. It needs our own registered ship-from (name, address, pincode, phone) and one booking each, cancelled straight away and read back.

Not covered by this change:

- A fulfilment created on a Delhivery or DTDC **carrier shipping option** books through the fulfilment provider service, not the resolver. It does not look at the lane.
- Checkout and quote estimates call `getRates` on Delhivery; with routing on, a parcel above 10 kg is priced from the B2B estimate there too.
- Admin and partner screens do not send `include_lane` yet.
- Multi-box bookings: one booking is still one box.
- GSTIN of both sides on the booking, and the partner ledger / fee for B2B labels.
- A Delhivery B2B tracking push (webhook).

## Go-live checklist

1. Get the Delhivery B2B API document (Delhivery One → developer portal → B2B, or the account manager) and check the four "assumed" calls against it. Fix `delhivery-b2b/client.ts` where they differ.
2. Ask Delhivery what `fod` means for billing on our account, and why `fop` is refused.
3. Ask DTDC for the exact service name the B2B account lists for Ground Express. (The customer code is the existing `DTDC_CUSTOMER_CODE`.)
4. Put the vars in SSM under `/jyt/prod/` **with copilot's tags** (an untagged parameter breaks every deploy): `DTDC_B2B_API_KEY`, `DELHIVERY_B2B_USERNAME`, `DELHIVERY_B2B_PASSWORD`. Leave `CARRIER_B2B_ROUTING` unset for now.
5. No new module was added, so `medusa-config.prod.ts` needs no change. (A new module would need a line there.)
6. Deploy. Check the server AND the worker picked up the vars (the polls run on the worker).
7. Call a rate route with `include_lane=1` on a real order above 10 kg. Delhivery B2B should show a quote; DTDC B2B should show `available: true`.
8. Set `CARRIER_B2B_ROUTING=1`, restart, and book ONE real inventory order on each carrier (any weight: inventory orders are always B2B). Read the shipment row back: `provider_refs.carrier_lane` is `b2b`, the AWB / LR number is real, the label opens.
9. Wait for the next hourly poll and check the shipment status moves. Tighten `normalizeDelhiveryB2bTracking` against the real tracking body.
10. Cancel one test booking through the app and confirm it is cancelled on the carrier's side.
11. Roll back at any point by removing `CARRIER_B2B_ROUTING`. Existing B2B bookings keep tracking and cancelling on the B2B account.

## Watch-outs

- The Delhivery B2B booking is asynchronous. If the LR number has not arrived after about 15 seconds, the booking fails with the job id and a warning that it may still go through. Check Delhivery One before booking again.
- The Delhivery B2B account keeps its own warehouse list. The booking registers the ship-from address there under the same name first.
- A Delhivery B2B booking needs an invoice value above zero, and an e-way bill above ₹50,000 (already enforced for inventory orders).
- The B2B estimate has a minimum chargeable weight; a 12 kg parcel can be billed well above 12 kg.
