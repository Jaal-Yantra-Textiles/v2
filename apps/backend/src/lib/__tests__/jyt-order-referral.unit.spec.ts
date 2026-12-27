import { newReferralCode, normalizeRef } from "../jyt-link-referrals"
import { jytRefOf, linkPayuTxnidsOf, referralClaimOf, reportOrderReferral } from "../jyt-order-referral"

const order = (metadata: any, payments: any[] = []) => ({ id: "order_1", metadata, payment_collections: [{ payments }] })
const payu = (txnid: string) => ({ provider_id: "pp_jyt-link-payu_x", data: { txnid } })

describe("JYT referral codes (#3062)", () => {
  it("a new code is the prefix and 10 characters with no look-alikes", () => {
    const code = newReferralCode()
    expect(code).toMatch(/^jyt-[a-hj-km-np-z2-9]{10}$/)
    expect(newReferralCode()).not.toBe(code)
    expect(newReferralCode(() => 0)).toBe("jyt-aaaaaaaaaa")
    expect(newReferralCode((max) => max - 1)).toBe("jyt-9999999999")
  })

  it("only a ref that could be a JYT code is compared, without regard to case", () => {
    expect(normalizeRef("  JYT-Ab12 ")).toBe("jyt-ab12")
    expect(normalizeRef("insta-bio")).toBeNull()
    expect(normalizeRef("jyt-")).toBeNull()
    expect(normalizeRef(undefined)).toBeNull()
    expect(normalizeRef(`jyt-${"x".repeat(80)}`)).toBeNull()
  })

  it("the store reads the ref from the order, the cart's value or the folded record", () => {
    expect(jytRefOf(order({ ref: "JYT-abc" }))).toBe("jyt-abc")
    expect(jytRefOf(order({ acquisition: { ref: "jyt-abc" } }))).toBe("jyt-abc")
    expect(jytRefOf(order({ ref: "friend", utm_source: "jyt-abc" }))).toBeNull()
    expect(jytRefOf(order(null))).toBeNull()
  })

  it("the claim names the order and every JYT-link PayU payment on it, and nothing else", () => {
    const o = order({ ref: "jyt-abc" }, [payu("t1"), { provider_id: "pp_system_default", data: { txnid: "nope" } }, payu("t1"), payu("t2")])
    expect(linkPayuTxnidsOf(o)).toEqual(["t1", "t2"])
    expect(referralClaimOf(o)).toEqual({ ref: "jyt-abc", reference_id: "order_1", txnids: ["t1", "t2"] })
    expect(referralClaimOf(order({ ref: "jyt-abc" }))).toEqual({ ref: "jyt-abc", reference_id: "order_1" })
    expect(referralClaimOf(order({ ref: "friend" }, [payu("t1")]))).toBeNull()
  })

  describe("reporting", () => {
    const saved = { ...process.env }
    const raw = jest.fn(async () => ({ rows: [] }))
    const container: any = { resolve: () => ({ warn: jest.fn(), raw }) }
    afterEach(() => {
      process.env = { ...saved }
    })
    const configure = () => {
      process.env.JYT_LINK_URL = "https://jyt.test"
      process.env.JYT_LINK_PRIVATE_KEY = "k"
      process.env.JYT_INSTANCE_AUDIENCE = "a"
      process.env.JYT_LINK_PARTNER_ID = "p"
    }

    it("JYT itself (no link) never calls", async () => {
      for (const k of ["JYT_LINK_URL", "JYT_LINK_PRIVATE_KEY", "JYT_INSTANCE_AUDIENCE", "JYT_LINK_PARTNER_ID"]) delete process.env[k]
      const request = jest.fn()
      expect(await reportOrderReferral(container, order({ ref: "jyt-abc" }, [payu("t1")]), request as any)).toBeNull()
      expect(request).not.toHaveBeenCalled()
    })

    it("a store sends the claim, stays silent for any other ref, and a failed call never throws", async () => {
      configure()
      const request = jest.fn(async () => ({ jyt_brought: true, marked: ["t1"] }))
      expect(await reportOrderReferral(container, order({ ref: "jyt-abc" }, [payu("t1")]), request as any)).toEqual({ jyt_brought: true, marked: ["t1"] })
      expect(request).toHaveBeenCalledWith("/link/referrals/claim", { body: { ref: "jyt-abc", reference_id: "order_1", txnids: ["t1"] } })
      // JYT's answer is written on the order, so the job does not ask again.
      expect(raw).toHaveBeenCalledTimes(1)
      expect((raw.mock.calls[0] as any[])[1]).toEqual(["jyt_referral", expect.stringContaining('"jyt_brought":true'), "order_1"])
      request.mockClear()
      expect(await reportOrderReferral(container, order({ ref: "friend" }, [payu("t1")]), request as any)).toBeNull()
      expect(request).not.toHaveBeenCalled()
      const down = jest.fn(async () => {
        throw new Error("unreachable")
      })
      expect(await reportOrderReferral(container, order({ ref: "jyt-abc" }, [payu("t1")]), down as any)).toBeNull()
    })

    it("#3090 a seller who switched reporting off reports nothing", async () => {
      configure()
      const off: any = {
        resolve: (k: string) =>
          k === "jyt_network"
            ? { listJytNetworkSettings: async () => [{ id: "jnet_1", report_sales: false }] }
            : { warn: jest.fn(), raw },
      }
      const request = jest.fn(async () => ({ jyt_brought: true, marked: [] }))
      expect(await reportOrderReferral(off, order({ ref: "jyt-abc" }, [payu("t1")]), request as any)).toBeNull()
      expect(request).not.toHaveBeenCalled()
    })
  })
})
