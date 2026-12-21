# Product customs facts flow

Fills three facts on products, by itself, when it is sure:

- the product-level **HS / HSN code**,
- the **country of origin** ("Made in India" = `in`),
- the **material**.

## Why

India GST is decided per line from the product-level `hs_code`
(`apps/backend/src/modules/in-gst-tax/lib/slab.ts`):

- HS chapters 50–60 (fabric, carpets): 5% at any price.
- Anything else: 5% up to ₹2,500 a piece, 18% above.
- A product with **no code is treated as a garment**.

So a dhurrie or a by-the-metre fabric with no product-level code is over-taxed
above ₹2,500. Shipping labels also need an HSN; they read variant → inventory
item → product.

A wrong code is worse than a missing one: a garment given a fabric code would be
under-taxed. The flow is built around that.

## What it does

One maintenance job, `fill-product-customs-facts`, does the work. Two visual
flows run it:

| Flow | Trigger | What it inspects |
|---|---|---|
| **Product customs facts** | `product.product.created`, `product.product.updated` | the product in the event (new and edited products) |
| **Product customs facts — catalogue backfill** | schedule, minute 15 of every hour | the next 40 existing products not yet checked |

Per product:

1. **Only empty fields.** It looks at a product that misses a product-level
   `hs_code` or `origin_country`. A field that already holds a value is never
   changed. Variants and inventory items that already have a code are left alone.
2. **Rules first** (table below).
3. **AI second**, only for a missing code that no rule covers. The AI picks one
   family from a fixed list; it never types a code. It is shown the title,
   description, material, type, categories, tags, variant names and weights.
   Never an id, a SKU or a price.
4. **Writes only at high confidence.** Everything else becomes a proposal on the
   product: `metadata.customs_proposal` = `{ hs_code, confidence, source, reason,
   candidates }`, and `hs_code` stays empty.
5. **Records why.** Each write is in the flow's execution log (field, before,
   after, reason) and on the product: `metadata.customs_auto.<field>` =
   `{ value, why, at }`.
6. **Stamps the product** `metadata.customs_check = { hash, at }`. A product
   whose facts have not changed is skipped next time. That is what lets the
   backfill move on, stops a second AI call for the same text, and ends the loop
   after the flow's own write fires `product.product.updated` again.

### Rules

| Rule | When | Code | Writes? |
|---|---|---|---|
| Same code on every variant | every variant (or its inventory item) already carries one identical code | that code | yes |
| Handloom cotton dhurrie | "dhurrie / durrie / dari" in the name, cotton the only fibre, and handloom / handwoven / handmade stated | `57050024` | yes |
| Cotton dhurrie, handloom not stated | as above without the handloom word | `57050024` | proposal |
| Shawl, stole, scarf, dupatta, muffler | the name says so, not knitted, no other garment in the name | `6214` | yes |
| Silk fabric by the metre | sold by length, plain woven, silk share stated ≥85% ("100% silk", "pure silk", material = Silk) | `50072090` | yes |
| Silk fabric, share not stated | sold by length, silk the only fibre named | `50072090` | proposal |
| Cotton fabric by the metre | sold by length, plain woven, cotton share stated ≥85% | by weight, see below | see below |

Things that stop a fabric rule and send the product to review: a finished-piece
word in the name (kurta, shirt, saree, quilt, bag …), knitted / embroidered /
lace / velvet / terry / coated cloth, blends, art silk, noil / matka silk.

"Sold by length" is read from variant facts: `metadata.pack_of_metres`,
`metadata.sold_by` / `unit` = metre, a variant called "1 m" / "12 m" / "per
metre", or "by the metre" in the text.

### Cotton fabric and the 200 g/m² line

Cotton fabric is heading 5208 up to 200 g/m² and 5209 above. Weight is read per
variant: `variant.metadata.gsm`, then "180 GSM" in the variant name, then
`product.metadata.gsm`, the product spec's `gsm`, the product text.

| Variants | Product-level code | Per variant |
|---|---|---|
| all weights known, all ≤200 | `5208` | nothing needed |
| all weights known, all >200 | `5209` | nothing needed |
| **weights on both sides** | `52` (chapter only) | `5208` / `5209` on each variant with a known weight |
| a weight missing, no straddle | proposal (`52`, candidates 5208 / 5209) | nothing written |

**The choice for a product on both sides:** one product cannot carry one true
heading, so the product gets the chapter, `52`. That is true for every variant
and is all GST reads (chapter 50–60 → 5%). The exact heading goes on each
variant, or on its inventory item when the variant manages stock, which is what
a shipping label reads first. A variant with no known weight falls back to `52`
on a label; add its GSM to give it a heading. If two variants share one
inventory item but need different headings, the code goes on the variants.

### What the AI may write

Family → code. "Writes" means: at confidence ≥ 0.9 (param `ai_write_threshold`)
and with no conflict with the product's own facts.

| Family | Code | Writes? |
|---|---|---|
| shawl / stole / scarf | 6214 | yes |
| bed, table, kitchen linen | 6302 | yes |
| cushion covers, furnishing | 6304 | yes |
| blankets, throws | 6301 | yes |
| women's dress, skirt, trousers, jacket | 6204 | yes |
| women's blouse, shirt, top | 6206 | yes |
| men's shirt | 6205 | yes |
| men's suit, jacket, trousers | 6203 | yes |
| cotton fabric | by weight | **never** (proposal) |
| silk / linen / wool fabric | 5007 / 5309 / 5111 or 5112 | **never** |
| saree | 50072010 or 52085920 | **never** |
| dhurrie, carpet, rug | 5705 | **never** |
| quilt, filled bedding | 94044010 | **never** |
| kurta and other garments | 6211 (or 6204 / 6206) | **never** |
| knitted garment | chapter 61 | **never** |

**The AI alone never writes a chapter 50–60 code.** Those codes lower GST, so
only a deterministic rule may write one. A unit test enforces it.

### Origin

`origin_country` is set to `in` only when both hold:

- **the seller is established in India.** Every partner behind the product (the
  owner from the partner ↔ product link, and the drop-ship supplier in
  `metadata.supplier_partner_id`) is known to be in India: `partner.country_code`,
  else a GSTIN (`tax_id_type`), else the partner's own warehouses when they all
  sit in one country. For a product with no partner at all, every stock location
  behind its sales channels is in India.
- **nothing in the text points abroad** ("made in Italy", "imported", "Italian" …).

A partner with no country on record blocks it. The flow does not guess; the
reason is in the execution log ("Partner X has no country on record"). Fix: set
the partner's country, then the product is looked at again.

### Material

Filled only when it is empty and the title / description names exactly one fibre
(cotton, silk, wool, pashmina, cashmere, linen, jute, hemp). Blends, two fibres,
synthetics and "art silk" leave it empty.

## Switch it on

Merging installs nothing. Both flows are created **inactive**.

1. Install the flows (once; safe to repeat, it never makes a second copy):
   - Data Plumbing → `install-product-customs-flows` → preview → apply, or
   - `npx medusa exec ./src/scripts/seed-product-customs-flow.ts`.
2. Preview before anything writes (next section).
3. In Visual flows, open **Product customs facts** and set it to **Active**.
   New and edited products are now handled.
4. Optional, for the AI step: add an AI platform row with role
   `ai_classification`, `pre_classification = true`, and scope
   `product_customs_facts` (or `*`). With no such row the flow runs on rules
   only and puts everything else up for review.

Switch off: set the flow to Inactive.

## Backfill the existing catalogue

Preview first. `dry_run` is the default from Data Plumbing and from the admin
MCP tool `run_maintenance_job`:

```
job: fill-product-customs-facts
params: { "limit": 50 }            # dry run: lists every write and proposal with its reason
params: { "limit": 50 }  + apply   # writes
params: { "limit": 50, "cursor": "<next_cursor from the last result>" }   # next page of a preview
```

Other params: `product_id` (one or several, comma-separated), `use_ai: false`
(rules only), `ai_write_threshold`, `force: true` (look again at checked
products).

After an apply, checked products are skipped, so the same call repeated works
through the catalogue. Or switch on **Product customs facts — catalogue
backfill**: 40 products an hour until the summary says nothing is left, then
switch it off.

## Review proposals

- List: job `fill-product-customs-facts` with `{ "mode": "review" }`. It shows
  open proposals and every product the flow wrote to. It only reads.
- A new proposal also appears in the admin feed ("Customs code needs a review").
- Accept: set the code on the product (admin product page → Attributes, or
  `bulk_set_hs_codes`). The stale proposal is cleared the next time the product
  is looked at.
- Reject: set the right code instead; same effect.

## Undo a wrong write

`metadata.customs_auto` on the product says which fields the flow wrote, the
value and the reason. Change or clear the field on the product page. The flow
never overwrites a value, so a corrected code stays. If a cleared field should
stay empty, switch the flow off first or it will be filled again.

## Cost of the AI step

One call per product, and only for a product that has no code, matches no rule
and has not been checked as it stands. One closed question with 18 options plus
the product text: roughly 1,000–1,500 input tokens and a few output tokens
(estimate; not measured against a live provider). The job result reports the
real `ai.input_tokens` / `ai.output_tokens` of every run, so the first backfill
preview gives the measured figure. Price per call depends on the classifier
provider configured on the AI platform row. Rules, origin and material cost
nothing.

## Decisions to confirm

1. `origin_country` is written lowercase `in` (older rows hold `IN`).
2. Shawls and stoles get the 4-digit heading `6214`, not an 8-digit line.
3. Cotton fabric gets 4-digit `5208` / `5209`, and `52` for a product on both
   sides of 200 g/m². Exports need 8 digits; those depend on weave and finish
   (bleached, dyed, printed) which products do not record.
4. "Handmade" counts as handloom for a cotton dhurrie.
5. AI writes garment headings at ≥ 0.9; it never writes fabric codes.
6. A product with no partner takes its origin from our own India stock
   locations.

## Sources for the tariff lines

Checked on 2026-12-21 against secondary tariff look-ups. The official CBIC /
DGFT tariff PDFs could not be opened at the time, so treat these as
secondary-confirmed and check the Customs Tariff before a formal filing.

- 5705 00 24, cotton durries of handloom (57050021 cotton durries, 57050022
  man-made, 57050023 wool, 57050029 other):
  https://www.eximguru.com/hs-codes/5705-other-carpets-and-other-textile.aspx ,
  https://eximpe.com/hsncode-finder/57050024
- 5007 20 10 sarees, 5007 20 90 other woven silk fabric (≥85% silk, not noil):
  https://busy.in/hsn/hsn-50072090/ , https://eximpe.com/hsncode-finder/50072090
- 5208, woven cotton ≥85%, not more than 200 g/m² (so exactly 200 is 5208);
  5209 above: https://eximpe.com/hsncode-finder/5208
- 6214, shawls, scarves, mufflers, mantillas, veils (chapter 62, not 50–60):
  https://www.eximguru.com/hs-codes/6214-shawls-scarves-mufflers-mantillas-veils.aspx
- 9404 40 10 quilts: https://eximpe.com/hsncode-finder/940440
- 5208 59 20 handloom sarees:
  https://www.eximguru.com/indian-customs-duty/52085920-sarees-handloom.aspx
- 5309, 5111 / 5112, 5701 / 5702, 6301 / 6302 / 6304, 6203–6206, 6211: WCO
  Harmonized System heading texts; not checked on an Indian tariff page.
- GST slab (Notification 9/2025-Central Tax (Rate), from 22 Sept 2025):
  https://taxguru.in/goods-and-service-tax/govt-notifies-revised-gst-rates-wide-array-goods-wef-22nd-sep-2025.html

## Code

- Rules (pure): `apps/backend/src/workflows/customs/product-customs-rules.ts`
- Read / write: `apps/backend/src/workflows/customs/product-customs-facts.ts`
  (writes go through the existing `hs-codes.ts` writers)
- Job: `apps/backend/src/api/admin/ops/maintenance-jobs/fill-product-customs-facts-job.ts`
- Flows: `apps/backend/src/scripts/seed-product-customs-flow.ts`
