import { oneapiHosts, oneapiLinkTxnsUrl } from "../../api/store/payu/payment-link/lib"

/**
 * #2732 — is an open PayU payment link still worth handing back?
 *
 * Found in a local end-to-end test (2026-12-03): a link allows ONE payment.
 * An attempt that was abandoned (bank page left open until it expired) stays
 * `initiated` for ever, and PayU then shows the link as a 404 while its API
 * still calls the link "active". Handing the same link back left the payer
 * with no way to pay.
 */
export type PayuLinkTxn = { status: string; created_at: Date | null; amount: number | null; txnid: string | null }
export type PayuLinkState = { active: boolean; txns: PayuLinkTxn[] }

export type OpenLinkDecision =
  | { action: "reuse" }
  | { action: "settle"; txnid: string | null }
  | { action: "replace"; why: string }
  | { action: "wait"; until: Date }

/** How long an attempt may stay unfinished before we treat it as abandoned. */
export const ATTEMPT_GRACE_MS = 15 * 60 * 1000

const FINAL_FAILURES = new Set(["failure", "failed", "dropped", "bounced", "usercancelled", "cancelled"])

/** PayU writes `2026-12-03 10:52:26.0`, India time, with no zone. */
export function parsePayuTime(s: unknown): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(String(s ?? ""))
  if (!m) return null
  const d = new Date(`${m[1]}T${m[2]}+05:30`)
  return isNaN(d.getTime()) ? null : d
}

/**
 * PURE — what to do with the open link, given what PayU says about it.
 * `state` null means PayU could not be asked: keep today's behaviour (reuse).
 */
export function decideOpenLink(state: PayuLinkState | null, now: Date, amount: number): OpenLinkDecision {
  if (!state) return { action: "reuse" }
  const paid = state.txns.find((t) => t.status === "success" && (t.amount == null || t.amount >= amount))
  if (paid) return { action: "settle", txnid: paid.txnid }
  if (!state.active) return { action: "replace", why: "link_inactive" }
  if (!state.txns.length) return { action: "reuse" }

  const unfinished = state.txns.filter((t) => t.status !== "success" && !FINAL_FAILURES.has(t.status))
  const latest = unfinished
    .map((t) => t.created_at?.getTime() ?? 0)
    .reduce((a, b) => Math.max(a, b), 0)
  if (unfinished.length && latest + ATTEMPT_GRACE_MS > now.getTime()) {
    // Maybe a UPI payment still on its way: a new link now could take the money twice.
    return { action: "wait", until: new Date(latest + ATTEMPT_GRACE_MS) }
  }
  return { action: "replace", why: unfinished.length ? "attempt_abandoned" : "attempt_failed" }
}

/** Never throws; null when PayU is not configured or cannot be reached. */
export async function readPayuLinkState(invoiceNumber: string): Promise<PayuLinkState | null> {
  const clientId = process.env.PAYU_CLIENT_ID
  const clientSecret = process.env.PAYU_CLIENT_SECRET
  const merchantId = process.env.PAYU_MERCHANT_ID
  if (!clientId || !clientSecret || !merchantId || !invoiceNumber) return null
  const mode = process.env.PAYU_ONEAPI_MODE
  try {
    const tr = await fetch(oneapiHosts(mode).token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret,
        scope: "read_payment_links",
      }).toString(),
    })
    const tj: any = await tr.json().catch(() => ({}))
    if (!tj.access_token) return null
    const headers = { Authorization: `Bearer ${tj.access_token}`, merchantId: String(merchantId) }

    const lr = await fetch(`${oneapiHosts(mode).links}/${encodeURIComponent(invoiceNumber)}`, { headers })
    const lj: any = await lr.json().catch(() => ({}))
    const link = lj?.result
    if (!lr.ok || !link) return null

    const xr = await fetch(oneapiLinkTxnsUrl(mode, invoiceNumber), { headers })
    const xj: any = await xr.json().catch(() => ({}))
    if (!xr.ok || !Array.isArray(xj?.result?.data)) return null

    const status = String(link.status ?? "").toLowerCase()
    return {
      active: link.active !== false && (status === "" || status === "active"),
      txns: (xj.result.data as any[]).map((t) => ({
        status: String(t?.status ?? "").toLowerCase(),
        created_at: parsePayuTime(t?.createdOn),
        amount: t?.settledAmount != null && !isNaN(Number(t.settledAmount)) ? Number(t.settledAmount) : null,
        txnid: t?.transactionId != null ? String(t.transactionId) : null,
      })),
    }
  } catch {
    return null
  }
}
