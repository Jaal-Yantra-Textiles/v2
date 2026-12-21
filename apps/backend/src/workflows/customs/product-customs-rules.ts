import { createHash } from "crypto"

import type { ChoiceQuestion, OptionCriteria } from "../../lib/ai/typesafe"
import {
  nonEmptyCode,
  type HsCodeLevel,
} from "../../modules/shipping-providers/hs-code-resolution"

/**
 * Product customs facts — the PURE half (no container, no I/O).
 *
 * Decides, for one product, what its product-level HS/HSN code, country of
 * origin and material should be, and whether that decision is sure enough to
 * WRITE or must only be PROPOSED for a person to accept.
 *
 * Why it matters: India GST is decided per line from the PRODUCT-level
 * `hs_code` (`modules/in-gst-tax/lib/slab.ts`). Chapters 50–60 (fabric,
 * carpets) are 5% at any price; a product with no code is treated as a garment
 * and pays 18% above ₹2,500 a piece. So a missing code over-taxes fabric, and a
 * wrong chapter-50–60 code UNDER-taxes a garment. Hence the asymmetry below.
 *
 * ## The rules of this file
 * 1. Never overwrite. A field that already holds a value is left alone.
 * 2. Rules first, AI second. Deterministic rules cover the clear cases.
 * 3. Only HIGH confidence is written. Everything else is a proposal.
 * 4. A code that LOWERS GST (chapters 50–60) is written only by a
 *    deterministic rule. When the AI is the only source it is a proposal.
 * 5. Classified from what the product says about itself (title, description,
 *    material, type, categories, variant facts). Never from an id or a SKU.
 *
 * Tariff lines used here are listed, with sources, in
 * `apps/docs/notes/PRODUCT_CUSTOMS_FLOW.md`.
 */

// ─── Tariff lines (Indian Customs Tariff / ITC-HS) ──────────────────────────

/** 5705 00 24 — cotton durries of handloom. */
export const HS_HANDLOOM_COTTON_DURRIE = "57050024"
/** 5007 20 90 — woven fabric, ≥85% silk (not noil), other than sarees. */
export const HS_SILK_FABRIC_OTHER = "50072090"
/** 5208 — woven cotton fabric, ≥85% cotton, NOT MORE THAN 200 g/m². */
export const HS_COTTON_FABRIC_LIGHT = "5208"
/** 5209 — woven cotton fabric, ≥85% cotton, MORE THAN 200 g/m². */
export const HS_COTTON_FABRIC_HEAVY = "5209"
/**
 * Chapter 52 (cotton), with no heading. Used at PRODUCT level only, when one
 * product's variants fall on both sides of 200 g/m²: no single heading is true
 * for the whole product, but the chapter is, and the chapter is all GST reads.
 * The exact heading goes on each variant / inventory item, which is what a
 * shipping label reads first.
 */
export const HS_COTTON_CHAPTER = "52"
/** 6214 — shawls, scarves, mufflers, mantillas, veils (woven, not knitted). */
export const HS_SHAWLS_SCARVES = "6214"

export const COTTON_GSM_LIMIT = 200
export const DEFAULT_AI_WRITE_THRESHOLD = 0.9
export const CUSTOMS_AI_SCOPE = "product_customs_facts"
export const PROPOSAL_KEY = "customs_proposal"
export const AUTO_KEY = "customs_auto"

// ─── Facts ──────────────────────────────────────────────────────────────────

export type CustomsVariantFacts = {
  id: string
  title?: string | null
  /** Option values of the variant ("1 m", "Indigo", "180 GSM"). */
  option_values?: string[]
  hs_code?: string | null
  manage_inventory?: boolean | null
  inventory_item_id?: string | null
  inventory_hs_code?: string | null
  metadata?: Record<string, any> | null
}

export type SellerFacts = {
  /** Owner partner(s) and the drop-ship supplier, each with a country or null. */
  partners: Array<{ id: string; country: string | null }>
  /** Countries of the stock locations behind the product's sales channels. */
  location_countries: string[]
}

export type CustomsProductFacts = {
  id: string
  title: string
  description?: string | null
  material?: string | null
  hs_code?: string | null
  origin_country?: string | null
  type?: string | null
  categories?: string[]
  tags?: string[]
  collection?: string | null
  metadata?: Record<string, any> | null
  /** `product_spec.params.gsm`, when the partner filled a spec. */
  spec_gsm?: number | null
  variants: CustomsVariantFacts[]
  seller: SellerFacts
}

export type Confidence = "high" | "medium" | "low"

export type VariantCode = { variant_id: string; hs_code: string }

export type HsOutcome = {
  /** Null when we can say what it is but not one code (see `candidates`). */
  hs_code: string | null
  confidence: Confidence
  /** 0–1. Rules use fixed scores; the AI reports its own. */
  score: number
  /** "rule:<id>" or "ai:<family>". */
  source: string
  reason: string
  candidates?: string[]
  /** Exact per-variant codes for labels (cotton fabric by weight). */
  variant_codes?: VariantCode[]
}

// ─── Text helpers ───────────────────────────────────────────────────────────

const norm = (v: unknown): string =>
  String(v ?? "")
    .toLowerCase()
    .replace(/<[^>]+>/g, " ")
    .replace(/[‐-―]/g, "-")
    .replace(/\s+/g, " ")
    .trim()

const empty = (v: unknown): boolean => !nonEmptyCode(v)

/** What the product is CALLED: title, type, categories. Not the description. */
export const nameText = (f: CustomsProductFacts): string =>
  norm([f.title, f.type, ...(f.categories ?? [])].join(" | "))

/** Everything the product says about itself. */
export const fullText = (f: CustomsProductFacts): string =>
  norm(
    [
      f.title,
      f.type,
      ...(f.categories ?? []),
      ...(f.tags ?? []),
      f.material,
      f.description,
    ].join(" | ")
  )

const variantText = (v: CustomsVariantFacts): string =>
  norm([v.title, ...(v.option_values ?? [])].join(" | "))

// Finished pieces. Presence in the NAME means "not fabric by the metre".
const MADE_UP_NOUNS = [
  "shawl", "shawls", "stole", "stoles", "scarf", "scarves", "dupatta", "dupattas",
  "muffler", "odhani", "saree", "sarees", "sari", "saris", "kurta", "kurtas",
  "kurti", "shirt", "shirts", "dress", "dresses", "jacket", "jackets", "coat",
  "blazer", "trouser", "trousers", "pant", "pants", "skirt", "top", "tops",
  "tunic", "blouse", "kaftan", "gown", "suit", "lehenga", "salwar", "pyjama",
  "pajama", "shorts", "vest", "waistcoat", "sweater", "cardigan", "poncho",
  "cape", "kimono", "robe", "quilt", "quilts", "razai", "blanket", "throw",
  "cushion", "pillow", "bedsheet", "bed sheet", "bedspread", "bed cover",
  "towel", "napkin", "napkins", "runner", "tablecloth", "table cloth",
  "curtain", "bag", "bags", "tote", "pouch", "purse", "wallet", "mask", "cap",
  "hat", "tie", "belt", "pocket square", "handkerchief", "toy", "swatch",
  "swatches",
]
const SHAWL_NOUNS = [
  "shawl", "shawls", "stole", "stoles", "scarf", "scarves", "dupatta",
  "dupattas", "muffler", "odhani",
]
const DHURRIE_RE = /\b(dhurr?ie|dhurry|durr?ie|durry|dhurri|dari|daree|durrie rug)s?\b/
// Floor words that may sit beside "dhurrie" without making it something else.
const FLOOR_OK = new Set(["runner", "throw"])

const hasWord = (text: string, word: string): boolean =>
  new RegExp(`(^|[^a-z])${word.replace(/ /g, "\\s+")}([^a-z]|$)`).test(text)

const wordsIn = (text: string, words: string[]): string[] =>
  words.filter((w) => hasWord(text, w))

// Constructions that leave the plain woven-fabric headings (knits → ch. 60,
// embroidery in the piece → 5810, pile → ch. 58, coated → ch. 59).
const NOT_PLAIN_WOVEN_RE =
  /\b(knit|knitted|knitwear|jersey|crochet|crocheted|embroider\w*|chikan\w*|lace|velvet|terry|quilted|coated|laminated|tulle|felt|felted|non-?woven)\b/
const NOT_REAL_SILK_RE =
  /\b(noil|matka|art silk|artificial silk|faux|semi[- ]silk|silk[- ]like|silky)\b/
const BLEND_RE =
  /\b(blend|blended|mix|mixed|poly\w*|cotton[- ]silk|silk[- ]cotton|mashru|lurex)\b/
const HANDLOOM_RE =
  /\b(handloom|hand[- ]loom|hand[- ]?woven|hand[- ]?made|pit[- ]loom|panja)\b/

export type FibreFamily =
  | "cotton"
  | "silk"
  | "wool"
  | "linen"
  | "synthetic"
  | "other"

const FIBRE_RES: Array<[FibreFamily, RegExp]> = [
  ["cotton", /\b(cotton|mulmul)\b/],
  ["silk", /\b(silk|tussar|tussah|tasar|mulberry|eri|muga)\b/],
  ["wool", /\b(wool|woolen|woollen|merino|pashmina|cashmere|yak|angora|mohair)\b/],
  ["linen", /\b(linen|flax)\b/],
  [
    "synthetic",
    /\b(polyester|nylon|acrylic|viscose|rayon|modal|lyocell|tencel|lurex|spandex|elastane|art silk|artificial silk)\b/,
  ],
  ["other", /\b(jute|hemp|bamboo|banana fibre|coir|leather)\b/],
]

export const detectFibres = (text: string): FibreFamily[] =>
  FIBRE_RES.filter(([, re]) => re.test(text)).map(([f]) => f)

/** A stated share for one fibre ("100% cotton", "cotton 90 %"), or null. */
export const statedShare = (text: string, fibre: string): number | null => {
  const a = text.match(new RegExp(`(\\d{1,3})\\s*%\\s*(?:pure\\s+|organic\\s+)?${fibre}`))
  const b = text.match(new RegExp(`${fibre}\\s*[:-]?\\s*(\\d{1,3})\\s*%`))
  const n = Number(a?.[1] ?? b?.[1])
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null
}

/**
 * Is the product at least 85% this fibre, ON ITS OWN WORD?
 * - "yes": a share ≥85 is stated, or "pure <fibre>", or the material field
 *   names only that fibre;
 * - "no": a share under 85 is stated;
 * - "likely": it is the only fibre named and nothing suggests a blend.
 */
export const fibreShare = (
  f: CustomsProductFacts,
  fibre: "cotton" | "silk"
): "yes" | "likely" | "no" | "unknown" => {
  const text = fullText(f)
  const fibres = detectFibres(text)
  if (!fibres.includes(fibre)) return "unknown"
  const share = statedShare(text, fibre)
  if (share !== null) return share >= 85 ? "yes" : "no"
  if (fibres.length > 1 || BLEND_RE.test(text)) return "unknown"
  if (new RegExp(`\\bpure\\s+(\\w+\\s+)?${fibre}\\b`).test(text)) return "yes"
  const material = norm(f.material)
  if (material && detectFibres(material).join() === fibre && !BLEND_RE.test(material)) {
    return "yes"
  }
  return "likely"
}

// ─── Variant facts: sold by length, weight ──────────────────────────────────

const LENGTH_VALUE_RE =
  /(^|[^a-z0-9])\d+(\.\d+)?\s*(m|mtr|mtrs|metre|metres|meter|meters|yard|yards|yd|yds)([^a-z]|$)/
const PER_LENGTH_RE =
  /\b(by the|per|running)\s+(metre|meter|mtr|yard)s?\b|\byardage\b|\bthaan\b|\bfabric by\b/
const LENGTH_META_KEYS = ["pack_of_metres", "pack_of_meters", "metres", "meters", "length_m"]
const LENGTH_UNITS = new Set(["m", "metre", "metres", "meter", "meters", "mtr", "yard", "yards"])

const metaSaysLength = (meta: Record<string, any> | null | undefined): boolean => {
  if (!meta || typeof meta !== "object") return false
  if (LENGTH_META_KEYS.some((k) => meta[k] !== undefined && meta[k] !== null && meta[k] !== "")) {
    return true
  }
  return [meta.sold_by, meta.unit, meta.unit_of_measure, meta.uom].some((u) =>
    LENGTH_UNITS.has(norm(u))
  )
}

/** Is this product sold as cloth by length (per metre, packs of metres)? */
export const soldByLength = (f: CustomsProductFacts): boolean =>
  metaSaysLength(f.metadata) ||
  f.variants.some((v) => metaSaysLength(v.metadata)) ||
  f.variants.some((v) => LENGTH_VALUE_RE.test(variantText(v)) || PER_LENGTH_RE.test(variantText(v))) ||
  PER_LENGTH_RE.test(fullText(f))

const gsmNumber = (v: unknown): number | null => {
  const n = Number(v)
  // `Number(null)` is 0: a missing weight must not read as "0 g/m²" (≤200).
  return v !== null && v !== undefined && v !== "" && Number.isFinite(n) && n > 0 ? n : null
}
const gsmInText = (text: string): number | null => {
  const m = text.match(/(\d{2,4})\s*(gsm|g\/m2|g\/m²|g\/sq\.?\s*m)/)
  return m ? gsmNumber(m[1]) : null
}

/** Weight of ONE variant in g/m²: its own fact first, then the product's. */
export const variantGsm = (
  v: CustomsVariantFacts,
  f: CustomsProductFacts
): number | null =>
  gsmNumber(v.metadata?.gsm) ??
  gsmInText(variantText(v)) ??
  gsmNumber(f.metadata?.gsm) ??
  gsmNumber(f.spec_gsm) ??
  gsmInText(fullText(f))

export const cottonHeadingForGsm = (gsm: number): string =>
  gsm <= COTTON_GSM_LIMIT ? HS_COTTON_FABRIC_LIGHT : HS_COTTON_FABRIC_HEAVY

// ─── Deterministic rules ────────────────────────────────────────────────────

/** Codes people already put on the variants / inventory items, per variant. */
const existingVariantCodes = (f: CustomsProductFacts): Array<string | undefined> =>
  f.variants.map((v) => nonEmptyCode(v.hs_code) ?? nonEmptyCode(v.inventory_hs_code))

const digits = (code: string | null | undefined): string =>
  String(code ?? "").replace(/\D/g, "")

function inheritRule(f: CustomsProductFacts): HsOutcome | null {
  const codes = existingVariantCodes(f)
  if (!codes.length || codes.some((c) => !c)) return null
  const distinct = Array.from(new Set(codes.map((c) => digits(c))))
  if (distinct.length !== 1 || distinct[0].length < 4) return null
  return {
    hs_code: codes[0] as string,
    confidence: "high",
    score: 1,
    source: "rule:same_code_on_every_variant",
    reason: `Every variant already carries ${codes[0]}; the product takes the same code so GST reads it.`,
  }
}

function dhurrieRule(f: CustomsProductFacts): HsOutcome | null {
  const name = nameText(f)
  if (!DHURRIE_RE.test(name)) return null
  const other = wordsIn(name, MADE_UP_NOUNS).filter((w) => !FLOOR_OK.has(w))
  if (other.length) return null // "dhurrie tote bag" is a bag
  const text = fullText(f)
  const fibres = detectFibres(text)
  if (fibres.join() !== "cotton" || BLEND_RE.test(text)) return null
  const handloom = HANDLOOM_RE.test(text)
  return {
    hs_code: HS_HANDLOOM_COTTON_DURRIE,
    confidence: handloom ? "high" : "medium",
    score: handloom ? 0.97 : 0.7,
    source: "rule:handloom_cotton_dhurrie",
    reason: handloom
      ? "Cotton dhurrie, stated as handloom / handwoven / handmade: 5705 00 24."
      : "Cotton dhurrie, but nothing says it is handloom. 5705 00 24 is the handloom line; a machine-made cotton durrie is 5705 00 21.",
    ...(handloom ? {} : { candidates: [HS_HANDLOOM_COTTON_DURRIE, "57050021"] }),
  }
}

/** Fabric by the metre, plain woven, with nothing in the name that is a finished piece. */
const isClothByLength = (f: CustomsProductFacts): boolean =>
  soldByLength(f) &&
  !wordsIn(nameText(f), MADE_UP_NOUNS).length &&
  !f.variants.some((v) => wordsIn(variantText(v), MADE_UP_NOUNS).length) &&
  !NOT_PLAIN_WOVEN_RE.test(fullText(f))

function silkFabricRule(f: CustomsProductFacts): HsOutcome | null {
  if (!isClothByLength(f)) return null
  const text = fullText(f)
  if (NOT_REAL_SILK_RE.test(text)) return null
  const share = fibreShare(f, "silk")
  if (share === "yes") {
    return {
      hs_code: HS_SILK_FABRIC_OTHER,
      confidence: "high",
      score: 0.95,
      source: "rule:silk_fabric_by_length",
      reason: "Woven silk sold by length, stated 85% or more silk, not a saree: 5007 20 90.",
    }
  }
  if (share === "likely") {
    return {
      hs_code: HS_SILK_FABRIC_OTHER,
      confidence: "medium",
      score: 0.7,
      source: "rule:silk_fabric_by_length",
      reason:
        "Silk sold by length and no other fibre named, but the silk share is not stated. 5007 20 90 needs 85% or more silk.",
    }
  }
  return null
}

function cottonFabricRule(f: CustomsProductFacts): HsOutcome | null {
  if (!isClothByLength(f)) return null
  const share = fibreShare(f, "cotton")
  if (share !== "yes" && share !== "likely") return null
  return cottonByWeight(f, share === "yes", "rule:cotton_fabric_by_weight")
}

/**
 * Cotton fabric: one product, possibly several weights.
 *
 * - every variant's weight known, all on one side of 200 g/m² → that heading
 *   on the product;
 * - weights on BOTH sides → chapter 52 on the product (true for all of it, and
 *   all GST needs) + the exact heading per variant for labels;
 * - some weight unknown and no straddle → proposal only.
 */
export function cottonByWeight(
  f: CustomsProductFacts,
  shareStated: boolean,
  source: string
): HsOutcome {
  const weights = f.variants.map((v) => ({ id: v.id, gsm: variantGsm(v, f) }))
  const known = weights.filter((w) => w.gsm !== null) as Array<{ id: string; gsm: number }>
  const headings = new Set(known.map((w) => cottonHeadingForGsm(w.gsm)))
  const variant_codes = known.map((w) => ({
    variant_id: w.id,
    hs_code: cottonHeadingForGsm(w.gsm),
  }))
  const allKnown = known.length === weights.length && weights.length > 0
  const shareNote = shareStated
    ? ""
    : " The cotton share is not stated (5208/5209 need 85% or more cotton)."

  if (headings.size === 2) {
    return {
      hs_code: HS_COTTON_CHAPTER,
      confidence: shareStated ? "high" : "medium",
      score: shareStated ? 0.92 : 0.7,
      source,
      reason:
        `Cotton fabric whose variants weigh both under and over ${COTTON_GSM_LIMIT} g/m² ` +
        `(5208 and 5209). The product takes chapter 52; each variant with a known weight takes its exact heading.` +
        shareNote,
      variant_codes,
    }
  }
  if (allKnown && headings.size === 1) {
    const heading = Array.from(headings)[0]
    return {
      hs_code: heading,
      confidence: shareStated ? "high" : "medium",
      score: shareStated ? 0.93 : 0.7,
      source,
      reason:
        `Cotton fabric sold by length, every variant ` +
        `${heading === HS_COTTON_FABRIC_LIGHT ? `${COTTON_GSM_LIMIT} g/m² or lighter` : `heavier than ${COTTON_GSM_LIMIT} g/m²`}: ${heading}.` +
        shareNote,
    }
  }
  return {
    hs_code: HS_COTTON_CHAPTER,
    confidence: "medium",
    score: 0.6,
    source,
    reason:
      `Cotton fabric sold by length, but the weight (GSM) is missing on ` +
      `${weights.length - known.length} of ${weights.length} variant(s). 5208 is up to ${COTTON_GSM_LIMIT} g/m², 5209 above. ` +
      `Add the GSM, or accept chapter 52 for GST.` +
      shareNote,
    candidates: [HS_COTTON_FABRIC_LIGHT, HS_COTTON_FABRIC_HEAVY],
    variant_codes,
  }
}

function shawlRule(f: CustomsProductFacts): HsOutcome | null {
  const name = nameText(f)
  const shawlWords = wordsIn(name, SHAWL_NOUNS)
  if (!shawlWords.length) return null
  const others = wordsIn(name, MADE_UP_NOUNS).filter((w) => !SHAWL_NOUNS.includes(w))
  if (others.length) return null // "kurta with dupatta" is a set, not a shawl
  if (/\b(knit|knitted|knitwear|crochet|crocheted)\b/.test(fullText(f))) return null // 6117
  return {
    hs_code: HS_SHAWLS_SCARVES,
    confidence: "high",
    score: 0.93,
    source: "rule:woven_shawl_scarf",
    reason: `A ${shawlWords[0]} is a finished piece: heading 6214 (chapter 62), not a fabric chapter.`,
  }
}

const RULES = [inheritRule, dhurrieRule, shawlRule, silkFabricRule, cottonFabricRule]

/** First rule that speaks wins. Null = no rule covers this product. */
export function classifyByRules(f: CustomsProductFacts): HsOutcome | null {
  for (const rule of RULES) {
    const out = rule(f)
    if (out) return guardAgainstExistingCodes(f, out)
  }
  return null
}

/**
 * A rule must not contradict a code a person already put on a variant: if the
 * chapters differ, it is a proposal, whatever the rule's own confidence.
 */
function guardAgainstExistingCodes(f: CustomsProductFacts, out: HsOutcome): HsOutcome {
  const chapter = digits(out.hs_code).slice(0, 2)
  const clash = existingVariantCodes(f).find(
    (c) => c && chapter && digits(c).slice(0, 2) !== chapter
  )
  if (!clash || out.confidence !== "high") return out
  return {
    ...out,
    confidence: "medium",
    score: Math.min(out.score, 0.6),
    reason: `${out.reason} But a variant already carries ${clash}, a different chapter, so this is not written.`,
  }
}

// ─── AI: one closed question ────────────────────────────────────────────────

type AiFamily = {
  /** One code, or null when the family needs a human to pick (see candidates). */
  hs_code: string | null
  candidates?: string[]
  /** May a HIGH-confidence AI answer be written without review? */
  auto: boolean
  criteria: OptionCriteria
}

/**
 * The only answers the AI may give. It picks a FAMILY from this list; it never
 * types a code. `auto` is true only for finished-piece headings in chapters
 * 62–63, where a wrong pick cannot lower anyone's GST.
 */
export const AI_FAMILIES: Record<string, AiFamily> = {
  shawl_stole_scarf: {
    hs_code: HS_SHAWLS_SCARVES,
    auto: true,
    criteria: { what: "A woven shawl, stole, scarf, dupatta or muffler, sold as a finished piece." },
  },
  cotton_fabric: {
    hs_code: HS_COTTON_CHAPTER,
    candidates: [HS_COTTON_FABRIC_LIGHT, HS_COTTON_FABRIC_HEAVY],
    auto: false,
    criteria: {
      what: "Woven cotton cloth sold by length (per metre, cut lengths, rolls), not yet made into anything.",
      not_for: "Finished pieces made of cotton.",
    },
  },
  silk_fabric: {
    hs_code: "5007",
    candidates: [HS_SILK_FABRIC_OTHER],
    auto: false,
    criteria: { what: "Woven silk cloth sold by length, not yet made into anything.", not_for: "Sarees, shawls, scarves." },
  },
  wool_fabric: {
    hs_code: null,
    candidates: ["5111", "5112"],
    auto: false,
    criteria: { what: "Woven wool, tweed or pashmina cloth sold by length.", not_for: "Shawls and blankets." },
  },
  linen_fabric: {
    hs_code: "5309",
    auto: false,
    criteria: { what: "Woven linen (flax) cloth sold by length." },
  },
  saree: {
    hs_code: null,
    candidates: ["50072010", "52085920"],
    auto: false,
    criteria: { what: "A saree / sari (an unstitched drape of about 5 to 9 metres)." },
  },
  dhurrie_carpet_rug: {
    hs_code: "5705",
    candidates: [HS_HANDLOOM_COTTON_DURRIE, "5701", "5702"],
    auto: false,
    criteria: { what: "A floor covering: dhurrie, rug, carpet, floor mat.", not_for: "Bags or cushions made from rug cloth." },
  },
  bed_table_linen: {
    hs_code: "6302",
    auto: true,
    criteria: { what: "Bed sheets, pillow covers, table cloths, napkins, towels, kitchen linen." },
  },
  cushion_cover_furnishing: {
    hs_code: "6304",
    auto: true,
    criteria: { what: "Cushion covers, bedspreads, wall hangings and other furnishing pieces.", not_for: "Quilts and filled bedding." },
  },
  blanket_throw: {
    hs_code: "6301",
    auto: true,
    criteria: { what: "Blankets, throws and travelling rugs." },
  },
  quilt_filled_bedding: {
    hs_code: "94044010",
    auto: false,
    criteria: { what: "A quilt, razai, kantha quilt, duvet or other filled or layered bedding." },
  },
  womens_dress_skirt_trouser_jacket: {
    hs_code: "6204",
    auto: true,
    criteria: { what: "Women's woven dress, skirt, trousers, jacket, blazer, suit or co-ord set.", not_for: "Knitted garments, kurtas." },
  },
  womens_blouse_shirt_top: {
    hs_code: "6206",
    auto: true,
    criteria: { what: "Women's woven blouse, shirt or top.", not_for: "Knitted tops and T-shirts, kurtas." },
  },
  mens_shirt: {
    hs_code: "6205",
    auto: true,
    criteria: { what: "Men's woven shirt.", not_for: "Knitted shirts and T-shirts, kurtas." },
  },
  mens_suit_trouser_jacket: {
    hs_code: "6203",
    auto: true,
    criteria: { what: "Men's woven suit, jacket, blazer, trousers or shorts." },
  },
  kurta_or_other_garment: {
    hs_code: "6211",
    candidates: ["6204", "6206", "6211"],
    auto: false,
    criteria: { what: "Kurta, kurti, kaftan, salwar set, lehenga or another woven garment that fits none of the other garment options." },
  },
  knitted_garment: {
    hs_code: null,
    candidates: ["6104", "6106", "6109", "6110"],
    auto: false,
    criteria: { what: "Any knitted or crocheted garment: T-shirt, sweater, cardigan, knit dress." },
  },
  none_of_these: {
    hs_code: null,
    auto: false,
    criteria: { what: "Not a textile product, a mixed set, or the description does not say enough to tell." },
  },
}

/** What the AI is shown. No id, no SKU, no price. */
export function buildAiState(f: CustomsProductFacts) {
  const weights = Array.from(
    new Set(f.variants.map((v) => variantGsm(v, f)).filter((g): g is number => g !== null))
  )
  return {
    title: f.title,
    description: norm(f.description).slice(0, 1200),
    material: f.material ?? null,
    product_type: f.type ?? null,
    categories: f.categories ?? [],
    tags: (f.tags ?? []).slice(0, 12),
    collection: f.collection ?? null,
    variants: f.variants.slice(0, 12).map((v) => [v.title, ...(v.option_values ?? [])].filter(Boolean).join(" / ")),
    sold_by_length: soldByLength(f),
    weights_gsm: weights,
  }
}

export function buildAiQuestion(): ChoiceQuestion {
  return {
    type: "choice",
    instructions:
      "Which kind of product is this, for an Indian customs (HS) classification? " +
      "Judge from what it IS, not from what it could be made into. " +
      "Cloth sold by length is fabric; a shawl, stole, scarf or garment is a finished piece even if it is unstitched. " +
      "If you cannot tell, answer none_of_these.",
    criteria: Object.fromEntries(Object.entries(AI_FAMILIES).map(([k, v]) => [k, v.criteria])),
  }
}

/** Turn the AI's pick into an outcome. Unknown family or none → null. */
export function interpretAiAnswer(
  f: CustomsProductFacts,
  answer: { choice?: string; confidence?: number } | null | undefined,
  writeThreshold = DEFAULT_AI_WRITE_THRESHOLD
): HsOutcome | null {
  const family = answer?.choice ? AI_FAMILIES[answer.choice] : undefined
  const score = Number(answer?.confidence)
  if (!family || answer?.choice === "none_of_these" || !Number.isFinite(score)) return null
  const source = `ai:${answer!.choice}`
  const pct = `${Math.round(score * 100)}%`

  if (answer!.choice === "cotton_fabric") {
    // Weight decides the heading; the AI path never writes a fabric code.
    const out = cottonByWeight(f, fibreShare(f, "cotton") === "yes", source)
    return {
      ...out,
      confidence: out.confidence === "high" ? "medium" : out.confidence,
      score: Math.min(score, out.score),
      reason: `AI (${pct}): cotton fabric. ${out.reason}`,
    }
  }

  // A finished-piece answer for something sold by length (or the reverse) is a
  // disagreement between the AI and the product's own facts: review it.
  const chapter = Number(digits(family.hs_code).slice(0, 2))
  const finishedPiece = chapter >= 61 && chapter <= 63
  const conflict = finishedPiece && soldByLength(f) && !wordsIn(nameText(f), MADE_UP_NOUNS).length
  const high = family.auto && !!family.hs_code && score >= writeThreshold && !conflict

  return {
    hs_code: family.hs_code,
    confidence: high ? "high" : score >= 0.6 ? "medium" : "low",
    score,
    source,
    reason:
      `AI (${pct}): ${answer!.choice!.replace(/_/g, " ")}.` +
      (conflict ? " But the product is sold by length, which says fabric." : "") +
      (!family.auto ? " This kind is never written without a person checking." : ""),
    ...(family.candidates ? { candidates: family.candidates } : {}),
  }
}

// ─── Material ───────────────────────────────────────────────────────────────

const MATERIAL_NAMES: Array<[RegExp, string]> = [
  [/\bpashmina\b/, "Pashmina"],
  [/\bcashmere\b/, "Cashmere"],
  [/\bmerino\b/, "Merino wool"],
  [/\b(wool|woolen|woollen)\b/, "Wool"],
  [/\b(silk|tussar|tussah|tasar|mulberry|eri|muga)\b/, "Silk"],
  [/\b(cotton|mulmul)\b/, "Cotton"],
  [/\b(linen|flax)\b/, "Linen"],
  [/\bjute\b/, "Jute"],
  [/\bhemp\b/, "Hemp"],
]

/** The material, when the title/description names exactly one fibre. */
export function extractMaterial(f: CustomsProductFacts): { value: string; reason: string } | null {
  const text = norm([f.title, f.description].join(" | "))
  const fibres = detectFibres(text)
  if (fibres.length !== 1 || fibres[0] === "synthetic" || BLEND_RE.test(text) || NOT_REAL_SILK_RE.test(text)) {
    return null
  }
  const hit = MATERIAL_NAMES.find(([re]) => re.test(text))
  if (!hit) return null
  return { value: hit[1], reason: `The title/description names one fibre only: ${hit[1].toLowerCase()}.` }
}

// ─── Origin ─────────────────────────────────────────────────────────────────

const FOREIGN_RE =
  /\bmade in (?!india\b)[a-z]|\bproduct of (?!india\b)[a-z]|\bimported\b|\b(italy|italian|japan|japanese|china|chinese|turkey|turkish|nepal|nepali|nepalese|bangladesh|bangladeshi|peru|peruvian|scotland|scottish|ireland|irish|egypt|egyptian|australia|australian|new zealand|france|french|england|english|british)\b/

/**
 * "in" only when BOTH hold:
 * - the seller is established in India: every partner behind the product (its
 *   owner, its drop-ship supplier) is known to be in India; or, for a product
 *   with no partner, every stock location behind its sales channels is;
 * - nothing in the text points abroad ("made in Italy", "imported", …).
 * A partner whose country is not on record blocks it: we do not guess.
 */
export function decideOrigin(f: CustomsProductFacts): { value: "in" | null; reason: string } {
  const text = fullText(f)
  const foreign = text.match(FOREIGN_RE)
  if (foreign) {
    return { value: null, reason: `The text mentions "${foreign[0].trim()}": origin is left for a person.` }
  }
  const partners = f.seller?.partners ?? []
  if (partners.length) {
    const unknown = partners.filter((p) => !p.country)
    if (unknown.length) {
      return { value: null, reason: `Partner ${unknown.map((p) => p.id).join(", ")} has no country on record.` }
    }
    const abroad = partners.filter((p) => norm(p.country) !== "in")
    if (abroad.length) {
      return { value: null, reason: `Partner ${abroad[0].id} is in ${String(abroad[0].country).toUpperCase()}, not India.` }
    }
    return { value: "in", reason: "The partner behind the product is in India and nothing says it is made elsewhere." }
  }
  const locs = (f.seller?.location_countries ?? []).map(norm).filter(Boolean)
  if (locs.length && locs.every((c) => c === "in")) {
    return { value: "in", reason: "Our own product, stocked only at India locations, and nothing says it is made elsewhere." }
  }
  return { value: null, reason: "No partner and no India-only stock location: the seller's country is not established." }
}

// ─── The plan for one product ───────────────────────────────────────────────

export type CustomsProposal = {
  status: "needs_review"
  hs_code: string | null
  confidence: number
  confidence_level: Confidence
  source: string
  reason: string
  candidates?: string[]
  variant_codes?: VariantCode[]
  /** Fingerprint of the facts it was made from; unchanged facts are not re-asked. */
  facts_hash: string
  proposed_at: string
}

export type VariantWrite = {
  variant_id: string
  level: Extract<HsCodeLevel, "variant" | "inventory_item">
  id: string
  hs_code: string
}

export type CustomsPlan = {
  product_id: string
  title: string
  /** Product-level fields to write. Only ever fields that are empty now. */
  writes: { hs_code?: string; origin_country?: string; material?: string }
  variant_writes: VariantWrite[]
  /** Set → store on `metadata.customs_proposal`. */
  proposal: CustomsProposal | null
  /** True → a stale proposal should be removed (the product now has a code). */
  clear_proposal: boolean
  /** One line per decision, in plain words: what and why. */
  reasons: Record<string, string>
  outcome: HsOutcome | null
}

/** Does this product need looking at? Missing product-level code or origin. */
export const needsCustomsFacts = (p: { hs_code?: unknown; origin_country?: unknown }): boolean =>
  empty(p.hs_code) || empty(p.origin_country)

/** Fingerprint of everything the decision reads. Ids of variants, never SKUs. */
export function factsHash(f: CustomsProductFacts, aiConfigured: boolean): string {
  const payload = JSON.stringify([
    f.title, f.description ?? "", f.material ?? "", f.type ?? "",
    [...(f.categories ?? [])].sort(), [...(f.tags ?? [])].sort(),
    f.metadata?.gsm ?? null, f.spec_gsm ?? null,
    f.variants
      .map((v) => [v.id, v.title ?? "", (v.option_values ?? []).join("|"), v.metadata?.gsm ?? null, v.hs_code ?? "", v.inventory_hs_code ?? ""])
      .sort(),
    aiConfigured,
  ])
  return createHash("sha1").update(payload).digest("hex").slice(0, 16)
}

/**
 * Where each exact variant code goes. Skips a variant that already resolves a
 * code. The inventory item is the home when the variant manages stock, unless
 * two variants sharing one item would need different codes — then the variant.
 */
export function planVariantWrites(f: CustomsProductFacts, codes: VariantCode[]): VariantWrite[] {
  const byId = new Map(f.variants.map((v) => [v.id, v]))
  const wantedByItem = new Map<string, Set<string>>()
  for (const c of codes) {
    const item = byId.get(c.variant_id)?.inventory_item_id
    if (item) wantedByItem.set(item, (wantedByItem.get(item) ?? new Set()).add(c.hs_code))
  }
  const out: VariantWrite[] = []
  const seenItems = new Set<string>()
  for (const c of codes) {
    const v = byId.get(c.variant_id)
    if (!v || !empty(v.hs_code) || !empty(v.inventory_hs_code)) continue
    const item = v.inventory_item_id
    if (v.manage_inventory && item && wantedByItem.get(item)?.size === 1) {
      if (seenItems.has(item)) continue
      seenItems.add(item)
      out.push({ variant_id: v.id, level: "inventory_item", id: item, hs_code: c.hs_code })
    } else {
      out.push({ variant_id: v.id, level: "variant", id: v.id, hs_code: c.hs_code })
    }
  }
  return out
}

export function planProductCustomsFacts(
  f: CustomsProductFacts,
  opts: {
    /** The AI's outcome, when rules were silent and the AI was asked. */
    ai?: HsOutcome | null
    aiConfigured?: boolean
    now?: Date
  } = {}
): CustomsPlan {
  const plan: CustomsPlan = {
    product_id: f.id,
    title: f.title,
    writes: {},
    variant_writes: [],
    proposal: null,
    clear_proposal: false,
    reasons: {},
    outcome: null,
  }
  const hasProposal = !!f.metadata?.[PROPOSAL_KEY]

  // HS code — only when the product has none.
  if (empty(f.hs_code)) {
    const outcome = classifyByRules(f) ?? opts.ai ?? null
    plan.outcome = outcome
    if (outcome?.confidence === "high" && outcome.hs_code) {
      plan.writes.hs_code = outcome.hs_code
      plan.variant_writes = planVariantWrites(f, outcome.variant_codes ?? [])
      plan.reasons.hs_code = `${outcome.source}: ${outcome.reason}`
      plan.clear_proposal = hasProposal
    } else {
      plan.proposal = {
        status: "needs_review",
        hs_code: outcome?.hs_code ?? null,
        confidence: outcome?.score ?? 0,
        confidence_level: outcome?.confidence ?? "low",
        source: outcome?.source ?? "none",
        reason:
          outcome?.reason ??
          (opts.aiConfigured
            ? "No rule covers this product and the AI could not place it."
            : "No rule covers this product and no AI classifier is switched on for it."),
        ...(outcome?.candidates ? { candidates: outcome.candidates } : {}),
        ...(outcome?.variant_codes?.length ? { variant_codes: outcome.variant_codes } : {}),
        facts_hash: factsHash(f, !!opts.aiConfigured),
        proposed_at: (opts.now ?? new Date()).toISOString(),
      }
      plan.reasons.proposal = plan.proposal.reason
    }
  } else if (hasProposal) {
    plan.clear_proposal = true // a person set the code; the proposal is done
  }

  // Origin — only when empty.
  if (empty(f.origin_country)) {
    const origin = decideOrigin(f)
    if (origin.value) plan.writes.origin_country = origin.value
    plan.reasons.origin_country = origin.reason
  }

  // Material — only when empty.
  if (empty(f.material)) {
    const material = extractMaterial(f)
    if (material) {
      plan.writes.material = material.value
      plan.reasons.material = material.reason
    }
  }

  return plan
}

/** Has this exact set of facts already been put up for review? */
export const proposalIsFresh = (f: CustomsProductFacts, aiConfigured: boolean): boolean => {
  const p = f.metadata?.[PROPOSAL_KEY]
  return !!p && empty(f.hs_code) && p.facts_hash === factsHash(f, aiConfigured)
}
