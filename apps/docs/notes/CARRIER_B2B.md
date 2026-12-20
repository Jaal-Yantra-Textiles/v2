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
| `DTDC_B2B_CUSTOMER_CODE` | DTDC B2B | **Set it on prod.** The customer code the B2B key books under. When it is missing the code falls back to `DTDC_CUSTOMER_CODE`, and that is only right if DTDC really uses one code for both accounts. On the test of 2026-12-21 the code that worked with the B2B key was not the retail production code. |
| `DTDC_B2B_SERVICE_TYPE` | no | Default `GROUND_EXPRESS`, the cheaper surface service (founder's choice). On the live host it goes out as `GROUND EXPRESS`, with a space (see below). An unknown value disables DTDC B2B with a reason, because the DTDC client would otherwise fall back to an air service. |
| `DTDC_B2B_TRACKING_USERNAME` / `_PASSWORD` / `_ACCESS_TOKEN` | no | Tracking login for the B2B account. Without them the existing DTDC tracking login is used (read-only). |
| `DTDC_B2B_SANDBOX` | no | `true` for DTDC's sandbox host. |
| `DELHIVERY_B2B_USERNAME` / `DELHIVERY_B2B_PASSWORD` | Delhivery B2B | The B2B login. |
| `DELHIVERY_B2B_FREIGHT_MODE` | no | Default `fod`. Used for the freight ESTIMATE only (the estimate refuses `fop`). A booking sends no freight mode: the freight is billed to our account. |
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

### Delhivery B2B (`https://ltl-clients-api.delhivery.com`)

Its API docs sit behind the Delhivery One login and are not in the Delhivery docs MCP. The client was built from calls on the real account on 2026-12-21: read-only calls first, then one sample booking.

| Call | Endpoint | Status |
|---|---|---|
| Login (24 h JWT, `Authorization: Bearer`) | `POST /ums/login` | Confirmed live |
| Pincode | `GET /pincode-service/{pin}` | Confirmed live |
| Freight estimate | `POST /freight/estimate` | Confirmed live (request and response). Accepts `fod` only |
| Transit days | `GET /tat/estimate` | Confirmed live |
| Booking, the request | `POST /manifest` (multipart) | **Confirmed live**: a fully valid request was accepted and returned a job |
| Booking status, a failed job | `GET /manifest?job_id=` | **Confirmed live**: `{ reason, status, job_id }` |
| Booking status, a successful job (LR number, waybills) | `GET /manifest?job_id=` | Still assumed. No LR number has been issued yet |
| Tracking | `GET /lrn/track?lrnum=` | Path and the 9-digit rule confirmed; success shape assumed |
| Label links | `GET /label/get_urls/{size}/{lr}` | Path confirmed; success shape assumed |
| Cancel | `DELETE /lrn/cancel/{lr}` | Assumed. Never called live |
| Pickup request | `POST /pickup_requests` | Assumed. Never called live |
| Register warehouse | `POST /client-warehouse/create/` | Assumed. Never called live. A booking no longer uses it |

What the sample booking proved about `POST /manifest`:

- It is a multipart form. A JSON body is ignored ("field required").
- Its structured fields are read as **Python literals, not JSON**. A JSON `false` makes the whole field "not a valid list"; `False` is accepted. `pyLiteral()` in `delhivery-b2b/client.ts` writes them (`True` / `False` / `None`, strings double-quoted). It is used for `dropoff_location`, `shipment_details`, `dimensions`, `invoices`, `pickup_location_detail` and `billing_address`.
- Required, from the validator's own messages:
  - `weight`;
  - `payment_mode`, only `prepaid` or `cod`;
  - `shipment_details[]` with `order_id`, `box_count`, `description`;
  - `invoices[]` with `inv_num` and `inv_amt` (or `inv_qr_code`);
  - `dimensions[]` with `length`, `width`, `height`, `box_count`;
  - one of `pickup_location_name`, `pickup_location_id`, `pickup_location_detail`. The detail needs `city`, `region`, `shipper`, `pin`, `phone`, `address`;
  - one of `dropoff_location`, `dropoff_store_code`. The location needs `consignee_name`, `address`, `city`, `state`, `zip`, `phone`.
- **Freight mode.** With no `freight_mode` the booking needs no billing address: the freight is billed to our account. With `fod` or `fop` Delhivery answers "Billing address is mandatory when freight mode is FoD or FoP", and the billing address needs `name`, `company`, `consignor`, `address`, `city`, `state`, `pin`, `phone`. So a booking sends no freight mode.
- **The wallet.** The valid request was accepted, and its job then failed with "Wallet not activated or insufficient balance". No LR number exists, so nothing was booked and nothing is owed. The app now reports this as: the Delhivery B2B wallet is not activated or has no balance, add money in Delhivery One and book again.

**Who the shipper is.** The ship-from goes inline on the booking (`pickup_location_detail`), so no warehouse has to be registered on the B2B account first. Its `shipper` is:

- the partner's business name, when the ship-from location belongs to exactly one partner (read from the partner → stock location link by `shipper-name.ts`);
- otherwise the ship-from's own name: the location address's company, else the location name.

A ship-from with no phone, street or pincode cannot go inline. The booking then names `pickup_location_name`, which Delhivery is expected to refuse unless that name is on the B2B account.

### DTDC B2B

Same API and client as B2C, with the B2B key and the B2B customer code.

| Call | Status |
|---|---|
| Book, service `PRIORITY` | **Confirmed live** 2026-12-21 (12 kg, cancelled at once) |
| Book, service Ground Express | **Confirmed live** 2026-12-21 (12 kg, non-document, cancelled at once), spelled `GROUND EXPRESS` |
| Cancel | **Confirmed live**: success, with `successConsignments[{ success, reference_number }]` |
| Label | **Confirmed live**: comes back as bytes |
| Tracking on the B2B account | Still unconfirmed. The read-back returned nothing because the local tracking login is the sandbox one |

- Booking reply, `data[0]` keys: `success`, `reference_number`, `courier_partner`, `courier_account`, `courier_partner_reference_number`, `chargeable_weight`, `self_pickup_enabled`, `customer_reference_number`, `pieces[{ reference_number, product_code }]`, `barCodeData`.
- A refused booking, `data[0]` keys: `reason`, `success`, `message`, `reference_number`, `customer_reference_number`, `event_description`.
- **Ground Express is spelled with a space on the live host.** `GROUND EXPRESS` books. `GROUND_EXPRESS` (underscore), which is what the published DTDC plugin sends, is refused with "SERVICE TYPE 'GROUND_EXPRESS' NOT APPLICABLE FOR THIS PINCODE PAIR". The message blames the route; the cause was the spelling.
  - The backend fixes this for the B2B account in `dtdc-live-service-wire.ts`: the booking call is rewritten on the way out, on the live host only.
  - The plugin source (`packages/medusa-plugin-dtdc-shipping`, `dtdcServiceWireValue`) has the same fix for its next release. Not published yet.
  - The sandbox keeps the underscore: it is the only spelling ever confirmed there.
  - The retail DTDC account is NOT changed. If prod's `DTDC_DEFAULT_SERVICE_TYPE` is Ground Express, or it is unset (the plugin then picks Ground Express for a parcel of 10 kg or more), retail order labels send the underscore and would hit the same refusal. Inventory orders are not affected: they default to `B2C SMART EXPRESS`. Check the prod value.
- When DTDC refuses a service, the app says so in plain words and stops. It does not move the parcel to an air service.

Not covered by this change:

- A fulfilment created on a Delhivery or DTDC **carrier shipping option** books through the fulfilment provider service, not the resolver. It does not look at the lane.
- Checkout and quote estimates call `getRates` on Delhivery; with routing on, a parcel above 10 kg is priced from the B2B estimate there too.
- Admin and partner screens do not send `include_lane` yet.
- Multi-box bookings: one booking is still one box.
- GSTIN of both sides on the booking, and the partner ledger / fee for B2B labels.
- A Delhivery B2B tracking push (webhook).

## Go-live checklist

1. **Fund and activate the Delhivery B2B wallet** (Delhivery One). Until then every Delhivery B2B booking fails after it is accepted.
2. Get the Delhivery B2B API document (Delhivery One → developer portal → B2B, or the account manager) and check the calls still marked "assumed" against it: the successful job's shape, cancel, label, tracking, pickup request. Fix `delhivery-b2b/client.ts` where they differ.
3. Put the vars in SSM under `/jyt/prod/` **with copilot's tags** (an untagged parameter breaks every deploy): `DTDC_B2B_API_KEY`, **`DTDC_B2B_CUSTOMER_CODE`** (set it explicitly; do not rely on the fallback to `DTDC_CUSTOMER_CODE`), `DELHIVERY_B2B_USERNAME`, `DELHIVERY_B2B_PASSWORD`. Leave `CARRIER_B2B_ROUTING` unset for now.
4. Check the prod value of `DTDC_DEFAULT_SERVICE_TYPE` (retail account). If it is Ground Express or unset, see the spelling note above.
5. No new module was added, so `medusa-config.prod.ts` needs no change. (A new module would need a line there.)
6. Deploy. Check the server AND the worker picked up the vars (the polls run on the worker).
7. Call a rate route with `include_lane=1` on a real order above 10 kg. Delhivery B2B should show a quote; DTDC B2B should show `available: true`.
8. Set `CARRIER_B2B_ROUTING=1`, restart, and book ONE real inventory order on each carrier (any weight: inventory orders are always B2B). Read the shipment row back: `provider_refs.carrier_lane` is `b2b`, the AWB / LR number is real, the label opens.
   - DTDC: this is also the check that **Ground Express books on a real lane between two different pincodes** through the app.
   - Delhivery: this is the first real LR number. Tighten the job, label and cancel readers against what comes back.
   - When a partner ships: check the booking names the partner as the shipper.
9. Wait for the next hourly poll and check the shipment status moves. This is the first tracking read on either B2B account. Tighten `normalizeDelhiveryB2bTracking` against the real tracking body, and set the DTDC B2B tracking login if the retail one does not see B2B consignments.
10. Cancel one test booking through the app and confirm it is cancelled on the carrier's side.
11. Roll back at any point by removing `CARRIER_B2B_ROUTING`. Existing B2B bookings keep tracking and cancelling on the B2B account.

## Watch-outs

- The Delhivery B2B booking is asynchronous. If the LR number has not arrived after about 15 seconds, the booking fails with the job id and a warning that it may still go through. Check Delhivery One before booking again.
- The Delhivery B2B account keeps its own warehouse list, but a booking does not use it: the ship-from goes inline. A pickup REQUEST still names a warehouse on that account (assumed call), so a pickup asked for with the booking can fail while the booking itself stands.
- The inventory-order flow still registers the ship-from on Delhivery's RETAIL account before it books (as it always has for Delhivery), even when the booking then goes B2B.
- An empty Delhivery B2B wallet fails the booking AFTER it is accepted. The app says so; nothing is booked.
- A Delhivery B2B booking needs an invoice value above zero, and an e-way bill above ₹50,000 (already enforced for inventory orders).
- The B2B estimate has a minimum chargeable weight; a 12 kg parcel can be billed well above 12 kg.
