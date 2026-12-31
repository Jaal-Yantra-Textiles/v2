/**
 * What a sample costs its producer and pays its maker, read for the screens
 * and again when the price is accepted. The sums are pure, in
 * modules/inventory_orders/lib/sample-price.ts.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { makingIn, pickedFabric, picksOne } from "../modules/design_inquiry/lib/fabric-options"
import { type RequestMaterial, piecesIn } from "../modules/design_inquiry/lib/sample"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { jytMaterialConfig, lineHeldQuantity, minimumAttachQuantity, priceJytMaterial, q6, unitCostFor, whyNotOffered } from "../modules/inventory_orders/lib/jyt-material"
import { r2 } from "../modules/inventory_orders/lib/paise"
import { billReleased, billSettledSoFar } from "../modules/inventory_orders/lib/purchase-bill"
import {
  fabricShare,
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
  /** What the sample uses of this fabric in all; 0 on a second line of the same fabric. */
  metres_used: number
  /** What is paid for: more than is used when a minimum applies or more was taken. */
  metres_billed: number
  /** The cost the maker's 10% is on: this sample's metres as billed. */
  share_on: number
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

/** Fabric JYT cannot hand out now. The price can be accepted; the producer is told first, and pays for it when it is here. */
export type SampleFabricWaiting = {
  inventory_item_id: string
  name: string
  metres_needed: number
  metres_ready: number
  price_per_metre: number
  /** What it will cost before JYT's fee and GST, at today's price. */
  cost: number
  /** As JYT has it on the fabric; null = not known. */
  wait_days: number | null
}

export type SamplePrice = {
  rule: SamplePriceRule
  fabric: SampleFabricLine[]
  /** Not in stock: in no total, but the maker's 10% on it is in the job. */
  fabric_waiting: SampleFabricWaiting[]
  /** Fabric JYT gives that is in no total: it waits (above), or its metres or price are not known. */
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

/** What each fabric is billed at for the sample, one figure per line. */
const fabricBilled = (p: Pick<SamplePrice, "fabric" | "fabric_waiting">) => [...p.fabric.map((f) => f.share_on), ...p.fabric_waiting.map((f) => f.cost)]

/** Fabric nobody can price now: without it the maker's 10% would be short. */
export const fabricWithoutPrice = (p: Pick<SamplePrice, "fabric_not_priced" | "fabric_waiting">) =>
  p.fabric_not_priced.filter((name) => !p.fabric_waiting.some((w) => w.name === name))

/** Metres of one JYT fabric this sample uses; null when the request does not say. */
export const sampleMetres = (inquiry: any, itemId: string): number | null => {
  const m = (inquiry?.facets?.materials ?? []).find((x: RequestMaterial) => x.source === "jyt" && x.inventory_item_id === itemId)
  const metres = q6(Number(m?.metres_per_piece ?? 0) * piecesIn(m, Number(inquiry?.facets?.quantity ?? 1)))
  return metres > 0 ? metres : null
}

/** The design's sample jobs that count: a cancelled one only when its pattern was made. Each with the maker who has it. */
async function sampleJobs(container: any, designId: string): Promise<any[]> {
  const jobs: any[] = (
    await container.resolve(ORDER_INVENTORY_MODULE).listPurchaseBillJobs(
      { design_id: designId },
      { relations: ["bill", "bill.payments", "bill.adjustments"], take: null }
    )
  ).filter((j: any) => isSamplePriced(j) && (j.status !== "cancelled" || j.pattern_kept_at))
  if (!jobs.length) return jobs
  // The job names its first maker; after a swap the run names the one who made it.
  const runIds = jobs.map((j) => j.production_run_id).filter(Boolean)
  const runs: any[] = runIds.length
    ? await container.resolve(PRODUCTION_RUNS_MODULE).listProductionRuns({ id: runIds }, { select: ["id", "partner_id"], take: null })
    : []
  return jobs.map((j) => ({ ...j, maker_id: runs.find((r) => r.id === j.production_run_id)?.partner_id ?? j.maker_partner_id, paid_since: paidSince(j) }))
}

/** Since when a job is the maker's to make; null while the producer has only accepted it. */
function paidSince(job: any): Date | null {
  const payments: any[] = job.bill?.payments ?? []
  if (job.status === "awaiting_payment" && !(billSettledSoFar(payments) > 0) && !(job.bill && billReleased(job.bill, payments, job.bill.adjustments ?? []))) return null
  const at = payments.map((p) => p.paid_at ?? p.waived_at).filter(Boolean).map((d) => new Date(d).getTime())
  return new Date(at.length ? Math.min(...at) : job.created_at)
}

/**
 * When this maker was last paid for a pattern of the design, other than
 * through this answer. An acceptance nobody paid made no pattern.
 */
const patternMadeAt = (jobs: any[], makerId: string, responseId: string): Date | null =>
  jobs
    .filter((j) => j.paid_since && jobPattern(j) > 0 && j.maker_id === makerId && j.design_inquiry_response_id !== responseId)
    .map((j) => j.paid_since as Date)
    .sort((a, b) => b.getTime() - a.getTime())[0] ?? null

/** Which sample request each line was taken for, by the answer it names. */
async function requestsOfLines(container: any, lines: any[], asks: any[]): Promise<Map<string, string>> {
  const out = new Map<string, string>(asks.flatMap((i) => (i.responses ?? []).map((r: any) => [r.id, i.id] as [string, string])))
  const other = Array.from(new Set(lines.map((l) => l.for_sample_response_id).filter((id) => id && !out.has(id))))
  if (!other.length) return out
  const rows: any[] = await container.resolve(DESIGN_INQUIRY_MODULE).listDesignInquiryResponses({ id: other }, { take: null })
  for (const r of rows) out.set(r.id, r.inquiry_id)
  return out
}

/** The materials as JYT lists them: their price and waiting days also when none is in stock. */
async function listedMaterials(container: any, itemIds: string[]): Promise<Map<string, any>> {
  if (!itemIds.length) return new Map()
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "raw_materials.unit_cost", "raw_materials.cost_currency", "raw_materials.unit_of_measure", "raw_materials.lead_time_days"],
    filters: { id: itemIds },
  })
  return new Map((data ?? []).map((i: any) => [i.id, [i.raw_materials].flat().filter(Boolean)[0]]))
}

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
  let stockUnread = false
  const [offers, lines, jobs] = await Promise.all([
    itemIds.length
      ? listJytOffers(container, input.producer_partner_id, { design_id: input.design_id }).catch((e: any) => {
          if (!input.show_without_stock) throw e
          stockUnread = true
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
  const requestOf = await requestsOfLines(container, lines as any[], asks)
  const listed = stockUnread ? new Map<string, any>() : await listedMaterials(container, itemIds)

  /** What was taken for this sample; then what the design took without naming a sample, unless another sample has it on its bill. */
  const linesFor = (i: any, r: any, itemId: string) => {
    const agreed = jobs.find((j) => j.design_inquiry_response_id === r.id && j.status !== "cancelled")
    const elsewhere = new Set(jobs.filter((j) => j.design_inquiry_response_id !== r.id).map((j) => j.bill_id))
    const usable = (lines as any[]).filter(
      (l) => l.inventory_item_id === itemId && !l.replaces_line_id && (!l.maker_partner_id || l.maker_partner_id === r.partner_id)
    )
    const own = usable.filter((l) => l.for_sample_response_id && requestOf.get(l.for_sample_response_id) === i.id)
    const open = usable.filter((l) => !l.for_sample_response_id && !elsewhere.has(l.bill_id))
    return [
      ...own.map((line) => ({ line, own: true, metres: Number(line.quantity) })),
      // On this sample's own bill it was cut for this sample; anywhere else only what is still there counts.
      ...open.map((line) => ({ line, own: false, metres: agreed && line.bill_id === agreed.bill_id ? Number(line.quantity) : lineHeldQuantity(line) })),
    ].filter((x) => x.metres > 0)
  }

  const fabricLines = (i: any, r: any, materials: RequestMaterial[], pieces: number) => {
    const fabric: SampleFabricLine[] = []
    const waiting: SampleFabricWaiting[] = []
    const unknown: string[] = []
    for (const m of jytOnly(i, materials)) {
      const itemId = m.inventory_item_id as string
      const used = q6(Number(m.metres_per_piece ?? 0) * piecesIn(m, pieces))
      if (!(used > 0)) {
        unknown.push(m.name)
        continue
      }
      const base = { inventory_item_id: itemId, name: m.name }
      let missing = used
      for (const { line, own, metres } of linesFor(i, r, itemId)) {
        if (missing <= 0) break
        const part = Math.min(metres, missing)
        const least = line.source === "earmark" ? 0 : minimumAttachQuantity({ unit: line.unit, available: metres }) ?? 0
        fabric.push({
          ...base,
          // All the sample uses is said once, on the fabric's first line.
          metres_used: missing === used ? used : 0,
          metres_billed: Number(line.quantity),
          // A roll taken for the whole order is not all this sample's.
          share_on: own ? Number(line.cost_amount) : r2(Math.min(metres, Math.max(part, least)) * Number(line.unit_cost)),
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
        missing = q6(missing - part)
      }
      if (missing <= 0) continue

      const mine = (offers as JytOffer[]).filter((o) => o.inventory_item_id === itemId)
      const here = mine.find((o) => o.source === "earmark" && o.holder_partner_id === r.partner_id && o.available_quantity >= missing)
      const offer = here ?? pickJytOffer(mine.filter((o) => o.source === "jyt_location"), {})
      if (!offer || offer.available_quantity < missing) {
        const raw = listed.get(itemId)
        const each = offer?.unit_cost ?? (raw && !whyNotOffered(raw) ? Number(raw.unit_cost) : null)
        unknown.push(m.name)
        if (each == null) continue
        // Billed the usual way once it is here: the smallest amount applies then too.
        const least = minimumAttachQuantity({ unit: raw?.unit_of_measure, available: missing + 1000 }) ?? 0
        waiting.push({
          ...base,
          metres_needed: missing,
          metres_ready: offer?.available_quantity ?? 0,
          price_per_metre: each,
          cost: r2(Math.max(missing, least) * each),
          wait_days: Number(raw?.lead_time_days) > 0 ? Number(raw.lead_time_days) : null,
        })
        continue
      }
      const least = here ? 0 : minimumAttachQuantity({ unit: offer.unit, available: offer.available_quantity }) ?? 0
      const billed = Math.max(missing, least)
      const { unit_cost } = unitCostFor({ unit_cost: offer.unit_cost, quantity: billed, pack: offer.pack, available: offer.available_quantity })
      const p = priceJytMaterial({ unit_cost, quantity: billed, fee_bps: cfg.fee_bps, gst_bps: cfg.gst_bps })
      fabric.push({
        ...base,
        metres_used: missing === used ? used : 0,
        metres_billed: billed,
        share_on: p.cost_amount,
        price_per_metre: unit_cost,
        cost: p.cost_amount,
        fee: p.fee_amount,
        gst: p.gst_amount,
        amount: p.amount,
        taken: false,
        line_id: null,
        location_id: here ? null : offer.location_id ?? null,
        earmark_id: here?.earmark_id ?? null,
        at_maker: !!here,
      })
    }
    return { fabric, waiting, unknown }
  }

  for (const i of asks) {
    const rule = ruleOnRequest(i)!
    const pieces = Number(i.facets?.quantity ?? 1)
    for (const r of i.responses ?? []) {
      const madeAt = patternMadeAt(jobs, r.partner_id, r.id)
      const agreed = r.accepted_at ? jobs.find((j) => j.design_inquiry_response_id === r.id && j.status !== "cancelled") : null
      const answered = r.verdict && r.verdict !== "cannot_make" && Number(r.indicative_price) > 0
      const priceIn = (materials: RequestMaterial[], itemId: string | null, isAgreed = !!agreed): SamplePrice => {
        const { fabric, waiting, unknown } = fabricLines(i, r, materials, pieces)
        const price: SamplePrice = { rule, fabric, fabric_waiting: waiting, fabric_not_priced: unknown, pattern_made_before: !!madeAt, job: null, total: null, options: null }
        if (!answered) return price
        // Once accepted it is what was agreed, whatever the fabric costs now.
        price.job = (isAgreed ? samplePriceOnJob(agreed) : null) ?? priceSampleJob({
          rule,
          making: makingIn(r, itemId).total,
          fabric_used: fabricBilled(price),
          pattern: patternCost({ rule, given: r.pattern_fee, given_at: r.pattern_fee_given_at, made_at: madeAt }),
          gst_bps: cfg.gst_bps,
        })
        price.total = unknown.length ? null : price.job.amount + fabric.reduce((s, f) => s + f.amount, 0)
        return price
      }
      if (!picksOne(i)) {
        out.set(r.id, priceIn(i.facets?.materials ?? [], null))
        continue
      }
      const materials = (i.facets?.materials ?? []) as RequestMaterial[]
      const picked = pickedFabric(i)
      const price: SamplePrice = picked
        ? priceIn([picked], picked.inventory_item_id as string)
        : { rule, fabric: [], fabric_waiting: [], fabric_not_priced: [], pattern_made_before: !!madeAt, job: null, total: null, options: null }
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
const makersLines = (p: Pick<SamplePrice, "fabric" | "fabric_waiting" | "rule" | "job" | "fabric_not_priced">) => ({
  /** A fabric has no price yet: its part of the extra is in none of these. */
  fabric_extra_to_come: fabricWithoutPrice(p).length > 0,
  /** The part of their extra that comes from the fabric; the rest is on their own price. */
  extra_on_fabric: fabricShare(fabricBilled(p), p.rule.maker_bps),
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

/**
 * A sample of this maker is paid, so its pattern is made: another accepted
 * sample of theirs that still asks for one, and is not paid, is taken back.
 * The producer then sees its price without the pattern and accepts again.
 */
export async function takeBackSecondPatterns(container: any, paidJob: any, producerId: string): Promise<string[]> {
  if (!(jobPattern(paidJob) > 0)) return []
  const jobs: any[] = await container.resolve(Modules.LOCKING).execute(
    // An acceptance being priced right now is waited for, then seen.
    [samplePatternLockKey(paidJob.design_id, paidJob.maker_partner_id)],
    () => sampleJobs(container, paidJob.design_id),
    { timeout: 15 }
  )
  const others = jobs.filter((j) => j.id !== paidJob.id && j.status !== "cancelled" && jobPattern(j) > 0 && j.maker_id === paidJob.maker_partner_id)
  const back: string[] = []
  for (const j of others.filter((x) => !x.paid_since)) {
    // Loaded here: that workflow starts paid jobs, which calls this.
    const { withdrawEstimateAcceptanceWorkflow } = require("../workflows/design-inquiries/withdraw-estimate-acceptance")
    await withdrawEstimateAcceptanceWorkflow(container).run({
      input: { producer_partner_id: producerId, design_id: j.design_id, inquiry_id: j.design_inquiry_id },
    })
    back.push(j.id)
  }
  // Both were paid at the same moment: money already in is a person's to move.
  if (others.some((x) => x.paid_since && x.paid_since.getTime() > new Date(paidJob.created_at).getTime())) {
    const { alertAdmin } = require("./payments/purchase-bill-payu")
    await alertAdmin(
      container,
      "One pattern may be paid twice",
      `Job ${paidJob.id}: another sample of design ${paidJob.design_id} at this maker was paid with a pattern too. Look at both bills.`
    )
  }
  return back
}
