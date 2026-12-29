/**
 * Talking to Google and Facebook for store sign-in. Nothing else: who may
 * sign in where is decided in flow.ts.
 *
 * Kept apart from the Google and Facebook connections JYT uses for ads,
 * listings and posting (modules/social-provider): other apps, other keys,
 * other permissions. Here we ask only who the person is.
 *
 * Google: OpenID Connect code flow with PKCE and nonce.
 *   https://developers.google.com/identity/openid-connect/openid-connect
 * Facebook: the manual login flow. Its OpenID/PKCE variant is documented as
 * "still in testing", so it is not used; the code is redeemed with the app
 * secret, server to server.
 *   https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto"

export const SOCIAL_PROVIDERS = ["google", "facebook"] as const
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number]
export const SOCIAL_NAMES: Record<SocialProvider, string> = { google: "Google", facebook: "Facebook" }

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
export const FACEBOOK_VERSION = "v27.0"
export const FACEBOOK_AUTHORIZE_URL = `https://www.facebook.com/${FACEBOOK_VERSION}/dialog/oauth`
export const FACEBOOK_GRAPH_URL = `https://graph.facebook.com/${FACEBOOK_VERSION}`

const TIMEOUT_MS = 8000

export type AppKeys = { client_id: string; secret: string }
export type SocialProfile = {
  subject: string
  email: string | null
  /** The provider vouches that this person owns this address today. */
  email_proven: boolean
  first_name: string | null
  last_name: string | null
}
export type ProfileResult =
  | { ok: true; profile: SocialProfile }
  /** `keys`: the provider refused the app's own id or secret. */
  | { ok: false; reason: "keys" | "failed" }

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex")
export const randomToken = () => randomBytes(32).toString("base64url")

export const isSocialProvider = (v: unknown): v is SocialProvider =>
  (SOCIAL_PROVIDERS as readonly unknown[]).includes(v)

export function authorizeUrl(
  provider: SocialProvider,
  input: { client_id: string; redirect_uri: string; state: string; nonce: string; code_verifier: string }
): string {
  const url = new URL(provider === "google" ? GOOGLE_AUTHORIZE_URL : FACEBOOK_AUTHORIZE_URL)
  const set = (k: string, v: string) => url.searchParams.set(k, v)
  set("client_id", input.client_id)
  set("redirect_uri", input.redirect_uri)
  set("response_type", "code")
  set("state", input.state)
  if (provider === "google") {
    set("scope", "openid email profile")
    set("nonce", input.nonce)
    set("code_challenge", createHash("sha256").update(input.code_verifier).digest("base64url"))
    set("code_challenge_method", "S256")
    set("prompt", "select_account")
  } else {
    set("scope", "public_profile,email")
  }
  return url.toString()
}

const post = (url: string, body: Record<string, string>) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(body).toString(),
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })

const text = (v: unknown, max = 100): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null

/** A plain address, lowercased, or null. */
export const cleanEmail = (v: unknown): string | null => {
  const email = typeof v === "string" ? v.trim().toLowerCase() : ""
  return email.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) ? email : null
}

/**
 * Does Google vouch for this address today? Google says it is authoritative
 * only for @gmail.com, and for a Workspace account (`hd`) with a verified
 * address. For any other address `email_verified` means "it was theirs when
 * the Google account was made", and Google itself recommends another check.
 *   https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
 */
export function googleVouchesFor(claims: Record<string, any>): boolean {
  const verified = claims.email_verified === true || claims.email_verified === "true"
  const email = cleanEmail(claims.email)
  if (!verified || !email) return false
  return email.endsWith("@gmail.com") || (typeof claims.hd === "string" && claims.hd.length > 0)
}

/**
 * The claims of an ID token that came straight from Google's token address
 * over TLS in answer to our own secret, which OpenID Connect Core 3.1.3.7
 * accepts in place of checking the signature. Everything else is checked.
 */
export function readGoogleIdToken(
  idToken: unknown,
  expect: { client_id: string; nonce: string },
  now = Date.now()
): Record<string, any> | null {
  let claims: any
  try {
    claims = JSON.parse(Buffer.from(String(idToken).split(".")[1] ?? "", "base64url").toString("utf-8"))
  } catch {
    return null
  }
  const good =
    ["https://accounts.google.com", "accounts.google.com"].includes(claims?.iss) &&
    claims.aud === expect.client_id &&
    typeof claims.nonce === "string" &&
    claims.nonce === expect.nonce &&
    Number(claims.exp) * 1000 > now &&
    /^\d{1,255}$/.test(String(claims.sub ?? ""))
  return good ? claims : null
}

async function googleProfile(
  app: AppKeys,
  input: { code: string; redirect_uri: string; code_verifier: string; nonce: string }
): Promise<ProfileResult> {
  const res = await post(GOOGLE_TOKEN_URL, {
    grant_type: "authorization_code",
    code: input.code,
    client_id: app.client_id,
    client_secret: app.secret,
    redirect_uri: input.redirect_uri,
    code_verifier: input.code_verifier,
  })
  const body: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    return { ok: false, reason: ["invalid_client", "unauthorized_client"].includes(body?.error) ? "keys" : "failed" }
  }
  const claims = readGoogleIdToken(body?.id_token, { client_id: app.client_id, nonce: input.nonce })
  if (!claims) return { ok: false, reason: "failed" }
  return {
    ok: true,
    profile: {
      subject: String(claims.sub),
      email: cleanEmail(claims.email),
      email_proven: googleVouchesFor(claims),
      first_name: text(claims.given_name),
      last_name: text(claims.family_name),
    },
  }
}

/** Facebook error codes that are about the app itself: bad id, bad secret. */
const isFacebookKeyError = (body: any) =>
  body?.error?.code === 101 || (body?.error?.code === 1 && /secret/i.test(String(body?.error?.message)))

async function facebookProfile(app: AppKeys, input: { code: string; redirect_uri: string }): Promise<ProfileResult> {
  const res = await post(`${FACEBOOK_GRAPH_URL}/oauth/access_token`, {
    client_id: app.client_id,
    client_secret: app.secret,
    redirect_uri: input.redirect_uri,
    code: input.code,
  })
  const body: any = await res.json().catch(() => ({}))
  const token = res.ok ? body?.access_token : null
  if (typeof token !== "string" || !token) return { ok: false, reason: isFacebookKeyError(body) ? "keys" : "failed" }

  // Only the id and the address: the name is not needed, so it is not asked for.
  const time = String(Math.floor(Date.now() / 1000))
  const me = new URL(`${FACEBOOK_GRAPH_URL}/me`)
  me.searchParams.set("fields", "id,email")
  me.searchParams.set("access_token", token)
  me.searchParams.set("appsecret_time", time)
  me.searchParams.set("appsecret_proof", createHmac("sha256", app.secret).update(`${token}|${time}`).digest("hex"))
  const who = await fetch(me.toString(), { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) })
  const person: any = await who.json().catch(() => ({}))
  if (!who.ok || !/^\d{1,64}$/.test(String(person?.id ?? ""))) return { ok: false, reason: "failed" }
  return {
    ok: true,
    // Facebook does not say the address was verified, so it is never proven.
    profile: { subject: String(person.id), email: cleanEmail(person.email), email_proven: false, first_name: null, last_name: null },
  }
}

export async function fetchProfile(
  provider: SocialProvider,
  app: AppKeys,
  input: { code: string; redirect_uri: string; code_verifier: string; nonce: string }
): Promise<ProfileResult> {
  try {
    return provider === "google" ? await googleProfile(app, input) : await facebookProfile(app, input)
  } catch {
    return { ok: false, reason: "failed" }
  }
}

export type AppCheck = { ok: boolean; message: string; unreachable?: boolean }

/**
 * Do this app's id and secret belong together? Nobody signs in and nothing is
 * changed. Google has no call for it, so a made-up code is offered: Google
 * looks at the app first and only then at the code.
 */
export async function checkSocialApp(provider: SocialProvider, app: AppKeys, redirect_uri: string): Promise<AppCheck> {
  const name = SOCIAL_NAMES[provider]
  const noAnswer: AppCheck = { ok: false, unreachable: true, message: `${name} didn't answer. Please try again in a minute.` }
  try {
    if (provider === "google") {
      const res = await post(GOOGLE_TOKEN_URL, {
        grant_type: "authorization_code",
        code: "jyt-key-check",
        client_id: app.client_id,
        client_secret: app.secret,
        redirect_uri,
      })
      const error = ((await res.json().catch(() => ({}))) as any)?.error
      if (error === "invalid_grant") return { ok: true, message: "Google accepts this client ID and secret." }
      if (error === "redirect_uri_mismatch") {
        return { ok: false, message: "The keys work, but our callback address isn't in this Google client yet. Add it under Authorized redirect URIs." }
      }
      if (["invalid_client", "unauthorized_client"].includes(error)) {
        return { ok: false, message: "Google refused this client ID and secret. Copy both again from Google Cloud, under Clients." }
      }
      return noAnswer
    }
    const res = await post(`${FACEBOOK_GRAPH_URL}/oauth/access_token`, {
      client_id: app.client_id,
      client_secret: app.secret,
      grant_type: "client_credentials",
    })
    const body: any = await res.json().catch(() => ({}))
    if (res.ok && body?.access_token) return { ok: true, message: "Facebook accepts this app ID and secret." }
    if (res.status === 400 || res.status === 401) {
      return { ok: false, message: "Facebook refused this app ID and secret. Copy both again from Meta for Developers, under App settings, Basic." }
    }
    return noAnswer
  } catch {
    return noAnswer
  }
}

/**
 * Facebook's `signed_request`: the person's app-scoped id, or null when it was
 * not signed with this app's secret.
 *   https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/data-deletion-callback
 */
export function readSignedRequest(raw: unknown, secret: string): { user_id: string } | null {
  if (typeof raw !== "string" || raw.length > 8192 || !secret) return null
  const [signature, payload, ...rest] = raw.split(".")
  if (!signature || !payload || rest.length) return null
  const expected = createHmac("sha256", secret).update(payload).digest()
  const given = Buffer.from(signature, "base64url")
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"))
    if (String(data?.algorithm ?? "").toUpperCase() !== "HMAC-SHA256") return null
    return /^\d{1,64}$/.test(String(data?.user_id ?? "")) ? { user_id: String(data.user_id) } : null
  } catch {
    return null
  }
}
