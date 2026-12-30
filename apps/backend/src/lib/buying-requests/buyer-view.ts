import type { askForBuyer } from "../price-asks/buyer"
import { depositPayUrl } from "./create"

/** What the buyer's own page may show. Never staff notes, refund errors or ids of the payment. */
export function buyerRequestView(deposit: any, enquiry: any, price_ask: ReturnType<typeof askForBuyer> | null) {
  const replaced = deposit.refund_reason === "replaced"
  const unpaid = deposit.status === "awaiting_payment"
  return {
    id: enquiry.id as string,
    title: enquiry.title as string,
    message: enquiry.details ?? null,
    name: enquiry.for_customer_name ?? null,
    email: enquiry.for_customer_email ?? null,
    status: (unpaid ? (replaced ? "replaced" : "awaiting_deposit") : "sent") as "awaiting_deposit" | "replaced" | "sent",
    lines: ((enquiry.lines ?? []) as any[])
      .sort((a, b) => a.position - b.position)
      .map((l) => ({
        title: l.title,
        variant_title: l.variant_title ?? null,
        options: l.options ?? [],
        thumbnail: l.thumbnail ?? null,
        quantity: l.quantity,
        note: l.note ?? null,
      })),
    files: ((enquiry.files ?? []) as any[]).map((f) => ({ url: f.url, name: f.name, type: f.type })),
    deposit: {
      amount: Number(deposit.amount),
      currency_code: deposit.currency_code,
      // A refund that needs another try is still "on its way" for the buyer.
      status: deposit.status === "refund_failed" ? "refunding" : deposit.status,
      refund_due_at: deposit.refund_due_at ?? null,
      // A quote is on offer: the date above is when it runs out.
      quoted: deposit.quoted === true,
    },
    price_ask,
    pay_url: unpaid && !replaced ? depositPayUrl(deposit.payment_collection_id) : null,
  }
}
