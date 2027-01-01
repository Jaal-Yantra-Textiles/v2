import { formatMoneyFor } from "../../workflows/email/workflows/order-confirmation-email-lib"
import { BALANCE_WHEN_WORDS } from "./order-refund-email-vars"

/**
 * What the `order-credit-applied` email says (order #5022: a buyer paid A$30
 * outside the system and it was taken off what she owes). Pure, so the money
 * wording is unit-tested.
 *
 * What is still owed comes from the caller (the order's pending difference
 * read back AFTER the credit), never recomputed here.
 */

export const ORDER_CREDIT_APPLIED_TEMPLATE = "order-credit-applied"

export type CreditEmailVars = {
  customer_first_name: string
  order_display_id: string
  order_id: string
  order_email: string
  currency_code: string
  /** "AUD" — said beside the amount so a buyer never guesses the currency. */
  currency_upper: string
  /** This credit, formatted (A$30.00). */
  credit_amount: string
  /** Staff's short reason, e.g. "Paid A$30 directly by bank transfer". */
  reason: string
  /** Optional longer note to the buyer. Null renders no note block. */
  note: string | null
  /** Still owed after the credit, formatted. Null when nothing is owed. */
  amount_still_owed: string | null
  /** "when your order ships" … — set only when a later balance link will come. */
  balance_when: string | null
  /** Nothing more to pay. */
  paid_in_full: boolean
  partner_name: string
  business_url: string
  current_year: string
}

const firstNameOf = (order: any): string =>
  String(
    order?.customer?.first_name ||
      order?.shipping_address?.first_name ||
      order?.billing_address?.first_name ||
      (order?.email ? String(order.email).split("@")[0] : "") ||
      "there"
  ).trim()

export function buildCreditEmailVars(input: {
  order: any
  schedule?: any | null
  credit_amount: number
  /** What the order still owes after this credit, major units. */
  owed_after: number
  reason: string
  note?: string | null
  partner_name?: string | null
  business_url?: string
  now?: Date
}): CreditEmailVars {
  const { order } = input
  const currency = String(order?.currency_code || "INR").toLowerCase()
  const money = formatMoneyFor(currency)
  const owed = Math.round(Number(input.owed_after) * 100) / 100
  const owes = Number.isFinite(owed) && owed > 0.009
  const schedule = input.schedule ?? null
  // A later balance link only comes from a schedule whose balance is not raised yet.
  const balanceWhen =
    owes && schedule && String(schedule.balance_status ?? "not_due") === "not_due"
      ? BALANCE_WHEN_WORDS[String(schedule.balance_trigger ?? "dispatch")] ?? BALANCE_WHEN_WORDS.dispatch
      : null

  return {
    customer_first_name: firstNameOf(order),
    order_display_id: order?.display_id ? `#${order.display_id}` : order?.id || "",
    order_id: order?.id || "",
    order_email: order?.email || "",
    currency_code: currency,
    currency_upper: currency.toUpperCase(),
    credit_amount: money(Math.round(Number(input.credit_amount) * 100) / 100),
    reason: String(input.reason ?? "").trim(),
    note: String(input.note ?? "").trim() || null,
    amount_still_owed: owes ? money(owed) : null,
    balance_when: balanceWhen,
    paid_in_full: !owes,
    partner_name: String(input.partner_name ?? ""),
    business_url: input.business_url ?? "https://jaalyantra.com",
    current_year: String((input.now ?? new Date()).getFullYear()),
  }
}

// ---------------------------------------------------------------------------
// Order metadata records. Core's credit-line workflow drops a credit line's
// metadata (CREDIT_LINE_ADD copies only amount/reference/reference_id), so the
// reason and who applied it are kept on the order as well.
// ---------------------------------------------------------------------------

export const CREDITS_APPLIED_METADATA_KEY = "credits_applied"
export const CREDIT_EMAILS_METADATA_KEY = "credit_emails_sent"

export type CreditAppliedRecord = {
  credit_line_id: string | null
  amount: number
  currency_code: string
  reason: string
  applied_by: string | null
  applied_at: string
}

export type CreditEmailStamp = {
  credit_line_id: string | null
  to: string
  sent_at: string
}

const listAt = (metadata: any, key: string): any[] => {
  const raw = metadata?.[key]
  return Array.isArray(raw) ? raw.filter((x: any) => x && typeof x === "object") : []
}

/** The order's metadata with `entry` appended under `key`; every other key kept. */
export const appendOrderMetadata = (
  metadata: any,
  key: typeof CREDITS_APPLIED_METADATA_KEY | typeof CREDIT_EMAILS_METADATA_KEY,
  entry: CreditAppliedRecord | CreditEmailStamp
): Record<string, any> => {
  const base = metadata && typeof metadata === "object" ? { ...metadata } : {}
  base[key] = [...listAt(base, key), entry]
  return base
}
