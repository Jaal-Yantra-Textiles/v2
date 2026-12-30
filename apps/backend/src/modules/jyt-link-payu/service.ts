/**
 * #343 — PayU on a partner's dedicated instance, through JYT.
 *
 * The instance holds no PayU key or salt. Every PayU step is a JYT link call:
 * JYT picks the merchant account (the partner's own, else JYT's), signs the
 * form, asks PayU to verify, and refunds. Provider id:
 * `pp_jyt-link-payu_jyt-link-payu`. Registered only when the link key is set.
 *
 * 🔴 Nothing here is marked paid without a verify call to JYT, and the
 * verified answer must be for THIS session: payment-session `data` is
 * buyer-writable, so a txnid in it proves nothing on its own. JYT returns the
 * session id it recorded for the txnid (`reference`) and whether the txnid is
 * the newest one for it (`latest`); both must match.
 */
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  Logger,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import { AbstractPaymentProvider, MedusaError, PaymentSessionStatus } from "@medusajs/framework/utils"

import { linkRequest } from "../../lib/jyt-link"
import { providerAmount } from "../../lib/payments/provider-amount"

type Options = {
  /** Default return URLs (instance backend or storefront); JYT checks their origin. */
  surl?: string
  furl?: string
}

export type LinkVerifyAnswer = {
  txnid: string
  reference: string
  latest: boolean
  paid: boolean
  status: "pending" | "captured" | "failed"
  payu_status: string | null
  amount: number | null
  expected_amount: number
  mihpayid: string | null
  merchant: "partner" | "jyt"
}

const money = (n: unknown) => Math.round(providerAmount(n) * 100) / 100

/**
 * PURE: may this session be marked paid on this verified answer? Only when JYT
 * (PayU) says paid, the txnid belongs to THIS session and is its newest, and
 * the amount covers what the session expects.
 */
export function verifiedPaidFor(
  v: LinkVerifyAnswer | null | undefined,
  sessionId: string | null | undefined,
  expectedAmount?: number
): boolean {
  if (!v || !v.paid || !v.latest) return false
  if (!sessionId || v.reference !== sessionId) return false
  const paid = Number(v.amount)
  if (!Number.isFinite(paid)) return false
  if (paid + 0.005 < Number(v.expected_amount)) return false
  if (expectedAmount != null && Number.isFinite(expectedAmount) && paid + 0.005 < expectedAmount) return false
  return true
}

class JytLinkPayuProviderService extends AbstractPaymentProvider<Options> {
  static identifier = "jyt-link-payu"

  protected logger_?: Logger
  protected opts_: Options
  /** Tests swap this. */
  protected request: typeof linkRequest

  constructor(container: { logger?: Logger }, options: Options = {}) {
    super(container as any, options)
    this.logger_ = container?.logger
    this.opts_ = options || {}
    this.request = linkRequest
  }

  private async startSession(input: {
    amount: unknown
    currency_code: string
    context: any
    data: any
    reference: string
  }) {
    const c = input.context || {}
    const customer = c.customer || {}
    const surl = String(input.data?.surl || this.opts_.surl || "")
    const furl = String(input.data?.furl || this.opts_.furl || surl)
    if (!surl) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "No PayU return URL (JYT_LINK_PAYU_SURL) on this store")
    }
    const s = await this.request<any>("/link/payu/session", {
      body: {
        amount: money(input.amount),
        currency_code: String(input.currency_code || "inr").toLowerCase(),
        reference: input.reference,
        firstname: String(customer.first_name || input.data?.firstname || "Customer").slice(0, 60),
        email: String(c.email || customer.email || input.data?.email || ""),
        phone: String(customer.phone || input.data?.phone || "").slice(0, 20) || undefined,
        surl,
        furl,
      },
    })
    return {
      id: s.txnid,
      data: {
        txnid: s.txnid,
        key: s.key,
        hash: s.hash,
        amount: s.amount,
        productinfo: s.productinfo,
        firstname: s.firstname,
        email: s.email,
        phone: s.phone,
        surl: s.surl,
        furl: s.furl,
        udf1: s.udf1,
        payment_url: s.payment_url,
        reference: input.reference,
        currency: "INR",
        via: "jyt-link",
        status: "pending",
      },
    }
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const reference = String((input.context as any)?.idempotency_key || (input.data as any)?.session_id || "")
    if (!reference) throw new MedusaError(MedusaError.Types.INVALID_DATA, "No payment session id to start PayU with")
    return this.startSession({ ...input, reference } as any)
  }

  /** A changed amount gets a NEW txnid (JYT then treats the old one as stale). */
  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const data: any = input.data || {}
    if (input.amount == null || money(input.amount) === money(data.amount)) return { data }
    const reference = String((input.context as any)?.idempotency_key || data.reference || data.session_id || "")
    const started = await this.startSession({ ...input, data, reference } as any)
    return { data: started.data }
  }

  private async verify(txnid: string): Promise<LinkVerifyAnswer | null> {
    try {
      return await this.request<LinkVerifyAnswer>("/link/payu/verify", { body: { txnid } })
    } catch (e: any) {
      this.logger_?.warn?.(`[jyt-link-payu] verify unavailable for ${txnid}: ${e?.message}`)
      return null
    }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const data: any = input.data || {}
    const txnid = String(data.txnid || "")
    // Medusa sets idempotency_key to the session id; data is the buyer's to edit.
    const sessionId = String((input.context as any)?.idempotency_key || "")
    if (!txnid) return { data, status: "pending" }

    const v = await this.verify(txnid)
    if (verifiedPaidFor(v, sessionId)) {
      return {
        data: {
          ...data,
          mihpayid: v!.mihpayid,
          verified: true,
          verified_amount: v!.amount,
          status: "captured",
          // JYT's answer, never the session's: whose account the buyer paid into.
          collected_by: v!.merchant === "partner" ? "seller" : "jyt",
        },
        status: "captured",
      }
    }
    if (v && v.reference === sessionId && v.status === "failed") {
      return { data: { ...data, status: "failed" }, status: "error" }
    }
    if (v?.paid && v.reference !== sessionId) {
      this.logger_?.warn?.(`[jyt-link-payu] txnid ${txnid} is paid but belongs to another session; not authorizing`)
    }
    return { data, status: "pending" }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const data: any = input.data || {}
    if (data.verified === true && data.status === "captured") return { data }
    const v = await this.verify(String(data.txnid || ""))
    if (!v?.paid) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "PayU has not confirmed this payment")
    return { data: { ...data, mihpayid: v.mihpayid, verified: true, status: "captured" } }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const data: any = input.data || {}
    const r = await this.request<any>("/link/payu/refund", {
      body: { txnid: String(data.txnid || ""), amount: money(input.amount) },
    })
    if (!r?.accepted) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, r?.message || "PayU refused the refund")
    return {
      data: {
        ...data,
        refunds: [...(data.refunds || []), { amount: money(input.amount), request_id: r.request_id, token: r.token }],
      },
    }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    return { data: { ...(input.data || {}), status: "canceled" } }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: { ...(input.data || {}), status: "deleted" } }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    return { data: input.data || {} }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const data: any = input.data || {}
    if (!data.txnid) return { status: PaymentSessionStatus.PENDING }
    const v = await this.verify(String(data.txnid))
    if (v?.paid && v.latest) return { status: PaymentSessionStatus.CAPTURED, data }
    if (v?.status === "failed") return { status: PaymentSessionStatus.ERROR, data }
    return { status: PaymentSessionStatus.PENDING, data }
  }

  /**
   * Reached through the core payment webhook event, which this store's
   * `/hooks/jyt-link/payu` raises after checking JYT's signed notice (and
   * which anyone can raise via `/hooks/payment/...`). Either way the payload
   * is only a txnid: what happened, and to which session, comes from JYT.
   */
  async getWebhookActionAndData(payload: {
    data: Record<string, unknown>
    rawData: string | Buffer
    headers: Record<string, unknown>
  }): Promise<WebhookActionResult> {
    const txnid = String(payload?.data?.txnid || "")
    if (!txnid) return { action: "not_supported" }
    const v = await this.verify(txnid)
    if (v && verifiedPaidFor(v, v.reference)) {
      return { action: "captured", data: { session_id: v.reference, amount: Number(v.amount) } }
    }
    if (v?.status === "failed") {
      return { action: "failed", data: { session_id: v.reference, amount: Number(v.expected_amount) } }
    }
    return { action: "not_supported" }
  }
}

export default JytLinkPayuProviderService
