import type { EstimateRequest, MakerEstimate, SampleOption, SamplePrice } from "../hooks/api/partner-estimate-requests"
import type { MakerSampleLines, MakerSamplePrice } from "../hooks/api/partner-inquiries"
import type { FabricRow } from "./finished-price"

/**
 * What a sample costs, line by line. Pure: the server works out every amount;
 * this only puts them in the order they are read, and sums nothing twice.
 */
type Priced = Omit<SamplePrice, "options">

const r2 = (v: number) => Math.round(v * 100) / 100

/** The price for the fabric chosen; without a choice of fabrics, the one price there is. */
export const priceFor = (price: SamplePrice, fabricId: string | null): Priced | SampleOption | null =>
  price.options ? price.options.find((o) => o.inventory_item_id === fabricId) ?? null : price

export type SampleLine = {
  key: "fabric" | "stitching" | "maker_extra" | "jyt_extra" | "pattern" | "gst" | "rounding"
  amount: number
  /** For the wording: metres, price per metre, percent, name. */
  values?: Record<string, string | number>
  /** On a fabric line: more metres are paid for than the sample uses. */
  metres_used?: number
}

/** Every line on the producer's side. They add up to fabric plus the job, exactly. */
export const sampleLines = (p: Priced): SampleLine[] => {
  if (!p.job) return []
  const { job } = p
  const total = r2(job.amount + p.fabric.reduce((s, f) => s + f.amount, 0))
  const lines: SampleLine[] = [
    ...p.fabric.map((f): SampleLine => ({
      key: "fabric",
      amount: f.cost,
      values: { name: f.name, metres: f.metres_billed, price: f.price_per_metre },
      ...(f.metres_used > 0 && f.metres_billed > f.metres_used ? { metres_used: f.metres_used } : {}),
    })),
    { key: "stitching", amount: job.making_amount },
    { key: "maker_extra", amount: job.maker_extra_amount, values: { percent: p.rule.maker_bps / 100 } },
    {
      key: "jyt_extra",
      amount: r2(job.jyt_fee_amount + p.fabric.reduce((s, f) => s + f.fee, 0)),
      values: { percent: p.rule.jyt_bps / 100 },
    },
    { key: "pattern", amount: job.pattern_amount },
    { key: "gst", amount: r2(job.jyt_fee_gst_amount + p.fabric.reduce((s, f) => s + f.gst, 0)) },
  ]
  const rounding = r2(total - lines.reduce((s, l) => s + l.amount, 0))
  return rounding ? [...lines, { key: "rounding", amount: rounding }] : lines
}

/** JYT fabric nobody has a price for; what only waits for stock is said on its own. */
export const withoutPrice = (p: Pick<Priced, "fabric_not_priced" | "fabric_waiting">): string[] =>
  p.fabric_not_priced.filter((name) => !p.fabric_waiting?.some((w) => w.name === name))

export const TAKE = "take:"

/**
 * The fabric rows of a sample's bill. Its own fabric that is not taken from
 * JYT yet is a row too: it is taken as the price is accepted. Fabric taken for
 * a choice that was not picked is left out.
 */
export const sampleRows = (rows: FabricRow[], price: SamplePrice, chosen: Priced | null): FabricRow[] => {
  const mine = new Set((chosen?.fabric ?? []).map((f) => f.line_id).filter(Boolean))
  const others = new Set((price.options ?? []).flatMap((o) => o.fabric.map((f) => f.line_id)).filter((id) => id && !mine.has(id)))
  return [
    ...rows.filter((r) => !r.material_ids.some((id) => others.has(id))),
    ...(chosen?.fabric ?? [])
      .filter((f) => !f.taken)
      .map((f): FabricRow => ({
        key: `${TAKE}${f.inventory_item_id}`,
        kind: "jyt_material",
        state: "unpaid",
        title: f.name,
        seller: { id: null, name: "JYT" },
        amount: f.amount,
        material_ids: [],
        purchase_ids: [],
        for_this_design: true,
        can_add: true,
        reason: null,
      })),
  ]
}

/** What the maker gets for a sample as they type. The server's own sum is the one that counts. */
export const makerSample = (
  price: MakerSamplePrice,
  typed: { making: number; pattern: number; option?: MakerSampleLines }
) => {
  const lines = typed.option ?? price
  const extra = r2(lines.extra_on_fabric + (typed.making * price.extra_percent) / 100)
  const pattern = price.pattern_made_before ? 0 : typed.pattern
  return { making: r2(typed.making), extra, pattern, receive: r2(typed.making + extra + pattern) }
}

/** The lowest and highest total of the fabrics to pick from; null while none is known. */
export const optionRange = (e: Pick<MakerEstimate, "sample_price">): [number, number] | null => {
  const totals = (e.sample_price?.options ?? []).map((o) => o.total).filter((v): v is number => v != null)
  return totals.length ? [Math.min(...totals), Math.max(...totals)] : null
}

/**
 * Can this JYT fabric, taken now, be paid on a sample's bill? Only while a
 * maker's price for a first-stage sample of it can still be accepted.
 */
export const fabricGoesWithSample = (requests: EstimateRequest[], itemId: string): boolean =>
  requests.some(
    (r) =>
      r.purpose === "sample" &&
      !r.cancelled_at &&
      !r.after_request_id &&
      !r.estimates.some((e) => e.accepted_at) &&
      r.estimates.some((e) => e.state === "firm" && !!e.sample_price) &&
      (!r.fabric_pick?.picked_id || r.fabric_pick.picked_id === itemId) &&
      (r.facets.materials ?? []).some((m) => m.source === "jyt" && m.inventory_item_id === itemId)
  )
