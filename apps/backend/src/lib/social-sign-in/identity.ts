/**
 * The link between a Google or Facebook person and a customer account.
 *
 * 🔑 Customer accounts are shared by every JYT store (one per email). So the
 * link is made PER STORE: `entity_id` starts with the store id, and the
 * session it opens carries `jyt_store_id` in its token. session-scope.ts then
 * lets that session work only with that store's key and shows only that
 * store's orders. Signing in at one shop never opens another shop's side.
 *
 * No auth provider with these names is registered with Medusa, on purpose: the
 * stock `/auth/customer/<provider>` routes cannot reach these identities.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { generateJwtTokenForAuthIdentity } from "@medusajs/medusa/api/auth/utils/generate-jwt-token"

import { SOCIALS_MODULE } from "../../modules/socials"
import type { SocialProvider } from "./protocol"

export const STORE_IDENTITY_PROVIDER: Record<SocialProvider, string> = {
  google: "store-google",
  facebook: "store-facebook",
}
export const STORE_IDENTITY_PROVIDERS = Object.values(STORE_IDENTITY_PROVIDER)

export type Person = { provider: SocialProvider; store_id: string; client_id: string; subject: string }

/** Google's id is the same in every app; Facebook's belongs to one app. */
export const entityIdOf = (p: Person) =>
  p.provider === "google" ? `${p.store_id}:${p.subject}` : `${p.store_id}:${p.client_id}:${p.subject}`

/** The address this link was made with, once it was proven. */
export function provenSocialEmail(identity: any, customerId?: string | null): string | null {
  if (!identity?.app_metadata?.customer_id) return null
  if (customerId && identity.app_metadata.customer_id !== customerId) return null
  const link = (identity.provider_identities ?? []).find(
    (p: any) => STORE_IDENTITY_PROVIDERS.includes(p?.provider) && p?.provider_metadata?.email_proven_at
  )
  const email = link?.provider_metadata?.email
  return typeof email === "string" && email ? email.toLowerCase() : null
}

const HALF_MADE_MS = 30_000
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The account this person already uses at this store, if it still exists. */
export async function findLinkedIdentity(container: any, person: Person): Promise<any | null> {
  const auth: any = container.resolve(Modules.AUTH)
  for (;;) {
    const [link] = await auth.listProviderIdentities(
      { provider: STORE_IDENTITY_PROVIDER[person.provider], entity_id: entityIdOf(person) },
      { select: ["id", "auth_identity_id"], take: 1 }
    )
    if (!link?.auth_identity_id) return null
    const identity = await auth
      .retrieveAuthIdentity(link.auth_identity_id, { relations: ["provider_identities"] })
      .catch(() => null)
    if (!identity) return null

    const customerId = identity.app_metadata?.customer_id
    // Another tab is putting this very link on an account: wait for it.
    if (!customerId && Date.now() - new Date(identity.created_at).getTime() < HALF_MADE_MS) {
      await pause(200)
      continue
    }
    const [customer] = customerId
      ? await (container.resolve(Modules.CUSTOMER) as any).listCustomers(
          { id: customerId, has_account: true },
          { select: ["id"], take: 1 }
        )
      : []
    if (customer && identity.app_metadata.jyt_store_id === person.store_id) return identity
    // Left half made, or its customer is gone: start again.
    await auth.deleteAuthIdentities([identity.id])
    return null
  }
}

export async function createIdentity(container: any, person: Person, email: string, customerId?: string): Promise<any> {
  return (container.resolve(Modules.AUTH) as any).createAuthIdentities({
    app_metadata: { jyt_store_id: person.store_id, ...(customerId ? { customer_id: customerId } : {}) },
    provider_identities: [
      {
        provider: STORE_IDENTITY_PROVIDER[person.provider],
        entity_id: entityIdOf(person),
        provider_metadata: { email, email_proven_at: new Date().toISOString() },
      },
    ],
  })
}

/** The normal customer token, for this identity. */
export async function mintToken(container: any, identityId: string, provider: SocialProvider): Promise<string> {
  const identity = await (container.resolve(Modules.AUTH) as any).retrieveAuthIdentity(identityId, {
    relations: ["provider_identities"],
  })
  const http: any = (container.resolve(ContainerRegistrationKeys.CONFIG_MODULE) as any).projectConfig.http ?? {}
  return generateJwtTokenForAuthIdentity(
    { authIdentity: identity, actorType: "customer", authProvider: STORE_IDENTITY_PROVIDER[provider], container } as any,
    { secret: http.jwtSecret, expiresIn: http.jwtExpiresIn, options: http.jwtOptions } as any
  )
}

/**
 * A partner removed their Facebook app. Its people's ids mean nothing without
 * it, and we could no longer check a deletion request for them: forget them.
 */
export async function forgetFacebookApp(container: any, clientId: unknown): Promise<void> {
  if (typeof clientId !== "string" || !/^\d+$/.test(clientId)) return
  const rows: any[] = await (container.resolve(SOCIALS_MODULE) as any).listSocialPlatforms(
    { category: ["social_login", "authentication"] },
    { take: null }
  )
  // Somebody else's row counts only if Facebook accepted it: an app ID is public.
  const inUse = (r: any) =>
    r?.api_config?.provider === "facebook" &&
    r.api_config.client_id === clientId &&
    (r.category !== "social_login" || r.metadata?.last_check?.ok === true)
  if (rows.some(inUse)) return
  const auth: any = container.resolve(Modules.AUTH)
  const links: any[] = await auth.listProviderIdentities(
    { provider: STORE_IDENTITY_PROVIDER.facebook, entity_id: { $like: `%:${clientId}:%` } },
    { select: ["id", "auth_identity_id"], take: null }
  )
  const ids = [...new Set(links.map((l) => l.auth_identity_id).filter(Boolean))]
  if (ids.length) await auth.deleteAuthIdentities(ids)
}

/** Facebook asked us to forget someone: every link this app made for them, in every store. */
export async function forgetFacebookPerson(container: any, clientId: string, subject: string): Promise<number> {
  if (!/^\d+$/.test(clientId) || !/^\d+$/.test(subject)) return 0
  const auth: any = container.resolve(Modules.AUTH)
  const links: any[] = await auth.listProviderIdentities(
    { provider: STORE_IDENTITY_PROVIDER.facebook, entity_id: { $like: `%:${clientId}:${subject}` } },
    { select: ["id", "auth_identity_id"], take: null }
  )
  const ids = [...new Set(links.map((l) => l.auth_identity_id).filter(Boolean))]
  if (ids.length) await auth.deleteAuthIdentities(ids)
  await (container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any).raw(
    `delete from social_sign_in_attempt where provider = 'facebook' and client_id = ? and subject = ?`,
    [clientId, subject]
  )
  return ids.length
}
