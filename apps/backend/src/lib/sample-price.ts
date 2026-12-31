/**
 * What a sample costs its producer and pays its maker, read for the screens
 * and again when the price is accepted. The sums are pure, in
 * modules/inventory_orders/lib/sample-price.ts.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { makingIn, pickedFabric } from "../modules/design_inquiry/lib/fabric-options"
import type { RequestMaterial } from "../modules/design_inquiry/lib/sample"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { jytMaterialConfig, minimumAttachQuantity, priceJytMaterial, q6, unitCostFor } from "../modules/inventory_orders/lib/jyt-material"
import {
  isSamplePriced,
  jobPattern,
  patternCost,
  patternRefusal,
  priceSampleJob,
  ruleOnRequest,
  samplePriceOnJob,
  type SampleJobPrice,
  type SamplePriceRule,
} from "../modules/inventory_orders/lib/sample-price"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { listJytOffers, pickJytOffer, type JytOffer } from "./jyt-materials"
import { estimateRequestLockKey } from "./sample-stage"

/** Two samples of one design accepted at one maker at the same moment pay for one pattern. */
export const samplePatternLockKey = (designId: string, makerId: string) => `sample-pattern:${designId}:${makerId}`

export type SampleFabricLine = {
  inventory_item_id: string
  name: string
  /** What the sample uses; the 20% is worked out on this. */
  metres_used: number
  /** What is paid for: more than is used when a minimum applies or more was taken. */
  metres_billed: number
  price_per_metre: number
  cost: number
  /** JYT's 10% on the fabric. */
  fee: number
  gst: number
  amount: number
  /** Already taken from JYT for this design, on a bill of its own. */
  taken: boolean
  /** The taken line, to put it on the sample's bill. */
  line_id: string | null
  /** Where this price takes it from, for taking exactly this. */
  location_id: string | null
  earmark_id: string | null
  at_maker: boolean
}

export type SamplePrice = {
  rule: SamplePriceRule
  fabric: SampleFabricLine[]
  /** Fabric JYT gives whose metres or price are not known: it is in none of the sums. */
  fabric_not_priced: string[]
  /** This maker already made the pattern of this design. */
  pattern_made_before: boolean
  /** Null until the maker gave a price. */
  job: SampleJobPrice | null
  /** Fabric and the job together, before courier. Null until everything is known. */
  total: number | null
  /** The producer picks one of these: each with its own price. Null on every other request. */
  options: (Omit<SamplePrice, "options"> & { inventory_item_id: string; name: string; picked: boolean })[] | null
}

const fabricUsed = (p: { fabric: SampleFabricLine[] }) =>
  p.fabric.reduce((sum, f) => sum + Math.round(f.metres_used * f.price_per_metre * 100) / 100, 0)

/** The design's sample jobs that count: a cancelled one only when its pattern was made. Each with the maker who has it. */
async function sampleJobs(container: any, designId: string): Promise<any[]> {
  const jobs: any[] = (
    await container.resolve(ORDER_INVENTORY_MODULE).listPurchaseBillJobs({ design_id: designId }, { take: null })
  ).filter((j: any) => isSamplePriced(j) && (j.status !== "cancelled" || j.pattern_kept_at))
  if (!jobs.length) return jobs
  // The job names its first maker; after a swap the run names the one who made it.
  const runIds = jobs.map((j) => j.production_run_id).filter(Boolean)
  const runs: any[] = runIds.length
    ? await container.resolve(PRODUCTION_RUNS_MODULE).listProductionRuns({ id: runIds }, { select: ["id", "partner_id"], take: null })
    : []
  return jobs.map((j) => ({ ...j, maker_id: runs.find((r) => r.id === j.production_run_id)?.partner_id ?? j.maker_partner_id }))
}

/** When this maker was last paid for a pattern of the design, other than through this answer. */
const patternMadeAt = (jobs: any[], makerId: string, responseId: string): Date | null =>
  jobs
    .filter((j) => jobPattern(j) > 0 && j.maker_id === makerId && j.design_inquiry_response_id !== responseId)
    .map((j) => new Date(j.created_at))
    .sort((a, b) => b.getTime() - a.getTime())[0] ?? null

/**
 * Each answer's price, by response id, for the sample requests that carry the
 * rule. A request without it is not in the map: it is priced as before.
 */
export async function readSamplePrices(
  container: any,
  input: {
    producer_partner_id: string
    design_id: string
    inquiries: any[]
    /** Only to show: when the stock cannot be read the fabric is named as not priced. Never when a price is agreed. */
    show_without_stock?: boolean
  }
): Promise<Map<string, SamplePrice>> {
  const out = new Map<string, SamplePrice>()
  const asks = input.inquiries.filter((i) => ruleOnRequest(i))
  if (!asks.length) return out

  // The fabric belongs to the first stage: a later one works on the pieces, so it is not counted twice.
  const jytOnly = (i: any, materials: RequestMaterial[]) => (i.after_inquiry_id ? [] : materials).filter((m) => m.source === "jyt" && m.inventory_item_id)
  const itemIds = Array.from(new Set(asks.flatMap((i) => jytOnly(i, i.facets?.materials ?? []).map((m) => m.inventory_item_id as string))))
  const [offers, lines, jobs] = await Promise.all([
    itemIds.length
      ? listJytOffers(container, input.producer_partner_id, { design_id: input.design_id }).catch((e: any) => {
          if (!input.show_without_stock) throw e
          container.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[sample-price] stock not read: ${e?.message ?? e}`)
          return [] as JytOffer[]
        })
      : ([] as JytOffer[]),
    itemIds.length
      ? container.resolve(ORDER_INVENTORY_MODULE).listPurchaseBillMaterials(
          {
            design_id: input.design_id,
            producer_partner_id: input.producer_partner_id,
            inventory_item_id: itemIds,
            status: ["awaiting_payment", "active"],
          },
          { take: null, order: { created_at: "DESC" } }
        )
      : ([] as any[]),
    sampleJobs(container, input.design_id),
  ])
  const cfg = jytMaterialConfig()
  const fabricLines = (i: any, r: any, materials: RequestMaterial[], pieces: number) => {
    const fabric: SampleFabricLine[] = []
    const unknown: string[] = []
    for (const m of jytOnly(i, materials)) {
      const used = q6(Number(m.metres_per_piece ?? 0) * pieces)
      const mine = (offers as JytOffer[]).filter((o) => o.inventory_item_id === m.inventory_item_id)
      const line = (lines as any[]).find(
        (l) =>
          l.inventory_item_id === m.inventory_item_id &&
          !l.replaces_line_id &&
          (!l.maker_partner_id || l.maker_partner_id === r.partner_id)
      )
      const here = mine.find((o) => o.source === "earmark" && o.holder_partner_id === r.partner_id && o.available_quantity >= used)
      const offer = here ?? pickJytOffer(mine.filter((o) => o.source === "jyt_location"), {})
      if (!(used > 0) || (!line && !offer)) {
        unknown.push(m.name)
        continue
      }
      const base = { inventory_item_id: m.inventory_item_id as string, name: m.name, metres_used: used }
      if (line) {
        fabric.push({
          ...base,
          metres_billed: Number(line.quantity),
          price_per_metre: Number(line.unit_cost),
          cost: Number(line.cost_amount),
          fee: Number(line.fee_amount),
          gst: Number(line.gst_amount),
          amount: Number(line.amount),
          taken: true,
          line_id: line.id,
          location_id: null,
          earmark_id: null,
          at_maker: line.source === "earmark",
        })
        continue
      }
      const least = here ? 0 : minimumAttachQuantity({ unit: offer!.unit, available: offer!.available_quantity }) ?? 0
      const billed = Math.max(used, least)
      const { unit_cost } = unitCostFor({ unit_cost: offer!.unit_cost, quantity: billed, pack: offer!.pack, available: offer!.available_quantity })
      const p = priceJytMaterial({ unit_cost, quantity: billed, fee_bps: cfg.fee_bps, gst_bps: cfg.gst_bps })
      fabric.push({
        ...base,
        metres_billed: billed,
        price_per_metre: unit_cost,
        cost: p.cost_amount,
        fee: p.fee_amount,
        gst: p.gst_amount,
        amount: p.amount,
        taken: false,
        line_id: null,
        location_id: here ? null : offer!.location_id ?? null,
        earmark_id: here?.earmark_id ?? null,
        at_maker: !!here,
      })
    }
    return { fabric, unknown }
  }

  for (const i of asks) {
    const rule = ruleOnRequest(i)!
    const pieces = Number(i.facets?.quantity ?? 1)
    for (const r of i.responses ?? []) {
      const madeAt = patternMadeAt(jobs, r.partner_id, r.id)
      const agreed = r.accepted_at ? jobs.find((j) => j.design_inquiry_response_id === r.id && j.status !== "cancelled") : null
      const answered = r.verdict && r.verdict !== "cannot_make" && Number(r.indicative_price) > 0
      const priceIn = (materials: RequestMaterial[], itemId: string | null, isAgreed = !!agreed): SamplePrice => {
        const { fabric, unknown } = fabricLines(i, r, materials, pieces)
        const price: SamplePrice = { rule, fabric, fabric_not_priced: unknown, pattern_made_before: !!madeAt, job: null, total: null, options: null }
        if (!answered) return price
        // Once accepted it is what was agreed, whatever the fabric costs now.
        price.job = (isAgreed ? samplePriceOnJob(agreed) : null) ?? priceSampleJob({
          rule,
          making: makingIn(r, itemId).total,
          fabric_used: fabricUsed(price),
          pattern: patternCost({ rule, given: r.pattern_fee, given_at: r.pattern_fee_given_at, made_at: madeAt }),
          gst_bps: cfg.gst_bps,
        })
        price.total = unknown.length ? null : price.job.amount + fabric.reduce((s, f) => s + f.amount, 0)
        return price
      }
      if (!i.pick_one_fabric) {
        out.set(r.id, priceIn(i.facets?.materials ?? [], null))
        continue
      }
      const materials = (i.facets?.materials ?? []) as RequestMaterial[]
      const picked = pickedFabric(i)
      const price: SamplePrice = picked
        ? priceIn([picked], picked.inventory_item_id as string)
        : { rule, fabric: [], fabric_not_priced: [], pattern_made_before: !!madeAt, job: null, total: null, options: null }
      // Alternatives, each with a price of its own; never added up. Once the maker has the job only the picked one is left.
      const options = agreed && agreed.status !== "awaiting_payment"
        ? null
        : materials.map((m) => {
            const { options: _none, ...own } = priceIn([m], m.inventory_item_id as string, !!agreed && m === picked)
            return { ...own, inventory_item_id: m.inventory_item_id as string, name: m.name, picked: m === picked }
          })
      out.set(r.id, { ...price, options })
    }
  }
  return out
}

/** For the MAKER: their own lines, never the fabric's price as such, JYT's half or the producer's total. */
const makersLines = (p: Pick<SamplePrice, "fabric" | "rule" | "job" | "fabric_not_priced">) => ({
  /** A fabric has no price yet: its part of the extra is in none of these. */
  fabric_extra_to_come: p.fabric_not_priced.length > 0,
  /** The part of their extra that comes from the fabric; the rest is on their own price. */
  extra_on_fabric: Math.round((fabricUsed(p) * p.rule.maker_bps) / 100) / 100,
  your_price: p.job?.making_amount ?? null,
  your_extra: p.job?.maker_extra_amount ?? null,
  pattern: p.job?.pattern_amount ?? null,
  you_receive: p.job?.maker_amount ?? null,
})

export const samplePriceForMaker = (p: SamplePrice | undefined) =>
  p
    ? {
        extra_percent: p.rule.maker_bps / 100,
        pattern_usual: p.rule.pattern_fee,
        pattern_made_before: p.pattern_made_before,
        ...makersLines(p),
        /** One per fabric the producer picks from, by its place in the list. */
        options: p.options?.map((o, option) => ({ option, name: o.name, ...makersLines(o) })) ?? null,
      }
    : null

/** Staff set what the pattern costs on one maker's answer, also above the usual. Only before it is accepted. */
export async function setSamplePatternFee(
  container: any,
  input: { inquiry_id: string; response_id: string; pattern_fee: number; user_id: string }
): Promise<void> {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  await container.resolve(Modules.LOCKING).execute(
    [estimateRequestLockKey(input.inquiry_id)],
    async () => {
      const [inquiry] = await service.listDesignInquiries({ id: input.inquiry_id }, { take: 1 })
      if (!ruleOnRequest(inquiry)) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This request has no separate pattern cost")
      }
      // The accept claims the answer with its own row lock, so this is one conditional write too.
      const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      const won = await pg.raw(
        `update design_inquiry_response set pattern_fee = ?, pattern_fee_given_at = now(), pattern_fee_set_by = ?, updated_at = now()
          where id = ? and inquiry_id = ? and accepted_at is null and deleted_at is null returning id`,
        [input.pattern_fee, input.user_id, input.response_id, input.inquiry_id]
      )
      if (!(won?.rows ?? []).length) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This price was already accepted, so its pattern cost can no longer change")
      }
    },
    { timeout: 10 }
  )
}

/** The maker's own figure with their answer: what to save. Left out = as it was; null = the usual again. */
export function patternFromMaker(inquiry: any, response: any, wanted: number | null | undefined, now: Date): Record<string, unknown> {
  const rule = ruleOnRequest(inquiry)
  if (!rule || wanted === undefined) return {}
  if (wanted === null) return { pattern_fee: null, pattern_fee_given_at: null, pattern_fee_set_by: null }
  const refusal = patternRefusal(rule, wanted, response.pattern_fee_set_by ? response.pattern_fee : null)
  if (refusal) throw new Error(refusal)
  return { pattern_fee: wanted, pattern_fee_given_at: now }
}
