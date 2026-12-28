/**
 * Partner payment SUMMARY — paid / unpaid per inventory order and per work line.
 *
 * The ledger answers per PAYOUT ("this bill is part paid"). The question a
 * founder asks is per ORDER ("what's left on the November cloth?"), and two
 * facts the ledger cannot show sit in the gap:
 *   - an order that was received but never put on a payout is owed, yet adds
 *     nothing to the ledger's `outstanding`;
 *   - one payout can bill several orders, so its paid share has to be spread.
 *
 * Rules (pure; no I/O):
 *  1. A payout's covered money is exactly what the ledger says: the whole
 *     amount when its status is Paid, else `settled_amount` paid plus
 *     `credited_amount` credited. This fold never re-derives allocations, so it
 *     cannot disagree with the ledger about how much a bill has received.
 *  2. Inside one payout, money fills its lines OLDEST ORDER FIRST (by the
 *     inventory order's date; work lines after, by line id) — a cumulative
 *     payment adjusts each order in turn.
 *  3. Unbilled = EXACTLY what "Who to pay" and the create-payout screen offer:
 *     for goods, the payable route's `amount` (what arrived, by receipts); for
 *     work, finished runs priced by `defaultRunLineAmount`. One figure on every
 *     screen. `billable_up_to` is the most the write guard accepts now: goods
 *     that arrived plus their share of tax and shipping, less what is already claimed (#1712).
 *     Value not billable yet (goods not counted in) is `awaiting_receipt`,
 *     never owed.
 *  4. Money recorded straight against an order with no payout
 *     (`recorded_total`) is shown beside, never subtracted — the same rule as
 *     the payable route and the ledger: whether it discharges anything is a
 *     human's call.
 */

export type SummaryPayout = {
  submission_id: string
  status: string | null
  amount: number
  settled_amount?: number | null
  credited_amount?: number | null
}

export type SummaryItem = {
  id: string
  submission_id: string
  source_type?: string | null
  amount: number | string | null
  inventory_order_id?: string | null
  inventory_order_name?: string | null
  design_id?: string | null
  design_name?: string | null
  task_id?: string | null
  task_name?: string | null
  order_id?: string | null
  production_run_ids?: unknown
}

export type SummaryOrder = {
  inventory_order_id: string
  status: string | null
  currency_code: string | null
  order_date?: string | Date | null
  payable_ceiling: number | null
  ordered_total?: number | null
  /** What the payable route would bill right now (by receipts). */
  amount?: number
  receipts_total: number
  received_quantity: number
  claimed_total: number
  remaining: number | null
  /** The most a claim made now may ask for — what the write guard enforces (#1712). */
  billable_now?: number | null
  payable: boolean
  recorded_total?: number
}

export type PaymentState =
  | "paid"
  | "part_paid"
  | "unpaid"
  | "unbilled"
  | "awaiting_receipt"
  | "nothing_owed"

const round2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const EPS = 0.005

const stateOf = (r: {
  billed: number
  covered: number
  unbilled: number
  awaiting_receipt: number
  owed_now: number
}): PaymentState => {
  if (r.owed_now <= EPS) {
    if (r.billed > EPS) return "paid"
    return r.awaiting_receipt > EPS ? "awaiting_receipt" : "nothing_owed"
  }
  if (r.covered > EPS) return "part_paid"
  if (r.billed <= EPS && r.unbilled > EPS) return "unbilled"
  return "unpaid"
}

const workLabel = (it: SummaryItem): string => {
  if (it.design_name) return it.design_name
  if (it.task_name) return it.task_name
  const runs = Array.isArray(it.production_run_ids)
    ? (it.production_run_ids as unknown[]).map(String)
    : it.production_run_ids && typeof it.production_run_ids === "object"
      ? Object.values(it.production_run_ids as Record<string, unknown>)
          .flat()
          .map(String)
      : []
  if (runs.length) return `Run ${runs.join(", ")}`
  if (it.order_id) return `Order ${it.order_id}`
  return it.source_type || "Payout line"
}

export const foldPartnerPaymentSummary = (input: {
  payouts: SummaryPayout[]
  items: SummaryItem[]
  orders: SummaryOrder[]
  /**
   * Finished runs no payout bills yet, priced exactly as "Who to pay" and the
   * create-payout screen price them (`defaultRunLineAmount`), so all three
   * screens show one figure.
   */
  unbilled_runs?: Array<{ run_id: string; label: string; amount: number; completed_at?: string | null }>
  unallocated?: number
  ledger_outstanding?: number
}) => {
  const orderById = new Map(input.orders.map((o) => [o.inventory_order_id, o]))
  const orderTime = (id?: string | null) => {
    const d = id ? orderById.get(id)?.order_date : null
    const t = d ? new Date(d as any).getTime() : NaN
    return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER
  }

  const itemsBySubmission = new Map<string, SummaryItem[]>()
  for (const it of input.items) {
    const list = itemsBySubmission.get(it.submission_id) ?? []
    list.push(it)
    itemsBySubmission.set(it.submission_id, list)
  }

  type LineShare = {
    item: SummaryItem
    payout: SummaryPayout
    billed: number
    paid: number
    credited: number
  }
  const shares: LineShare[] = []

  for (const payout of input.payouts) {
    if (payout.status === "Rejected") continue
    const isPaid = payout.status === "Paid"
    let paidPool = isPaid ? num(payout.amount) : num(payout.settled_amount)
    let creditPool = isPaid ? 0 : num(payout.credited_amount)

    const lines = [...(itemsBySubmission.get(payout.submission_id) ?? [])].sort(
      (a, b) => {
        const ta = a.inventory_order_id ? orderTime(a.inventory_order_id) : Infinity
        const tb = b.inventory_order_id ? orderTime(b.inventory_order_id) : Infinity
        return ta === tb ? a.id.localeCompare(b.id) : ta - tb
      }
    )
    // A payout whose lines don't add up to its total (legacy rows) keeps the
    // gap visible as its own line, so the totals still equal the ledger.
    const linesTotal = lines.reduce((s, l) => s + num(l.amount), 0)
    const gap = round2(num(payout.amount) - linesTotal)
    if (gap > EPS) {
      lines.push({
        id: `${payout.submission_id}:unlined`,
        submission_id: payout.submission_id,
        source_type: "unlined",
        amount: gap,
      })
    }

    for (const item of lines) {
      const billed = round2(num(item.amount))
      const paid = round2(Math.min(paidPool, billed))
      paidPool = round2(paidPool - paid)
      const credited = round2(Math.min(creditPool, billed - paid))
      creditPool = round2(creditPool - credited)
      shares.push({ item, payout, billed, paid, credited })
    }
  }

  // ---- inventory orders -------------------------------------------------
  type OrderAgg = {
    billed: number
    paid: number
    credited: number
    payouts: Array<{ payout_id: string; status: string | null; billed: number; paid: number; credited: number }>
    name: string | null
  }
  const aggByOrder = new Map<string, OrderAgg>()
  const workShares: LineShare[] = []
  for (const s of shares) {
    const oid = s.item.inventory_order_id
    if (!oid) {
      workShares.push(s)
      continue
    }
    const agg =
      aggByOrder.get(oid) ??
      ({ billed: 0, paid: 0, credited: 0, payouts: [], name: s.item.inventory_order_name ?? null } as OrderAgg)
    agg.billed = round2(agg.billed + s.billed)
    agg.paid = round2(agg.paid + s.paid)
    agg.credited = round2(agg.credited + s.credited)
    agg.payouts.push({
      payout_id: s.payout.submission_id,
      status: s.payout.status,
      billed: s.billed,
      paid: s.paid,
      credited: s.credited,
    })
    aggByOrder.set(oid, agg)
  }

  const orderIds = new Set<string>([
    ...input.orders.map((o) => o.inventory_order_id),
    ...aggByOrder.keys(),
  ])

  const inventory_orders = [...orderIds]
    .map((id) => {
      const o = orderById.get(id)
      const agg = aggByOrder.get(id) ?? { billed: 0, paid: 0, credited: 0, payouts: [], name: null }
      const remaining = o?.remaining == null ? 0 : Math.max(0, num(o.remaining))
      // `unbilled` is EXACTLY what "Who to pay" and the create-payout screen
      // offer (`amount`: the goods that arrived, by receipts) — one figure on
      // every screen. `billable_up_to` is what the write guard would accept
      // now: the goods that arrived plus their share of tax and shipping (#1712).
      const unbilled = o?.payable ? round2(Math.max(0, num(o.amount))) : 0
      const billable_up_to = o?.payable
        ? round2(Math.max(num(o.billable_now), unbilled))
        : 0
      const awaiting_receipt = o ? round2(Math.max(0, remaining - billable_up_to)) : 0
      const covered = round2(agg.paid + agg.credited)
      const left_on_bills = round2(Math.max(0, agg.billed - covered))
      const owed_now = round2(left_on_bills + unbilled)
      const row = {
        inventory_order_id: id,
        name: agg.name,
        order_status: o?.status ?? null,
        order_date: o?.order_date ? new Date(o.order_date as any).toISOString() : null,
        currency: (o?.currency_code || "inr").toLowerCase(),
        value: o?.payable_ceiling ?? null,
        received_value: o ? round2(num(o.receipts_total)) : null,
        billed: agg.billed,
        paid: agg.paid,
        credited: agg.credited,
        left_on_bills,
        unbilled,
        billable_up_to,
        owed_now,
        awaiting_receipt,
        recorded_against_order: round2(num(o?.recorded_total)),
        payouts: agg.payouts,
      }
      return {
        ...row,
        state: stateOf({ billed: agg.billed, covered, unbilled, awaiting_receipt, owed_now }),
      }
    })
    .sort((a, b) => {
      const ta = a.order_date ? Date.parse(a.order_date) : Number.MAX_SAFE_INTEGER
      const tb = b.order_date ? Date.parse(b.order_date) : Number.MAX_SAFE_INTEGER
      return ta === tb ? a.inventory_order_id.localeCompare(b.inventory_order_id) : ta - tb
    })

  // ---- work (designs / tasks / runs / unlined) ----------------------------
  const billedWork = workShares.map((s) => {
    const covered = round2(s.paid + s.credited)
    const owed_now = round2(Math.max(0, s.billed - covered))
    return {
      line_id: s.item.id,
      kind: s.item.source_type ?? null,
      label: workLabel(s.item),
      design_id: s.item.design_id ?? null,
      task_id: s.item.task_id ?? null,
      run_id: null as string | null,
      payout_id: s.payout.submission_id as string | null,
      payout_status: s.payout.status,
      billed: s.billed,
      paid: s.paid,
      credited: s.credited,
      left_on_bills: owed_now,
      unbilled: 0,
      owed_now,
      state: stateOf({ billed: s.billed, covered, unbilled: 0, awaiting_receipt: 0, owed_now }),
    }
  })
  const unbilledWork = (input.unbilled_runs ?? [])
    .filter((r) => num(r.amount) > EPS)
    .map((r) => {
      const amount = round2(num(r.amount))
      return {
        line_id: `run:${r.run_id}`,
        kind: "run_unbilled",
        label: r.label,
        design_id: null,
        task_id: null,
        run_id: r.run_id as string | null,
        payout_id: null as string | null,
        payout_status: null as string | null,
        billed: 0,
        paid: 0,
        credited: 0,
        left_on_bills: 0,
        unbilled: amount,
        owed_now: amount,
        state: "unbilled" as PaymentState,
      }
    })
  const work = [...billedWork, ...unbilledWork]

  const sum = (rows: any[], k: string) => round2(rows.reduce((t, r) => t + num(r[k]), 0))
  const ordersTotals = {
    billed: sum(inventory_orders, "billed"),
    paid: sum(inventory_orders, "paid"),
    credited: sum(inventory_orders, "credited"),
    left_on_bills: sum(inventory_orders, "left_on_bills"),
    unbilled: sum(inventory_orders, "unbilled"),
    billable_up_to: sum(inventory_orders, "billable_up_to"),
    owed_now: sum(inventory_orders, "owed_now"),
    awaiting_receipt: sum(inventory_orders, "awaiting_receipt"),
  }
  const workTotals = {
    billed: sum(work, "billed"),
    paid: sum(work, "paid"),
    credited: sum(work, "credited"),
    left_on_bills: sum(work, "left_on_bills"),
    unbilled: sum(work, "unbilled"),
    owed_now: sum(work, "owed_now"),
  }

  return {
    inventory_orders,
    work,
    totals: {
      inventory_orders: ordersTotals,
      work: workTotals,
      /** On bills (payouts) still unpaid — equals the ledger's `outstanding`. */
      left_on_bills: round2(ordersTotals.left_on_bills + workTotals.left_on_bills),
      /** Received goods + finished runs no payout bills yet (as "Who to pay"). */
      unbilled: round2(ordersTotals.unbilled + workTotals.unbilled),
      /** The same, with tax/charges on fully received goods orders. */
      unbilled_up_to: round2(ordersTotals.billable_up_to + workTotals.unbilled),
      /** What the partner is owed today: left on bills + unbilled. */
      owed_now: round2(ordersTotals.owed_now + workTotals.owed_now),
      /** Ordered but not billable yet (not counted in) — not owed. */
      awaiting_receipt: ordersTotals.awaiting_receipt,
      /** Money paid to the partner that no bill has taken yet. */
      unallocated: round2(num(input.unallocated)),
      ledger_outstanding:
        input.ledger_outstanding == null ? null : round2(num(input.ledger_outstanding)),
    },
  }
}
