import { completeTopupReturn, partnerBalance, partnerTopupRequest } from "../jyt-balance"
import type { LinkPayuDeps } from "../jyt-link-payu"
import type { MakerOrderDeps } from "../jyt-link-maker-orders"

const ENV = { MEDUSA_BACKEND_URL: "https://v3.example.com/", PARTNER_PORTAL_URL: "https://partner.example.com/" }
const PARTNER = { id: "ptr_sila", name: "Sila", admins: [{ first_name: "Asha", email: "asha@sila.test", phone: "9000000001" }] }

describe("partner balance: what the partner is shown", () => {
  const deps = {
    entries: {
      list: async () => [
        { id: "lde_1", partner_id: "ptr_sila", kind: "deposit", amount: 500, reason: "NEFT", created_by: "user_staff" },
        { id: "lde_2", partner_id: "ptr_sila", kind: "charge", amount: -120, reason: "Maker order #1: courier 120", maker_order_id: "lmo_1" },
      ],
    },
    orders: {
      list: async () => [
        { id: "lmo_2", reference_id: "order_2", display_ref: "#2", status: "awaiting_funds", maker_paid_by: "partner", maker_pay: 900, courier_estimate: 400, held_amount: 0, lines: [], ship_to: {}, created_at: new Date() },
        { id: "lmo_3", reference_id: "order_3", status: "released", courier_included: true, maker_paid_by: "partner", maker_pay: 0, courier_estimate: 150, held_amount: 0, lines: [], ship_to: {}, created_at: new Date() },
      ],
    },
    creditLimit: async () => 0,
  } as unknown as MakerOrderDeps

  it("shows the position, movements newest first, included parcels and what is waiting; never who at JYT wrote a line", async () => {
    const out = await partnerBalance(deps, "ptr_sila")
    expect(out.balance).toMatchObject({ balance: 380, held: 0, available: 380 })
    expect(out.included_parcels).toEqual({ used: 1, per_month: 5, max_kg: 1 })
    expect(out.entries.map((e) => e.amount)).toEqual([-120, 500])
    expect(JSON.stringify(out)).not.toContain("user_staff")
    expect(out.waiting).toEqual([{ reference_id: "order_2", display_ref: "#2", needs: 400, maker_paid_by: "partner" }])
    // The seller pays that maker directly: the maker's 900 is not JYT's to ask for.
    expect(JSON.stringify(out.waiting)).not.toContain("900")
  })
})

describe("partner balance: starting a top-up", () => {
  it("asks PayU for the amount, as the portal, returning to JYT's own backend", () => {
    const { caller, session } = partnerTopupRequest(PARTNER, 500, ENV)
    expect(caller).toEqual({ partner_id: "ptr_sila", audience: "jyt-portal", api_url: "https://v3.example.com" })
    expect(session).toMatchObject({
      amount: 500,
      currency_code: "inr",
      firstname: "Asha",
      email: "asha@sila.test",
      surl: "https://v3.example.com/partners/jyt-balance/topup/return",
      furl: "https://v3.example.com/partners/jyt-balance/topup/return",
    })
    expect(session.reference).toMatch(/^deposit_topup_ptr_sila_/)
  })

  it.each([0, 99, 100_001, NaN])("refuses %s rupees", (amount) => {
    expect(() => partnerTopupRequest(PARTNER, amount, ENV)).toThrow(/between/)
  })

  it("refuses a partner with no email to give PayU", () => {
    expect(() => partnerTopupRequest({ id: "ptr_x", name: "X", admins: [] }, 500, ENV)).toThrow(/email/)
  })
})

describe("partner balance: PayU sends the browser back", () => {
  const PAGE = "https://partner.example.com/settings/jyt-balance"
  const harness = (row: any, verify: any = { paid: true, status: "success", amount: 500, raw: {} }) => {
    const update = jest.fn(async () => row)
    const onCaptured = jest.fn(async () => {})
    const deps = {
      payments: { list: jest.fn(async (f: any) => (row && f.txnid === row.txnid ? [row] : [])), update, create: jest.fn() },
      merchantForPayment: async () => ({ key: "k", salt: "s", mode: "test", merchant: "jyt", config_id: null }),
      verify: typeof verify === "function" ? verify : jest.fn(async () => verify),
      onCaptured,
      instanceFor: () => null,
      logger: { warn: jest.fn() },
    } as unknown as LinkPayuDeps
    return { deps, update, onCaptured }
  }
  const TOPUP = { id: "lpay_1", txnid: "tx1", partner_id: "ptr_sila", amount: 500, merchant: "jyt", status: "pending", reference: "r", metadata: { purpose: "deposit_topup" } }

  it("a confirmed top-up is credited and the browser lands on success", async () => {
    const h = harness({ ...TOPUP })
    expect(await completeTopupReturn(h.deps, "tx1", ENV)).toBe(`${PAGE}?payment=success`)
    expect(h.onCaptured).toHaveBeenCalledWith(expect.objectContaining({ txnid: "tx1", status: "captured" }))
  })

  it("what the browser claims is not believed: PayU says failed, so failed", async () => {
    const h = harness({ ...TOPUP }, { paid: false, status: "failure", amount: 0, raw: {} })
    expect(await completeTopupReturn(h.deps, "tx1", ENV)).toBe(`${PAGE}?payment=failed`)
    expect(h.onCaptured).not.toHaveBeenCalled()
  })

  it("PayU not sure yet reads as pending", async () => {
    const h = harness({ ...TOPUP }, { paid: false, status: "pending", amount: 0, raw: {} })
    expect(await completeTopupReturn(h.deps, "tx1", ENV)).toBe(`${PAGE}?payment=pending`)
  })

  it("PayU unreachable reads as pending, not as an error page", async () => {
    const h = harness({ ...TOPUP }, async () => {
      throw new Error("timeout")
    })
    expect(await completeTopupReturn(h.deps, "tx1", ENV)).toBe(`${PAGE}?payment=pending`)
  })

  it.each([
    ["no txnid", "", null],
    ["an unknown txnid", "tx_nope", null],
    ["a buyer's payment, not a top-up", "tx1", { ...TOPUP, metadata: null }],
  ])("%s is never verified", async (_n, txnid, row) => {
    const h = harness(row)
    expect(await completeTopupReturn(h.deps, txnid as string, ENV)).toBe(`${PAGE}?payment=error`)
    expect(h.deps.verify).not.toHaveBeenCalled()
  })
})
