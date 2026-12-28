/**
 * Plan a correction of what an inventory order's lines RECEIVED (#1613).
 *
 * Pure: it decides, the maintenance job writes. The operator states the
 * correct received TOTAL per line; the plan is the delta row that brings the
 * typed receipts (`line_fulfillments`, summed) to that total. Stating totals,
 * not deltas, is what makes a second run a no-op.
 */

export type ReceiptCorrectionLine = {
  id: string
  quantity?: number | string | null
  price?: number | string | null
  material_name?: string | null
  line_fulfillments?: Array<{ quantity_delta?: number | string | null } | null> | null
}

export type PlannedReceiptCorrection = {
  line_id: string
  material_name: string | null
  ordered: number
  unit_price: number
  before: number
  after: number
  delta: number
  value_change: number
}

export type PartnerRecordLine = { order_line_id: string; quantity: number }

export type ReceiptCorrectionPlan =
  | {
      ok: true
      corrections: PlannedReceiptCorrection[]
      /** Lines named whose total already matches: nothing is written for them. */
      unchanged: string[]
      /** Σ value_change. */
      value_change: number
      /** What `metadata.partner_delivered_lines` becomes; null when not syncing. */
      partner_record_after: PartnerRecordLine[] | null
      partner_record_changes: boolean
    }
  | { ok: false; reason: string }

const EPSILON = 0.0001

const num = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/** Keep 4 decimals: deliveries are metres and kilograms, never finer. */
const round = (n: number): number => Math.round(n * 10000) / 10000

export const sumReceipts = (line: ReceiptCorrectionLine | null | undefined): number =>
  round(
    (line?.line_fulfillments || [])
      .filter((row) => row && row.quantity_delta != null)
      .reduce((sum, row) => sum + num(row!.quantity_delta), 0)
  )

/**
 * Parse `lineId=3,lineId2=32` (the job's params are scalars). Throws on a
 * malformed pair, a repeated line or a figure that is not a number.
 */
export function parseLineTotals(raw: string | null | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const pair of String(raw ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const at = pair.indexOf("=")
    const id = at > 0 ? pair.slice(0, at).trim() : ""
    const value = at > 0 ? pair.slice(at + 1).trim() : ""
    if (!id || value === "" || !Number.isFinite(Number(value))) {
      throw new Error(`"${pair}" is not <order line id>=<received total>`)
    }
    if (Object.prototype.hasOwnProperty.call(out, id)) {
      throw new Error(`line ${id} is named twice`)
    }
    out[id] = Number(value)
  }
  return out
}

const samePartnerRecord = (a: unknown, b: PartnerRecordLine[]): boolean => {
  const norm = (rows: unknown) =>
    (Array.isArray(rows) ? rows : [])
      .filter((r: any) => r && r.order_line_id)
      .map((r: any) => `${String(r.order_line_id)}=${round(num(r.quantity))}`)
      .sort()
      .join("|")
  return norm(a) === norm(b)
}

export function planReceiptCorrection(input: {
  orderlines: ReceiptCorrectionLine[] | null | undefined
  metadata: Record<string, unknown> | null | undefined
  totals: Record<string, number>
  sync_partner_record: boolean
}): ReceiptCorrectionPlan {
  const lines = (input.orderlines || []).filter(Boolean)
  const byId = new Map(lines.map((l) => [String(l.id), l]))
  const named = Object.keys(input.totals)

  if (!named.length && !input.sync_partner_record) {
    return { ok: false, reason: "nothing to do: name at least one line total, or set sync_partner_record" }
  }

  const corrections: PlannedReceiptCorrection[] = []
  const unchanged: string[] = []

  for (const lineId of named) {
    const line = byId.get(lineId)
    if (!line) {
      return { ok: false, reason: `line ${lineId} does not belong to this order` }
    }
    const after = round(num(input.totals[lineId]))
    if (after < 0) {
      return { ok: false, reason: `line ${lineId}: a received total cannot be negative (${after})` }
    }
    const before = sumReceipts(line)
    const delta = round(after - before)
    if (Math.abs(delta) < EPSILON) {
      unchanged.push(lineId)
      continue
    }
    const unitPrice = num(line.price)
    corrections.push({
      line_id: lineId,
      material_name: line.material_name ?? null,
      ordered: num(line.quantity),
      unit_price: unitPrice,
      before,
      after,
      delta,
      value_change: round(delta * unitPrice),
    })
  }

  let partnerRecordAfter: PartnerRecordLine[] | null = null
  let partnerRecordChanges = false
  if (input.sync_partner_record) {
    const afterByLine = new Map(corrections.map((c) => [c.line_id, c.after]))
    partnerRecordAfter = lines
      .map((l) => {
        const id = String(l.id)
        return { order_line_id: id, quantity: afterByLine.get(id) ?? sumReceipts(l) }
      })
      .filter((r) => r.quantity > 0)
    partnerRecordChanges = !samePartnerRecord(
      (input.metadata || {}).partner_delivered_lines,
      partnerRecordAfter
    )
  }

  return {
    ok: true,
    corrections,
    unchanged,
    value_change: round(corrections.reduce((s, c) => s + c.value_change, 0)),
    partner_record_after: partnerRecordAfter,
    partner_record_changes: partnerRecordChanges,
  }
}
