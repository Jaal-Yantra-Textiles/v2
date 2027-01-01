/**
 * One price for the finished design (founder, 2026-12-29): the fabric ticked
 * plus the maker's work, on one bill. Pure. Mirrors the server's
 * `clubbed-bill.ts`; the server's figure is the one billed.
 */
export type FabricState = "unpaid" | "part_paid" | "paid" | "on_account"

export type DesignFabric = {
  /** One fabric line, or one unpaid bill of purchases (a bill moves whole). */
  key: string
  kind: "jyt_material" | "purchase"
  state: FabricState
  title: string
  seller: { id: string | null; name: string | null }
  amount: number
  material_ids: string[]
  purchase_ids: string[]
  for_this_design: boolean
}

export type FinishedQuote = {
  response_id: string
  request_id: string
  quantity: number | null
  making: number
  /** JYT's inspection, GST included. Absent on older servers. */
  inspection?: number
  /** A later stage has its own bill for the work only. */
  first_stage: boolean
  fabric: Array<{ key: string; can_add: boolean; reason: string | null }>
  fabric_total: number
  fabric_elsewhere: number
  finished_total: number
  per_piece: number | null
}

export type FinishedDesignPrice = {
  currency_code: string
  /** False: the fabric could not be read just now. */
  fabric_read: boolean
  fabric: DesignFabric[]
  quotes: FinishedQuote[]
}

export type PayMode = "deposit" | "full"

export type FabricRow = DesignFabric & { can_add: boolean; reason: string | null }

/** The fabric to list for one maker, what can be ticked first. */
export const fabricRows = (quote: FinishedQuote | undefined, fabric: DesignFabric[]): FabricRow[] =>
  (quote?.first_stage ? quote.fabric : [])
    .flatMap((q) => {
      const f = fabric.find((x) => x.key === q.key)
      return f ? [{ ...f, can_add: q.can_add, reason: q.reason }] : []
    })
    .sort((a, b) => Number(b.can_add) - Number(a.can_add) || Number(b.for_this_design) - Number(a.for_this_design))

/** Ticked to begin with: this design's own unpaid fabric. */
export const startTicked = (rows: FabricRow[]) => rows.filter((r) => r.can_add && r.for_this_design).map((r) => r.key)

const whole = (v: unknown) => Math.max(0, Math.round(Number(v)) || 0)

export const chosenPrice = (input: { making: number | null; pieces: number | null; rows: FabricRow[]; ticked: string[]; inspection?: number }) => {
  const making = whole(input.making)
  const inspection = whole(input.inspection)
  /** Paid the same way: a share now, the rest after the check. */
  const work = making + inspection
  const on = input.rows.filter((r) => r.can_add && input.ticked.includes(r.key))
  const fabric = on.reduce((s, r) => s + whole(r.amount), 0)
  const elsewhere = input.rows.filter((r) => !r.can_add && r.for_this_design).reduce((s, r) => s + whole(r.amount), 0)
  const total = work + fabric
  const share = work > 0 ? Math.max(1, Math.round(work / 2)) : 0
  const pieces = Number(input.pieces)
  return {
    making,
    inspection,
    fabric,
    /** Paid, or to be paid, on its own: part of the price per piece, never asked for here. */
    elsewhere,
    total,
    per_piece: pieces > 0 ? Math.round(((total + elsewhere) / pieces) * 100) / 100 : null,
    /** Deposit: all of the fabric, and half of the making and the inspection. */
    deposit_now: fabric + share,
    balance: work - share,
    ids: {
      ...(on.some((r) => r.material_ids.length) ? { jyt_material_line_ids: on.flatMap((r) => r.material_ids) } : {}),
      ...(on.some((r) => r.purchase_ids.length) ? { purchase_ids: on.flatMap((r) => r.purchase_ids) } : {}),
    },
  }
}
