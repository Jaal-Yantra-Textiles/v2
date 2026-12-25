/**
 * #343 — JYT → instance notices over the JYT link (e.g. "PayU says something
 * happened to txnid X").
 *
 * Signed with JYT's existing pass key (`INSTANCE_PASS_PRIVATE_KEY`), checked on
 * the instance with `JYT_PASS_PUBLIC_KEY`, `aud` = that one instance. A notice
 * is NOT a sign-on pass and a pass is not a notice: a notice carries
 * `typ: "jyt-link-notice"` and no admin (so `verifyInstancePass` refuses it),
 * and the notice check requires that `typ` (so a pass is refused here).
 *
 * A notice is only a nudge. It carries no status the instance may act on: the
 * instance always asks JYT (`/link/payu/verify`) before marking anything paid.
 */
import { randomUUID } from "node:crypto"
import jwt from "jsonwebtoken"

import { PASS_ISSUER } from "./instance-pass"

export const NOTICE_TYPE = "jyt-link-notice"
const NOTICE_TTL_SECONDS = 60
const CLOCK_TOLERANCE_SECONDS = 30

const pem = (value: string | undefined) => (value ? value.replace(/\\n/g, "\n").trim() : "")

export type NoticeKind = "payu"

export type NoticeClaims = {
  kind: NoticeKind
  txnid: string
  sub: string
  jti: string
  exp: number
}

export function signInstanceNotice(input: {
  instance: { audience: string; partner_id: string }
  kind: NoticeKind
  txnid: string
}): string {
  const key = pem(process.env.INSTANCE_PASS_PRIVATE_KEY)
  if (!key) throw new Error("INSTANCE_PASS_PRIVATE_KEY is not set: JYT cannot sign instance notices")
  return jwt.sign({ typ: NOTICE_TYPE, kind: input.kind, txnid: input.txnid }, key, {
    algorithm: "ES256",
    issuer: PASS_ISSUER,
    audience: input.instance.audience,
    subject: input.instance.partner_id,
    jwtid: randomUUID(),
    expiresIn: NOTICE_TTL_SECONDS,
  })
}

export type NoticeVerifyResult =
  | { ok: true; claims: NoticeClaims }
  | { ok: false; message: string }

/** On the instance: is this a fresh, unused notice JYT signed for us? */
export function verifyInstanceNotice(token: string, kind: NoticeKind): NoticeVerifyResult {
  const key = pem(process.env.JYT_PASS_PUBLIC_KEY)
  const audience = process.env.JYT_INSTANCE_AUDIENCE
  if (!key || !audience) return { ok: false, message: "JYT notices are not set up on this store" }
  let claims: any
  try {
    claims = jwt.verify(String(token || ""), key, {
      algorithms: ["ES256"],
      issuer: PASS_ISSUER,
      audience,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
    })
  } catch {
    return { ok: false, message: "Notice is not valid" }
  }
  if (claims?.typ !== NOTICE_TYPE || claims?.kind !== kind) return { ok: false, message: "Not a notice of this kind" }
  if (typeof claims?.txnid !== "string" || !claims.txnid) return { ok: false, message: "Notice names no transaction" }
  if (typeof claims?.jti !== "string" || typeof claims?.sub !== "string") return { ok: false, message: "Notice is not whole" }
  const partnerId = process.env.JYT_LINK_PARTNER_ID
  if (partnerId && claims.sub !== partnerId) return { ok: false, message: "Notice is for another partner" }
  if (!consumeNotice(claims.jti, claims.exp)) return { ok: false, message: "Notice was already used" }
  return { ok: true, claims: claims as NoticeClaims }
}

const usedNotices = new Map<string, number>()

function consumeNotice(jti: string, expSeconds: number): boolean {
  const now = Date.now()
  for (const [id, until] of usedNotices) if (until < now) usedNotices.delete(id)
  if (usedNotices.has(jti)) return false
  usedNotices.set(jti, (expSeconds + CLOCK_TOLERANCE_SECONDS) * 1000)
  return true
}

/** Tests only. */
export function __resetNotices() {
  usedNotices.clear()
}
