/**
 * #343 — the partner's own providers over the External Platform store.
 * Kept apart from the routes so the scoping is unit-testable.
 *
 * Scoping: a row is the partner's only when `metadata.partner_id` is their id
 * AND its category is one a partner may own. Anything else (JYT's own rows,
 * another partner's) answers NOT_FOUND, never FORBIDDEN, so ids don't leak.
 *
 * A partner may keep several accounts of one kind; one is in use
 * (`pickDefaultAccount`).
 */
import { MedusaError } from "@medusajs/framework/utils"

import {
  buildAiApiConfig,
  buildEmailApiConfig,
  buildShippingApiConfig,
  buildSocialApiConfig,
  canOwnCategory,
  isOwnedBy,
  isRetiredAccount,
  isStaffClaudeRow,
  kindOf,
  MAX_ACCOUNTS_PER_CATEGORY,
  PARTNER_PROVIDER_CATEGORIES,
  pickDefaultAccount,
  presentPartnerProvider,
  presentPartnerProviders,
  providerCategorySummary,
  SOCIAL_LOGIN_CATEGORY,
  type ProviderDefaults,
} from "../../../modules/socials/lib/partner-providers"
import { partnerAccountIdOf } from "../../../modules/shipping-providers/partner-shipping-account"
import { invalidatePartnerEmailSenderCache } from "../../../lib/partner-email-sender"
import { checkProviderAccount, type CheckResult } from "../../../lib/partner-provider-check"
import { isStoreInstance } from "../../../lib/instance-profile"
import { claudeApiKey, SOCIAL_CLIENT_ID, type CreatePartnerProvider, type UpdatePartnerProvider } from "./validators"

type Socials = {
  listSocialPlatforms: (filters: any, config?: any) => Promise<any[]>
  createSocialPlatforms: (data: any) => Promise<any>
  updateSocialPlatforms: (data: any) => Promise<any>
  deleteSocialPlatforms: (ids: string | string[]) => Promise<void>
}
type Encryption = { encrypt: (plaintext: string) => any; decrypt: (data: any) => string }

const PROVIDER_NAMES: Record<string, string> = { resend: "Resend", delhivery: "Delhivery", anthropic: "Claude", google: "Google", facebook: "Facebook" }

/** What JYT gives here when the partner has no account of their own. */
export function jytDefaults(env: Record<string, string | undefined> = process.env): ProviderDefaults {
  if (!isStoreInstance()) return {}
  // On a dedicated server couriers come through the JYT link, when it is set.
  return { shipping: env.JYT_LINK_PRIVATE_KEY && env.JYT_LINK_URL ? "default" : "not_set_up" }
}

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
  if (category === SOCIAL_LOGIN_CATEGORY) {
    return buildSocialApiConfig(
      { provider: provider as any, client_id: body.client_id, api_key: body.api_key || undefined },
      encryption,
      previous
    )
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
  const rows = await socials.listSocialPlatforms({ category: [...PARTNER_PROVIDER_CATEGORIES] }, { take: null })
  return (rows || []).filter((r: any) => isOwnedBy(r, partnerId) && !isRetiredAccount(r))
}

export async function listPartnerProviders(
  socials: Socials,
  partnerId: string,
  defaults: ProviderDefaults = jytDefaults()
) {
  const own = await listOwnRows(socials, partnerId)
  return {
    providers: presentPartnerProviders(own),
    categories: providerCategorySummary(own, defaults),
  }
}

export async function getOwnRow(socials: Socials, partnerId: string, id: string): Promise<any> {
  const [row] = await socials.listSocialPlatforms({ id })
  if (!row || row.id !== id || !isOwnedBy(row, partnerId) || isRetiredAccount(row)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Provider not found")
  }
  return row
}

/** One account as the partner sees it, with whether it is the one in use. */
async function present(socials: Socials, partnerId: string, id: string) {
  const row = await getOwnRow(socials, partnerId, id)
  const sameKind = (await listOwnRows(socials, partnerId)).filter((r) => kindOf(r) === kindOf(row))
  const inUse = pickDefaultAccount(sameKind, row.category)
  return presentPartnerProvider(row, inUse?.id === row.id)
}

const sameAccount = (row: any, body: CreatePartnerProvider, encryption: Encryption): boolean => {
  const cfg = row.api_config ?? {}
  if (row.category !== body.category || cfg.provider !== body.provider || !cfg.api_key_encrypted) return false
  if (body.category === "email" && String(cfg.from_email ?? "").toLowerCase() !== body.from_email.toLowerCase()) {
    return false
  }
  if (body.category === "social_login") return cfg.client_id === body.client_id
  try {
    return encryption.decrypt(cfg.api_key_encrypted) === body.api_key
  } catch {
    return false
  }
}

const requireClientId = (provider: string, clientId: string | undefined) => {
  const rule = SOCIAL_CLIENT_ID[provider as keyof typeof SOCIAL_CLIENT_ID]
  if (rule && clientId !== undefined && !rule.test(clientId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, rule.message)
  }
}

/**
 * A shop shows no Google or Facebook button until the keys were seen to work,
 * so they are checked as they are saved. The account is kept either way: the
 * list says what is wrong, and "Test" asks again.
 */
const checkSocialNow = async (socials: Socials, encryption: Encryption, partnerId: string, row: any) => {
  if (row.category === SOCIAL_LOGIN_CATEGORY) await checkPartnerProvider(socials, encryption, partnerId, row.id)
}

/**
 * Add an account. The first one of a kind is used at once; a further one is
 * used only when asked (`make_default`). Existing accounts are never touched.
 */
export async function savePartnerProvider(
  socials: Socials,
  encryption: Encryption,
  partnerId: string,
  body: CreatePartnerProvider
) {
  if (!canOwnCategory(body.category)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This provider can't be your own yet.")
  }
  if (body.category === "social_login") requireClientId(body.provider, body.client_id)
  const kind = kindOf({ category: body.category, api_config: { provider: body.provider } })
  const own = (await listOwnRows(socials, partnerId)).filter((r) => kindOf(r) === kind)
  if (own.some((r) => sameAccount(r, body, encryption))) {
    throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, "This account is already added.")
  }
  if (own.length >= MAX_ACCOUNTS_PER_CATEGORY) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `You can keep up to ${MAX_ACCOUNTS_PER_CATEGORY} accounts here. Remove one first.`
    )
  }
  const created = await socials.createSocialPlatforms({
    name: PROVIDER_NAMES[body.provider] ?? body.provider,
    category: body.category,
    auth_type: "api_key",
    status: "active",
    description: "Partner's own account (#343)",
    api_config: apiConfigFor(body.category, body.provider, body, encryption),
    metadata: {
      partner_id: partnerId,
      owner: "partner",
      ...(body.make_default ? { default_at: new Date().toISOString() } : {}),
    },
  })
  invalidatePartnerEmailSenderCache()
  const row = Array.isArray(created) ? created[0] : created
  await checkSocialNow(socials, encryption, partnerId, row)
  return { provider: await present(socials, partnerId, row.id) }
}

export async function updatePartnerProvider(
  socials: Socials,
  encryption: Encryption,
  partnerId: string,
  id: string,
  body: UpdatePartnerProvider
) {
  const row = await getOwnRow(socials, partnerId, id)
  const prev = (row.api_config || {}) as Record<string, any>
  // The same key rules as when it was added (a Claude key starts with sk-ant-).
  if (body.api_key && row.category === "ai") {
    const key = claudeApiKey.safeParse(body.api_key)
    if (!key.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, key.error.issues[0].message)
  }
  if (row.category === SOCIAL_LOGIN_CATEGORY) requireClientId(prev.provider, body.client_id)
  await socials.updateSocialPlatforms({
    id,
    api_config: apiConfigFor(row.category, prev.provider, body, encryption, prev),
    ...(body.status ? { status: body.status } : {}),
    // Changed details have not been checked yet. A key the partner typed over
    // the one staff set is theirs from then on.
    ...(body.api_key || body.from_email || body.mode || body.client_id
      ? { metadata: { last_check: null, ...(body.api_key ? { added_by: null } : {}) } }
      : {}),
  })
  invalidatePartnerEmailSenderCache()
  if (body.api_key || body.client_id) await checkSocialNow(socials, encryption, partnerId, row)
  return present(socials, partnerId, id)
}

/**
 * Use this account from now on. Only this row is written, and only this one
 * key of its metadata (the store merges JSON): see `orderAccounts`. The time
 * is always later than any other account's, whatever the servers' clocks say.
 */
export async function makeDefaultPartnerProvider(socials: Socials, partnerId: string, id: string) {
  const row = await getOwnRow(socials, partnerId, id)
  const latest = (await listOwnRows(socials, partnerId))
    .filter((r) => kindOf(r) === kindOf(row))
    .map((r) => Date.parse(r.metadata?.default_at ?? "") || 0)
  const at = new Date(Math.max(Date.now(), ...latest.map((t) => t + 1))).toISOString()
  await socials.updateSocialPlatforms({ id, status: "active", metadata: { default_at: at } })
  invalidatePartnerEmailSenderCache()
  return present(socials, partnerId, id)
}

/** The Claude keys JYT staff saved for a partner. A key the partner added is never one of these. */
export async function listStaffClaudeRows(socials: Socials, partnerId: string): Promise<any[]> {
  return (await listOwnRows(socials, partnerId)).filter(isStaffClaudeRow)
}

/**
 * Staff paste a Claude key for the partner: it is the one used from now on, and
 * it takes the place of the key staff set before, which is not kept. Keys the
 * partner added stay as they are.
 */
export async function setStaffClaudeKey(socials: Socials, encryption: Encryption, partnerId: string, api_key: string) {
  const body = { category: "ai", provider: "anthropic", api_key } as CreatePartnerProvider
  const before = await listStaffClaudeRows(socials, partnerId)
  const staffIds = new Set(before.map((r) => r.id))
  const theirs = (await listOwnRows(socials, partnerId)).find(
    (r) => !staffIds.has(r.id) && sameAccount(r, body, encryption)
  )
  let id: string = theirs?.id ?? before[0]?.id
  if (!theirs && before[0]) {
    await updatePartnerProvider(socials, encryption, partnerId, id, { api_key } as UpdatePartnerProvider)
  } else if (!theirs) {
    id = (await savePartnerProvider(socials, encryption, partnerId, body)).provider.id
  }
  if (!theirs) await socials.updateSocialPlatforms({ id, metadata: { added_by: "staff" } })
  await makeDefaultPartnerProvider(socials, partnerId, id)
  for (const old of before) if (old.id !== id) await deletePartnerProvider(socials, partnerId, old.id)
}

/**
 * Ask the provider whether the saved key works. A read only: no email is sent,
 * nothing is booked. The answer is kept so the list can say "needs attention".
 */
export async function checkPartnerProvider(
  socials: Socials,
  encryption: Encryption,
  partnerId: string,
  id: string,
  check: (row: any, encryption: Encryption) => Promise<CheckResult> = checkProviderAccount
) {
  const row = await getOwnRow(socials, partnerId, id)
  const result = await check(row, encryption)
  const last_check = { ok: result.ok, message: result.message, at: new Date().toISOString() }
  // A provider that is down says nothing about the key: keep what we knew. A
  // key replaced while we asked is not the key this answer is about.
  const now = await getOwnRow(socials, partnerId, id)
  const sameKey =
    JSON.stringify(now.api_config?.api_key_encrypted) === JSON.stringify(row.api_config?.api_key_encrypted) &&
    now.api_config?.client_id === row.api_config?.client_id
  if (!result.unreachable && sameKey) {
    await socials.updateSocialPlatforms({ id, metadata: { last_check } })
  }
  return {
    check: { ...last_check, unreachable: result.unreachable === true },
    provider: await present(socials, partnerId, id),
  }
}

/** Account ids that parcels still on the road were booked on. */
export async function accountsWithOpenParcels(query: any): Promise<Set<string>> {
  const { data } = await query.graph({
    entity: "fulfillment",
    fields: ["id", "data"],
    filters: { delivered_at: null, canceled_at: null },
  })
  return new Set((data || []).map((f: any) => partnerAccountIdOf(f?.data)).filter(Boolean) as string[])
}

/**
 * Remove an account. The next one takes over, else JYT's. A courier account
 * with parcels still on the road is put aside instead: it leaves the list and
 * books nothing more, and its key is deleted once those parcels are delivered
 * (jobs/poll-delhivery-tracking.ts).
 */
export async function deletePartnerProvider(socials: Socials, partnerId: string, id: string, query?: any) {
  const row = await getOwnRow(socials, partnerId, id)
  const open = row.category === "shipping" && query ? (await accountsWithOpenParcels(query)).has(id) : false
  if (open) {
    await socials.updateSocialPlatforms({
      id,
      status: "inactive",
      metadata: { default_at: null, retired_at: new Date().toISOString() },
    })
  } else {
    await socials.deleteSocialPlatforms([id])
  }
  invalidatePartnerEmailSenderCache()
  return { id, object: "provider", deleted: true, kept_for_open_parcels: open }
}
