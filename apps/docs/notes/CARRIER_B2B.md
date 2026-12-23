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
- DTDC B2B: one row per service, only for a service whose B2B rate card is loaded (DTDC has no rate API). Each such row also has `is_estimate: true` and `service_type`. The row ids are stable:
  - `dtdc_b2b_ground_express` (Ground Express, the default),
  - `dtdc_b2b_priority` (Priority),
  - `dtdc_b2b_premium` (Premium).
- A DTDC service with no rate card gets **no row in `rates`** (every row there keeps a numeric `amount`, which shipped apps decode). It is still listed, with `amount: null` and a note saying no price is loaded, under `b2b_options[].services`. It can still be booked by its id. No price is ever made up.
- No B2B account can quote → `rates: []` and `rates_error` says why for each account. Retail rows are not listed instead.

Booking (`POST .../inventory-orders/:id/shipment`), with routing on:

- `preferred_courier_id: "delhivery_b2b"` or a DTDC B2B id books on that carrier, whatever `carrier` says. So a screen that lists the rows and books the chosen `courier_id` ends up on the right carrier with no change.
- A DTDC service id (`dtdc_b2b_ground_express`, `dtdc_b2b_priority`, `dtdc_b2b_premium`) books that service. Plain `dtdc_b2b` books the default service.
- `carrier: "delhivery"` or `"dtdc"` goes on the B2B account, at any weight.
- `carrier: "shiprocket"` with a Shiprocket courier id still books on Shiprocket. B2B is the default listing, not a block on other carriers.

Optional choices on the booking body (all off by default; our account pays the freight):

| Field | What | Notes |
|---|---|---|
| `cod_amount` | Collect on delivery: the amount to collect | Sends `payment_mode: "cod"` and `cod_amount` |
| `freight_mode` | `"fod"` = the consignee pays the freight on delivery; `"fop"` = freight paid at pickup | Needs `billing_address` |
| `billing_address` | `{ name, company, consignor, address, city, state, pincode, phone }` | All eight are required with a freight mode |
| `insurance` | `true` = insure the shipment | Sends `rov_insurance: true` |

- They are checked before any call to the carrier, with a message that names what is missing.
- The rate routes take `cod_amount`, `insurance` and `declared_value` as query parameters and pass them to the Delhivery B2B estimate.
- The admin MCP tools `create_inventory_order_shipment` and `list_inventory_order_shipping_rates` take the same fields.
- `freight_mode` and `insurance` exist on the B2B account only. A parcel that ends up on a retail account with one of them is refused; it is not booked without it.
- **These three request shapes were confirmed by Delhivery's validator, never booked.** No COD, to-pay or insured booking has been made on the real account.
- `freight_mode` and `insurance` are Delhivery B2B options. Asked for on DTDC or Shiprocket, the booking is refused, not booked without them. Collect on delivery works on DTDC as it does on retail.

## Rate screens

The four rate routes accept `?include_lane=1`:

- `GET /admin/inventory-orders/:id/shiprocket-rates`
- `GET /partners/inventory-orders/:orderId/shiprocket-rates`
- `GET /admin/orders/:id/shiprocket-rates` (and `/fulfillment-rates`)
- `GET /partners/orders/:id/shiprocket-rates`

For order labels, without the parameter the response is what it has always been (routing on or off). Inventory orders are described above. With it, two keys are added beside `rates`:

- `lane`: `{ lane, decided_by, actual_kg, volumetric_kg, chargeable_kg, threshold_kg, routing_enabled }`
- `b2b_options`: empty on the B2C lane. On the B2B lane, one entry per B2B account: `{ carrier, account: "b2b", label, available, reason, service?, rates[], card_estimates[], services? }`.
  - Delhivery B2B: `rates` holds its live freight estimate.
  - DTDC B2B: DTDC has no rate API. `card_estimates` holds our estimate from the rate cards in the DB (slice 1), when a B2B card is loaded and both addresses have a state.
  - DTDC B2B also has `services`: its three services, default first, each `{ courier_id, service_type, label, is_default, amount, currency_code, is_estimate, note }`. `amount` is null when no rate card names that service.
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
| `DTDC_B2B_CUSTOMER_CODE` | DTDC B2B | **Required (#3027).** The customer code DTDC issued with the B2B key. There is no fallback to the retail `DTDC_CUSTOMER_CODE` any more: without this var DTDC B2B is "not set up" and a B2B parcel is refused with the reason. With a code that is not the B2B key's own, DTDC answers a booking `WRONG_INPUT / UNAUTHORIZED` (HTTP 200) while label, track and cancel still work (seen live 2026-12-23); the app now says the customer code is the likely cause. |
| `DTDC_B2B_SERVICE_TYPE` | no | The default service: `GROUND_EXPRESS` (default, the cheaper surface service, founder's choice), `PRIORITY` or `PREMIUM`. Any other value disables DTDC B2B with a reason that lists the three, because the account does not book anything else. |
| `DTDC_B2B_TRACKING_USERNAME` / `_PASSWORD` / `_ACCESS_TOKEN` | no | Not used for B2B tracking any more (#3027): that tracking login answers "Not Authorized" for B2B waybills. B2B waybills are tracked with `DTDC_B2B_API_KEY` on the booking host. |
| `DTDC_B2B_SANDBOX` | no | `true` for DTDC's sandbox host. |
| `DELHIVERY_B2B_USERNAME` / `DELHIVERY_B2B_PASSWORD` | Delhivery B2B | The B2B login. |
| `DELHIVERY_B2B_FREIGHT_MODE` | no | Default `fod`. Used for the freight ESTIMATE only (the estimate refuses `fop`). A booking sends a freight mode only when the caller asks for one; otherwise the freight is billed to our account. |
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
- **DTDC B2B (#3027)** is tracked through the booking service, not the tracking login: `GET /api/customer/integration/consignment/track?reference_number=<awb>` with the B2B key in the `api-key` header (`dtdc-b2b-tracking.ts`). Seen live 2026-12-23: the reply has a `status` and `events[]` with `type` and `event_time` (ms).
- Only the five event types seen so far have a meaning: `softdata_upload` (booked, no change), `pickup_scheduled`, `pickup_arrival` and `not_picked_up` (all: waiting at the sender, status `pickup_scheduled`), `cancelled`. **Any other type changes nothing**, so a DTDC B2B parcel does not show as in transit or delivered from the poll yet. When a real parcel shows the later types (they are kept in the stored raw reply), add them to `DTDC_B2B_EVENT_STATUS`.

## What is live and what is not

### Delhivery B2B (`https://ltl-clients-api.delhivery.com`)

Its API docs sit behind the Delhivery One login and are not in the Delhivery docs MCP. The client was built from calls on the real account on 2026-12-21: read-only calls first, then a real booking that was cancelled at once.

| Call | Endpoint | Status |
|---|---|---|
| Login (24 h JWT, `Authorization: Bearer`) | `POST /ums/login` | Confirmed live |
| Pincode | `GET /pincode-service/{pin}` | Confirmed live |
| Freight estimate | `POST /freight/estimate` | Confirmed live. Accepts `fod` only. It matched the cost of the real booking |
| Transit days | `GET /tat/estimate` | Confirmed live |
| Register warehouse | `POST /client-warehouse/create/` (JSON) | **Confirmed live**. The "already exists" reply has not been seen (assumed, read tolerantly) |
| Booking | `POST /manifest` (multipart) | **Confirmed live**: booked from a registered warehouse, by name |
| Booking status | `GET /manifest?job_id=` | **Confirmed live**, both a failed job and a finished one |
| Label links | `GET /label/get_urls/{size}/{lr}` | **Confirmed live**: `data` is a list of URL strings |
| Tracking | `GET /lrn/track?lrnum=` | **Confirmed live** |
| Cancel | `DELETE /lrn/cancel/{lr}` | **Confirmed live** |
| Pickup request | `POST /pickup_requests` | Called live 2026-12-23. Delhivery picks its own slot (asked 16:00, got 14:00). **Every call files a new request**, and there is no call to read requests back |
| Collect on delivery, to-pay freight, insurance | fields on `POST /manifest` | Request shape confirmed by the validator. Never booked |

**The ship-from must be a warehouse registered on the B2B account.** The booking names it (`pickup_location_name`).

**Found on the real bookings of 2026-12-23 (#3027), now handled in the adapter:**

- **To-pay (`fod`) needs the payer's tax id.** Without it: "Either PAN or GSTIN must be provided in the billing address". The key is `gst_number` (the key `gstin` is refused). `billing_address` takes `gst_number` or `pan`; a `fod` booking with neither is refused before anything is sent. The wire key for a PAN (`pan`) is assumed, never booked.
- **Warehouse registration wants the country as "India".** The ISO code is refused ("We are not operational in IN"). Our addresses carry `IN`; it is mapped.
- **A new warehouse is not bookable for about a minute.** A booking from a ship-from registered in the same call is retried when it fails as an unknown warehouse: 3 more tries over 60 seconds (`DEFAULT_NEW_WAREHOUSE_RETRY_DELAYS_MS`). If it still fails, the message says to book again shortly; nothing was booked. So the FIRST booking from a new place can take over a minute.
- **Pickup requests are not idempotent on Delhivery's side.** The adapter asks once per LR number and day: a repeat in the same process gets the first answer, and the inventory-order pickup action hands back the pickup already recorded on the shipment (`previous_pickup`). A request for another day is still a new request. Not covered: two different server processes asked at the same moment, and the order-fulfilment pickup routes (they pass no recorded pickup).

- An inline ship-from (`pickup_location_detail`) passes the validator, and the job then fails: "ClientWarehouse matching query does not exist". The booking path no longer sends it.
- A name that is not registered is refused at once: "warehouse<name> has not been configured". The app says the ship-from is not on the B2B account and that nothing was booked.
- So a booking registers the ship-from first, then books by name. The B2B account's warehouse list is its own; the retail account's names mean nothing to it.
- Registering needs: `name`, `pin_code`, `address_details { address, contact_person, phone_number }`, `city`, `state`, `country`, and a return address. We send `same_as_fwd_add: true` (a real boolean) with `ret_address { address, pin, city, state, country }`.
- A ship-from with no street, pincode, phone, city or state cannot be registered. The booking is refused before any call, naming what is missing.

**The warehouse name rule.** `<business name> <city>`, for example "Acme Weavers Jaipur".

- The business name is the partner's, when the ship-from location belongs to exactly one partner (read from the partner → stock location link by `shipper-name.ts`). Otherwise it is the ship-from's own name: the address's company, else the location name. So a partner's place is on our B2B account under the partner's own name.
- Only letters, digits, spaces and `& . -` are kept; at most 50 characters; the city is not repeated when the name already ends with it.
- The same inputs always give the same name (`delhiveryB2bWarehouseName` in `delhivery-b2b/adapter.ts`).
- After the first booking, the inventory-order flow writes the name on the stock location, in metadata `delhivery_b2b_warehouse_name`. Later bookings use that recorded name and do not register again. To point a location at a warehouse already on the account, set that key by hand.
- Order labels and transfers do not record the name. They derive it and register on each booking; a repeat registration is tolerated and the booking goes on by name.
- The retail Delhivery warehouse name (`delhivery_warehouse_name`) is not reused. With routing on, an inventory order no longer registers its ship-from on the retail account.

**The booking is a job, and it can take longer than a request.**

- `POST /manifest` returns a job id. The LR number comes from `GET /manifest?job_id=`: status `Complete`, with `lrnum`, `waybills[]`, `master_waybill`, `doc_waybill`.
- On the live account the job took more than 15 seconds. The app now waits about 45 seconds, with growing gaps. Not longer: prod cuts a silent request at 60 seconds.
- If the LR number has still not come, the booking is neither failed nor repeated. For an inventory order the job id is saved on the order (metadata `pending_carrier_booking`). Booking again on Delhivery picks that job up and makes no second booking. Booking on another courier is refused while the job is pending.
- If the picked-up job turns out to have failed, the saved job is cleared and the next attempt books afresh.
- Order labels and transfers have nowhere to save the job. There the error carries the job id and says the booking may still go through: check Delhivery One before booking again.

What the booking proved about `POST /manifest`:

- It is a multipart form. A JSON body is ignored ("field required").
- Its structured fields are read as **Python literals, not JSON**. A JSON `false` makes the whole field "not a valid list"; `False` is accepted. `pyLiteral()` in `delhivery-b2b/client.ts` writes them (`True` / `False` / `None`, strings double-quoted). It is used for `dropoff_location`, `shipment_details`, `dimensions`, `invoices` and `billing_address`.
- Required, from the validator's own messages:
  - `weight`;
  - `payment_mode`, only `prepaid` or `cod`;
  - `shipment_details[]` with `order_id`, `box_count`, `description`;
  - `invoices[]` with `inv_num` and `inv_amt` (or `inv_qr_code`);
  - `dimensions[]` with `length`, `width`, `height`, `box_count`;
  - a ship-from (we send `pickup_location_name`);
  - one of `dropoff_location`, `dropoff_store_code`. The location needs `consignee_name`, `address`, `city`, `state`, `zip`, `phone`.
- **Freight mode.** With no `freight_mode` the booking needs no billing address: the freight is billed to our account. With `fod` or `fop` Delhivery answers "Billing address is mandatory when freight mode is FoD or FoP", and the billing address needs `name`, `company`, `consignor`, `address`, `city`, `state`, `pin`, `phone`.
- **The wallet.** The account is a prepaid wallet. A booking whose freight is above the balance is accepted, and its job then fails with "Wallet not activated or insufficient balance". No LR number exists, so nothing was booked and nothing is owed. The app reports this as: the Delhivery B2B wallet is not activated or has no balance, add money in Delhivery One and book again.

After the booking:

- Tracking reply: `{ lrnum, status, mcount, wbns[] }`, one `wbns` entry per box with `status`, `location`, `wbn`, `scan_remark`, `scan_timestamp`. Right after booking the status is `MANIFESTED`.
- Cancel reply: `{ success: true, request_id, data: "For LR ..., Shipment has been cancelled. ..." }`.
- **Tracking still says `MANIFESTED` seconds after a cancel.** The cancel reply is the proof of a cancel; tracking is not.
- A pickup request names the B2B warehouse the booking used (`provider_refs.b2b_warehouse_name`), not the retail name.

### DTDC B2B

Same API and client as B2C, with the B2B key and the B2B customer code (both required; the retail code is never borrowed, #3027). Tracking is the exception: it goes through the booking host, see Tracking above.

When a partner ships from their own place, the DTDC B2B booking carries the partner's name as the origin (sender) name instead of the location's company or handle (#3027). Not yet checked on a printed label.

**Which services each DTDC account books.** Tested live on 2026-12-21, one lane, each booking cancelled at once.

| Service (as sent) | B2B account (12 kg) | Retail account (2 kg) |
|---|---|---|
| `GROUND EXPRESS` | **Booked** | not tested |
| `PRIORITY` | **Booked** | not tested |
| `PREMIUM` | **Booked** | not tested |
| `EXPRESS` | Refused: `NO_SERIES_AVAILABLE` | not tested |
| `STD EXP-A` | Refused: `NO_SERIES_AVAILABLE` | not tested |
| `GROUND ECONOMY` | Refused: not applicable for this pincode pair | not tested |
| `SMART EXPRESS` | Refused: not applicable for this pincode pair | not tested |
| `B2C SMART EXPRESS` | Refused: "TAT data not found ..." | **Booked** |
| `B2C GROUND ECONOMY` | Refused: "TAT data not found ..." | **Booked** |
| `B2C PRIORITY` | Refused: "TAT data not found ..." | Refused for money only (wallet short) |
| `B2C PREMIUM` | Refused: "TAT data not found ..." | Refused for money only (wallet short) |

- So the B2B account offers three services: **Ground Express (default), Priority, Premium**. They are listed in `dtdc-b2b-services.ts`, with their row ids and wire names.
- A booking on the B2B account that asks for any other service (a retail name, `EXPRESS`, a typo) goes on the default service. It is never sent to DTDC as asked.
- All four `B2C ...` wire names are confirmed on the retail account: two by a booking, two by a refusal that was only about money.
- **The retail DTDC account is a prepaid wallet.** A booking above the balance is refused: "Insufficient Amount!, Available Balance: ..., Amount to be added for this booking ...".
- The two pincode-pair refusals were seen on one lane only. They may book on another lane; they are not offered.

What the app says when DTDC refuses (both accounts; DTDC's own words are kept beside ours, and the parcel is never moved to another service):

| DTDC says | The app says |
|---|---|
| `Insufficient Amount! ... Amount to be added for this booking X` | The DTDC wallet is short by ₹X for this booking, so nothing was booked. Add money to the DTDC wallet, then book again. |
| `NO_SERIES_AVAILABLE` | This DTDC account has no AWB numbers for its <service> service, so nothing was booked. |
| `SERVICE TYPE ... NOT APPLICABLE FOR THIS PINCODE PAIR` | DTDC refused its <service> service between <from> and <to>, so nothing was booked. |
| `TAT data not found ...` | This DTDC account has no <service> service between <from> and <to>, so nothing was booked. |

| Call | Status |
|---|---|
| Book, the three services | **Confirmed live** 2026-12-21 (12 kg, non-document, cancelled at once) |
| Cancel | **Confirmed live**: success, with `successConsignments[{ success, reference_number }]` |
| Label | **Confirmed live**: comes back as bytes |
| Tracking on the B2B account | Still unconfirmed. The read-back returned nothing because the local tracking login is the sandbox one |

- Booking reply, `data[0]` keys: `success`, `reference_number`, `courier_partner`, `courier_account`, `courier_partner_reference_number`, `chargeable_weight`, `self_pickup_enabled`, `customer_reference_number`, `pieces[{ reference_number, product_code }]`, `barCodeData`.
- A refused booking, `data[0]` keys: `reason`, `success`, `message`, `reference_number`, `customer_reference_number`, `event_description`.
- The booked service is kept on the shipment: `provider_refs.service_type`.
- **The wire names, and the published plugin.** The live host takes `GROUND EXPRESS` (with a space), `PRIORITY` and `PREMIUM`.
  - `GROUND_EXPRESS` (underscore), which is what the published DTDC plugin sends, is refused with "SERVICE TYPE 'GROUND_EXPRESS' NOT APPLICABLE FOR THIS PINCODE PAIR". The message blames the route; the cause was the spelling.
  - The published plugin has no `PREMIUM` at all.
  - The backend fixes both for the B2B account in `dtdc-b2b-services.ts`: the service on the booking call is set on the way out, per booking. So Premium books today, with the published plugin.
  - The plugin source (`packages/medusa-plugin-dtdc-shipping`) has `PREMIUM` and the space spelling (`dtdcServiceWireValue`) for its next release. Not published yet.
  - The sandbox keeps the underscore: it is the only spelling ever confirmed there.
  - The retail DTDC account is NOT changed. If prod's `DTDC_DEFAULT_SERVICE_TYPE` is Ground Express, or it is unset (the plugin then picks Ground Express for a parcel of 10 kg or more), retail order labels send the underscore and would hit the same refusal. Inventory orders are not affected: they default to `B2C SMART EXPRESS`. Check the prod value.

Not covered by this change:

- A fulfilment created on a Delhivery or DTDC **carrier shipping option** books through the fulfilment provider service, not the resolver. It does not look at the lane.
- Checkout and quote estimates call `getRates` on Delhivery; with routing on, a parcel above 10 kg is priced from the B2B estimate there too.
- Admin and partner screens do not send `include_lane` yet.
- Multi-box bookings: one booking is still one box.
- GSTIN of both sides on the booking, and the partner ledger / fee for B2B labels.
- A Delhivery B2B tracking push (webhook).

## Go-live checklist

1. **Keep money in both prepaid wallets**: the Delhivery B2B wallet (Delhivery One) and the DTDC wallet. A booking above the balance is refused; the app says by how much (DTDC) or that the wallet is short (Delhivery).
2. Get the Delhivery B2B API document (Delhivery One → developer portal → B2B, or the account manager) and check what is still unconfirmed against it: the pickup request, the "warehouse already exists" reply, and a COD / to-pay / insured booking. Fix `delhivery-b2b/client.ts` where they differ.
3. Put the vars in SSM under `/jyt/prod/` **with copilot's tags** (an untagged parameter breaks every deploy): `DTDC_B2B_API_KEY`, **`DTDC_B2B_CUSTOMER_CODE`** (required since #3027: without it there is no DTDC B2B account), `DELHIVERY_B2B_USERNAME`, `DELHIVERY_B2B_PASSWORD`. Leave `CARRIER_B2B_ROUTING` unset for now.
4. Check the prod value of `DTDC_DEFAULT_SERVICE_TYPE` (retail account). If it is Ground Express or unset, see the spelling note above.
5. No new module was added, so `medusa-config.prod.ts` needs no change. (A new module would need a line there.)
6. Our own warehouse is already registered on the Delhivery B2B account. Set its exact name on our stock location, in metadata `delhivery_b2b_warehouse_name`, so bookings from it use that warehouse instead of registering a second one under the derived name.
7. Deploy. Check the server AND the worker picked up the vars (the polls run on the worker).
8. Call a rate route with `include_lane=1` on a real order above 10 kg. Delhivery B2B should show a quote; DTDC B2B should show `available: true` and its three services.
9. Set `CARRIER_B2B_ROUTING=1`, restart, and book ONE real inventory order on each carrier (any weight: inventory orders are always B2B). Read the shipment row back: `provider_refs.carrier_lane` is `b2b`, the AWB / LR number is real, the label opens.
   - Every live booking so far was made by hand against the carrier. This is the first one through the app.
   - DTDC: check `provider_refs.service_type` is the service that was chosen.
   - Delhivery: check the LR number came within the wait. If it did not, book again on Delhivery and check it picks the saved job up (one LR, not two).
   - When a partner ships: check the warehouse registered on the B2B account carries the partner's name, and that `delhivery_b2b_warehouse_name` was written on their location.
10. Wait for the next hourly poll and check the shipment status moves. DTDC B2B is read with the B2B key on the booking host (#3027); only pre-pickup events are understood so far, so read the stored raw reply of the first parcel that moves and add its event types to the mapping.
11. Cancel one test booking through the app and confirm it from the cancel reply (Delhivery tracking lags behind a cancel).
12. Before the first COD, to-pay or insured booking: these were never booked. Make one small real one and read the LR back in Delhivery One.
13. Roll back at any point11. Roll back at any point by removing `CARRIER_B2B_ROUTING`. Existing B2B bookings keep tracking and cancelling on the B2B account.

## Watch-outs

- The Delhivery B2B booking is a job. If the LR number has not come after about 45 seconds, an inventory order keeps the job and the next attempt on Delhivery picks it up. An order label or a transfer does not: check Delhivery One before booking again.
- A Delhivery B2B booking only works from a warehouse registered on the B2B account. The first booking from a new place registers it (`<business name> <city>`). If the place's name or city is edited later, a recorded name keeps being used; an unrecorded one is derived again and may register a second warehouse.
- The "warehouse already exists" reply was never seen. A refused registration does not stop the booking: it is tried by name, and fails readably if the name is not on the account.
- A pickup asked for with the booking can fail while the booking itself stands. Asking again for the same LR and day does not file a second request (#3027); to move a pickup, ask for another day.
- Collect on delivery and insurance on Delhivery B2B were never booked for real. To-pay freight was booked once by hand (2026-12-23), not yet through the app.
- Both DTDC accounts and the Delhivery B2B account are prepaid wallets. A short wallet refuses the booking (Delhivery: after it is accepted). The app says so; nothing is booked.
- Delhivery B2B tracking says `MANIFESTED` for a while after a cancel.
- A DTDC B2B service with no rate card has no row in `rates`. A screen that only reads `rates` will not show it; it is under `b2b_options[].services`.
- A Delhivery B2B booking needs an invoice value above zero, and an e-way bill above ₹50,000 (already enforced for inventory orders).
- The B2B estimate has a minimum chargeable weight; a 12 kg parcel can be billed well above 12 kg.
