/**
 * #343 — PayU for a partner's dedicated instance, done on JYT.
 *
 * The instance never holds a PayU key or salt. It asks JYT over the link:
 *   /link/payu/session  JYT picks the merchant account, mints the txnid and
 *                       hash, records the txnid against the partner, and
 *                       returns what the storefront posts to PayU (key, txnid,
 *                       hash, amount…, surl/furl back on the INSTANCE).
 *   /link/payu/verify   JYT asks PayU (`verify_payment`) server-side, with the
 *                       account that took the money, and answers the trusted
 *                       status and amount.
 *   /link/payu/refund   JYT asks PayU to refund.
 *
 * Whose account: exactly as on JYT — the partner's own active PayU config if
 * they have one, else JYT's merchant (`resolvePartnerPayuCredentials` decides
 * the same way from a sales channel; here the partner is known directly).
 *
 * PayU's S2S webhook reaches JYT (JYT's URL is the one registered). A webhook
 * for a link txnid is routed by the stored txnid → partner → instance and the
 * instance gets a signed nudge (`jyt-link-notice.ts`); it then verifies.
 */
import { createHash, randomBytes } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { dedicatedInstanceFor, type DedicatedInstance } from "./instance-pass"
import type { LinkCaller } from "./jyt-link"
import { DEPOSIT_TOPUP_PURPOSE } from "./jyt-link-maker-orders"
import { signInstanceNotice } from "./jyt-link-notice"
import { refundPayuPayment, type RefundInitiation } from "./payments/payu-refund"
import { verifyPayuTransaction, type VerifyResult } from "../api/store/payu/lib/verify-payment"
import { JYT_LINK_MODULE } from "../modules/jyt_link"
import { readPayuSalt } from "../modules/partner-payment-config/lib/credentials"
import { PAYU_CONFIG_PROVIDER_ID } from "../modules/payu-payment/lib/resolve-partner-creds"
import { creditDepositTopupWorkflow } from "../workflows/jyt-link/maker-orders"

export type PayuMerchant = {
  key: string
  salt: string
  mode: "test" | "live"
  merchant: "partner" | "jyt"
  config_id: string | null
}

export type LinkPaymentRow = {
  id: string
  partner_id: string
  instance_audience: string
  txnid: string
  reference: string
  amount: number
  currency_code: string
  merchant: "partner" | "jyt"
  partner_payment_config_id: string | null
  mode: string
  status: "pending" | "captured" | "failed"
  mihpayid: string | null
  verified_amount?: number | null
  verified_at?: Date | string | null
  refunds?: any[] | null
  last_notified_at?: Date | string | null
  created_at?: Date | string
  /** `{ purpose: "deposit_topup" }` for a payment the partner made to add to their deposit (#3062). */
  metadata?: Record<string, any> | null
}

export type LinkPayuDeps = {
  /** The account a NEW payment for this partner goes to. Null: PayU is not set up. */
  merchantFor(partnerId: string): Promise<PayuMerchant | null>
  /** JYT's own account. A deposit top-up always goes here, whatever account the partner's sales use. */
  jytMerchant?(): PayuMerchant | null
  /** PayU itself has confirmed this payment (called on every re-check, so it must be safe to repeat). */
  onCaptured?(row: LinkPaymentRow): Promise<unknown>
  /** The account an EXISTING payment was taken on (to verify / refund it). */
  merchantForPayment(row: LinkPaymentRow): Promise<PayuMerchant | null>
  payments: {
    list(filters: Record<string, unknown>, opts?: { take?: number; newestFirst?: boolean }): Promise<LinkPaymentRow[]>
    create(row: Omit<LinkPaymentRow, "id">): Promise<LinkPaymentRow>
    update(id: string, patch: Partial<LinkPaymentRow>): Promise<LinkPaymentRow>
  }
  verify(m: PayuMerchant, txnid: string, minAmount: number): Promise<VerifyResult>
  refund(m: PayuMerchant, input: { mihpayid: string; amount: number }): Promise<RefundInitiation & { token: string }>
  instanceFor(partnerId: string): DedicatedInstance | null
  /** Send the signed nudge to the instance. Throws on a failed delivery. */
  notify(instance: DedicatedInstance, txnid: string): Promise<void>
  logger?: { warn?: (m: string) => void; info?: (m: string) => void }
}

export type LinkPayuSessionInput = {
  amount: number
  currency_code: string
  reference: string
  firstname: string
  email: string
  phone?: string
  productinfo?: string
  surl: string
  furl: string
}

export const PAYU_FORM_URL = {
  test: "https://test.payu.in/_payment",
  live: "https://secure.payu.in/_payment",
} as const

const sha512 = (s: string) => createHash("sha512").update(s).digest("hex")

/** PayU initiate hash: key|txnid|amount|productinfo|firstname|email|udf1..udf5||||||salt. */
export function payuInitiateHash(
  m: { key: string; salt: string },
  f: { txnid: string; amount: string; productinfo: string; firstname: string; email: string; udf?: string[] }
): string {
  const udf = [0, 1, 2, 3, 4].map((i) => f.udf?.[i] ?? "")
  return sha512([m.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, ...udf, "", "", "", "", "", m.salt].join("|"))
}

/** ≤ 25 chars, PayU's limit. `jl` marks a link txnid for whoever reads PayU's dashboard. */
export function newLinkTxnid(now = Date.now()): string {
  return `jl${now.toString(36)}${randomBytes(5).toString("hex")}`
}

const originOf = (u: string): string | null => {
  try {
    const url = new URL(u)
    return url.protocol === "https:" || url.hostname === "localhost" ? url.origin : null
  } catch {
    return null
  }
}

/**
 * Where PayU may send the buyer back: only the instance's own backend, or a
 * storefront origin named in its registry entry (`storefront_origins`). Never
 * a URL the request makes up — that would turn JYT's PayU form into an open
 * redirect.
 */
export function allowedReturnOrigins(caller: LinkCaller, instance: DedicatedInstance | null): Set<string> {
  const out = new Set<string>()
  const api = originOf(caller.api_url)
  if (api) out.add(api)
  for (const o of ((instance as any)?.storefront_origins || []) as unknown[]) {
    const origin = typeof o === "string" ? originOf(o) : null
    if (origin) out.add(origin)
  }
  return out
}

const money = (n: unknown) => Math.round(Number(n) * 100) / 100

export async function linkPayuSession(
  deps: LinkPayuDeps,
  caller: LinkCaller,
  input: LinkPayuSessionInput,
  /** #3062: a top-up of the partner's deposit with JYT. Always taken on JYT's own account. */
  opts: { purpose?: string } = {}
) {
  if (String(input.currency_code || "").toLowerCase() !== "inr") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayU through JYT takes INR only")
  }
  const amountNum = money(input.amount)
  if (!(amountNum > 0)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "amount must be positive")

  const allowed = allowedReturnOrigins(caller, deps.instanceFor(caller.partner_id))
  for (const [name, url] of [["surl", input.surl], ["furl", input.furl]] as const) {
    const origin = originOf(url)
    if (!origin || !allowed.has(origin)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `${name} must point back to this store (${[...allowed].join(", ") || "no origin registered"})`
      )
    }
  }

  const m = opts.purpose ? deps.jytMerchant?.() ?? null : await deps.merchantFor(caller.partner_id)
  if (!m) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "PayU is not set up for this store")
  if (opts.purpose && m.merchant !== "jyt") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A balance top-up can only be paid to JYT")
  }

  const txnid = newLinkTxnid()
  const amount = amountNum.toFixed(2)
  const productinfo = (input.productinfo || "Order").slice(0, 100)
  const firstname = (input.firstname || "Customer").slice(0, 60)
  const email = input.email
  // udf1 stays EMPTY on purpose: JYT's payment-link webhook processor reads
  // udf1 as a JYT cart id. The reference lives in our row, not on the wire.
  const hash = payuInitiateHash(m, { txnid, amount, productinfo, firstname, email })

  await deps.payments.create({
    partner_id: caller.partner_id,
    instance_audience: caller.audience,
    txnid,
    reference: input.reference,
    amount: amountNum,
    currency_code: "inr",
    merchant: m.merchant,
    partner_payment_config_id: m.config_id,
    mode: m.mode,
    status: "pending",
    mihpayid: null,
    ...(opts.purpose ? { metadata: { purpose: opts.purpose } } : {}),
  })

  return {
    txnid,
    key: m.key,
    hash,
    amount,
    productinfo,
    firstname,
    email,
    phone: input.phone || "",
    surl: input.surl,
    furl: input.furl,
    udf1: "",
    payment_url: PAYU_FORM_URL[m.mode],
    merchant: m.merchant,
  }
}

const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "No PayU transaction with that txnid for this partner")

async function ownPayment(deps: LinkPayuDeps, caller: LinkCaller, txnid: string): Promise<LinkPaymentRow> {
  if (!txnid) throw notFound()
  const [row] = await deps.payments.list({ partner_id: caller.partner_id, txnid })
  if (!row || row.partner_id !== caller.partner_id) throw notFound()
  return row
}

/** Ask PayU, record what it said on our row, and return it. Never downgrades a capture. */
async function refreshFromPayu(deps: LinkPayuDeps, row: LinkPaymentRow) {
  const m = await deps.merchantForPayment(row)
  if (!m) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The PayU account that took this payment is no longer available")
  const v = await deps.verify(m, row.txnid, Number(row.amount))
  const failed = v.status === "failure" || v.status === "failed"
  const status: LinkPaymentRow["status"] =
    row.status === "captured" || v.paid ? "captured" : failed ? "failed" : "pending"
  const mihpayid = (v.raw?.mihpayid as string) || row.mihpayid || null
  await deps.payments.update(row.id, {
    status,
    mihpayid,
    verified_amount: v.amount,
    verified_at: new Date(),
  })
  if (v.paid && deps.onCaptured) {
    // Best effort here; the next re-check (webhook or the instance's verify) tries again.
    try {
      await deps.onCaptured({ ...row, status: "captured", mihpayid, verified_amount: v.amount })
    } catch (e: any) {
      deps.logger?.warn?.(`[jyt-link payu] after-capture step failed for ${row.txnid}: ${e?.message}`)
    }
  }
  return { v, status, mihpayid }
}

export async function linkPayuVerify(deps: LinkPayuDeps, caller: LinkCaller, txnid: string) {
  const row = await ownPayment(deps, caller, txnid)
  const { v, status, mihpayid } = await refreshFromPayu(deps, row)
  // Only the NEWEST txnid for a reference counts: after a cart change the
  // instance starts a new one, and an older, smaller txnid must not pay it.
  const [newest] = await deps.payments.list(
    { partner_id: caller.partner_id, reference: row.reference },
    { take: 1, newestFirst: true }
  )
  return {
    txnid: row.txnid,
    reference: row.reference,
    latest: !newest || newest.id === row.id,
    paid: v.paid,
    status,
    payu_status: v.status,
    amount: v.amount,
    expected_amount: Number(row.amount),
    mihpayid,
    merchant: row.merchant,
  }
}

export async function linkPayuRefund(
  deps: LinkPayuDeps,
  caller: LinkCaller,
  input: { txnid: string; amount: number }
) {
  const row = await ownPayment(deps, caller, input.txnid)
  if (row.status !== "captured" || !row.mihpayid) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only a verified, captured payment can be refunded")
  }
  const amount = money(input.amount)
  const refunded = (row.refunds || [])
    .filter((r: any) => r?.accepted)
    .reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0)
  const captured = Number(row.verified_amount ?? row.amount)
  if (!(amount > 0) || amount > money(captured - refunded) + 0.001) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Refund must be between 0 and ${money(captured - refunded)} (captured ${captured}, refunded ${money(refunded)})`
    )
  }
  const m = await deps.merchantForPayment(row)
  if (!m) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The PayU account that took this payment is no longer available")
  const r = await deps.refund(m, { mihpayid: row.mihpayid, amount })
  await deps.payments.update(row.id, {
    refunds: [
      ...(row.refunds || []),
      { amount, token: r.token, request_id: r.request_id, accepted: r.accepted, message: r.message, at: new Date().toISOString() },
    ],
  })
  return { accepted: r.accepted, request_id: r.request_id, message: r.message, token: r.token }
}

/**
 * JYT's PayU webhook, first step: is this txnid one of the link's? If so,
 * record PayU's own answer on our row (verify, never the payload) and nudge
 * the instance that started it. `routed: false` = not ours, carry on as before.
 */
export async function routeLinkPayuWebhook(
  deps: LinkPayuDeps,
  payload: Record<string, any>
): Promise<{ routed: boolean; forwarded?: boolean; reason?: string }> {
  const txnid = String(payload?.txnid || "").trim()
  if (!txnid) return { routed: false }
  const [row] = await deps.payments.list({ txnid })
  if (!row) return { routed: false }

  try {
    await refreshFromPayu(deps, row)
  } catch (e: any) {
    deps.logger?.warn?.(`[jyt-link payu] verify on webhook failed for ${txnid}: ${e?.message}`)
  }

  const instance = deps.instanceFor(row.partner_id)
  if (!instance || instance.audience !== row.instance_audience) {
    // Cut off (or moved): nothing to tell. The row keeps PayU's answer.
    deps.logger?.warn?.(`[jyt-link payu] no linked instance for ${txnid} (partner ${row.partner_id})`)
    return { routed: true, forwarded: false, reason: "instance not linked" }
  }
  try {
    await deps.notify(instance, txnid)
    await deps.payments.update(row.id, { last_notified_at: new Date() })
    return { routed: true, forwarded: true }
  } catch (e: any) {
    deps.logger?.warn?.(`[jyt-link payu] could not notify ${instance.audience} for ${txnid}: ${e?.message}`)
    return { routed: true, forwarded: false, reason: "notify failed" }
  }
}

// ─── Real wiring ─────────────────────────────────────────────────────────────

const modeOf = (m: unknown): "test" | "live" => (String(m || "").toLowerCase() === "live" ? "live" : "test")

function jytMerchant(): PayuMerchant | null {
  const key = process.env.PAYU_MERCHANT_KEY
  const salt = process.env.PAYU_MERCHANT_SALT
  if (!key || !salt) return null
  return { key, salt, mode: modeOf(process.env.PAYU_MODE), merchant: "jyt", config_id: null }
}

const fromConfig = (c: any): PayuMerchant | null => {
  const key = c?.credentials?.merchant_key
  const salt = readPayuSalt(c?.credentials)
  if (!key || !salt) return null
  return { key, salt, mode: modeOf(c?.credentials?.mode), merchant: "partner", config_id: String(c.id) }
}

export async function postNotice(instance: DedicatedInstance, txnid: string, fetchImpl: typeof fetch = fetch) {
  const token = signInstanceNotice({ instance, kind: "payu", txnid })
  const res = await fetchImpl(`${instance.api_url.replace(/\/+$/, "")}/hooks/jyt-link/payu`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "jyt-link/1" },
    body: JSON.stringify({ token }),
  })
  if (!res.ok) throw new Error(`instance answered ${res.status}`)
}

export function containerLinkPayuDeps(container: MedusaContainer): LinkPayuDeps {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const configs: any = container.resolve("partner_payment_config")
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  return {
    merchantFor: async (partnerId) => {
      const rows: any[] = await configs.listPartnerPaymentConfigs({
        partner_id: partnerId,
        provider_id: PAYU_CONFIG_PROVIDER_ID,
        is_active: true,
      })
      // Same order of preference as JYT checkout: the partner's own account
      // if it is complete, else JYT's merchant.
      return (rows?.[0] && fromConfig(rows[0])) || jytMerchant()
    },
    jytMerchant: () => jytMerchant(),
    // A confirmed top-up goes onto the deposit through its workflow.
    onCaptured: async (row) => {
      if (row.metadata?.purpose !== DEPOSIT_TOPUP_PURPOSE) return
      await creditDepositTopupWorkflow(container).run({ input: { payment: row } })
    },
    merchantForPayment: async (row) => {
      if (row.merchant === "jyt") return jytMerchant()
      if (!row.partner_payment_config_id) return null
      const [c] = await configs.listPartnerPaymentConfigs({
        id: row.partner_payment_config_id,
        partner_id: row.partner_id,
      })
      return c ? fromConfig(c) : null
    },
    payments: {
      list: (filters, opts) =>
        svc.listLinkPayments(filters, {
          take: opts?.take ?? 1,
          order: { created_at: opts?.newestFirst ? "DESC" : "ASC" },
        }),
      create: (row) => svc.createLinkPayments(row),
      update: (id, patch) => svc.updateLinkPayments({ id, ...patch }),
    },
    verify: (m, txnid, minAmount) => verifyPayuTransaction({ key: m.key, salt: m.salt, mode: m.mode, txnid, minAmount }),
    refund: (m, input) => refundPayuPayment({ key: m.key, salt: m.salt, mode: m.mode }, input),
    instanceFor: (partnerId) => dedicatedInstanceFor(partnerId),
    notify: (instance, txnid) => postNotice(instance, txnid),
    logger,
  }
}
