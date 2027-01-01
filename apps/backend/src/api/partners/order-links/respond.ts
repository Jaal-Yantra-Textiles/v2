import { MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { findPartnerOrderLink, viewPartnerOrderLink } from "../../../lib/partner-order-link"

/**
 * One action of the no-sign-in order link: find the link, do it, answer with
 * the order as it is now. A refusal the partner can read (already confirmed,
 * expired, a missing reason) answers with its sentence and the fresh order, so
 * the page shows what is true and never a raw error.
 */
export async function actOnOrderLink(req: any, res: MedusaResponse, act: (link: any) => Promise<unknown>) {
  const link = await findPartnerOrderLink(req.scope, req.params.token)
  res.setHeader("Cache-Control", "no-store")
  // The action may have changed the link row itself (Ship takes its one booking).
  const fresh = () => findPartnerOrderLink(req.scope, req.params.token)
  try {
    await act(link)
  } catch (e: any) {
    const type = e?.type
    const status = type === MedusaError.Types.INVALID_DATA ? 400 : type === MedusaError.Types.NOT_ALLOWED || type === MedusaError.Types.CONFLICT ? 409 : null
    if (!status) throw e
    return res.status(status).json({ message: e.message, link: await viewPartnerOrderLink(req.scope, await fresh()) })
  }
  res.json({ link: await viewPartnerOrderLink(req.scope, await fresh()) })
}

/** A read behind the link (couriers, prices). A refusal the partner can read answers with its sentence. */
export async function readOrderLink(req: any, res: MedusaResponse, read: (link: any) => Promise<Record<string, any>>) {
  const link = await findPartnerOrderLink(req.scope, req.params.token)
  res.setHeader("Cache-Control", "no-store")
  try {
    res.json(await read(link))
  } catch (e: any) {
    const type = e?.type
    const status = type === MedusaError.Types.INVALID_DATA ? 400 : type === MedusaError.Types.NOT_ALLOWED || type === MedusaError.Types.CONFLICT ? 409 : null
    if (!status) throw e
    res.status(status).json({ message: e.message })
  }
}
