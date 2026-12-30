import { model } from "@medusajs/framework/utils"

import PartnerQuoteLine from "./partner-quote-line"
import PartnerQuoteEvent from "./partner-quote-event"

/**
 * A shareable B2B quote: a partner mints a link, a business buyer opens it and
 * sees tier prices + spec + live landed cost for their quantities and
 * destination (EPIC #1389).
 *
 * ## A quote is a BASKET, not a line
 *
 * Lines live on `partner_quote_line`. A single-product quote is simply a
 * one-line quote, so nothing about that case is special-cased.
 *
 * 🔑 **Freight is on the quote, never on a line.** A multi-product quote ships
 * as ONE consignment, so the lane is quoted once against the summed weight.
 * Per-line freight would charge the buyer for several deliveries they are not
 * getting, and at bulk quantities that error is not small.
 *
 * ## The one rule this model exists to enforce
 *
 * **Nothing frozen here ever prices a cart.** The `quoted_*` columns are
 * evidence of what we told this buyer at mint time — display-only, so the page
 * can show "quoted vs live" honestly. The cart prices itself, which is also the
 * only path that gets tiers right: `variant.calculated_price` is the QUANTITY-1
 * price on every `/store/*` route, because only the cart sets
 * `context.quantity`. A "price at 500" rendered from a product payload is
 * silently the price at 1.
 *
 * ## Token handling follows `designer-invite`
 *
 * The raw token lives only in the URL and is returned once at mint. We persist
 * `token_hash` (sha256) so a DB read cannot reconstruct a working link. Unlike
 * an invite, a quote is deliberately **multi-view** — forwarding to procurement
 * is the use case, not an abuse of it — so there is no single-use flag and no
 * email lock. It stays revocable, and it expires.
 *
 * Expiry is derived at read time from `expires_at`; there is no cron sweeper,
 * so a row is never silently mutated behind the partner's back.
 */
const PartnerQuote = model.define("partner_quote", {
  id: model.id().primaryKey(),

  // ===== Ownership ========================================================
  // Plain text ids; relationships are managed via module links.
  partner_id: model.text(),
  // The partner store whose domain builds the public URL. A quote product is
  // not on the core sales channel, so the link must be built from the
  // partner's own domain or the buyer lands on a 404.
  store_id: model.text().nullable(),

  // ===== What was quoted ==================================================
  // See `partner-quote-line.ts`. The basket is the child rows; nothing about
  // "which variant" or "how many" belongs here.
  lines: model.hasMany(() => PartnerQuoteLine, { mappedBy: "quote" }),
  /** Append-only activity. See partner-quote-event.ts. */
  events: model.hasMany(() => PartnerQuoteEvent, { mappedBy: "quote" }),

  // Destination for the freight leg. Kept as plain fields rather than an
  // address row: a quote destination is a rough "where to", not a shippable
  // address, and asking a buyer for line 1 before they have a price is a wall.
  destination_country_code: model.text(),
  destination_postal_code: model.text().nullable(),
  destination_city: model.text().nullable(),

  currency_code: model.text(),
  region_id: model.text().nullable(),

  // ===== Recipient (human-entered, so render with {{ }}, never {{{ }}}) ====
  recipient_name: model.text().nullable(),
  recipient_company: model.text().nullable(),

  /**
   * The buyer's own tax registration, as THEY gave it (#1486 B2B details).
   *
   * 🔴 Recorded, never verified. Nothing checks this against VIES or the GST
   * portal, so no surface may render it in a way that implies we did — a
   * number under a heading that reads as checked invites a reverse-charge
   * assumption nobody is entitled to make.
   *
   * 🔑 It does NOT change the tax on the quote. Quote tax follows the SELLER's
   * jurisdiction (#1447), and letting a buyer-supplied string move the rate is
   * the exact defect that put 19% German VAT on an Indian export.
   *
   * Stored normalised (uppercased, whitespace stripped) so two spellings of the
   * same registration compare equal — see `normaliseTaxId`.
   */
  buyer_tax_id: model.text().nullable(),
  /** The scheme: "eu_vat", "gstin", "abn", "uk_vat"… Free text, like the platform row's. */
  buyer_tax_id_type: model.text().nullable(),
  /**
   * Who the quote was ADDRESSED to. Written at mint, before anything is sent —
   * this is intent, not delivery. See `email_sent_at`.
   */
  email_sent_to: model.text().nullable(),
  /**
   * When a provider accepted the message (#1420). Null means the buyer link
   * never left the building, and since the raw token is returned once and only
   * its sha256 stored, that quote is unreachable until it is minted again.
   */
  email_sent_at: model.dateTime().nullable(),
  partner_note: model.text().nullable(),

  // ===== Frozen at mint: evidence, never an input to pricing ==============
  // These are literally the live builder's output at mint time, so no second
  // pricing path exists that could disagree with the page.
  // Per-line money lives on the line. These are the basket totals: the sum of
  // the frozen line subtotals, the ONE freight leg, and the landed total.
  quoted_subtotal: model.bigNumber().nullable(),
  quoted_freight: model.bigNumber().nullable(),
  /**
   * Where the frozen freight came from (#1439 S12).
   *
   * `estimated` — a stored option or a live carrier rate priced it.
   * `manual` — a person named the amount, because nothing could price the lane
   * honestly: the stored international option is FLAT at any weight (35 EUR at
   * 5.5 kg and at 22 kg alike) and the cross-border carrier leg answers "no
   * serviceable couriers available for given weight".
   *
   * 🔑 Recorded for the same reason `product_type_source` and
   * `quoted_weight_source` are: a number a human typed and a number a carrier
   * returned carry different confidence, and a page that renders them
   * identically launders one into the other. Null on every quote minted before
   * this column, which is the honest answer for them — nobody can now say which
   * of the two those were.
   */
  quoted_freight_source: model.text().nullable(),
  /**
   * Who quoted that freight and on what basis — "DHL rate card 12 Aug, 22 kg to
   * DE". Evidence: the only record of why we committed to the figure, and
   * whoever meets the forwarder's invoice is not who typed it. Same argument as
   * `quoted_duty_basis`, which it sits beside.
   */
  quoted_freight_basis: model.text().nullable(),
  quoted_landed_total: model.bigNumber().nullable(),
  /**
   * Staff put delivery inside the price: freight is 0 on purpose. A 0 without
   * this flag means nothing was quoted (`lib/quote-delivery.ts`).
   */
  delivery_included: model.boolean().default(false),
  /**
   * GST in percent that staff agreed, on a quote made from a brief. The mint
   * works the tax out itself and refuses when it comes to another rate.
   */
  agreed_gst_rate: model.float().nullable(),
  /** The brief this quote answers. One open draft per brief (unique index in the migration). */
  brief_id: model.text().nullable(),
  /** What the buyer had asked for when the draft was filled (`briefFingerprint`). */
  brief_fingerprint: model.text().nullable(),
  /** The draft this quote was sent from. Unique, so one draft can never send two quotes. */
  made_from_draft_id: model.text().nullable(),
  /** What staff expect the courier to cost us. 🔴 Staff only: never in a buyer's or a partner's response. */
  courier_cost_estimate: model.bigNumber().nullable(),
  // Total consignment weight the frozen freight was quoted against. Which
  // LEVEL each line's weight came from is on the line, because a basket can
  // mix a variant-weighted item with a product-weighted one.
  quoted_weight_grams: model.number().nullable(),
  /**
   * Tax as it stood at mint (#1439 S8).
   *
   * 🔴 Without these the tax was recomputed on every page load while the
   * subtotal and freight beside it stayed frozen, so a rate change moved the
   * tax on a quote already sent — and the quote silently disagreed with itself.
   * Freezing it is the same argument that froze the subtotal.
   *
   * All four are frozen together on purpose. `quoted_tax_total` alone is
   * ambiguous: a frozen `0` cannot say whether it means "zero-rated export, no
   * tax due" or "we could not work it out", and that distinction is the whole
   * reason `QuoteTax.status` exists. `quoted_tax_reason` preserves the sentence
   * the buyer was actually shown — on an export that sentence is the only place
   * they were told duty is theirs, which makes it evidence, not decoration.
   *
   * Null on every quote minted before S8. That is the honest answer for them:
   * those rows have no tax figure, and defaulting to 0 would retroactively
   * assert they were tax-free.
   */
  quoted_tax_total: model.bigNumber().nullable(),
  quoted_tax_inclusive: model.boolean().nullable(),
  quoted_tax_status: model.text().nullable(),
  quoted_tax_reason: model.text().nullable(),
  /**
   * The partner undertook to pay destination duty and import tax on this quote.
   *
   * 🔴 Per-quote, frozen, and never defaulted true. It is the one promise on
   * the buyer's page that software alone cannot keep: the shipment has to
   * actually clear DDP — by a carrier that supports it, or arranged by hand
   * until one does. A global setting would tell a buyer there is nothing to pay
   * on a shipment nobody arranged clearance for.
   */
  duties_prepaid: model.boolean().nullable(),
  /**
   * The customs duty WE undertook to pay on this quote, in the quote currency.
   *
   * 🔴 This exists because `duties_prepaid` on its own promised the buyer duty
   * was covered while adding NOTHING to the price — the partner absorbed an
   * amount nobody had worked out, silently, out of margin. Deriving it
   * automatically is blocked (138 HS-code gaps across 65 products, EU 2–14%
   * with possible GSP relief, and Shiprocket's `tariff` returns 0 pending
   * CSB-5 KYC), so until a carrier can price it the partner enters the number
   * and we honour that number by hand.
   *
   * Null means no duty figure — either not a DDP quote, or a legacy row minted
   * before this column. `0` is a real, deliberate answer: AI-ECTA makes Indian
   * textiles duty-free into Australia, and "we checked, it is nil" is a fact,
   * not a gap. `quoted_duty_basis` is what tells those two apart to a human,
   * which is why they freeze together.
   */
  quoted_duty_total: model.bigNumber().nullable(),
  /**
   * How that number was arrived at — "EU 12% ad valorem, HS 6304.92", "AI-ECTA
   * duty-free". Evidence, not decoration: it is the only record of WHY we
   * committed to a figure, and the person who later pays the customs invoice
   * is not the person who typed it.
   */
  quoted_duty_basis: model.text().nullable(),
  /**
   * The other two thirds of a DDP undertaking.
   *
   * 🔴 Duty is the SMALL half. DHL's landed-cost planner on a 70,000 INR
   * consignment to NL: duty 6,143 (8% of goods + freight), import VAT 17,416
   * (21% of goods + freight + duty), carrier duty-tax-paid fee 1,982. A partner
   * who reads "duty" and funds only the duty under-writes the promise by
   * roughly 19,400 — and the buyer never finds out, because we eat it.
   *
   * Three columns rather than one lump because a carrier's invoice arrives
   * months later itemised, and "which of the three was wrong" is the only
   * question worth being able to answer against it.
   */
  quoted_import_tax_total: model.bigNumber().nullable(),
  quoted_ddp_fee_total: model.bigNumber().nullable(),
  /**
   * The rates the amounts were derived from, frozen so the figure can be
   * re-derived rather than merely believed. Null on a lane priced by a flat
   * amount — a specific duty is charged per kilo and no percentage says it.
   */
  quoted_duty_rate: model.number().nullable(),
  quoted_import_tax_rate: model.number().nullable(),
  quoted_at: model.dateTime().nullable(),
  /**
   * The shipping option the frozen freight was quoted FROM (#1439 S11).
   *
   * 🔴 Not decoration, and not for display. On acceptance the cart has to be
   * charged `quoted_freight` — and core will not let a caller hand it an
   * amount: `refreshCartShippingMethodsWorkflow` overwrites every shipping
   * method's amount with its option's `calculated_price` on the next cart
   * update, and DELETES the method if the option no longer prices for the
   * cart. So a hand-written amount survives exactly until the buyer changes
   * their address. The accepted cart therefore gets its own flat option priced
   * at the frozen number, and this column is what says which service zone and
   * shipping profile to build it in — the ones the quote was actually rated
   * against, rather than whichever zone a fresh lookup happens to pick.
   *
   * Null on every quote minted before S11, and on any quote whose freight came
   * from a live carrier rate rather than a stored option.
   */
  quoted_shipping_option_id: model.text().nullable(),
  /**
   * The deposit share of this deal, 0–100, frozen at mint (#1439 S11).
   *
   * Per quote because B2B terms are negotiated per deal — a first order from an
   * unknown buyer is not the same risk as the fourth from a regular. Null means
   * "nobody said", and the resolution order is deal → partner's house terms →
   * 30%. `0` is a real answer meaning invoice the lot later, which is why the
   * resolver checks for null rather than falsiness.
   */
  deposit_pct: model.number().nullable(),
  /**
   * What makes the BALANCE due, frozen at mint and copied onto the payment
   * schedule at acceptance: `dispatch` (goods move), `sample_approved` (the
   * buyer approves a first sample) or `manual`. Null means `dispatch`, the
   * behaviour every quote had before this field existed.
   */
  balance_trigger: model
    .enum(["dispatch", "sample_approved", "manual"])
    .nullable(),
  /**
   * Set when the buyer accepts. It is the accepted cart, and it is also the
   * idempotency key: a second accept on the same quote returns THIS cart
   * instead of minting a second one against the same price list.
   */
  accepted_cart_id: model.text().nullable(),
  accepted_at: model.dateTime().nullable(),

  // ===== Buyer identity — the edges this quote's prices hang off ==========
  /**
   * 🔴 These are NOT metadata, and they used to be (#1440).
   *
   * The mint creates a customer, a customer group named for the buyer, and a
   * price list ruled on that group. Those three ids are what make the quoted
   * number the number the cart charges, and what a revoke has to delete.
   *
   * They lived in `metadata` json until #1440, which made the one query that
   * matters impossible: "what other active price lists does this buyer's group
   * already have?" A module service `list` cannot filter on a json key, so a
   * repeat quote silently STACKED a second price list on the same group and
   * core tie-broke on `amount ASC` — handing a re-quoted buyer the older,
   * cheaper prices (#1435). Columns, not a blob, is what makes supersede
   * possible at all.
   */
  customer_id: model.text().nullable(),
  // The index lives in the migration, not here — `.index()` is not available
  // after `.nullable()`, and this module follows the same convention as
  // `ai_usage`: indexes are maintained by the migrations.
  customer_group_id: model.text().nullable(),
  price_list_id: model.text().nullable(),

  /**
   * #2856 — the producer enquiry this quote answers, and the producer partner
   * it is FOR. Both null on every ordinary quote. `buyer_partner_id` is what the
   * producer's accept route checks ownership against; indexes live in the
   * migration, same convention as `customer_group_id`.
   */
  enquiry_id: model.text().nullable(),
  buyer_partner_id: model.text().nullable(),

  // ===== Token + lifecycle ================================================
  // sha256(raw). The raw token is returned once, at mint.
  /**
   * The buyer's credential, sha256'd — null while the quote is a `draft`.
   *
   * Nullable is deliberate and load-bearing: `findByTokenHash` matches on this
   * column, and NULL is never equal to anything, so a draft cannot be served to
   * a buyer even if a token were guessed. Postgres admits many NULLs under a
   * UNIQUE constraint, so drafts do not collide.
   */
  token_hash: model.text().unique().nullable(),
  /**
   * `superseded` means a NEWER quote to the same buyer replaced this one, and
   * this quote's price list has been expired so it can no longer price a cart.
   * It is deliberately distinct from `revoked`: nobody withdrew this quote, and
   * the buyer should be told a current one exists rather than that the partner
   * pulled the offer.
   */
  /**
   * 🔑 `draft` is the FIRST state, not a variant of `active`.
   *
   * A draft is an unpriced quote: the create modal has captured the partner,
   * the region and where it ships, and nothing has been costed yet. It becomes
   * `active` at mint, which is the moment prices are frozen and the buyer's
   * token exists — see `token_hash`, which is null until then and is what makes
   * a draft unreachable from the buyer's route.
   *
   * ⚠️ This is a CHECK constraint. A value added here without the matching
   * migration does not fail at boot or in tsc — it fails at the INSERT, with a
   * bare CheckConstraintViolationException and no field name.
   */
  status: model
    .enum(["draft", "active", "revoked", "superseded"])
    .default("active"),
  expires_at: model.dateTime().nullable(),
  /**
   * When this quote was last corrected in place, or null if never.
   *
   * 🔑 Deliberately NOT a status. An adjusted quote is still `active` — that is
   * the entire point of adjusting rather than re-minting. A new enum value
   * would need a migration AND would make every existing `status=active`
   * filter silently stop seeing corrected quotes, which is the opposite of
   * what an operator wants.
   *
   * Before this existed, correcting a mis-quoted freight meant revoke +
   * re-mint: the buyer got an email with a NEW quote number for what was only
   * ever a correction to the one they were already reading. The link is stable
   * across an adjustment.
   */
  adjusted_at: model.dateTime().nullable(),

  // ===== Engagement (fire-and-forget; tracking must never 500 a buyer) =====
  viewed_at: model.dateTime().nullable(),
  last_viewed_at: model.dateTime().nullable(),
  view_count: model.number().default(0),

  /**
   * Optional extras the supplier offers on top of the quote — "her own colour"
   * +500 a colour, "fibre certificate" +500 for the order, "GI tag" +500 a
   * piece. Shape: `QuoteExtrasState` in `../lib/quote-extras.ts`:
   * `{ offered: QuoteExtra[], accepted: AcceptedQuoteExtra[] | null }`.
   *
   * 🔑 A column, not `metadata`: the accept workflow PRICES these into the cart,
   * and `metadata` is documented as never load-bearing.
   *
   * Extras do NOT move `quoted_subtotal` / `quoted_landed_total` — they are
   * optional, and only the ones the buyer ticks at accept become cart lines.
   * `accepted` is written at accept and is what was actually added.
   */
  extras: model.json().nullable(),

  created_by: model.text().nullable(),
  /**
   * Genuinely incidental data only. The buyer identity ids that used to live
   * here are now columns above — see the note on `customer_id`. Nothing
   * load-bearing goes back in here.
   */
  metadata: model.json().nullable(),
})

export default PartnerQuote
