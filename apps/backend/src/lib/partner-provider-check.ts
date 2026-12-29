/**
 * "Test" on a partner's own account: does the saved key work?
 *
 * One read per provider, on a fixed address. No email is sent, no parcel is
 * booked, no question is asked, nothing is charged. The provider's own error
 * text is not passed on (it can echo the request), only our plain sentence.
 */
import { socialCallbackUrl } from "./social-sign-in/apps"
import { checkSocialApp, isSocialProvider } from "./social-sign-in/protocol"

export type CheckResult = {
  ok: boolean
  message: string
  /** The provider did not answer: the key is neither good nor bad. */
  unreachable?: boolean
}

type Fetch = (url: string, init?: any) => Promise<any>
const TIMEOUT_MS = 8000

export const RESEND_DOMAINS_URL = "https://api.resend.com/domains"
export const ANTHROPIC_MODELS_URL = "https://api.anthropic.com/v1/models?limit=1"
const DELHIVERY_HOST = { live: "https://track.delhivery.com", test: "https://staging-express.delhivery.com" }

const get = (fetchImpl: Fetch, url: string, headers: Record<string, string>) =>
  fetchImpl(url, { method: "GET", headers, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) })

const noAnswer = (who: string): CheckResult => ({
  ok: false,
  unreachable: true,
  message: `${who} didn't answer. Please try again in a minute.`,
})

const domainOf = (email: unknown) => String(email ?? "").split("@")[1]?.trim().toLowerCase() ?? ""

async function checkResend(key: string, fromEmail: unknown, fetchImpl: Fetch): Promise<CheckResult> {
  const res = await get(fetchImpl, RESEND_DOMAINS_URL, { Authorization: `Bearer ${key}` })
  const body: any = await res.json().catch(() => ({}))
  if (res.ok) {
    const from = domainOf(fromEmail)
    const domain = (Array.isArray(body?.data) ? body.data : []).find((d: any) => {
      const name = String(d?.name ?? "").toLowerCase()
      return name && (from === name || from.endsWith(`.${name}`))
    })
    if (!domain) return { ok: false, message: `The key works, but ${from} isn't a domain in this Resend account.` }
    if (domain.status !== "verified") {
      return { ok: false, message: `The key works, but Resend hasn't verified ${from} yet. Finish its DNS records in Resend.` }
    }
    return { ok: true, message: `The key works and ${from} is verified.` }
  }
  // A key allowed to send only may not read domains. That is a working key.
  if (body?.name === "restricted_api_key") {
    return { ok: true, message: "The key works. It can only send, so we couldn't check your domain." }
  }
  if ([400, 401, 403].includes(res.status)) {
    return { ok: false, message: "Resend refused this key. Copy it again from Resend, under API Keys." }
  }
  return noAnswer("Resend")
}

async function checkDelhivery(key: string, mode: unknown, fetchImpl: Fetch): Promise<CheckResult> {
  const host = mode === "test" ? DELHIVERY_HOST.test : DELHIVERY_HOST.live
  const res = await get(fetchImpl, `${host}/c/api/pin-codes/json/?filter_codes=110001`, {
    Authorization: `Token ${key}`,
    Accept: "application/json",
  })
  if (res.ok) {
    const body: any = await res.json().catch(() => null)
    return body?.delivery_codes ? { ok: true, message: "The token works." } : noAnswer("Delhivery")
  }
  if ([401, 403].includes(res.status)) {
    return {
      ok: false,
      message:
        mode === "test"
          ? "Delhivery refused this token on its test system. A live token works only as Live."
          : "Delhivery refused this token. Copy it again from Delhivery One, under API setup.",
    }
  }
  return noAnswer("Delhivery")
}

async function checkClaude(key: string, fetchImpl: Fetch): Promise<CheckResult> {
  const res = await get(fetchImpl, ANTHROPIC_MODELS_URL, { "x-api-key": key, "anthropic-version": "2023-06-01" })
  if (res.ok) return { ok: true, message: "The key works." }
  if ([401, 403].includes(res.status)) {
    return { ok: false, message: "Claude refused this key. Copy it again from platform.claude.com, under API keys." }
  }
  return noAnswer("Claude")
}

const delhiveryTransport = (): Fetch | undefined =>
  process.env.DELHIVERY_STUB === "1"
    ? require("../modules/shipping-providers/delhivery/stub-fetch").createDelhiveryStubFetch()
    : undefined

export async function checkProviderAccount(
  row: any,
  encryption: { decrypt: (data: any) => string },
  fetchImpl?: Fetch
): Promise<CheckResult> {
  const cfg = row?.api_config ?? {}
  let key = ""
  try {
    key = cfg.api_key_encrypted ? encryption.decrypt(cfg.api_key_encrypted) : ""
  } catch {
    key = ""
  }
  if (!key) return { ok: false, message: "No key is saved, or it can't be read. Replace the key." }
  const call = fetchImpl ?? (fetch as unknown as Fetch)
  try {
    if (cfg.provider === "resend") return await checkResend(key, cfg.from_email, call)
    if (cfg.provider === "anthropic") return await checkClaude(key, call)
    if (row.category === "social_login" && isSocialProvider(cfg.provider)) {
      return await checkSocialApp(cfg.provider, { client_id: String(cfg.client_id ?? ""), secret: key }, socialCallbackUrl())
    }
    if (cfg.provider === "delhivery") {
      return await checkDelhivery(key, cfg.mode, fetchImpl ?? delhiveryTransport() ?? call)
    }
  } catch {
    return noAnswer("The provider")
  }
  return { ok: false, unreachable: true, message: "This account can't be tested here yet." }
}
