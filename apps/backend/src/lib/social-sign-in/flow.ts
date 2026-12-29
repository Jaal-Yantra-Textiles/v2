/**
 * Sign in with Google or Facebook in a store.
 *
 *   1. start     The shop's server asks for the address to send the shopper
 *                to. It gets a browser key and keeps it in an httpOnly cookie.
 *   2. callback  Google or Facebook sends the shopper to the ONE address on
 *                this API. We learn who they are and send them back to their
 *                shop with a one-time code. Nothing is signed in yet.
 *   3. exchange  The shop's server trades the code AND the browser key for the
 *                session, or is told the email must be confirmed first.
 *   4. confirm   With an emailed code (the existing sign-in) as the proof.
 *
 * The browser key is what ties 3 to the browser that did 1: a link from
 * somebody else's sign-in, or a code read from a log, opens nothing.
 *
 * An account is joined by email only when the address is PROVEN: Google
 * vouching for its own address, or a code emailed to it. Never from what
 * Facebook says, and never by a password that was once set for it.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { SOCIAL_SIGN_IN_MODULE } from "../../modules/social_sign_in"
import { EMAIL_OTP_AUTH_PROVIDER } from "../../modules/email-otp-auth"
import { completeEmailOtpSignInWorkflow } from "../../workflows/email-otp/complete-email-otp-sign-in"
import { completeSocialSignInWorkflow } from "../../workflows/social-sign-in/complete-social-sign-in"
import { markAppRefused, socialAppFor, socialCallbackUrl, type SocialApp } from "./apps"
import { createIdentity, findLinkedIdentity, mintToken, type Person } from "./identity"
import {
  authorizeUrl,
  fetchProfile,
  isSocialProvider,
  randomToken,
  sha256,
  SOCIAL_PROVIDERS,
  type SocialProvider,
} from "./protocol"
import { partnerIdOfStore, safeShopPath, shopOrigin } from "./shop-address"

const MINUTE = 60_000
/** From the button to coming back. */
export const START_TTL_MS = 10 * MINUTE
/** From coming back to the shop trading the code. */
export const CODE_TTL_MS = 2 * MINUTE
/** To confirm an email: the emailed code itself lasts 10 minutes. */
export const CONFIRM_TTL_MS = 20 * MINUTE

/** What the shop is told. It has its own words for each. */
export type SignInProblem = "cancelled" | "expired" | "not_available" | "failed"

const pgOf = (container: any): any => container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
const firstRow = (r: any): any | null => r?.rows?.[0] ?? null
const isToken = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v)

export type Shop = { store_id: string; partner_id: string | null }

/** The store asking, from its publishable key. */
export async function shopOfKey(container: any, channelIds: string[] | undefined): Promise<Shop> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: stores } = channelIds?.length
    ? await query.graph({ entity: "stores", fields: ["id"], filters: { default_sales_channel_id: channelIds } })
    : { data: [] }
  if (stores?.length !== 1) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found")
  const { partnerId, clear } = await partnerIdOfStore(container, stores[0].id)
  if (!clear) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found")
  return { store_id: stores[0].id, partner_id: partnerId }
}

/** The buttons this shop may show on this address. */
export async function availableProviders(container: any, shop: Shop, host: unknown): Promise<SocialProvider[]> {
  if (!(await shopOrigin(container, shop.partner_id, host))) return []
  const apps = await Promise.all(SOCIAL_PROVIDERS.map((p) => socialAppFor(container, p, shop.partner_id)))
  return SOCIAL_PROVIDERS.filter((_, i) => apps[i])
}

export async function startSignIn(
  container: any,
  shop: Shop,
  input: { provider: SocialProvider; host: string; country_code: string; return_to?: string }
): Promise<{ url: string; browser_key: string; expires_in: number }> {
  const [app, origin] = await Promise.all([
    socialAppFor(container, input.provider, shop.partner_id),
    shopOrigin(container, shop.partner_id, input.host),
  ])
  if (!app || !origin) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This sign-in isn't available here.")
  }
  // Unfinished sign-ins hold a name and an address: do not keep them.
  await pgOf(container).raw(`delete from social_sign_in_attempt where expires_at < now() - interval '1 hour'`)

  const [state, browser_key, nonce, code_verifier] = [randomToken(), randomToken(), randomToken(), randomToken()]
  await (container.resolve(SOCIAL_SIGN_IN_MODULE) as any).createSocialSignInAttempts({
    provider: input.provider,
    ...shop,
    platform_id: app.platform_id,
    client_id: app.client_id,
    state_hash: sha256(state),
    browser_hash: sha256(browser_key),
    nonce,
    code_verifier,
    return_url: `${origin}/${input.country_code}/social-sign-in`,
    return_to: safeShopPath(input.return_to),
    expires_at: new Date(Date.now() + START_TTL_MS),
  })
  return {
    url: authorizeUrl(input.provider, {
      client_id: app.client_id,
      redirect_uri: socialCallbackUrl(),
      state,
      nonce,
      code_verifier,
    }),
    browser_key,
    expires_in: START_TTL_MS / 1000,
  }
}

/** The app the attempt started with, only while the store still uses that very app. */
async function sameApp(container: any, attempt: any): Promise<SocialApp | null> {
  const app = await socialAppFor(container, attempt.provider, attempt.partner_id)
  return app && app.platform_id === attempt.platform_id && app.client_id === attempt.client_id ? app : null
}

/**
 * The shopper is back from Google or Facebook. Answers the shop page to send
 * them to, or null when the state is not one of ours (used, old, made up):
 * then there is no address we can trust, so no redirect.
 */
export async function finishCallback(container: any, query: Record<string, unknown>): Promise<string | null> {
  if (!isToken(query.state)) return null
  const pg = pgOf(container)
  // Taken once, in one statement: two answers with one state cannot both pass.
  const attempt = firstRow(
    await pg.raw(
      `update social_sign_in_attempt set step = 'checking', updated_at = now()
        where state_hash = ? and step = 'started' and expires_at > now() and deleted_at is null
        returning *`,
      [sha256(query.state)]
    )
  )
  if (!attempt) return null

  const back = (params: Record<string, string>) => `${attempt.return_url}?${new URLSearchParams(params)}`
  const problem = async (error: SignInProblem) => {
    await pg.raw(`delete from social_sign_in_attempt where id = ?`, [attempt.id])
    return back({ error, provider: attempt.provider, return_to: attempt.return_to })
  }

  if (query.error) return problem(query.error === "access_denied" ? "cancelled" : "failed")
  if (typeof query.code !== "string" || !query.code || query.code.length > 4096) return problem("failed")
  const app = await sameApp(container, attempt)
  if (!app) return problem("not_available")

  const result = await fetchProfile(attempt.provider, app, {
    code: query.code,
    redirect_uri: socialCallbackUrl(),
    code_verifier: attempt.code_verifier,
    nonce: attempt.nonce,
  })
  if (!result.ok) {
    if (result.reason === "keys") await markAppRefused(container, app)
    return problem(result.reason === "keys" ? "not_available" : "failed")
  }

  const code = randomToken()
  const p = result.profile
  await pg.raw(
    `update social_sign_in_attempt
        set step = 'returned', code_hash = ?, subject = ?, email = ?, email_proven = ?, first_name = ?, last_name = ?,
            expires_at = ?, updated_at = now()
      where id = ?`,
    [sha256(code), p.subject, p.email, p.email_proven, p.first_name, p.last_name, new Date(Date.now() + CODE_TTL_MS), attempt.id]
  )
  return back({ code })
}

/** Take a one-time code, for this store and this browser only. A wrong browser does not use it up. */
async function takeCode(container: any, shop: Shop, step: "returned" | "confirm_email", input: { code: string; browser_key: string }) {
  if (!isToken(input.code) || !isToken(input.browser_key)) return null
  return firstRow(
    await pgOf(container).raw(
      `update social_sign_in_attempt set code_hash = null, updated_at = now()
        where code_hash = ? and browser_hash = ? and store_id = ? and step = ? and expires_at > now() and deleted_at is null
        returning *`,
      [sha256(input.code), sha256(input.browser_key), shop.store_id, step]
    )
  )
}

const personOf = (attempt: any): Person => ({
  provider: attempt.provider,
  store_id: attempt.store_id,
  client_id: attempt.client_id,
  subject: attempt.subject,
})

export type SignInAnswer =
  | { status: "signed_in"; token: string; return_to: string }
  | { status: "confirm_email"; provider: SocialProvider; code: string; email: string | null; return_to: string }
  | { status: "error"; error: SignInProblem }

async function signedIn(container: any, attempt: any, identity: any): Promise<SignInAnswer> {
  const fresh = await (container.resolve(Modules.AUTH) as any).retrieveAuthIdentity(identity.id)
  // The shop sees them among its customers, as after a sign-up or an order.
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  await link
    .create({
      [Modules.STORE]: { store_id: attempt.store_id },
      [Modules.CUSTOMER]: { customer_id: fresh.app_metadata.customer_id },
    })
    .catch(() => undefined)
  const token = await mintToken(container, identity.id, attempt.provider)
  await pgOf(container).raw(`delete from social_sign_in_attempt where id = ?`, [attempt.id])
  return { status: "signed_in", token, return_to: attempt.return_to }
}

const drop = (container: any, attempt: any) =>
  pgOf(container).raw(`delete from social_sign_in_attempt where id = ?`, [attempt.id])

/**
 * Make the link and run `attach`, which puts it on an account. If that fails
 * the half-made link is removed. Two tabs finishing together: the unique
 * (provider, entity) index lets one in, the other uses the link it made.
 */
async function linkPerson(container: any, person: Person, email: string, attach: (identityId: string) => Promise<unknown>, customerId?: string) {
  let identity: any
  try {
    identity = await createIdentity(container, person, email, customerId)
  } catch (e) {
    const linked = await findLinkedIdentity(container, person)
    if (linked) return linked
    throw e
  }
  try {
    await attach(identity.id)
  } catch (e) {
    await (container.resolve(Modules.AUTH) as any).deleteAuthIdentities([identity.id])
    throw e
  }
  return identity
}

export async function exchangeCode(container: any, shop: Shop, input: { code: string; browser_key: string }): Promise<SignInAnswer> {
  const attempt = await takeCode(container, shop, "returned", input)
  if (!attempt) return { status: "error", error: "expired" }
  if (!(await sameApp(container, attempt))) {
    await drop(container, attempt)
    return { status: "error", error: "not_available" }
  }

  const person = personOf(attempt)
  const linked = await findLinkedIdentity(container, person)
  if (linked) return signedIn(container, attempt, linked)

  if (attempt.email && attempt.email_proven) {
    const identity = await linkPerson(container, person, attempt.email, (auth_identity_id) =>
      completeSocialSignInWorkflow(container).run({
        input: { auth_identity_id, email: attempt.email, first_name: attempt.first_name, last_name: attempt.last_name },
      })
    )
    return signedIn(container, attempt, identity)
  }

  // No address, or one nobody vouches for: prove one with an emailed code.
  const code = randomToken()
  await pgOf(container).raw(
    `update social_sign_in_attempt set step = 'confirm_email', code_hash = ?, expires_at = ?, updated_at = now() where id = ?`,
    [sha256(code), new Date(Date.now() + CONFIRM_TTL_MS), attempt.id]
  )
  return { status: "confirm_email", provider: attempt.provider, code, email: attempt.email, return_to: attempt.return_to }
}

/**
 * The shopper typed the code we emailed. `auth` is that sign-in's own token:
 * the address comes from what it proved, never from the request or Facebook.
 */
export async function confirmEmail(
  container: any,
  shop: Shop,
  auth: { auth_identity_id?: string; auth_provider?: string } | undefined,
  input: { code: string; browser_key: string }
): Promise<SignInAnswer> {
  if (!auth?.auth_identity_id || auth.auth_provider !== EMAIL_OTP_AUTH_PROVIDER) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Confirm your email with the code we sent first.")
  }
  const attempt = await takeCode(container, shop, "confirm_email", input)
  if (!attempt || !isSocialProvider(attempt.provider)) return { status: "error", error: "expired" }
  if (!(await sameApp(container, attempt))) {
    await drop(container, attempt)
    return { status: "error", error: "not_available" }
  }

  const { result } = await completeEmailOtpSignInWorkflow(container).run({ input: { auth_identity_id: auth.auth_identity_id } })
  const person = personOf(attempt)
  const identity =
    (await findLinkedIdentity(container, person)) ??
    (await linkPerson(container, person, result.email, async () => undefined, result.customer_id))
  return signedIn(container, attempt, identity)
}
