import JytLinkPayuProviderService, { verifiedPaidFor, type LinkVerifyAnswer } from "../service"

const PAID: LinkVerifyAnswer = {
  txnid: "jl1",
  reference: "payses_1",
  latest: true,
  paid: true,
  status: "captured",
  payu_status: "success",
  amount: 2100,
  expected_amount: 2100,
  mihpayid: "mih1",
  merchant: "partner",
}

const make = (verify: (() => Promise<any>) | null, extra: Record<string, any> = {}) => {
  const svc: any = new JytLinkPayuProviderService({}, { surl: "https://sila-api.example.com/payu/return" })
  const calls: { path: string; body: any }[] = []
  svc.request = jest.fn(async (path: string, init: any = {}) => {
    calls.push({ path, body: init.body })
    if (path === "/link/payu/verify") {
      if (!verify) throw new Error("JYT unreachable")
      return verify()
    }
    if (path in extra) return extra[path]
    return {}
  })
  return { svc, calls }
}

// What a buyer can write into session data: a txnid, a "success" status, a mihpayid.
const BUYER_DATA = { txnid: "jl1", status: "success", payu_status: "success", mihpayid: "made-up", amount: "2100.00" }
const CTX = { idempotency_key: "payses_1" }

describe("jyt-link-payu provider (instance side): never paid without JYT's verify", () => {
  it("JYT unreachable → pending, whatever the session data says", async () => {
    const { svc, calls } = make(null)
    const out = await svc.authorizePayment({ data: BUYER_DATA, context: CTX })
    expect(out.status).toBe("pending")
    expect(calls.map((c) => c.path)).toEqual(["/link/payu/verify"])
  })

  it("JYT says not paid → pending even with buyer-written success + mihpayid", async () => {
    const { svc } = make(async () => ({ ...PAID, paid: false, status: "pending", payu_status: "pending" }))
    expect((await svc.authorizePayment({ data: BUYER_DATA, context: CTX })).status).toBe("pending")
  })

  it("a paid txnid that belongs to ANOTHER session (txnid swapped into data) is refused", async () => {
    const { svc } = make(async () => ({ ...PAID, reference: "payses_other" }))
    expect((await svc.authorizePayment({ data: BUYER_DATA, context: CTX })).status).toBe("pending")
  })

  it("an older, superseded txnid of this session is refused", async () => {
    const { svc } = make(async () => ({ ...PAID, latest: false }))
    expect((await svc.authorizePayment({ data: BUYER_DATA, context: CTX })).status).toBe("pending")
  })

  it("a short payment is refused", async () => {
    const { svc } = make(async () => ({ ...PAID, amount: 100 }))
    expect((await svc.authorizePayment({ data: BUYER_DATA, context: CTX })).status).toBe("pending")
  })

  it("verified, this session's newest txnid, full amount → captured with JYT's mihpayid", async () => {
    const { svc, calls } = make(async () => PAID)
    const out = await svc.authorizePayment({ data: BUYER_DATA, context: CTX })
    expect(out.status).toBe("captured")
    expect(out.data).toMatchObject({ mihpayid: "mih1", verified: true })
    expect(calls[0]).toEqual({ path: "/link/payu/verify", body: { txnid: "jl1" } })
  })

  it("no Medusa session id in context → cannot match, pending", async () => {
    const { svc } = make(async () => PAID)
    expect((await svc.authorizePayment({ data: { ...BUYER_DATA, session_id: "payses_1" }, context: {} })).status).toBe("pending")
  })

  it("failed for this session → error", async () => {
    const { svc } = make(async () => ({ ...PAID, paid: false, status: "failed" }))
    expect((await svc.authorizePayment({ data: BUYER_DATA, context: CTX })).status).toBe("error")
  })

  it("webhook: a payload claiming success is nothing until JYT verifies; session id comes from JYT", async () => {
    const down = make(null)
    expect(await down.svc.getWebhookActionAndData({ data: { txnid: "jl1", status: "success", session_id: "payses_x" }, rawData: "", headers: {} })).toEqual({ action: "not_supported" })

    const up = make(async () => PAID)
    expect(await up.svc.getWebhookActionAndData({ data: { txnid: "jl1", session_id: "payses_x" }, rawData: "", headers: {} })).toEqual({
      action: "captured",
      data: { session_id: "payses_1", amount: 2100 },
    })
  })

  it("capture without a prior verify asks JYT, and refuses an unconfirmed payment", async () => {
    const { svc } = make(async () => ({ ...PAID, paid: false }))
    await expect(svc.capturePayment({ data: { txnid: "jl1", status: "success" } })).rejects.toThrow(/not confirmed/)
  })

  it("initiate starts a JYT session keyed to the Medusa session id; no salt anywhere", async () => {
    const { svc, calls } = make(null, {
      "/link/payu/session": { txnid: "jl9", key: "k", hash: "h", amount: "2100.00", payment_url: "https://secure.payu.in/_payment", surl: "s", furl: "f", udf1: "" },
    })
    const out = await svc.initiatePayment({ amount: 2100, currency_code: "inr", context: { idempotency_key: "payses_1", email: "a@b.co" }, data: { session_id: "payses_1" } })
    expect(calls[0].path).toBe("/link/payu/session")
    expect(calls[0].body).toMatchObject({ amount: 2100, reference: "payses_1", surl: "https://sila-api.example.com/payu/return" })
    expect(out).toMatchObject({ id: "jl9", data: { txnid: "jl9", reference: "payses_1", status: "pending" } })
  })

  it("refund goes through the link and fails loudly when PayU refuses", async () => {
    const { svc } = make(null, { "/link/payu/refund": { accepted: false, message: "nope" } })
    await expect(svc.refundPayment({ data: { txnid: "jl1" }, amount: 10 })).rejects.toThrow(/nope/)
  })

  it("verifiedPaidFor is the single gate", () => {
    expect(verifiedPaidFor(PAID, "payses_1")).toBe(true)
    expect(verifiedPaidFor(null, "payses_1")).toBe(false)
    expect(verifiedPaidFor(PAID, "")).toBe(false)
    expect(verifiedPaidFor({ ...PAID, amount: null }, "payses_1")).toBe(false)
  })
})
