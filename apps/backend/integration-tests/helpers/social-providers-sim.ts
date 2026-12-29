/**
 * Google and Facebook, played inside the test process. `fetch` is swapped, so
 * no request leaves the machine. Everything here is invented.
 */
import { createHash, createHmac } from "crypto"

export const GOOGLE = { client_id: "111-invented.apps.googleusercontent.com", secret: "google-invented-secret-jytg" }
export const FACEBOOK = { client_id: "100000000000001", secret: "facebook-invented-secret-jytf" }

export type GooglePerson = {
  sub: string
  email?: string
  email_verified?: boolean | string
  hd?: string
  given_name?: string
  family_name?: string
}
export type FacebookPerson = { id: string; email?: string }

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url")
const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

export function createSocialSim() {
  const apps = new Map<string, string>([
    [GOOGLE.client_id, GOOGLE.secret],
    [FACEBOOK.client_id, FACEBOOK.secret],
  ])
  const codes = new Map<string, { person: any; asked: URLSearchParams }>()
  const tokens = new Map<string, { person: any; secret: string }>()
  const calls: { url: string; body: URLSearchParams }[] = []
  let seq = 0
  /** Change claims before Google "signs" them. */
  let tamper: (claims: any) => any = (c) => c
  let down = false

  const google = (body: URLSearchParams) => {
    if (apps.get(body.get("client_id")!) !== body.get("client_secret")) return answer(401, { error: "invalid_client" })
    const code = codes.get(body.get("code")!)
    codes.delete(body.get("code")!)
    if (!code || code.asked.get("client_id") !== body.get("client_id")) return answer(400, { error: "invalid_grant" })
    if (code.asked.get("redirect_uri") !== body.get("redirect_uri")) return answer(400, { error: "redirect_uri_mismatch" })
    const challenge = createHash("sha256").update(body.get("code_verifier") ?? "").digest("base64url")
    if (challenge !== code.asked.get("code_challenge")) return answer(400, { error: "invalid_grant" })
    const claims = tamper({
      iss: "https://accounts.google.com",
      aud: body.get("client_id"),
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce: code.asked.get("nonce"),
      ...code.person,
    })
    return answer(200, { access_token: "x", id_token: `${b64({ alg: "RS256" })}.${b64(claims)}.sig` })
  }

  const facebookToken = (body: URLSearchParams) => {
    const id = body.get("client_id")!
    if (!apps.has(id)) return answer(400, { error: { message: "Error validating application.", code: 101 } })
    if (apps.get(id) !== body.get("client_secret")) {
      return answer(400, { error: { message: "Error validating client secret.", type: "OAuthException", code: 1 } })
    }
    if (body.get("grant_type") === "client_credentials") return answer(200, { access_token: `${id}|app`, token_type: "bearer" })
    const code = codes.get(body.get("code")!)
    codes.delete(body.get("code")!)
    if (!code || code.asked.get("redirect_uri") !== body.get("redirect_uri") || code.asked.get("client_id") !== id) {
      return answer(400, { error: { message: "This authorization code has been used.", code: 100 } })
    }
    const token = `fbtok-${++seq}`
    tokens.set(token, { person: code.person, secret: apps.get(id)! })
    return answer(200, { access_token: token, token_type: "bearer", expires_in: 5000 })
  }

  const facebookMe = (url: URL) => {
    const t = tokens.get(url.searchParams.get("access_token") ?? "")
    if (!t) return answer(400, { error: { code: 190 } })
    const proof = createHmac("sha256", t.secret)
      .update(`${url.searchParams.get("access_token")}|${url.searchParams.get("appsecret_time")}`)
      .digest("hex")
    if (proof !== url.searchParams.get("appsecret_proof")) return answer(400, { error: { code: 100 } })
    return answer(200, t.person)
  }

  const real = global.fetch
  return {
    calls,
    apps,
    install() {
      global.fetch = (async (input: any, init: any) => {
        const url = new URL(typeof input === "string" ? input : input.url ?? String(input))
        const ours = url.host === "oauth2.googleapis.com" || url.host === "graph.facebook.com"
        if (!ours) return real(input, init)
        const body = new URLSearchParams(String(init?.body ?? ""))
        calls.push({ url: url.toString(), body })
        if (down) throw new Error("simulated outage")
        if (url.host === "oauth2.googleapis.com") return google(body)
        return url.pathname.endsWith("/me") ? facebookMe(url) : facebookToken(body)
      }) as any
    },
    uninstall() {
      global.fetch = real
    },
    reset() {
      apps.clear()
      apps.set(GOOGLE.client_id, GOOGLE.secret).set(FACEBOOK.client_id, FACEBOOK.secret)
      codes.clear()
      tokens.clear()
      calls.length = 0
      tamper = (c) => c
      down = false
    },
    tamperGoogle: (fn: (claims: any) => any) => void (tamper = fn),
    setDown: (v: boolean) => void (down = v),
    /** The person agrees on Google's or Facebook's page: the address they are sent back to. */
    approve(authorizeUrl: string, person: GooglePerson | FacebookPerson) {
      const asked = new URL(authorizeUrl).searchParams
      const code = `code-${++seq}`
      codes.set(code, { person, asked })
      return { code, state: asked.get("state")! }
    },
    signedRequest(userId: string, secret: string, more: Record<string, unknown> = {}) {
      const payload = b64({ algorithm: "HMAC-SHA256", issued_at: 1, user_id: userId, ...more })
      return `${createHmac("sha256", secret).update(payload).digest("base64url")}.${payload}`
    },
  }
}
