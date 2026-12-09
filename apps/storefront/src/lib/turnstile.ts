import "server-only"

/**
 * Cloudflare Turnstile, server side (siteverify). The secret never reaches the
 * browser.
 *
 * The tracking page is gated only when BOTH keys are set
 * (`NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`), so a deploy
 * missing either one keeps tracking working instead of locking buyers out.
 */
export function turnstileEnabled(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY)
}

export async function verifyTurnstile(
  token: string | null | undefined,
  remoteip?: string | null
): Promise<{ ok: boolean; reason?: string }> {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!secret) return { ok: true, reason: "not_configured" }
  if (!token) return { ok: false, reason: "missing-input-response" }

  const body = new URLSearchParams({ secret, response: token })
  if (remoteip) body.set("remoteip", remoteip)
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    })
    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] }
    return data.success
      ? { ok: true }
      : { ok: false, reason: (data["error-codes"] || []).join(",") || "failed" }
  } catch {
    return { ok: false, reason: "siteverify_unreachable" }
  }
}
