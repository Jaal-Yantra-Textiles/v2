/**
 * One price for the finished design (founder, 2026-12-29): the fabric and the
 * maker's work on ONE bill. PURE: the accept workflow, the price the producer
 * is shown first, and the assistant's tool all use this, so what was shown is
 * what is asked.
 *
 * - Whole rupees, like every purchase bill. Each part is rounded once.
 * - Deposit: ALL of the fabric now, plus the deposit share of the making. The
 *   balance is the rest of the making and waits for the quality check. JYT
 *   never fronts fabric money.
 * - Nothing is re-priced: the parts are the amounts already frozen.
 */
import { BillMode, DEFAULT_DEPOSIT_PCT } from "./purchase-bill"

export type ClubbedPrice = {
  making: number
  fabric: number
  /** What the shared bill asks for in all. */
  total: number
  due_now: number
  balance: number
  payment_mode: BillMode
  deposit_pct: number | null
}

const whole = (v: unknown) => {
  const x = Math.round(Number(v))
  return Number.isFinite(x) ? Math.max(0, x) : 0
}

/** The deposit percent a bill is made with: 1 to 99, 50 when not said. */
export const depositPct = (pct?: number | null) =>
  Math.min(99, Math.max(1, Math.round(Number(pct ?? DEFAULT_DEPOSIT_PCT)) || DEFAULT_DEPOSIT_PCT))

export function clubbedPrice(input: {
  making: number | string
  fabric: Array<number | string>
  payment_mode?: BillMode | null
  deposit_pct?: number | null
}): ClubbedPrice {
  const making = whole(input.making)
  const fabric = input.fabric.reduce<number>((s, a) => s + whole(a), 0)
  const total = making + fabric
  const mode: BillMode = input.payment_mode ?? "deposit"
  if (mode === "full") {
    return { making, fabric, total, due_now: total, balance: 0, payment_mode: mode, deposit_pct: null }
  }
  const pct = depositPct(input.deposit_pct)
  const share = making > 0 ? Math.min(making, Math.max(1, Math.round((making * pct) / 100))) : 0
  const due = fabric + share
  return { making, fabric, total, due_now: due, balance: total - due, payment_mode: mode, deposit_pct: pct }
}

/** The finished price of one piece, to the paisa. Null when the pieces are not known. */
export function pricePerPiece(total: number, pieces: number | null | undefined): number | null {
  const n = Number(pieces)
  return Number.isFinite(n) && n > 0 ? Math.round((total / n) * 100) / 100 : null
}

// ─── What fabric may go on the shared bill ──────────────────────────────────

/** `unpaid` can be added. The rest is shown and never charged again here. */
export type FabricState = "unpaid" | "part_paid" | "paid" | "on_account"

export type DesignFabric = {
  /** What the producer ticks: one fabric line, or one unpaid bill of purchases (a bill moves whole). */
  key: string
  kind: "jyt_material" | "purchase"
  state: FabricState
  title: string
  seller: { id: string | null; name: string | null }
  /** Whole rupees. */
  amount: number
  /** The unpaid bill it sits on now; null for a purchase not billed yet. */
  bill_id: string | null
  material_ids: string[]
  purchase_ids: string[]
  /** JYT fabric already set aside for (or standing at) this maker: only they can use it. */
  maker: { id: string; name: string | null } | null
  /** False: the producer's own unpaid purchase that nothing ties to this design yet. */
  for_this_design: boolean
  expires_at?: string | Date | null
}

export const FABRIC_AT_OTHER_MAKER =
  "This fabric is already with another maker. Choose that maker, or ask JYT to move the fabric to the new maker first."
export const FABRIC_SOLD_BY_MAKER =
  "This fabric is sold by the same maker. Ask them to include it in their price, or pay for it on its own."
export const FABRIC_ALREADY_PAID = "This fabric is already paid for or on account, so it is not charged again."

/** PURE — why this fabric cannot go on this maker's bill, or null. */
export function fabricRefusal(f: Pick<DesignFabric, "state" | "maker" | "kind" | "seller">, makerId: string): string | null {
  if (f.state !== "unpaid") return FABRIC_ALREADY_PAID
  if (f.maker && f.maker.id !== makerId) return FABRIC_AT_OTHER_MAKER
  if (f.kind === "purchase" && f.seller.id === makerId) return FABRIC_SOLD_BY_MAKER
  return null
}
