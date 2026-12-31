/**
 * What JYT's paid inspection costs a producer (founder, 2026-12-31). PURE.
 *
 * - A sample: 1,000, whatever it costs.
 * - A full order: 5% of its first 1,00,000 and 3% of the part above, and never
 *   less than 1,000.
 *
 * "The order" is the makers' price and the fabric, before GST and courier.
 * GST goes on top of the fee. Every sum is in whole paise.
 */
import { paise } from "./paise"

/** GST on the inspection fee, in basis points (500 = 5%). The accountant's answer goes here, and nowhere else. */
export const JYT_INSPECTION_GST_BPS = 500

export const INSPECTION_RULE = {
  sample_paise: 1_000_00,
  /** 5% of the order up to this value… */
  low_bps: 500,
  low_up_to_paise: 1_00_000_00,
  /** …and 3% of the part above it. */
  high_bps: 300,
  least_paise: 1_000_00,
  /** Whether the order's value holds JYT's own fee on its fabric. */
  counts_jyt_fabric_fee: true as boolean,
} as const

export type InspectionPrice = {
  /** Makers' price and fabric, before GST and courier; null on a sample. */
  order_value: number | null
  /** The share taken of the order; null when no single share gives the fee: a sample, the least fee, or an order in both parts. */
  bps: number | null
  fee: number
  gst: number
  /** Payments are in whole rupees; never more than half a rupee either way. */
  rounding: number
  /** What the inspection puts on the bill: fee + GST + rounding. */
  amount: number
}

/** A share of whole paise, a half always up. Never through a fraction of a rupee. */
const shareOfPaise = (amount: number, bps: number): number => Math.floor((amount * bps + 5000) / 10000)

/** The fee before GST, in paise. `orderPaise` null = a sample. */
export function inspectionFeePaise(orderPaise: number | null): { fee: number; bps: number | null } {
  if (orderPaise === null) return { fee: INSPECTION_RULE.sample_paise, bps: null }
  const { low_bps, high_bps, low_up_to_paise, least_paise } = INSPECTION_RULE
  const above = Math.max(0, orderPaise - low_up_to_paise)
  const fee = above ? shareOfPaise(low_up_to_paise, low_bps) + shareOfPaise(above, high_bps) : shareOfPaise(orderPaise, low_bps)
  return fee > least_paise ? { fee, bps: above ? null : low_bps } : { fee: least_paise, bps: null }
}

/** `order_value` in rupees, or null for a sample. */
export function priceInspection(orderValue: number | null, gstBps: number = JYT_INSPECTION_GST_BPS): InspectionPrice {
  const order = orderValue === null ? null : paise(orderValue)
  const { fee, bps } = inspectionFeePaise(order)
  const gst = shareOfPaise(fee, gstBps)
  const whole = Math.floor((fee + gst + 50) / 100) * 100
  return {
    order_value: order === null ? null : order / 100,
    bps,
    fee: fee / 100,
    gst: gst / 100,
    rounding: (whole - fee - gst) / 100,
    amount: whole / 100,
  }
}

type InspectedJob = {
  inspection_location_id?: string | null
  inspection_order_value?: unknown
  inspection_bps?: number | null
  inspection_fee_amount?: unknown
  inspection_gst_amount?: unknown
  inspection_amount?: unknown
  inspection_waiting_since?: Date | string | null
  inspected_at?: Date | string | null
}

/** The pieces of this job go to JYT first. */
export const isInspected = (job: InspectedJob | null | undefined): boolean => !!job?.inspection_location_id

/** What the job's inspection put on the bill, 0 without one. */
export const inspectionOnBill = (job: InspectedJob | null | undefined): number => Number(job?.inspection_amount ?? 0)

/** The job ends: all of the inspection comes back while JYT has not inspected, none of it after. */
export const inspectionToReturn = (job: InspectedJob | null | undefined): number => (job?.inspected_at ? 0 : inspectionOnBill(job))

/** The inspection's price as it was agreed, or null. */
export function inspectionPriceOnJob(job: InspectedJob | null | undefined): InspectionPrice | null {
  if (!isInspected(job)) return null
  const fee = paise(Number(job!.inspection_fee_amount ?? 0))
  const gst = paise(Number(job!.inspection_gst_amount ?? 0))
  const amount = paise(inspectionOnBill(job))
  return {
    order_value: job!.inspection_order_value == null ? null : Number(job!.inspection_order_value),
    bps: job!.inspection_bps ?? null,
    fee: fee / 100,
    gst: gst / 100,
    rounding: (amount - fee - gst) / 100,
    amount: amount / 100,
  }
}

/** One thing measured: what it should be (when known) and what it is. */
export type Measurement = { what: string; asked: number | null; found: number; unit: string }

/** One report as the producer reads it. Who at JYT wrote it is not said. */
export type InspectionReport = {
  id: string
  result: "passed" | "failed"
  notes: string | null
  photos: string[]
  measurements: Measurement[]
  created_at: string | Date
}

export const isInspectionReport = (check: { outcome?: string | null } | null | undefined): boolean => check?.outcome === "inspection"

/** The inspection of a job as its producer and JYT see it; null when it has none. */
export function viewInspection(job: any) {
  const price = inspectionPriceOnJob(job)
  if (!price) return null
  const reports: InspectionReport[] = (job.checks ?? [])
    .filter(isInspectionReport)
    .sort((a: any, b: any) => +new Date(a.created_at) - +new Date(b.created_at))
    .map((c: any) => ({
      id: c.id,
      result: c.result,
      notes: c.notes ?? null,
      photos: Array.isArray(c.photos) ? c.photos : [],
      measurements: Array.isArray(c.measurements) ? c.measurements : [],
      created_at: c.created_at,
    }))
  return {
    price,
    /** The maker has finished and JYT's report is not in yet. */
    waiting_since: job.inspection_waiting_since ?? null,
    inspected_at: job.inspected_at ?? null,
    /** Oldest first; a second one follows a rework. */
    reports,
  }
}
