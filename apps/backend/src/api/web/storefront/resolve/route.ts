import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  findPartnersForHost,
  hostToCandidates,
  resolveStorefrontForPartner,
} from "../resolve-key"
import { applyDedicatedStorefront } from "../../../../lib/instance-pass"

/**
 * GET /web/storefront/resolve?host=<host>
 *
 * Public host → storefront resolver for the multi-tenant ("Basic" tier)
 * storefront running as a single shared Worker. The edge middleware calls this
 * with the incoming `Host` and gets back the publishable key it must send to
 * the Store API for that tenant. The host → partner lookup (four paths, in
 * order) lives in `findPartnersForHost` (../resolve-key), shared with the
 * customer password-reset link so both agree on whose address a host is.
 *
 * Single-tenant (per-partner Vercel) deploys never call this: they carry their
 * own `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` and short-circuit before resolution.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const rawHost = (req.query.host as string) || ""
  if (!rawHost) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Query param 'host' is required"
    )
  }

  const { host } = hostToCandidates(rawHost)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const partners = await findPartnersForHost(query, rawHost, [
    "id",
    "name",
    "handle",
    "storefront_domain",
    "custom_domain",
    "metadata",
    "stores.*",
  ])

  if (!partners?.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `No storefront found for host '${host}'`
    )
  }

  // #343: a partner whose storefront moved to their own instance.
  const onJyt = await resolveStorefrontForPartner(query, partners[0])
  const resolved = applyDedicatedStorefront(partners[0].id, onJyt, { host })

  res.status(200).json({
    host,
    ...resolved,
    // The shop's key on JYT, also after a move: buying requests, quotes and
    // briefs stay on JYT, which does not know the instance's key. Public, like
    // every publishable key.
    jyt_publishable_key: onJyt.publishable_key,
  })
}
