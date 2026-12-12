import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sendPartnerText } from "../../workflows/whatsapp/send-partner-text"
import { createPartnerNotification } from "./create-partner-notification"

/**
 * #2732 — tell the PRODUCER what happened to materials they bought through us.
 *
 * Our quality check, a replacement and money going back used to tell the
 * producer nothing (the maker-QC flow in estimate-job-quality-check.ts always
 * did). Each notice goes to the partner app and to WhatsApp (as text inside
 * the 24-hour window, through the approved prose template outside it).
 *
 * Best-effort: the decision it reports has already been saved, so nothing here
 * throws. Each notice has a stable key, so a retried workflow cannot send it
 * twice.
 */

export type ProducerPurchaseNotice =
  | { kind: "qc_passed"; check_id: string }
  | { kind: "qc_failed_replace"; check_id: string; notes: string | null }
  | { kind: "qc_failed_partial_credit"; check_id: string; notes: string | null; amount: number }
  | { kind: "money_back"; credit_id: string; notes: string | null; amount: number }
  | { kind: "replacement_ordered"; replacement_id: string; supplier_name: string | null; try_number: number }

export type NoticeContext = {
  order_id: string
  /** What was bought, e.g. "Khadi 64 m, Matka silk 20 m". */
  materials: string
  currency_code: string | null
}

export type ComposedNotice = {
  title: string
  description: string
  whatsapp: string
  key: string
}

export const formatAmount = (amount: number, currency: string | null): string => {
  const code = (currency || "inr").toUpperCase()
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en", {
      style: "currency",
      currency: code,
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    return `${amount} ${code}`
  }
}

const reason = (notes: string | null) => (notes && notes.trim() ? ` What we found: ${notes.trim()}.` : "")

/** PURE — the words of each notice. Exported for unit tests. */
export function composeProducerPurchaseNotice(n: ProducerPurchaseNotice, ctx: NoticeContext): ComposedNotice {
  const what = ctx.materials || "your materials"
  switch (n.kind) {
    case "qc_passed":
      return {
        title: "Your materials passed our quality check",
        description: `${what}: checked and passed.`,
        whatsapp: `your materials (${what}) passed our quality check.`,
        key: `producer_purchase_qc:${n.check_id}`,
      }
    case "qc_failed_replace":
      return {
        title: "Your materials failed our quality check, we are replacing them",
        description: `${what}: did not pass.${reason(n.notes)} We will buy them again from another supplier with the money you already paid. You pay nothing more.`,
        whatsapp:
          `your materials (${what}) did not pass our quality check.${reason(n.notes)} ` +
          `We will buy them again from another supplier with the money you already paid. You pay nothing more.`,
        key: `producer_purchase_qc:${n.check_id}`,
      }
    case "qc_failed_partial_credit": {
      const amt = formatAmount(n.amount, ctx.currency_code)
      return {
        title: `Part of your materials failed our check: ${amt} off your bill`,
        description: `${what}: part did not pass.${reason(n.notes)} ${amt} comes off your bill.`,
        whatsapp: `part of your materials (${what}) did not pass our quality check.${reason(n.notes)} ${amt} comes off your bill.`,
        key: `producer_purchase_qc:${n.check_id}`,
      }
    }
    case "money_back": {
      const amt = formatAmount(n.amount, ctx.currency_code)
      return {
        title: `${amt} is coming back to you`,
        description: `${what}: we could not get you materials that pass our check.${reason(n.notes)} ${amt} will be returned to you by JYT.`,
        whatsapp: `we could not get your materials (${what}) to pass our check.${reason(n.notes)} ${amt} will be returned to you by JYT.`,
        key: `producer_purchase_money_back:${n.credit_id}`,
      }
    }
    case "replacement_ordered": {
      const from = n.supplier_name ? ` from ${n.supplier_name}` : ""
      return {
        title: "Replacement materials ordered",
        description: `${what}: we have ordered them again${from} (try ${n.try_number} of 2), with the money you already paid.`,
        whatsapp: `we have ordered your materials (${what}) again${from}, try ${n.try_number} of 2, with the money you already paid.`,
        key: `producer_purchase_replacement:${n.replacement_id}`,
      }
    }
  }
}

const portal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")

/** PURE — "Khadi 64 m, Matka silk 20 m" from order lines. Exported for tests. */
export function materialsSummary(lines: Array<{ material_name?: string | null; quantity?: number | null }>, max = 3): string {
  const parts = (lines || [])
    .filter((l) => l && l.material_name)
    .map((l) => (l.quantity ? `${l.material_name} ${Number(l.quantity)}` : String(l.material_name)))
  if (!parts.length) return ""
  return parts.length > max ? `${parts.slice(0, max).join(", ")} and ${parts.length - max} more` : parts.join(", ")
}

/**
 * Send one notice to the producer who bought this order. Best-effort; returns
 * why it did not send, for logs and tests.
 */
export async function notifyProducerOfPurchase(
  container: any,
  orderId: string,
  notice: ProducerPurchaseNotice
): Promise<{ sent: boolean; reason?: string }> {
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "inventory_orders",
      fields: ["id", "buyer_partner_id", "currency_code", "orderlines.material_name", "orderlines.quantity"],
      filters: { id: orderId },
    })
    const order = data?.[0]
    const producerId: string | null = order?.buyer_partner_id ?? null
    if (!producerId) return { sent: false, reason: "no producer on this order" }

    const msg = composeProducerPurchaseNotice(notice, {
      order_id: orderId,
      materials: materialsSummary(order.orderlines || []),
      currency_code: order.currency_code ?? null,
    })
    // A replacement is its own purchase in the producer's app.
    const linkId = notice.kind === "replacement_ordered" ? notice.replacement_id : orderId
    const url = `/orders/purchases/${linkId}`

    try {
      await createPartnerNotification(container, {
        partner_id: producerId,
        title: msg.title,
        description: msg.description,
        url,
        resource_type: "inventory_order",
        resource_id: linkId,
        trigger_type: msg.key.split(":")[0],
        idempotency_key: msg.key,
      } as any)
    } catch {
      /* best-effort */
    }
    try {
      await sendPartnerText(container, {
        partner_id: producerId,
        context_type: msg.key.split(":")[0],
        context_id: msg.key,
        compose: ({ greet_name }) => `Namaste ${greet_name}, ${msg.whatsapp} ${portal()}${url}`,
      })
    } catch {
      /* best-effort */
    }
    return { sent: true }
  } catch (e: any) {
    return { sent: false, reason: e?.message || String(e) }
  }
}
