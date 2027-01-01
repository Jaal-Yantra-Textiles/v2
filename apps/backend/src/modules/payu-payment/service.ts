import crypto from "crypto"
import { AbstractPaymentProvider, MedusaError, PaymentSessionStatus } from "@medusajs/framework/utils"
import {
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
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import { Logger } from "@medusajs/framework/types"
import { newRefundToken, partnerPayuCreds, refundPayuOnce, refundPayuPayment } from "../../lib/payments/payu-refund"
import { sealSecret } from "../../lib/secrets/secret-box"
import { providerAmount } from "../../lib/payments/provider-amount"
import { callersRefundKey } from "../../lib/payments/refund-key"

type PayUOptions = {
  merchant_key: string
  merchant_salt: string
  mode?: "test" | "live"
  auto_capture?: boolean
  /**
   * #343 — a partner's dedicated instance. There is NO fallback account: the
   * partner's own PayU credentials (from partner_payment_config, injected per
   * session) or a refusal. See src/lib/payu-provider-config.ts.
   */
  partner_credentials_only?: boolean
}

/** What a buyer (and the partner, in logs) sees until the partner adds PayU. */
export const PAYU_NOT_SET_UP_MESSAGE =
  "PayU isn't set up on this store yet. The store owner adds their own PayU account under Settings → Payment Config."

type InjectedDependencies = {
  logger: Logger
}

const PAYU_TEST_URL = "https://test.payu.in/_payment"
const PAYU_LIVE_URL = "https://secure.payu.in/_payment"
// 🔴 `?form=2` makes PayU answer JSON. Without it the reply is PHP-serialised
// (`a:3:{s:3:...`) and `response.json()` throws — that is how #5019's refund
// died silently (#2580); verify_payment through here was failing the same way.
const PAYU_INFO_URL_TEST = "https://test.payu.in/merchant/postservice.php?form=2"
const PAYU_INFO_URL_LIVE = "https://info.payu.in/merchant/postservice.php?form=2"

class PayUPaymentProviderService extends AbstractPaymentProvider<PayUOptions> {
  static identifier = "payu"

  protected logger_: Logger
  protected options_: PayUOptions
  protected container_: any

  constructor(container: InjectedDependencies, options: PayUOptions) {
    super(container, options)
    this.logger_ = container.logger
    this.options_ = options
    this.container_ = container
  }

  static validateOptions(options: Record<any, any>): void {
    // A dedicated instance starts with no account at all (#343).
    if (options.partner_credentials_only) return
    if (!options.merchant_key) {
      throw new Error("PayU merchant_key is required")
    }
    if (!options.merchant_salt) {
      throw new Error("PayU merchant_salt is required")
    }
  }

  /**
   * Resolve PayU credentials: partner-specific > global defaults.
   *
   * Partner credentials are resolved UPSTREAM (in the store payment-sessions
   * route via `resolvePartnerPayuCredentials`, which has `query` access) and
   * handed down through the payment-session `context` as `payu_merchant_key` /
   * `payu_merchant_salt` / `payu_mode`. Payment providers run in an isolated
   * module container with no access to `query` or other modules, so they
   * cannot resolve the partner themselves — an earlier version tried to and
   * silently fell back to the platform's global creds every time. Mirrors the
   * Stripe Connect provider, which reads its connected account from context.
   *
   * Falls back to this.options_ (global credentials from medusa-config.ts) when
   * no partner-specific credentials were injected.
   */
  private resolveCredentials(context?: Record<string, unknown>): PayUOptions {
    if (!context) return this.platformOptions()

    const ctx = context as any
    const merchant_key = ctx.payu_merchant_key ?? ctx.extra?.payu_merchant_key
    const merchant_salt = ctx.payu_merchant_salt ?? ctx.extra?.payu_merchant_salt
    const mode = ctx.payu_mode ?? ctx.extra?.payu_mode

    if (merchant_key && merchant_salt) {
      this.logger_.info(
        `[PayU] Using partner credentials (partner=${ctx.payu_partner_id ?? "unknown"})`
      )
      return {
        merchant_key,
        merchant_salt,
        mode: mode || this.options_.mode,
        auto_capture: this.options_.auto_capture,
      }
    }

    return this.platformOptions()
  }

  /**
   * The fallback account from config. On a dedicated instance there is none
   * (#343): refuse, rather than build a hash with no key or salt.
   */
  private platformOptions(): PayUOptions {
    if (this.options_.partner_credentials_only) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, PAYU_NOT_SET_UP_MESSAGE)
    }
    return this.options_
  }

  /** Session-data credentials (a partner's), else the fallback account. */
  private sessionOptions(data?: Record<string, unknown>): PayUOptions {
    return this.resolveFromSessionData(data) || this.platformOptions()
  }

  /**
   * Resolve credentials from payment session data (for operations after initiate
   * where context may not be available, but we stored partner info in the session).
   */
  private resolveFromSessionData(data?: Record<string, unknown>): PayUOptions | null {
    if (!data?.partner_merchant_key) return null
    // #2717 — session data reaches the buyer's browser (the storefront reads
    // payment_sessions[].data to build the PayU form), so the partner's salt
    // travels SEALED. A plaintext `partner_merchant_salt` is only read for a
    // session created before this change.
    let salt: string | undefined
    try {
      salt = partnerPayuCreds(data)?.salt
    } catch {
      this.logger_.warn("[PayU] Could not open the partner salt in this session")
    }
    if (!salt) return null
    return {
      merchant_key: data.partner_merchant_key as string,
      merchant_salt: salt,
      mode: (data.partner_mode as "test" | "live") || this.options_.mode,
      auto_capture: this.options_.auto_capture,
    }
  }

  private getPaymentUrl(opts: PayUOptions): string {
    return opts.mode === "live" ? PAYU_LIVE_URL : PAYU_TEST_URL
  }

  private getInfoUrl(opts: PayUOptions): string {
    return opts.mode === "live" ? PAYU_INFO_URL_LIVE : PAYU_INFO_URL_TEST
  }

  private generateHashWithOpts(opts: PayUOptions, params: {
    txnid: string
    amount: string
    productinfo: string
    firstname: string
    email: string
    udf1?: string
    udf2?: string
    udf3?: string
    udf4?: string
    udf5?: string
  }): string {
    const {
      txnid, amount, productinfo, firstname, email,
      udf1 = "", udf2 = "", udf3 = "", udf4 = "", udf5 = "",
    } = params

    const hashString = `${opts.merchant_key}|${txnid}|${amount}|${productinfo}|${firstname}|${email}|${udf1}|${udf2}|${udf3}|${udf4}|${udf5}||||||${opts.merchant_salt}`
    return crypto.createHash("sha512").update(hashString).digest("hex")
  }

  private generateApiHashWithOpts(opts: PayUOptions, command: string, var1: string): string {
    const hashString = `${opts.merchant_key}|${command}|${var1}|${opts.merchant_salt}`
    return crypto.createHash("sha512").update(hashString).digest("hex")
  }

  // Keep legacy methods for backwards compat
  private generateHash(params: {
    txnid: string; amount: string; productinfo: string; firstname: string; email: string;
    udf1?: string; udf2?: string; udf3?: string; udf4?: string; udf5?: string;
  }): string {
    return this.generateHashWithOpts(this.options_, params)
  }

  private generateApiHash(command: string, var1: string): string {
    return this.generateApiHashWithOpts(this.options_, command, var1)
  }

  private generateTxnId(): string {
    return `medusa_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`
  }

  private toAmount(amount: number | { valueOf(): number } | any): string {
    return providerAmount(amount).toFixed(2)
  }

  async initiatePayment(
    input: InitiatePaymentInput
  ): Promise<InitiatePaymentOutput> {
    const { amount, currency_code, context, data } = input

    // Resolve partner-specific (injected via context upstream) or global credentials
    const opts = this.resolveCredentials(context)

    const txnid = this.generateTxnId()
    const amountStr = this.toAmount(amount)
    const firstname = (context?.customer as any)?.first_name || "Customer"
    const email = (context as any)?.email || (context?.customer as any)?.email || ""
    const phone = (context?.customer as any)?.phone || ""
    const productinfo = `Order ${txnid}`

    const udf1 = (data?.session_id as string) || ""

    const hash = this.generateHashWithOpts(opts, {
      txnid, amount: amountStr, productinfo, firstname, email, udf1,
    })

    const isPartnerCreds = opts.merchant_key !== this.options_.merchant_key
    this.logger_.info(`[PayU] Initiated payment: txnid=${txnid}, amount=${amountStr} ${currency_code}, partner_creds=${isPartnerCreds}`)

    return {
      id: txnid,
      data: {
        txnid,
        amount: amountStr,
        productinfo,
        firstname,
        email,
        phone,
        udf1,
        hash,
        key: opts.merchant_key,
        payment_url: this.getPaymentUrl(opts),
        currency: currency_code?.toUpperCase() || "INR",
        status: "pending",
        // Whose account the money goes into: payouts read this (lib/payments/collected-by).
        collected_by: isPartnerCreds ? "seller" : "jyt",
        // Store partner credentials reference in session for subsequent operations
        ...(isPartnerCreds
          ? {
              partner_merchant_key: opts.merchant_key,
              // sealed: this object is sent to the buyer's browser
              partner_merchant_salt_sealed: sealSecret(opts.merchant_salt),
              partner_mode: opts.mode,
            }
          : {}),
      },
    }
  }

  /**
   * 🔴 Only PayU's own verify_payment decides that a PayU payment is paid.
   *
   * The session data reaching here is NOT evidence: the public
   * POST /store/payu/complete writes the buyer's redirect fields (status,
   * mihpayid) into it, so anything taken from `data` can be forged. Before
   * #2574 a non-empty `mihpayid` alone authorized the payment when verify
   * failed, so a made-up id placed an unpaid order.
   *
   *   verified success, full amount → captured/authorized (PayU's mihpayid)
   *   verified success, SHORT amount → pending + warn (a human reconciles)
   *   verify failed / not found       → pending (the webhook or a retry decides)
   *   failure (verified or reported)  → error
   */
  async authorizePayment(
    input: AuthorizePaymentInput
  ): Promise<AuthorizePaymentOutput> {
    const { data } = input
    const opts = this.sessionOptions(data)
    const reported = ((data?.payu_status as string) || (data?.status as string) || "").toLowerCase()
    // Only server code writes `txnid` (the store routes strip / never set it);
    // a paid link's completion points it at the verified link txn.
    const txnid = (data?.txnid as string) || ""

    if (!txnid) {
      return { data: { ...data }, status: "pending" }
    }

    let verified: Record<string, any> | null = null
    try {
      verified = await this.verifyPaymentWithOpts(opts, txnid)
    } catch (e: any) {
      this.logger_.warn(`[PayU] verify_payment unavailable for txnid=${txnid}: ${e.message}`)
    }

    const verifiedStatus = String(verified?.status || "").toLowerCase()

    if (verifiedStatus === "success" || verifiedStatus === "captured") {
      const paid = payuVerifiedAmount(verified)
      const expected = Number(data?.amount)
      if (Number.isFinite(expected) && expected > 0 && !(paid !== null && paid + 0.005 >= expected)) {
        this.logger_.warn(
          `[PayU] SHORT payment: txnid=${txnid} verified=${paid} expected=${expected}, not authorizing`
        )
        return { data: { ...data, payu_verified_amount: paid }, status: "pending" }
      }

      const finalStatus = this.options_.auto_capture ? "captured" : "authorized"
      this.logger_.info(`[PayU] ${finalStatus}: txnid=${txnid}, mihpayid=${verified?.mihpayid}, verified=true`)
      return {
        data: { ...data, mihpayid: verified?.mihpayid || "", verified: true },
        status: finalStatus as any,
      }
    }

    if (
      verifiedStatus === "failure" ||
      verifiedStatus === "failed" ||
      reported === "failure" ||
      reported === "failed"
    ) {
      return { data: { ...data }, status: "error" }
    }

    if (reported === "success" || reported === "captured") {
      this.logger_.warn(`[PayU] Redirect says success but PayU has not verified it: txnid=${txnid}`)
    }
    return { data: { ...data }, status: "pending" }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const { data } = input
    const opts = this.sessionOptions(data)
    const txnid = data?.txnid as string
    try {
      const verified = await this.verifyPaymentWithOpts(opts, txnid)
      this.logger_.info(`[PayU] Captured: txnid=${txnid}`)
      return { data: { ...data, mihpayid: verified.mihpayid, captured_at: new Date().toISOString() } }
    } catch {
      return { data: { ...data } }
    }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const { data, amount } = input
    const opts = this.sessionOptions(data)
    const mihpayid = data?.mihpayid as string
    if (!mihpayid) throw new Error("PayU mihpayid required for refund")

    // #2580 — one implementation of PayU's refund API (docs-cited, token ≤ 23
    // chars, PayU's own error codes in words), shared with the admin tools.
    const creds = { key: opts.merchant_key, salt: opts.merchant_salt, mode: opts.mode }
    const key = callersRefundKey(input.context?.idempotency_key)
    const out = key
      ? await refundPayuOnce(creds, { mihpayid, amount: Number(this.toAmount(amount)), key })
      : await refundPayuPayment(creds, { mihpayid, amount: Number(this.toAmount(amount)), token: newRefundToken("rf") })
    this.logger_.info(
      `[PayU] Refund: mihpayid=${mihpayid} accepted=${out.accepted} request_id=${out.request_id} code=${out.error_code} msg=${out.message}`
    )
    if (out.accepted) {
      return {
        data: {
          ...data,
          refund_id: out.token,
          refund_request_id: out.request_id,
          refund_amount: this.toAmount(amount),
        },
      }
    }
    throw new Error(`PayU refund failed: ${out.message}`)
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    return { data: { ...input.data, status: "canceled" } }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: { ...input.data, status: "deleted" } }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    const txnid = input.data?.txnid as string
    if (!txnid) return { data: input.data }
    try {
      const opts = this.sessionOptions(input.data)
      const result = await this.verifyPaymentWithOpts(opts, txnid)
      return { data: { ...input.data, ...result } }
    } catch {
      return { data: input.data }
    }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const data = input.data || {}
    const status = ((data.status as string) || "").toLowerCase()

    if (status === "captured" || status === "success") {
      return { status: PaymentSessionStatus.CAPTURED }
    }
    if (status === "authorized") {
      return { status: PaymentSessionStatus.AUTHORIZED }
    }
    if (status === "failed" || status === "failure" || status === "error") {
      return { status: PaymentSessionStatus.ERROR }
    }
    if (status === "canceled") {
      return { status: PaymentSessionStatus.CANCELED }
    }
    return { status: PaymentSessionStatus.PENDING }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const { amount, currency_code, context, data } = input
    const opts = this.resolveFromSessionData(data) || this.resolveCredentials(context)

    if (amount && data?.txnid) {
      const amountStr = this.toAmount(amount)
      const hash = this.generateHashWithOpts(opts, {
        txnid: data.txnid as string,
        amount: amountStr,
        productinfo: (data.productinfo as string) || `Order ${data.txnid}`,
        firstname: (context?.customer as any)?.first_name || (data.firstname as string) || "Customer",
        email: (context as any)?.email || (data.email as string) || "",
      })
      return { data: { ...data, amount: amountStr, hash, key: opts.merchant_key, currency: currency_code?.toUpperCase() || "INR" } }
    }
    return { data: { ...data } }
  }

  async getWebhookActionAndData(payload: {
    data: Record<string, unknown>
    rawData: string | Buffer
    headers: Record<string, unknown>
  }): Promise<WebhookActionResult> {
    const { data } = payload
    const status = ((data?.status as string) || "").toLowerCase()
    const txnid = data?.txnid as string

    // Resolve credentials from session data stored during initiate. On a
    // dedicated instance with no account there is nothing to check a hash
    // against: the payload is refused like any unsigned one.
    let opts: PayUOptions
    try {
      opts = this.sessionOptions(data)
    } catch {
      this.logger_.warn(`[PayU] Webhook refused: no PayU account on this store (txnid=${txnid})`)
      return { action: "not_supported" }
    }

    /**
     * 🔴 A payload must carry PayU's reverse hash. Before #2574 a payload with
     * NO hash skipped the check and was taken as captured.
     */
    if (!txnid || !data?.hash || !payuReverseHashMatches(data, opts)) {
      this.logger_.warn(`[PayU] Webhook rejected (missing or bad hash): txnid=${txnid}`)
      return { action: "not_supported" }
    }

    // The Medusa payment SESSION id travels in udf1; txnid is PayU's own id.
    const sessionId = (data?.udf1 as string) || txnid

    if (status === "success" || status === "captured") {
      return { action: "captured", data: { session_id: sessionId, amount: data.amount as number } }
    }
    if (status === "failure" || status === "failed") {
      return { action: "failed", data: { session_id: sessionId, amount: data.amount as number } }
    }
    return { action: "not_supported" }
  }

  private async verifyPaymentWithOpts(opts: PayUOptions, txnid: string): Promise<Record<string, any>> {
    const hash = this.generateApiHashWithOpts(opts, "verify_payment", txnid)
    const params = new URLSearchParams({
      key: opts.merchant_key,
      command: "verify_payment",
      hash,
      var1: txnid,
    })

    const response = await fetch(this.getInfoUrl(opts), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    })
    const result = await response.json()

    if (result.status === 1 && result.transaction_details?.[txnid]) {
      return result.transaction_details[txnid]
    }
    throw new Error(`PayU verify failed: ${result.msg || "Unknown error"}`)
  }

  // Legacy verify (uses global credentials)
  private async verifyPayment(txnid: string): Promise<Record<string, any>> {
    return this.verifyPaymentWithOpts(this.options_, txnid)
  }
}

/** PayU's verified amount (`amt`, else `transaction_amount`), or null. */
export function payuVerifiedAmount(verified: Record<string, any> | null): number | null {
  const raw = verified?.amt ?? verified?.transaction_amount
  const n = Number(raw)
  return raw === undefined || raw === null || raw === "" || !Number.isFinite(n) ? null : n
}

/**
 * PayU's response reverse hash, both variants:
 *   salt|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key
 *   additionalCharges|<the same>   (when PayU added a convenience fee)
 */
export function payuReverseHashMatches(
  data: Record<string, unknown>,
  opts: { merchant_key: string; merchant_salt: string }
): boolean {
  const tail = `${opts.merchant_salt}|${data.status ?? ""}||||||${data.udf5 || ""}|${data.udf4 || ""}|${data.udf3 || ""}|${data.udf2 || ""}|${data.udf1 || ""}|${data.email || ""}|${data.firstname || ""}|${data.productinfo || ""}|${data.amount || ""}|${data.txnid || ""}|${opts.merchant_key}`
  const charges = data.additionalCharges ?? data.additional_charges
  const base = charges ? `${charges}|${tail}` : tail
  const expected = crypto.createHash("sha512").update(base).digest("hex")
  const got = String(data.hash || "").toLowerCase()
  if (got.length !== expected.length) return false
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got))
}

export default PayUPaymentProviderService
