/**
 * #343 — the partner's own providers over the External Platform store.
 * Kept apart from the routes so the scoping is unit-testable.
 *
 * Scoping: a row is the partner's only when `metadata.partner_id` is their id
 * AND its category is one a partner may own. Anything else (JYT's own rows,
 * another partner's) answers NOT_FOUND, never FORBIDDEN, so ids don't leak.
 */
import { MedusaError } from "@medusajs/framework/utils"

import {
  buildAiApiConfig,
  buildEmailApiConfig,
  buildShippingApiConfig,
  canOwnCategory,
  isOwnedBy,
  PARTNER_PROVIDER_CATEGORIES,
  presentPartnerProvider,
  providerCategorySummary,
} from "../../../modules/socials/lib/partner-providers"
import { invalidatePartnerEmailSenderCache } from "../../../lib/partner-email-sender"
import { isStoreInstance } from "../../../lib/instance-profile"
import type { CreatePartnerProvider, UpdatePartnerProvider } from "./validators"

type Socials = {
  listSocialPlatforms: (filters: any, config?: any) => Promise<any[]>
  createSocialPlatforms: (data: any) => Promise<any>
  updateSocialPlatforms: (data: any) => Promise<any>
  deleteSocialPlatforms: (ids: string | string[]) => Promise<void>
}
type Encryption = { encrypt: (plaintext: string) => any }

const PROVIDER_NAMES: Record<string, string> = { resend: "Resend", delhivery: "Delhivery", anthropic: "Claude" }

type Where = { storeInstance: boolean }
const here = (): Where => ({ storeInstance: isStoreInstance() })

const SHIPPING_ON_INSTANCE_ONLY =
  "Your own courier account works on your dedicated server only. Sign in to it, then add Delhivery there."

function apiConfigFor(
  category: string,
  provider: string,
  body: Record<string, any>,
  encryption: Encryption,
  previous?: Record<string, any> | null
): Record<string, any> {
  if (category === "shipping") {
    return buildShippingApiConfig(
      { provider: provider as any, api_key: body.api_key || undefined, mode: body.mode },
      encryption,
      previous
    )
  }
  if (category === "ai") {
    return buildAiApiConfig({ provider: provider as any, api_key: body.api_key || undefined }, encryption, previous)
  }
  return buildEmailApiConfig(
    {
      provider: provider as any,
      api_key: body.api_key || undefined,
      from_email: body.from_email,
      from_name: body.from_name,
    },
    encryption,
    previous
  )
}

export async function listOwnRows(socials: Socials, partnerId: string): Promise<any[]> {
  const rows = await socials.listSocialPlatforms({
    category: [...PARTNER_PROVIDER_CATEGORIES],
  })
  return (rows || []).filter((r: any) => isOwnedBy(r, partnerId))
}

export async function listPartnerProviders(
  socials: Socials,
  partnerId: string,
  where: Where = here()
) {
  const own = await listOwnRows(socials, partnerId)
  return {
    providers: own.map(presentPartnerProvider),
    categories: providerCategorySummary(own, where),
  }
}

export async function getOwnRow(socials: Socials, partnerId: string, id: string): Promise<any> {
  const [row] = await socials.listSocialPlatforms({ id })
  if (!row || !isOwnedBy(row, partnerId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Provider not found")
  }
  return row
}

/** Add the partner's own account for a category, or replace the one they have. */
export async function savePartnerProvider(
  socials: Socials,
  encryption: Encryption,
  partnerId: string,
  body: CreatePartnerProvider,
  where: Where = here()
) {
  if (!canOwnCategory(body.category, where)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      body.category === "shipping" ? SHIPPING_ON_INSTANCE_ONLY : "This provider can't be your own yet."
    )
  }
  const own = await listOwnRows(socials, partnerId)
  const existing = own.find((r) => r.category === body.category)
  const api_config = apiConfigFor(body.category, body.provider, body, encryption, existing?.api_config)
  let id: string
  if (existing) {
    await socials.updateSocialPlatforms({
      id: existing.id,
      name: PROVIDER_NAMES[body.provider] ?? body.provider,
      auth_type: "api_key",
      status: "active",
      api_config,
    })
    id = existing.id
  } else {
    const created = await socials.createSocialPlatforms({
      name: PROVIDER_NAMES[body.provider] ?? body.provider,
      category: body.category,
      auth_type: "api_key",
      status: "active",
      description: "Partner's own account (#343)",
      api_config,
      metadata: { partner_id: partnerId, owner: "partner" },
    })
    id = (Array.isArray(created) ? created[0] : created).id
  }
  invalidatePartnerEmailSenderCache()
  return { provider: presentPartnerProvider(await getOwnRow(socials, partnerId, id)), created: !existing }
}

export async function updatePartnerProvider(
  socials: Socials,
  encryption: Encryption,
  partnerId: string,
  id: string,
  body: UpdatePartnerProvider,
  where: Where = here()
) {
  const row = await getOwnRow(socials, partnerId, id)
  if (!canOwnCategory(row.category, where)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, SHIPPING_ON_INSTANCE_ONLY)
  }
  const prev = (row.api_config || {}) as Record<string, any>
  const api_config = apiConfigFor(row.category, prev.provider, body, encryption, prev)
  await socials.updateSocialPlatforms({
    id,
    api_config,
    ...(body.status ? { status: body.status } : {}),
  })
  invalidatePartnerEmailSenderCache()
  return presentPartnerProvider(await getOwnRow(socials, partnerId, id))
}

/** Remove the partner's own account: that category goes back to JYT's default. */
export async function deletePartnerProvider(socials: Socials, partnerId: string, id: string) {
  await getOwnRow(socials, partnerId, id)
  await socials.deleteSocialPlatforms([id])
  invalidatePartnerEmailSenderCache()
  return { id, object: "provider", deleted: true }
}
