import { createHash, generateKeyPairSync } from "node:crypto"

import { mintInstancePass, verifyInstancePass, __resetUsedPasses } from "../instance-pass"
import {
  linkPayuRefund,
  linkPayuSession,
  linkPayuVerify,
  newLinkTxnid,
  payuInitiateHash,
  postNotice,
  routeLinkPayuWebhook,
  type LinkPaymentRow,
  type LinkPayuDeps,
  type PayuMerchant,
} from "../jyt-link-payu"
import { __resetNotices, signInstanceNotice, verifyInstanceNotice } from "../jyt-link-notice"

const SILA = { partner_id: "ptr_sila", audience: "sila-api.example.com", api_url: "https://sila-api.example.com" }
const OTHER = { partner_id: "ptr_other", audience: "other-api.example.com", api_url: "https://other-api.example.com" }
const REGISTRY: Record<string, any> = {
  ptr_sila: { ...SILA, storefront_origins: ["https://sila.example.com"] },
  ptr_other: { ...OTHER },
}

const SILA_OWN: PayuMerchant = { key: "silakey", salt: "silasalt", mode: "live", merchant: "partner", config_id: "ppc_sila" }
const JYT: PayuMerchant = { key: "jytkey", salt: "jytsalt", mode: "live", merchant: "jyt", config_id: null }

const SESSION = {
  amount: 2100,
  currency_code: "inr",
  reference: "payses_1",
  firstname: "Asha",
  email: "asha@example.com",
  surl: "https://sila.example.com/api/payu/success",
  furl: "https://sila-api.example.com/payu/fail",
}

function harness(opts: { silaOwnAccount?: boolean } = {}) {
  const rows: LinkPaymentRow[] = []
  let clock = 0
  const verify = jest.fn(async (_m: PayuMerchant, txnid: string, _min: number) => ({
    paid: true,
    status: "success",
    amount: 2100,
    raw: { mihpayid: `mih_${txnid}` },
  }))
  const refund = jest.fn(async () => ({
    accepted: true,
    request_id: "rq1",
    error_code: null,
    message: "ok",
    check_tomorrow: false,
    token: "rf1",
  }))
  const notify = jest.fn(async () => {})
  const deps: LinkPayuDeps = {
    merchantFor: jest.fn(async (partnerId: string) =>
      partnerId === "ptr_sila" && opts.silaOwnAccount !== false ? SILA_OWN : JYT
    ),
    merchantForPayment: jest.fn(async (row: LinkPaymentRow) => (row.merchant === "partner" ? SILA_OWN : JYT)),
    payments: {
      list: jest.fn(async (f: any, o?: any) => {
        const hit = rows.filter((r) => Object.entries(f).every(([k, v]) => (r as any)[k] === v))
        const sorted = o?.newestFirst ? hit.slice().sort((a, b) => Number(b.created_at) - Number(a.created_at)) : hit
        return sorted.slice(0, o?.take ?? 1)
      }),
      create: jest.fn(async (row: any) => {
        const r = { ...row, id: `lpay_${rows.length + 1}`, created_at: ++clock }
        rows.push(r)
        return r
      }),
      update: jest.fn(async (id: string, patch: any) => {
        const r = rows.find((x) => x.id === id)!
        Object.assign(r, patch)
        return r
      }),
    },
    verify,
    refund,
    instanceFor: (partnerId) => REGISTRY[partnerId] ?? null,
    notify,
  }
  return { deps, rows, verify, refund, notify }
}

describe("PayU via JYT: session", () => {
  it("uses the partner's own PayU account when they have one, records the txnid against the partner, never returns the salt", async () => {
    const h = harness()
    const s = await linkPayuSession(h.deps, SILA, SESSION)
    expect(s).toMatchObject({ key: "silakey", amount: "2100.00", merchant: "partner", payment_url: "https://secure.payu.in/_payment", udf1: "" })
    expect(JSON.stringify(s)).not.toContain("silasalt")
    expect(s.txnid.length).toBeLessThanOrEqual(25)
    expect(h.rows[0]).toMatchObject({ partner_id: "ptr_sila", instance_audience: "sila-api.example.com", txnid: s.txnid, reference: "payses_1", merchant: "partner", partner_payment_config_id: "ppc_sila", status: "pending" })
  })

  it("falls back to JYT's merchant when the partner has no own account", async () => {
    const h = harness({ silaOwnAccount: false })
    const s = await linkPayuSession(h.deps, SILA, SESSION)
    expect(s).toMatchObject({ key: "jytkey", merchant: "jyt" })
    expect(h.rows[0].merchant).toBe("jyt")
  })

  it("hash is PayU's initiate formula with the chosen account's salt", async () => {
    const h = harness()
    const s = await linkPayuSession(h.deps, SILA, SESSION)
    const expected = createHash("sha512")
      .update(`silakey|${s.txnid}|2100.00|Order|Asha|asha@example.com|||||||||||silasalt`)
      .digest("hex")
    expect(s.hash).toBe(expected)
    expect(payuInitiateHash({ key: "k", salt: "s" }, { txnid: "t", amount: "1.00", productinfo: "p", firstname: "f", email: "e" })).toBe(
      createHash("sha512").update("k|t|1.00|p|f|e|||||||||||s").digest("hex")
    )
  })

  it("surl/furl must come back to THIS instance (backend or a registered storefront origin)", async () => {
    const h = harness()
    await expect(linkPayuSession(h.deps, SILA, { ...SESSION, surl: "https://evil.example.com/x" })).rejects.toThrow(/surl must point back/)
    await expect(linkPayuSession(h.deps, SILA, { ...SESSION, furl: "https://other-api.example.com/x" })).rejects.toThrow(/furl must point back/)
    await expect(linkPayuSession(h.deps, SILA, { ...SESSION, surl: "http://sila-api.example.com/x" })).rejects.toThrow(/surl/)
    expect(h.rows).toHaveLength(0)
  })

  it("INR only", async () => {
    const h = harness()
    await expect(linkPayuSession(h.deps, SILA, { ...SESSION, currency_code: "usd" })).rejects.toThrow(/INR/)
  })

  it("txnids are unique-ish and short", () => {
    const a = newLinkTxnid()
    const b = newLinkTxnid()
    expect(a).not.toBe(b)
    expect(a.startsWith("jl")).toBe(true)
  })
})

describe("PayU via JYT: verify / refund are scoped to the partner", () => {
  it("verify asks PayU with the account that TOOK the money and returns the reference", async () => {
    const h = harness()
    const s = await linkPayuSession(h.deps, SILA, SESSION)
    const v = await linkPayuVerify(h.deps, SILA, s.txnid)
    expect(h.verify).toHaveBeenCalledWith(SILA_OWN, s.txnid, 2100)
    expect(v).toMatchObject({ paid: true, status: "captured", reference: "payses_1", latest: true, mihpayid: `mih_${s.txnid}` })
    expect(h.rows[0].status).toBe("captured")
  })

  it("another partner's instance cannot verify or refund sila's txnid (not found, PayU never asked)", async () => {
    const h = harness()
    const s = await linkPayuSession(h.deps, SILA, SESSION)
    await expect(linkPayuVerify(h.deps, OTHER, s.txnid)).rejects.toThrow(/No PayU transaction/)
    await expect(linkPayuRefund(h.deps, OTHER, { txnid: s.txnid, amount: 10 })).rejects.toThrow(/No PayU transaction/)
    expect(h.verify).not.toHaveBeenCalled()
    expect(h.refund).not.toHaveBeenCalled()
  })

  it("an older txnid for the same session is flagged not-latest after a new one starts", async () => {
    const h = harness()
    const first = await linkPayuSession(h.deps, SILA, SESSION)
    await linkPayuSession(h.deps, SILA, { ...SESSION, amount: 2500 })
    const v = await linkPayuVerify(h.deps, SILA, first.txnid)
    expect(v.latest).toBe(false)
  })

  it("a capture is never downgraded by a later odd answer", async () => {
    const h = harness()
    const s = await linkPayuSession(h.deps, SILA, SESSION)
    await linkPayuVerify(h.deps, SILA, s.txnid)
    h.verify.mockResolvedValueOnce({ paid: false, status: "failure", amount: null, raw: {} } as any)
    const v = await linkPayuVerify(h.deps, SILA, s.txnid)
    expect(v.status).toBe("captured")
  })

  it("refund: only a verified capture, never more than is left", async () => {
    const h = harness()
    const s = await linkPayuSession(h.deps, SILA, SESSION)
    await expect(linkPayuRefund(h.deps, SILA, { txnid: s.txnid, amount: 100 })).rejects.toThrow(/verified, captured/)
    await linkPayuVerify(h.deps, SILA, s.txnid)
    await linkPayuRefund(h.deps, SILA, { txnid: s.txnid, amount: 2000 })
    expect(h.refund).toHaveBeenCalledWith(SILA_OWN, { mihpayid: `mih_${s.txnid}`, amount: 2000 })
    await expect(linkPayuRefund(h.deps, SILA, { txnid: s.txnid, amount: 200 })).rejects.toThrow(/between 0 and 100/)
  })
})

describe("PayU webhook routing: txnid → partner → instance", () => {
  it("a link txnid is routed to the instance that started it, after JYT re-verifies with PayU", async () => {
    const h = harness()
    const a = await linkPayuSession(h.deps, SILA, SESSION)
    const b = await linkPayuSession(h.deps, OTHER, { ...SESSION, surl: "https://other-api.example.com/s", furl: "https://other-api.example.com/f" })
    const out = await routeLinkPayuWebhook(h.deps, { txnid: b.txnid, status: "success" })
    expect(out).toEqual({ routed: true, forwarded: true })
    expect(h.notify).toHaveBeenCalledTimes(1)
    expect(h.notify).toHaveBeenCalledWith(REGISTRY.ptr_other, b.txnid)
    expect(h.verify).toHaveBeenCalledWith(JYT, b.txnid, 2100)
    expect(h.rows.find((r) => r.txnid === a.txnid)!.status).toBe("pending")
  })

  it("not a link txnid → not routed (JYT's own handling carries on)", async () => {
    const h = harness()
    expect(await routeLinkPayuWebhook(h.deps, { txnid: "medusa_123", udf1: "cart_1" })).toEqual({ routed: false })
    expect(await routeLinkPayuWebhook(h.deps, {})).toEqual({ routed: false })
    expect(h.notify).not.toHaveBeenCalled()
  })

  it("an instance that was cut off (entry removed) is not notified", async () => {
    const h = harness()
    const a = await linkPayuSession(h.deps, SILA, SESSION)
    h.deps.instanceFor = () => null
    expect(await routeLinkPayuWebhook(h.deps, { txnid: a.txnid })).toMatchObject({ routed: true, forwarded: false })
    expect(h.notify).not.toHaveBeenCalled()
  })
})

describe("the signed notice JYT sends the instance", () => {
  const pair = () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
    return {
      priv: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      pub: publicKey.export({ type: "spki", format: "pem" }).toString(),
    }
  }
  const KEYS = pair()
  const ENV = { ...process.env }
  beforeEach(() => {
    __resetNotices()
    __resetUsedPasses()
    process.env.INSTANCE_PASS_PRIVATE_KEY = KEYS.priv
    process.env.JYT_PASS_PUBLIC_KEY = KEYS.pub
    process.env.JYT_INSTANCE_AUDIENCE = SILA.audience
    process.env.JYT_LINK_PARTNER_ID = SILA.partner_id
  })
  afterAll(() => {
    process.env = ENV
  })

  it("postNotice sends a token the instance accepts once; it names only the txnid", async () => {
    let body: any = null
    let url = ""
    await postNotice(REGISTRY.ptr_sila, "jlabc", (async (u: string, init: any) => {
      url = u
      body = JSON.parse(init.body)
      return { ok: true, status: 200 } as any
    }) as any)
    expect(url).toBe("https://sila-api.example.com/hooks/jyt-link/payu")
    const r = verifyInstanceNotice(body.token, "payu")
    expect(r).toMatchObject({ ok: true, claims: { txnid: "jlabc", sub: "ptr_sila" } })
    expect(verifyInstanceNotice(body.token, "payu").ok).toBe(false)
  })

  it("a notice for another instance, or another partner, is refused", () => {
    const t = signInstanceNotice({ instance: OTHER, kind: "payu", txnid: "x" })
    expect(verifyInstanceNotice(t, "payu").ok).toBe(false)
    const wrongPartner = signInstanceNotice({ instance: { ...SILA, partner_id: "ptr_other" }, kind: "payu", txnid: "x" })
    expect(verifyInstanceNotice(wrongPartner, "payu").ok).toBe(false)
  })

  it("a notice is not a sign-on pass, and a pass is not a notice", () => {
    const notice = signInstanceNotice({ instance: SILA, kind: "payu", txnid: "x" })
    expect(verifyInstancePass(notice).ok).toBe(false)
    const pass = mintInstancePass({
      instance: SILA,
      partner: { id: "ptr_sila", name: "Sila" },
      admin: { email: "a@example.com" },
    }).pass
    expect(verifyInstanceNotice(pass, "payu").ok).toBe(false)
  })
})

describe("PayU via JYT: a deposit top-up (#3062)", () => {
  it("always goes to JYT's account, even when the partner's sales use their own", async () => {
    const h = harness()
    h.deps.jytMerchant = () => JYT
    const s = await linkPayuSession(h.deps, SILA, SESSION, { purpose: "deposit_topup" })
    expect(s).toMatchObject({ key: "jytkey", merchant: "jyt" })
    expect(h.rows[0]).toMatchObject({ merchant: "jyt", metadata: { purpose: "deposit_topup" } })
    expect(h.deps.merchantFor).not.toHaveBeenCalled()
  })

  it("is refused when JYT's own PayU account is not set up", async () => {
    const h = harness()
    await expect(linkPayuSession(h.deps, SILA, SESSION, { purpose: "deposit_topup" })).rejects.toThrow(/not set up/)
    expect(h.rows).toHaveLength(0)
  })

  it("an ordinary session carries no purpose", async () => {
    const h = harness()
    await linkPayuSession(h.deps, SILA, SESSION)
    expect(h.rows[0].metadata).toBeUndefined()
  })

  it("the after-capture step runs when PayU confirms, on the webhook and on verify, and not when PayU says unpaid", async () => {
    const h = harness()
    h.deps.jytMerchant = () => JYT
    const onCaptured = jest.fn(async () => {})
    h.deps.onCaptured = onCaptured
    const s = await linkPayuSession(h.deps, SILA, SESSION, { purpose: "deposit_topup" })

    h.verify.mockResolvedValueOnce({ paid: false, status: "pending", amount: 0, raw: {} } as any)
    await linkPayuVerify(h.deps, SILA, s.txnid)
    expect(onCaptured).not.toHaveBeenCalled()

    await routeLinkPayuWebhook(h.deps, { txnid: s.txnid })
    await linkPayuVerify(h.deps, SILA, s.txnid)
    expect(onCaptured).toHaveBeenCalledTimes(2)
    expect(onCaptured).toHaveBeenLastCalledWith(
      expect.objectContaining({ txnid: s.txnid, status: "captured", verified_amount: 2100, metadata: { purpose: "deposit_topup" } })
    )
  })

  it("a failing after-capture step does not break the verify answer", async () => {
    const h = harness()
    h.deps.jytMerchant = () => JYT
    h.deps.onCaptured = jest.fn(async () => {
      throw new Error("db down")
    })
    const s = await linkPayuSession(h.deps, SILA, SESSION, { purpose: "deposit_topup" })
    await expect(linkPayuVerify(h.deps, SILA, s.txnid)).resolves.toMatchObject({ paid: true, status: "captured" })
  })
})
