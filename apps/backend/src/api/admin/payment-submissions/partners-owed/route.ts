import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { listPayableInventoryOrders } from "../../../../workflows/payment_submissions/lib/payable-inventory-orders"
import { listPayableRuns } from "../../../../workflows/payment_submissions/lib/payable-runs"
import { DROPSHIP_POINT_KEY } from "../../../../lib/dropship"
import { listPayableDropshipShipments } from "../../../../lib/dropship-supplier-pay"
import { JYT_LINK_MODULE } from "../../../../modules/jyt_link"
import { listStoreSaleSettlements } from "../../../../lib/seller-store-settlement"
import partnerStoresLink from "../../../../links/partner-stores-link"
import { readPartnerLedger } from "../../payments/partners/[id]/ledger/read-ledger"
import {
  comparePartnersOwed,
  isTestPartner,
  partnerNeedsAttention,
  summarizePartnerOwed,
  type PartnerOwedRow,
} from "./summarize"

/**
 * GET /admin/payment-submissions/partners-owed
 *
 * "Who to pay" (#2480): one row per partner we owe money to, most owed first.
 *
 * ## Why this exists
 *
 * No screen said who is owed. The payouts list shows payouts already RAISED,
 * newest first, and the create screen answers "what can I pay THIS partner
 * for" only once someone has already picked the partner. Raja Shawls' ₹4,400
 * waited because nothing put their name in front of anyone.
 *
 * ## Where the numbers come from
 *
 * 🔑 The SAME three answers the payout screens give, per partner — never a
 * re-derivation. `listPayableRuns` (the create screen's runs tab),
 * `listPayableInventoryOrders` (its goods tab) and `readPartnerLedger` (the
 * partner page's ledger). `summarizePartnerOwed` only adds them up; see it for
 * what is deliberately left OUT of the total.
 *
 * ## Cost
 *
 * ⚠️ It is every partner's payout screens at once — roughly a dozen reads per
 * partner. Partners are walked a few at a time so the request cannot take
 * every database connection (local Aiven has 20). A partner whose read fails
 * is reported as a failure row, not dropped: a partner missing from "who to
 * pay" reads as "owed nothing", which is the reading that leaves someone
 * unpaid.
 *
 * Query: `include_settled=true` also returns partners owed nothing;
 * `include_test=true` also returns partners marked `metadata.is_test` (#2815).
 */
const CONCURRENCY = 3

type FailedRow = { partner_id: string; partner_name: string | null; error: string }

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const includeSettled =
    String(
      (req.validatedQuery as any)?.include_settled ??
        (req.query as any)?.include_settled ??
        ""
    ).toLowerCase() === "true"

  const includeTest =
    String(
      (req.validatedQuery as any)?.include_test ?? (req.query as any)?.include_test ?? ""
    ).toLowerCase() === "true"

  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({
    entity: "partner",
    fields: ["id", "name", "handle", "status", "metadata"],
  })

  const all = ((partners || []) as any[]).filter(
    (p) => p?.id && (includeTest || !isTestPartner(p))
  )

  // #2732 — one read for every drop-ship point, so partners with none skip it.
  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "metadata"],
    pagination: { take: 2000 },
  })
  const dropshipSuppliers = new Set<string>(
    ((locations || []) as any[])
      .map((l) => (l?.metadata as any)?.[DROPSHIP_POINT_KEY])
      .filter(Boolean)
      .map(String)
  )
  // #3062 — makers who ship for a seller on a dedicated instance can be owed too, point or no point.
  try {
    const link: any = req.scope.resolve(JYT_LINK_MODULE)
    const shipped = await link.listLinkMakerOrders(
      { status: ["shipped", "delivered"], maker_paid_by: "jyt" },
      { select: ["maker_partner_id"], take: 5000 }
    )
    for (const o of shipped || []) if (o?.maker_partner_id) dropshipSuppliers.add(String(o.maker_partner_id))
  } catch {
    // No link module in this image: nothing to add.
  }
  // Only partners that own a store can be owed for a store sale.
  const { data: storeLinks } = await query.graph({
    entity: partnerStoresLink.entryPoint,
    fields: ["partner_id"],
  })
  const storeOwners = new Set<string>(
    ((storeLinks || []) as any[]).map((l) => l?.partner_id).filter(Boolean).map(String)
  )
  const rows: PartnerOwedRow[] = []
  const failed: FailedRow[] = []

  for (let i = 0; i < all.length; i += CONCURRENCY) {
    const batch = all.slice(i, i + CONCURRENCY)
    await Promise.all(
      batch.map(async (partner) => {
        const id = String(partner.id)
        try {
          const [runs, inventoryOrders, ledger, dropship, storeSales] = await Promise.all([
            listPayableRuns(req.scope, id),
            listPayableInventoryOrders(req.scope, id),
            readPartnerLedger(req.scope, id),
            // Only suppliers with a drop-ship point can be owed for one.
            dropshipSuppliers.has(id)
              ? listPayableDropshipShipments(req.scope, id)
              : Promise.resolve([]),
            storeOwners.has(id) ? listStoreSaleSettlements(req.scope, id) : Promise.resolve([]),
          ])
          rows.push(
            summarizePartnerOwed({ partner, runs, inventoryOrders, ledger, dropship, storeSales })
          )
        } catch (e: any) {
          failed.push({
            partner_id: id,
            partner_name: partner.name ?? null,
            error: String(e?.message || e),
          })
        }
      })
    )
  }

  const shown = (includeSettled ? rows : rows.filter(partnerNeedsAttention)).sort(
    comparePartnersOwed
  )

  const total_owed =
    Math.round(shown.reduce((acc, r) => acc + r.total_owed, 0) * 100) / 100

  return res.status(200).json({
    partners_owed: shown,
    count: shown.length,
    total_owed,
    /** Partners checked and owed nothing, when they are not listed. */
    settled_count: rows.length - shown.length,
    /** Partners whose numbers could not be read. Never read as "owed nothing". */
    failed,
    failed_count: failed.length,
  })
}
