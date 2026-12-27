/**
 * #3090 — the seller's JYT network switches, on their DEDICATED store.
 *
 * GET  /partners/jyt-network
 * POST /partners/jyt-network   { share_products?: boolean, report_sales?: boolean }
 *
 * share_products: show my products on JYT's pages, linking back to my store.
 * report_sales:   report sales that came from JYT links. JYT sends buyers
 *                 only while this is on.
 *
 * Only on a dedicated store (or one joined to JYT by the link): on JYT's
 * shared server this answers 404.
 * A change is told to JYT straight away (and again by the 10-minute link job
 * if JYT could not be reached).
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { isStoreInstance } from "../../../lib/instance-profile"
import { isLinkConfigured } from "../../../lib/jyt-link"
import { syncSharedProducts } from "../../../lib/jyt-link-share-products"
import { networkSettings, networkView, saveNetworkSettings, sendNetworkStatus } from "../../../lib/jyt-network"
import { getPartnerFromAuthContext } from "../helpers"
import type { PartnerJytNetworkBody } from "./validators"

const guard = async (req: AuthenticatedMedusaRequest) => {
  // A dedicated store (store profile), or any server joined to JYT by the
  // link (the same test the store's link code uses). JYT's own server is
  // neither: it holds no link key.
  if (!isStoreInstance() && !isLinkConfigured()) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "JYT network settings are only on a dedicated store.")
  }
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await guard(req)
  res.json({ jyt_network: networkView(await networkSettings(req.scope), isLinkConfigured()) })
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerJytNetworkBody>, res: MedusaResponse) => {
  await guard(req)
  const body = req.validatedBody as PartnerJytNetworkBody
  const row = await networkSettings(req.scope)
  const change: Record<string, boolean> = {}
  if (typeof body.share_products === "boolean") change.share_products = body.share_products
  if (typeof body.report_sales === "boolean") change.report_sales = body.report_sales
  if (Object.keys(change).length) await saveNetworkSettings(req.scope, row.id, change)

  // Tell JYT now; a failure is shown to the seller and retried by the job.
  await sendNetworkStatus(req.scope, { force: true })
  await syncSharedProducts(req.scope).catch(() => undefined)

  // Read the row back: the answer is what is stored, not what was asked for.
  res.json({ jyt_network: networkView(await networkSettings(req.scope), isLinkConfigured()) })
}
