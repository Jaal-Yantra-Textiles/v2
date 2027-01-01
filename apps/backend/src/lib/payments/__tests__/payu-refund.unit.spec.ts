import { createHash } from "crypto"

import {
  getPayuRefunds,
  interpretActionStatus,
  interpretRefundResponse,
  newRefundToken,
  PAYU_REFUND_TOKEN_MAX,
  partnerPayuCreds,
  payuRefundOutcome,
  refundPayuOnce,
  refundPayuPayment,
  refundTokenOf,
} from "../payu-refund"

const sha = (s: string) => createHash("sha512").update(s).digest("hex")
const creds = { key: "KEY", salt: "SALT", mode: "live" }
const fetchJson = (json: any) => jest.fn(async () => ({ json: async () => json })) as any

// Verbatim from live PayU on 2026-11-22 (order #5019 refund).
const LIVE_QUEUED = { msg: "Refund Request Queued", status: 1, error_code: 102, mihpayid: 31958845963, request_id: "23751758654" }
const LIVE_ACTIONS = {
  status: 1,
  msg: "1 out of 1 Transactions Fetched Successfully",
  transaction_details: {
    "31958845963": {
      "23750515142": { request_id: "23750515142", amt: "1.05", action: "capture", token: "", status: "SUCCESS", refund_mode: "-" },
      "23751758654": {
        request_id: "23751758654", bank_ref_num: "632614637764", amt: "1.05", action: "refund",
        token: "jytrefund1581795337323", status: "pending", bank_arn: null, refund_mode: "Instant Credit through UPI",
      },
    },
  },
}

describe("PayU refunds (#2580)", () => {
  it("treats the live 'Refund Request Queued' (code 102) as accepted", () => {
    expect(interpretRefundResponse(LIVE_QUEUED)).toEqual({
      accepted: true, request_id: "23751758654", error_code: 102, message: "Refund Request Queued", check_tomorrow: false,
    })
  })

  it("names documented failures in plain words", () => {
    expect(interpretRefundResponse({ status: 0, error_code: 106, msg: "token already used" })).toMatchObject({
      accepted: false, message: "That refund token was already used",
    })
    expect(interpretRefundResponse({ status: 1, msg: "Refund request failed" }).accepted).toBe(false)
    expect(interpretRefundResponse({ status: 0, msg: "transaction not exists" })).toMatchObject({ accepted: false, message: "transaction not exists" })
  })

  it("a same-day capture is queued but 'check tomorrow', not a failure", () => {
    expect(interpretRefundResponse({ status: 1, error_code: 226, msg: "Capture is done today, please check for refund status tomorrow", request_id: "9" }))
      .toMatchObject({ accepted: true, check_tomorrow: true, request_id: "9" })
  })

  it("sends cancel_refund_transaction signed sha512(key|command|mihpayid|salt) to info.payu.in", async () => {
    const f = fetchJson(LIVE_QUEUED)
    const out = await refundPayuPayment(creds, { mihpayid: "31958845963", amount: 1.05, token: "tok1" }, f)
    expect(out.accepted).toBe(true)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe("https://info.payu.in/merchant/postservice.php?form=2")
    const sent = new URLSearchParams(init.body)
    expect(sent.get("command")).toBe("cancel_refund_transaction")
    expect(sent.get("var1")).toBe("31958845963")
    expect(sent.get("var2")).toBe("tok1")
    expect(sent.get("var3")).toBe("1.05")
    expect(sent.get("hash")).toBe(sha("KEY|cancel_refund_transaction|31958845963|SALT"))
  })

  it("never sends a token longer than PayU's 23 characters, nor a non-positive amount", async () => {
    expect(newRefundToken("refund_order_5019_").length).toBeLessThanOrEqual(PAYU_REFUND_TOKEN_MAX)
    const f = fetchJson(LIVE_QUEUED)
    await refundPayuPayment(creds, { mihpayid: "1", amount: 1, token: "x".repeat(40) }, f)
    expect(new URLSearchParams(f.mock.calls[0][1].body).get("var2")!.length).toBe(23)
    const g = fetchJson(LIVE_QUEUED)
    expect((await refundPayuPayment(creds, { mihpayid: "1", amount: 0 }, g)).accepted).toBe(false)
    expect(g).not.toHaveBeenCalled()
  })

  it("strips remark characters PayU would silently drop", async () => {
    const f = fetchJson(LIVE_QUEUED)
    await refundPayuPayment(creds, { mihpayid: "1", amount: 1, token: "t", remarks: "Order #5019: test & cancel" }, f)
    const var9 = JSON.parse(new URLSearchParams(f.mock.calls[0][1].body).get("var9")!)
    expect(var9.refundDetails.remarks).not.toMatch(/[#:&]/)
  })

  it("reads refunds (not the capture) out of the live check_action_status answer", () => {
    expect(interpretActionStatus(LIVE_ACTIONS, "31958845963")).toEqual([
      {
        request_id: "23751758654", token: "jytrefund1581795337323", amount: 1.05, status: "pending",
        refund_mode: "Instant Credit through UPI", bank_ref_num: "632614637764", bank_arn: null,
      },
    ])
  })

  it("🔴 asks check_action_status with var2=payuid (without it PayU says 'Invalid command name')", async () => {
    const f = fetchJson(LIVE_ACTIONS)
    const refunds = await getPayuRefunds(creds, "31958845963", f)
    expect(refunds).toHaveLength(1)
    const sent = new URLSearchParams(f.mock.calls[0][1].body)
    expect(sent.get("command")).toBe("check_action_status")
    expect(sent.get("var2")).toBe("payuid")
  })

  it("an error answer yields no refunds rather than throwing", () => {
    expect(interpretActionStatus({ status: 0, msg: "Invalid command name" }, "1")).toEqual([])
  })
})

/** PayU as far as refunds go: refuses a token twice, and lists what it has. */
const fakePayu = () => {
  const rows: Array<{ token: string; amt: string; status: string }> = []
  const world = { rows, next: "queued", loseAnswer: false, sent: [] as string[] }
  const fetchImpl: any = async (_url: string, init: any) => {
    const f = new URLSearchParams(init.body)
    const json = (body: any) => ({ json: async () => body })
    if (f.get("command") === "check_action_status") {
      const actions = Object.fromEntries(rows.map((r, i) => [i, { action: "refund", request_id: `rq${i}`, ...r }]))
      return json({ status: 1, transaction_details: { [f.get("var1")!]: actions } })
    }
    const token = f.get("var2")!
    world.sent.push(token)
    if (rows.some((r) => r.token === token)) return json({ status: 0, msg: "used", error_code: 106 })
    rows.push({ token, amt: f.get("var3")!, status: world.next })
    if (world.loseAnswer) throw new Error("timeout")
    return json({ status: 1, msg: "Refund Request Queued", error_code: 102, request_id: "rq" })
  }
  return { world, fetchImpl }
}

describe("one refund per key", () => {
  const input = { mihpayid: "77", amount: 10, key: "enquiry-deposit-refund:pay_01ABCDEFGHJKMNPQRSTVWXYZ" }

  it("a token of 23 characters at most, the same for the same key and try", () => {
    const t = refundTokenOf(input.key, 0)
    expect(t).toMatch(/^[0-9a-f]{23}$/)
    expect(refundTokenOf(input.key, 0)).toBe(t)
    expect(new Set([t, refundTokenOf(input.key, 1), refundTokenOf(`${input.key}x`, 0)]).size).toBe(3)
  })
  it("the answer was lost after PayU took it: the next try finds it and sends nothing", async () => {
    const { world, fetchImpl } = fakePayu()
    world.loseAnswer = true
    await expect(refundPayuOnce(creds, input, fetchImpl)).rejects.toThrow("timeout")
    world.loseAnswer = false
    world.rows[0].status = "success"
    expect(await refundPayuOnce(creds, input, fetchImpl)).toMatchObject({ accepted: true, status: "success", token: refundTokenOf(input.key, 0) })
    expect(world.sent).toHaveLength(1)
  })
  it.each(["queued", "pending", "success", "od_hit", "something new"])("while PayU says %s nothing more is sent", async (status) => {
    const { world, fetchImpl } = fakePayu()
    await refundPayuOnce(creds, input, fetchImpl)
    world.rows[0].status = status
    expect((await refundPayuOnce(creds, input, fetchImpl)).accepted).toBe(true)
    expect(world.rows).toHaveLength(1)
  })
  it("after a failed one a new refund goes out, with a token of its own", async () => {
    const { world, fetchImpl } = fakePayu()
    await refundPayuOnce(creds, input, fetchImpl)
    world.rows[0].status = "failure"
    expect(await refundPayuOnce(creds, input, fetchImpl)).toMatchObject({ accepted: true, token: refundTokenOf(input.key, 1) })
    await refundPayuOnce(creds, input, fetchImpl)
    expect(world.sent).toEqual([refundTokenOf(input.key, 0), refundTokenOf(input.key, 1)])
  })
  it("PayU knows the token but does not list the refund: not accepted, and not sent under another one", async () => {
    const { world, fetchImpl } = fakePayu()
    await refundPayuOnce(creds, input, fetchImpl)
    const blind: any = async (u: string, i: any) =>
      new URLSearchParams(i.body).get("command") === "check_action_status" ? { json: async () => ({ status: 0 }) } : fetchImpl(u, i)
    expect(await refundPayuOnce(creds, input, blind)).toMatchObject({ accepted: false, error_code: 106 })
    expect(world.rows).toHaveLength(1)
  })
})

describe("is the money back", () => {
  const r = (status: any, amount = 10, token: string | null = "t1") =>
    ({ request_id: "1", token, amount, status, refund_mode: null, bank_ref_num: null, bank_arn: null }) as const
  it.each<[string, any[], string]>([
    ["nothing listed", [], "pending"],
    ["queued", [r("queued")], "pending"],
    ["a word we do not know", [r("unknown")], "pending"],
    ["done", [r("success")], "done"],
    ["part of it done, the rest on its way", [r("success", 4), r("pending", 6)], "pending"],
    ["done in two parts", [r("success", 4), r("success", 6)], "done"],
    ["failed", [r("failure")], "failed"],
    ["an old one failed and the new one is not listed yet", [r("failure", 10, "t0")], "pending"],
    ["failed, then done", [r("failure", 10, "t0"), r("success")], "done"],
  ])("%s", (_name, records, outcome) => {
    expect(payuRefundOutcome(records, 10, "t1")).toBe(outcome)
  })
})

describe("whose PayU account", () => {
  it("the partner's when the session carries one, else nobody's", () => {
    expect(partnerPayuCreds({ partner_merchant_key: "K", partner_merchant_salt: "S", partner_mode: "live" })).toEqual({ key: "K", salt: "S", mode: "live" })
    expect(partnerPayuCreds({ partner_merchant_key: "K" })).toBeNull()
    expect(partnerPayuCreds({ mihpayid: "1" })).toBeNull()
  })
})
