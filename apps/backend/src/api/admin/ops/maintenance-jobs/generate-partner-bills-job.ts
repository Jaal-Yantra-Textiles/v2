import { z } from "@medusajs/framework/zod"

import { mailPartnerBill } from "../../../../lib/partner-bill-payment"
import { runPartnerBills } from "../../../../lib/partner-bill-run"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

const paramsSchema = z.object({
  /** Any date in the month AFTER the one to bill, e.g. 2027-01-01 bills Dec 2026. Default: today. */
  run_at: z
    .string()
    .optional()
    .transform((v) => (v ? new Date(v) : new Date()))
    .refine((d) => Number.isFinite(d.getTime()), "run_at must be a date"),
  partner_ids: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) =>
      (Array.isArray(v) ? v : String(v ?? "").split(","))
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  /** Also email each new bill with its PayU link (apply only). */
  send: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === "true"),
})

/**
 * #2732 — the monthly partner bill. Preview shows every paid-plan partner's
 * bill for the month before `run_at` (plan renewals + 15% on sales they
 * collected on their own account − offers − what JYT owes them). Apply saves
 * the bills; it sends nothing (the email + PayU link is a separate step).
 */
export const generatePartnerBillsJob: MaintenanceJob = {
  id: "generate-partner-bills",
  label: "Generate monthly partner bills",
  description:
    "For partners on a paid plan: bill the calendar month before run_at (default today). Each bill = plan renewals in that month (₹1,000 monthly; ₹10,000 yearly in its renewal month) + 15% on sales the partner collected on their own payment account − active offers (free months, % off fees, fixed off) − what JYT owes them (held back as a credit). One bill per partner per month; re-runs skip. Apply marks the fees invoiced and the offers used. Sends nothing unless send=true (apply only). Preview first.",
  params: [
    { name: "run_at", type: "string", required: false, description: "A date in the month after the one to bill (2027-01-01 bills Dec 2026). Default today." },
    { name: "partner_ids", type: "string", required: false, description: "Comma-separated partner ids (default: every paid-plan partner)" },
    { name: "send", type: "boolean", required: false, description: "On apply, also email each new bill with its PayU link (the monthly cron does this on the 1st)" },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const p = paramsSchema.parse(params ?? {})
    const r = await runPartnerBills(container, { runAt: p.run_at, dryRun: dry_run, partnerIds: p.partner_ids })
    const month = r.period.start.slice(0, 7)
    const mailed: Record<string, string> = {}
    if (!dry_run && p.send) {
      for (const row of r.rows) {
        if (row.action !== "created" || !row.bill_id) continue
        const m = await mailPartnerBill(container, row.bill_id)
        mailed[row.bill_id] = m.sent ? `mailed ${m.to?.join(", ")}` : `not mailed: ${m.reason}`
      }
    }
    const changes: MaintenanceChange[] = r.rows.map((row) => ({
      entity: "partner_bill",
      id: row.bill_id ?? row.partner_id,
      field: `${row.partner_name ?? row.partner_id} · ${month}`,
      before: null,
      after: row.bill
        ? {
            plan: row.bill.plan_amount,
            fees: row.bill.fees_amount,
            shipping: row.bill.shipping_amount,
            discount: row.bill.discount_amount,
            from_payouts: row.bill.deducted_amount,
            due_by_link: row.bill.amount_due,
            lines: row.bill.lines.map((l) => `${l.type === "discount" ? "−" : ""}₹${l.amount} ${l.label}`),
            skipped: row.bill.skipped,
          }
        : null,
      note: row.error ? `error: ${row.error}` : [row.action, row.bill_id ? mailed[row.bill_id] : null].filter(Boolean).join(" · "),
    }))
    const made = r.rows.filter((x) => x.action === (dry_run ? "would_create" : "created"))
    const due = made.reduce((s, x) => s + (x.bill?.amount_due ?? 0), 0)
    return {
      job_id: "generate-partner-bills",
      dry_run,
      applied: !dry_run,
      summary: `${dry_run ? "Would bill" : "Billed"} ${made.length} partner(s) for ${month}: ₹${Math.round(due * 100) / 100} by link; ${r.rows.length - made.length} skipped`,
      changes,
    }
  },
}
