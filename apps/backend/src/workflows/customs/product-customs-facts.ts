import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { classify, resolveClassifiers } from "../../lib/ai/classify"
import { asChoice } from "../../lib/ai/typesafe"
import { nonEmptyCode } from "../../modules/shipping-providers/hs-code-resolution"
import { applyHsCodes, writeHsCode } from "./hs-codes"
import {
  AUTO_KEY,
  buildAiQuestion,
  buildAiState,
  classifyByRules,
  CUSTOMS_AI_SCOPE,
  DEFAULT_AI_WRITE_THRESHOLD,
  factsHash,
  interpretAiAnswer,
  needsCustomsFacts,
  planProductCustomsFacts,
  PROPOSAL_KEY,
  type CustomsPlan,
  type CustomsProductFacts,
  type HsOutcome,
} from "./product-customs-rules"

/**
 * Product customs facts — the container half.
 *
 * Reads products, asks the pure rules (`product-customs-rules.ts`) what to do,
 * asks the AI classifier only where the rules are silent, and writes through
 * the existing HS-code writers (`hs-codes.ts`). Shared by the maintenance job
 * `fill-product-customs-facts`, which is what the visual flow "Product customs
 * facts" runs.
 *
 * Two ways in:
 * - `productIds`: exactly those products (a product was created or updated);
 * - none: the next `limit` products, in id order from `cursor`, that miss a
 *   product-level HS code or origin and have not been checked as they stand.
 *
 * Every product looked at is stamped `metadata.customs_check = {hash, at}`. A
 * product whose facts have not changed since is skipped, so a batch run moves
 * on through the catalogue, the AI is not asked twice about the same text, and
 * the product-updated event our own write causes ends in a no-op.
 */

export const CHECK_KEY = "customs_check"
const PAGE = 100
const DEFAULT_LIMIT = 25
const MAX_LIMIT = 200
/** Most products one batch run will read while looking for work. */
const MAX_SCAN = 3000

const PRODUCT_FIELDS = [
  "id",
  "title",
  "description",
  "material",
  "hs_code",
  "origin_country",
  "metadata",
  "type.value",
  "categories.name",
  "tags.value",
  "collection.title",
  "sales_channels.id",
  // Linked-model alias, not `spec.*` (links/product-spec.ts).
  "product_spec.params",
  "partners.id",
  "partners.country_code",
  "partners.tax_id_type",
  "partners.stock_locations.address.country_code",
  "variants.id",
  "variants.title",
  "variants.hs_code",
  "variants.manage_inventory",
  "variants.metadata",
  "variants.options.value",
  // Dotted, never `*inventory_items` (see hs-codes.ts).
  "variants.inventory_items.inventory_item_id",
  "variants.inventory_items.inventory.id",
  "variants.inventory_items.inventory.hs_code",
]

const MISSING_FILTER = {
  $or: [
    { hs_code: null },
    { hs_code: "" },
    { origin_country: null },
    { origin_country: "" },
  ],
}

export type FillCustomsInput = {
  productIds?: string[]
  limit?: number
  cursor?: string
  dryRun: boolean
  /** Ask the AI classifier where rules are silent. Default true. */
  useAi?: boolean
  /** AI confidence needed to write a finished-piece code. Default 0.9. */
  aiWriteThreshold?: number
  /** Look again even at products already checked as they stand. */
  force?: boolean
}

export type CustomsChange = {
  entity: string
  id: string
  field?: string
  before?: unknown
  after?: unknown
  note?: string
}

export type CustomsInspection = {
  product_id: string
  title: string
  decision: "written" | "proposed" | "written_and_proposed" | "nothing_to_do" | "error"
  writes: CustomsPlan["writes"]
  variant_writes: number
  proposal: { hs_code: string | null; confidence: number; source: string } | null
  reasons: Record<string, string>
}

export type FillCustomsResult = {
  dry_run: boolean
  inspected: number
  /** Products where at least one field was (or would be) written. */
  written: number
  /** Products put up for review in THIS run. */
  proposed: number
  /** Products skipped because they were already checked as they stand. */
  already_checked: number
  nothing_to_do: number
  changes: CustomsChange[]
  inspections: CustomsInspection[]
  errors: Array<{ id: string; message: string }>
  next_cursor: string | null
  has_more: boolean
  ai: {
    configured: boolean
    asked: number
    answered: number
    input_tokens: number
    output_tokens: number
  }
}

const lower = (v: unknown): string | null => {
  const s = nonEmptyCode(v)
  return s ? s.toLowerCase() : null
}

/**
 * A partner's country, from the strongest fact on record: the billing country,
 * then a GSTIN (only India issues one), then their own warehouses when those
 * all sit in one country. Null when none of these says.
 */
export function partnerCountry(p: any): string | null {
  const direct = lower(p?.country_code)
  if (direct) return direct
  if (/gst/i.test(String(p?.tax_id_type ?? ""))) return "in"
  const locs = Array.from(
    new Set(
      ((p?.stock_locations ?? []) as any[])
        .map((l) => lower(l?.address?.country_code))
        .filter(Boolean) as string[]
    )
  )
  return locs.length === 1 ? locs[0] : null
}

/** PURE. One product row (+ looked-up seller facts) → the facts the rules read. */
export function toFacts(
  p: any,
  lookups: {
    partnersById?: Map<string, any>
    locationCountriesByChannel?: Map<string, string[]>
  } = {}
): CustomsProductFacts {
  const partners = new Map<string, { id: string; country: string | null }>()
  for (const partner of (p?.partners ?? []) as any[]) {
    if (partner?.id) partners.set(partner.id, { id: partner.id, country: partnerCountry(partner) })
  }
  // A drop-shipped product is MADE by its supplier, whoever lists it.
  const supplierId = nonEmptyCode(p?.metadata?.supplier_partner_id)
  if (supplierId && !partners.has(supplierId)) {
    const supplier = lookups.partnersById?.get(supplierId)
    partners.set(supplierId, { id: supplierId, country: supplier ? partnerCountry(supplier) : null })
  }

  const location_countries = Array.from(
    new Set(
      ((p?.sales_channels ?? []) as any[]).flatMap(
        (c) => lookups.locationCountriesByChannel?.get(c?.id) ?? []
      )
    )
  )

  return {
    id: p.id,
    title: p.title ?? "",
    description: p.description ?? null,
    material: p.material ?? null,
    hs_code: p.hs_code ?? null,
    origin_country: p.origin_country ?? null,
    type: p.type?.value ?? null,
    categories: ((p.categories ?? []) as any[]).map((c) => c?.name).filter(Boolean),
    tags: ((p.tags ?? []) as any[]).map((t) => t?.value).filter(Boolean),
    collection: p.collection?.title ?? null,
    metadata: p.metadata ?? null,
    spec_gsm: p.product_spec?.params?.gsm ?? null,
    variants: ((p.variants ?? []) as any[]).map((v) => {
      const link = ((v.inventory_items ?? []) as any[])[0]
      return {
        id: v.id,
        title: v.title ?? null,
        option_values: ((v.options ?? []) as any[]).map((o) => o?.value).filter(Boolean),
        hs_code: v.hs_code ?? null,
        manage_inventory: !!v.manage_inventory,
        inventory_item_id: link?.inventory?.id ?? link?.inventory_item_id ?? null,
        inventory_hs_code:
          ((v.inventory_items ?? []) as any[])
            .map((l) => nonEmptyCode(l?.inventory?.hs_code))
            .find(Boolean) ?? null,
        metadata: v.metadata ?? null,
      }
    }),
    seller: { partners: Array.from(partners.values()), location_countries },
  }
}

/** Fingerprint of the facts AND the seller's countries (a partner gaining a country re-opens origin). */
export const checkHash = (f: CustomsProductFacts, aiConfigured: boolean): string =>
  factsHash(
    {
      ...f,
      tags: [
        ...(f.tags ?? []),
        `hs:${f.hs_code ?? ""}`,
        `origin:${f.origin_country ?? ""}`,
        `seller:${JSON.stringify(f.seller)}`,
      ],
    },
    aiConfigured
  )

export const alreadyChecked = (f: CustomsProductFacts, aiConfigured: boolean): boolean =>
  f.metadata?.[CHECK_KEY]?.hash === checkHash(f, aiConfigured)

async function loadLookups(query: any, products: any[]) {
  const supplierIds = Array.from(
    new Set(
      products
        .map((p) => nonEmptyCode(p?.metadata?.supplier_partner_id))
        .filter(Boolean) as string[]
    )
  )
  const channelIds = Array.from(
    new Set(products.flatMap((p) => ((p?.sales_channels ?? []) as any[]).map((c) => c?.id)).filter(Boolean))
  )

  const partnersById = new Map<string, any>()
  if (supplierIds.length) {
    const { data } = await query.graph({
      entity: "partner",
      fields: ["id", "country_code", "tax_id_type", "stock_locations.address.country_code"],
      filters: { id: supplierIds },
    })
    for (const p of data ?? []) partnersById.set(p.id, p)
  }

  const locationCountriesByChannel = new Map<string, string[]>()
  if (channelIds.length) {
    const { data } = await query.graph({
      entity: "sales_channel",
      fields: ["id", "stock_locations.id", "stock_locations.address.country_code"],
      filters: { id: channelIds },
    })
    for (const c of data ?? []) {
      locationCountriesByChannel.set(
        c.id,
        // A location with no address counts as "unknown", which must block.
        ((c.stock_locations ?? []) as any[]).map((l) => lower(l?.address?.country_code) ?? "unknown")
      )
    }
  }
  return { partnersById, locationCountriesByChannel }
}

async function loadFacts(query: any, filters: Record<string, any>, pagination?: any) {
  const { data } = await query.graph({
    entity: "product",
    fields: PRODUCT_FIELDS,
    filters,
    ...(pagination ? { pagination } : {}),
  })
  const products = (data ?? []) as any[]
  const lookups = await loadLookups(query, products)
  return products.map((p) => toFacts(p, lookups))
}

/** The stamp + proposal + audit to store, merged over what the product holds. */
export function nextMetadata(
  f: CustomsProductFacts,
  plan: CustomsPlan,
  aiConfigured: boolean,
  now: Date
): Record<string, unknown> {
  const meta: Record<string, unknown> = { ...(f.metadata ?? {}) }
  const after: CustomsProductFacts = {
    ...f,
    hs_code: plan.writes.hs_code ?? f.hs_code,
    origin_country: plan.writes.origin_country ?? f.origin_country,
    material: plan.writes.material ?? f.material,
  }
  // Hash of the product AS IT WILL BE, so the event our write causes is a no-op.
  meta[CHECK_KEY] = { hash: checkHash(after, aiConfigured), at: now.toISOString() }

  if (plan.proposal) meta[PROPOSAL_KEY] = plan.proposal
  // `null`, not a missing key: correct whether the update replaces or merges.
  else if (plan.clear_proposal) meta[PROPOSAL_KEY] = null

  const wrote = Object.keys(plan.writes)
  if (wrote.length || plan.variant_writes.length) {
    const previous = (f.metadata?.[AUTO_KEY] ?? {}) as Record<string, unknown>
    meta[AUTO_KEY] = {
      ...previous,
      ...Object.fromEntries(
        wrote.map((field) => [
          field,
          {
            value: (plan.writes as any)[field],
            why: plan.reasons[field] ?? null,
            at: now.toISOString(),
          },
        ])
      ),
      ...(plan.variant_writes.length
        ? { variant_writes: plan.variant_writes.map(({ level, id, hs_code }) => ({ level, id, hs_code })) }
        : {}),
    }
  }
  return meta
}

function describe(plan: CustomsPlan): CustomsInspection {
  const wrote = Object.keys(plan.writes).length > 0 || plan.variant_writes.length > 0
  return {
    product_id: plan.product_id,
    title: plan.title,
    decision: wrote && plan.proposal ? "written_and_proposed" : wrote ? "written" : plan.proposal ? "proposed" : "nothing_to_do",
    writes: plan.writes,
    variant_writes: plan.variant_writes.length,
    proposal: plan.proposal
      ? { hs_code: plan.proposal.hs_code, confidence: plan.proposal.confidence, source: plan.proposal.source }
      : null,
    reasons: plan.reasons,
  }
}

export async function fillProductCustomsFacts(
  container: MedusaContainer,
  input: FillCustomsInput
): Promise<FillCustomsResult> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const now = new Date()
  const limit = Math.min(Math.max(Number(input.limit) || DEFAULT_LIMIT, 1), MAX_LIMIT)
  const threshold = Number(input.aiWriteThreshold) > 0 ? Number(input.aiWriteThreshold) : DEFAULT_AI_WRITE_THRESHOLD

  const aiConfigured =
    input.useAi !== false && (await resolveClassifiers(container, CUSTOMS_AI_SCOPE)).length > 0

  const result: FillCustomsResult = {
    dry_run: input.dryRun,
    inspected: 0,
    written: 0,
    proposed: 0,
    already_checked: 0,
    nothing_to_do: 0,
    changes: [],
    inspections: [],
    errors: [],
    next_cursor: null,
    has_more: false,
    ai: { configured: aiConfigured, asked: 0, answered: 0, input_tokens: 0, output_tokens: 0 },
  }

  // ── Pick the products ────────────────────────────────────────────────────
  const todo: CustomsProductFacts[] = []
  const ids = (input.productIds ?? []).filter(Boolean)
  if (ids.length) {
    for (const f of await loadFacts(query, { id: ids })) {
      if (!input.force && alreadyChecked(f, aiConfigured)) result.already_checked++
      else todo.push(f)
    }
  } else {
    let cursor = nonEmptyCode(input.cursor) ?? null
    let scanned = 0
    while (todo.length < limit && scanned < MAX_SCAN) {
      const page = await loadFacts(
        query,
        { ...MISSING_FILTER, ...(cursor ? { id: { $gt: cursor } } : {}) },
        { take: PAGE, order: { id: "ASC" } }
      )
      if (!page.length) {
        cursor = null
        break
      }
      for (const f of page) {
        scanned++
        cursor = f.id
        if (!input.force && alreadyChecked(f, aiConfigured)) result.already_checked++
        else todo.push(f)
        if (todo.length >= limit) break
      }
      if (page.length < PAGE && todo.length < limit) {
        cursor = null
        break
      }
    }
    result.next_cursor = cursor
    result.has_more = cursor !== null
  }

  // ── Decide and write, one product at a time ──────────────────────────────
  for (const f of todo) {
    result.inspected++
    try {
      // The AI is asked only for a missing code that no rule covers.
      let ai: HsOutcome | null = null
      let aiFailed = false
      if (aiConfigured && !nonEmptyCode(f.hs_code) && !classifyByRules(f)) {
        result.ai.asked++
        const answer = await classify(container, {
          scope: CUSTOMS_AI_SCOPE,
          state: buildAiState(f),
          questions: { family: buildAiQuestion() },
          timeoutMs: 15000,
        })
        const picked = asChoice(answer?.answers?.family)
        if (answer && picked) {
          result.ai.answered++
          result.ai.input_tokens += Number(answer.usage?.input_tokens ?? 0)
          result.ai.output_tokens += Number(answer.usage?.output_tokens ?? 0)
          ai = interpretAiAnswer(f, picked, threshold)
        } else {
          aiFailed = true
        }
      }

      const plan = planProductCustomsFacts(f, { ai, aiConfigured, now })
      const inspection = describe(plan)
      const wrote = Object.keys(plan.writes).length > 0 || plan.variant_writes.length > 0

      if (aiFailed) {
        // No answer is not "needs review". Leave it unstamped so the next run asks again.
        plan.proposal = null
        inspection.proposal = null
        inspection.reasons.ai = "The AI classifier did not answer; this product will be tried again."
        if (!wrote) inspection.decision = "nothing_to_do"
      }

      for (const field of Object.keys(plan.writes) as Array<keyof CustomsPlan["writes"]>) {
        result.changes.push({
          entity: "product",
          id: f.id,
          field,
          before: (f as any)[field] ?? null,
          after: plan.writes[field],
          note: `${f.title} — ${plan.reasons[field] ?? ""}`,
        })
      }
      for (const w of plan.variant_writes) {
        result.changes.push({
          entity: w.level,
          id: w.id,
          field: "hs_code",
          before: null,
          after: w.hs_code,
          note: `${f.title} — exact heading for variant ${w.variant_id}`,
        })
      }
      if (plan.proposal) {
        result.changes.push({
          entity: "product",
          id: f.id,
          field: `metadata.${PROPOSAL_KEY}`,
          before: f.metadata?.[PROPOSAL_KEY] ?? null,
          after: {
            hs_code: plan.proposal.hs_code,
            confidence: plan.proposal.confidence,
            source: plan.proposal.source,
            ...(plan.proposal.candidates ? { candidates: plan.proposal.candidates } : {}),
          },
          note: `${f.title} — NEEDS REVIEW: ${plan.proposal.reason}`,
        })
      }

      if (wrote) result.written++
      if (plan.proposal) result.proposed++
      if (!wrote && !plan.proposal) result.nothing_to_do++

      if (!input.dryRun) {
        if (plan.variant_writes.length) {
          const applied = await applyHsCodes(
            container,
            plan.variant_writes.map(({ level, id, hs_code }) => ({ level, id, hs_code }))
          )
          for (const r of applied.results.filter((x) => x.status !== "applied")) {
            result.errors.push({ id: r.id, message: `${r.level} code not written: ${r.reason ?? r.status}` })
          }
        }
        // One product update: the fields, the audit stamp and the check stamp.
        // An unanswered AI call writes its fields but no check stamp.
        // A complete product with nothing to clear is left untouched (no stamp).
        const idle = !wrote && !plan.proposal && !plan.clear_proposal && !needsCustomsFacts(f)
        if (!idle && (wrote || !aiFailed)) {
          const metadata = nextMetadata(f, plan, aiConfigured, now)
          if (aiFailed) delete metadata[CHECK_KEY]
          await writeHsCode(container, "product", f.id, { ...plan.writes, metadata })
        }
      }
      result.inspections.push(inspection)
    } catch (e: any) {
      result.errors.push({ id: f.id, message: e?.message ?? "Unknown error" })
      result.inspections.push({
        product_id: f.id,
        title: f.title,
        decision: "error",
        writes: {},
        variant_writes: 0,
        proposal: null,
        reasons: { error: e?.message ?? "Unknown error" },
      })
    }
  }

  // ── Read the rows back: a write that reports success may persist nothing ──
  if (!input.dryRun) {
    const expected = new Map(
      result.inspections
        .filter((i) => i.decision !== "error" && Object.keys(i.writes).length)
        .map((i) => [i.product_id, i.writes])
    )
    if (expected.size) {
      const { data } = await query.graph({
        entity: "product",
        fields: ["id", "hs_code", "origin_country", "material"],
        filters: { id: Array.from(expected.keys()) },
      })
      for (const row of data ?? []) {
        for (const [field, value] of Object.entries(expected.get(row.id) ?? {})) {
          if (row[field] !== value) {
            result.errors.push({
              id: row.id,
              message: `${field} reads back as ${JSON.stringify(row[field])}, expected ${JSON.stringify(value)}`,
            })
          }
        }
      }
    }
  }

  return result
}

export type CustomsReviewRow = {
  product_id: string
  title: string
  hs_code: string | null
  proposal?: unknown
  auto?: unknown
}

/**
 * The review list: products with an open proposal, and products this flow
 * wrote to (with what and why). Reads only.
 */
export async function listCustomsReview(
  container: MedusaContainer,
  input: { limit?: number } = {}
): Promise<{ proposals: CustomsReviewRow[]; written: CustomsReviewRow[]; scanned: number }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const limit = Math.min(Math.max(Number(input.limit) || 100, 1), 500)
  const proposals: CustomsReviewRow[] = []
  const written: CustomsReviewRow[] = []
  let cursor: string | null = null
  let scanned = 0
  while (scanned < MAX_SCAN * 2) {
    const { data } = await query.graph({
      entity: "product",
      fields: ["id", "title", "hs_code", "metadata"],
      filters: cursor ? { id: { $gt: cursor } } : {},
      pagination: { take: 200, order: { id: "ASC" } },
    })
    const page = (data ?? []) as any[]
    for (const p of page) {
      scanned++
      cursor = p.id
      const row = { product_id: p.id, title: p.title, hs_code: p.hs_code ?? null }
      const proposal = p.metadata?.[PROPOSAL_KEY]
      if (proposal && !nonEmptyCode(p.hs_code) && proposals.length < limit) {
        proposals.push({ ...row, proposal })
      }
      if (p.metadata?.[AUTO_KEY] && written.length < limit) {
        written.push({ ...row, auto: p.metadata[AUTO_KEY] })
      }
    }
    if (page.length < 200) break
  }
  return { proposals, written, scanned }
}
