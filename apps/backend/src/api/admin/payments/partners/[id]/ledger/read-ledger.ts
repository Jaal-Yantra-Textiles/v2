import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import PartnerCreditLink from "../../../../../../links/partner-credit-link"
import PartnerPaymentMethodsLink from "../../../../../../links/partner-payment-methods-link"
import PartnerPaymentsLink from "../../../../../../links/partner-payments-link"
import SubmissionPaymentLink from "../../../../../../links/submission-payment-link"
import { INTERNAL_PAYMENTS_MODULE } from "../../../../../../modules/internal_payments"
import { PAYMENT_REPORTS_MODULE } from "../../../../../../modules/payment_reports"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../../../../../modules/payment_submissions"
import type PaymentSubmissionsService from "../../../../../../modules/payment_submissions/service"
import { foldPartnerLedger, mergePaymentSources } from "./fold"

/**
 * Read one partner's whole money record and fold it — the answer behind
 * `GET /admin/payments/partners/:id/ledger`. See that route for why a payment
 * is read from four homes.
 *
 * 🔑 A function, not a route body, because "Who to pay" (#2480) needs the same
 * `outstanding` for every partner, and a second reader that knew fewer homes
 * would report money already moved as still owed.
 */
export const readPartnerLedger = async (
  container: MedusaContainer,
  partner_id: string
) => {
  const submissionsService: PaymentSubmissionsService = container.resolve(
    PAYMENT_SUBMISSIONS_MODULE
  )

  const submissions = (await submissionsService.listPaymentSubmissions({
    partner_id,
  })) as any[]

  const submissionIds = submissions.map((s) => s.id)

  const items = submissionIds.length
    ? ((await submissionsService.listPaymentSubmissionItems({
        submission_id: submissionIds,
      })) as any[])
    : []

  /**
   * The partner's `internal_payments`, from every home they can live in.
   *
   * Each pass is best-effort: a partner with no link rows of a given kind is
   * the normal case, and a graph hiccup on one source must not turn a panel
   * that CAN answer the payout question into an error. Losing one source
   * understates `recorded`; throwing loses the whole ledger.
   */
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  /**
   * The three homes, collected here and unioned by `mergePaymentSources` below.
   * The partner source is listed FIRST so a payment recorded on the partner
   * keeps that provenance; the order and submission sources only fill in
   * `inventory_order_id` / `submission_id` on a row already present.
   */
  const sources: Array<{ rows: any[]; attribution?: Record<string, any> }> = []

  // ── 1. through the PARTNER link ──────────────────────────────────────────
  try {
    const { data } = await query.graph({
      entity: PartnerPaymentsLink.entryPoint,
      fields: [
        "internal_payments.*",
        "internal_payments.paid_to.*",
        "internal_payments.attachments.*",
      ],
      filters: { partner_id },
    })
    sources.push({
      rows: (data || []).map((r: any) => r?.internal_payments).filter(Boolean),
    })
  } catch {
    // A graph hiccup must not turn a panel that CAN answer the payout question
    // into an error.
  }

  /**
   * ⚠️ The order's display name comes from the submission ITEMS, not from the
   * order: `inventory_orders` has no name or number column at all. A field the
   * query cannot fetch would have read `null` forever without erroring.
   */
  const orderNames = new Map<string, string>()
  for (const item of items) {
    if (item.inventory_order_id && item.inventory_order_name) {
      orderNames.set(String(item.inventory_order_id), item.inventory_order_name)
    }
  }

  /**
   * ── 2. through the INVENTORY ORDER link ────────────────────────────────
   *
   * 🔴 The #1710 defect. Scoped to the orders this PARTNER owns — reached
   * through the partner, since `inventory_orders` has no partner column.
   *
   * ⚠️ `partner.inventory_orders` is a LIST link, so the orders arrive nested,
   * and `internal_payments` on each is itself a to-many that can arrive as a
   * bare object rather than an array when a single row matches.
   */
  try {
    const { data } = await query.graph({
      entity: "partner",
      fields: [
        "id",
        "inventory_orders.id",
        "inventory_orders.internal_payments.*",
        "inventory_orders.internal_payments.paid_to.*",
        "inventory_orders.internal_payments.attachments.*",
      ],
      filters: { id: partner_id },
    })
    const orders = ((data || [])[0]?.inventory_orders || []) as any[]
    for (const order of Array.isArray(orders) ? orders : [orders]) {
      if (!order?.id) continue
      const raw = order.internal_payments
      const rows = !raw ? [] : Array.isArray(raw) ? raw : [raw]
      sources.push({
        rows: rows.filter(Boolean),
        attribution: {
          inventory_order_id: String(order.id),
          inventory_order_name: orderNames.get(String(order.id)) ?? null,
        },
      })
    }
  } catch {
    // Same reason as above: an incomplete panel beats a broken one.
  }

  /**
   * ── 2b. the SAME orders, reached in ONE hop ──────────────────────────────
   *
   * 🔴 Belt and braces, and not paranoia. 2a traverses
   * `partner → inventory_orders → internal_payments` — TWO link hops across
   * three modules — and that resolved nothing in the integration environment
   * while working on production. A traversal that returns no rows is
   * indistinguishable from an order with no payments, so the failure is silent
   * and the panel reports INR 0 recorded: the exact defect this route exists to
   * fix, reintroduced by the query shape used to fix it.
   *
   * This is the query `/admin/inventory-orders/:id/payments` has always used —
   * `inventory_orders` filtered by id, ONE hop to `internal_payments` — over
   * the orders the submission LINES name. Those are precisely the orders a
   * payout bills, so it covers every case that can raise a double-pay warning.
   *
   * ⚠️ It does NOT replace 2a: an order with no payout names no line, so only
   * the partner traversal can find money sitting on it (Solanki's INR 9,800).
   * The union dedupes by payment id, so running both costs nothing.
   */
  const linedOrderIds = [...orderNames.keys()]
  const claimedOrderIds = Array.from(
    new Set([
      ...linedOrderIds,
      ...items.map((i) => i.inventory_order_id).filter(Boolean).map(String),
    ])
  )

  if (claimedOrderIds.length) {
    try {
      const { data } = await query.graph({
        entity: "inventory_orders",
        fields: [
          "id",
          "internal_payments.*",
          "internal_payments.paid_to.*",
          "internal_payments.attachments.*",
        ],
        filters: { id: claimedOrderIds },
      })
      for (const order of (data || []) as any[]) {
        if (!order?.id) continue
        const raw = order.internal_payments
        const rows = !raw ? [] : Array.isArray(raw) ? raw : [raw]
        sources.push({
          rows: rows.filter(Boolean),
          attribution: {
            inventory_order_id: String(order.id),
            inventory_order_name: orderNames.get(String(order.id)) ?? null,
          },
        })
      }
    } catch {
      // Same reason again.
    }
  }

  /**
   * ── 3. through the SUBMISSION link ─────────────────────────────────────
   *
   * The payout a payment explicitly settles. Empty until
   * `linkPaymentToSubmissionsStep` has run for a payment, which is the point:
   * it is the fact a human states, not one this route infers.
   */
  if (submissionIds.length) {
    try {
      /**
       * 🔴 Read through the LINK'S ENTRY POINT, not by traversing from
       * `payment_submission`.
       *
       * `entity: "payment_submission", fields: ["payments.*"]` returns the
       * submissions with NO `payments` key — silently, with no error. Two
       * successful link writes and a 200 from `/settles` still read back as
       * `paid: 0`, which is the same class of silent-absence this whole issue
       * is about, and it is what made the link look unwritable for months.
       *
       * The entry-point form is what source 1 above uses (`PartnerPaymentsLink`)
       * and what every working link read in this codebase uses. Same shape,
       * same direction: filter on one side's id, select the other side.
       */
      const { data } = await query.graph({
        entity: SubmissionPaymentLink.entryPoint,
        fields: [
          "payment_submission_id",
          "internal_payments.*",
          "internal_payments.paid_to.*",
          "internal_payments.attachments.*",
        ],
        filters: { payment_submission_id: submissionIds },
      })
      for (const row of (data || []) as any[]) {
        const raw = row?.internal_payments
        const rows = !raw ? [] : Array.isArray(raw) ? raw : [raw]
        sources.push({
          rows: rows.filter(Boolean),
          attribution: { submission_id: String(row.payment_submission_id) },
        })
      }
    } catch {
      // The other two homes still answer.
    }
  }

  /**
   * ── 4. through the PAYMENT METHOD (`paid_to`) ───────────────────────────
   *
   * 🔴 #1712 defect 4, and the same class as #1710 one link over. A payment
   * carries `paid_to` — the bank account or wallet it was sent to — and that
   * method is linked to the partner who owns it. Six of 35 production payments
   * (52,974) carry ONLY that association: no partner link, no order link, no
   * submission link. Five of them map to a partner (47,974), so `recorded`
   * under-reported by that much and Devdaru's ledger read 46,000 where the
   * truth is 54,974.
   *
   * The money was always attributable. The ledger simply had no path to it —
   * which reads as "this partner was not paid", the reading that pays someone
   * a second time.
   *
   * ⚠️ Listed LAST so it only ever fills in rows the other three homes missed.
   * A payment reached through the partner keeps that provenance; this one adds
   * nothing but its own existence, which is exactly what was missing.
   *
   * ⚠️ The method must belong to THIS partner. Scoped through the link, never
   * by reading `paid_to` and trusting it — a method is shared by nothing today,
   * but a read that assumed so would attribute another partner's money here.
   */
  try {
    const { data: methodRows } = await query.graph({
      entity: PartnerPaymentMethodsLink.entryPoint,
      fields: ["internal_payment_details.id"],
      filters: { partner_id },
    })
    const methodIds = (methodRows || [])
      .map((r: any) => r?.internal_payment_details?.id)
      .filter(Boolean)
      .map(String)

    if (methodIds.length) {
      const internalPayments: any = container.resolve(INTERNAL_PAYMENTS_MODULE)
      const rows = (await internalPayments.listPayments(
        { paid_to_id: methodIds },
        { relations: ["paid_to", "attachments"] }
      )) as any[]
      sources.push({ rows: (rows || []).filter(Boolean) })
    }
  } catch {
    // Same reason as every source above: an incomplete panel beats a broken
    // one. Losing this source understates `recorded`, which is the state this
    // block exists to fix — it cannot invent money that is not there.
  }

  const payments = mergePaymentSources(sources)

  /**
   * The reconciliations for THESE submissions.
   *
   * ⚠️ Scoped by `reference_id`, deliberately not by `partner_id`. The column
   * exists on the model but nothing guarantees the 5 historical rows carry it,
   * and a filter on a field that is null on the very rows it must find would
   * silently return none — leaving each of those payouts rendered beside a
   * second entry for the same money.
   */
  let reconciliations: any[] = []
  if (submissionIds.length) {
    try {
      const reportsService: any = container.resolve(PAYMENT_REPORTS_MODULE)
      reconciliations = (await reportsService.listPaymentReconciliations({
        reference_type: "payment_submission",
        reference_id: submissionIds,
      })) as any[]
    } catch {
      reconciliations = []
    }
  }

  /**
   * ── The partner's credits (#1712) ───────────────────────────────────────
   *
   * Money already given that no payout consumed. Read here so that a credit a
   * human APPLIED to a payout actually reduces what that payout still claims —
   * without this the fold would compute `credited: 0` forever and the apply
   * route would stamp a decision no screen honoured. A guard reading a field
   * the query never fetched is dead, and this is the query that fetches it.
   *
   * ⚠️ Through the LINK'S ENTRY POINT: `partner_credit` has no partner column.
   *
   * Best-effort, like every other source above. Losing credits understates
   * `credited` and so OVERSTATES `outstanding` — the safe direction: it can
   * make us look at a claim that is already discharged, never hide one.
   */
  let credits: any[] = []
  try {
    const { data } = await query.graph({
      entity: PartnerCreditLink.entryPoint,
      fields: ["partner_credit.*"],
      filters: { partner_id },
    })
    credits = (data || []).map((r: any) => r?.partner_credit).filter(Boolean)
  } catch {
    credits = []
  }

  /**
   * ── Named shares of split payments (#2523) ──────────────────────────────
   *
   * Read by PAYOUT id, so only shares against this partner's own payouts come
   * back. Best-effort like the sources above: without them a split payment
   * falls back to oldest-first, which moves money between this partner's
   * payouts but never changes `paid` in total.
   */
  let allocations: any[] = []
  if (submissionIds.length) {
    try {
      const paymentsService: any = container.resolve(INTERNAL_PAYMENTS_MODULE)
      allocations = (await paymentsService.listPaymentAllocations({
        payment_submission_id: submissionIds,
      })) as any[]
    } catch {
      allocations = []
    }
  }

  const { entries, totals, payments: paymentList } = foldPartnerLedger({
    submissions,
    items,
    payments,
    reconciliations,
    credits,
    allocations,
  })

  return { entries, payments: paymentList, totals, count: entries.length }
}
