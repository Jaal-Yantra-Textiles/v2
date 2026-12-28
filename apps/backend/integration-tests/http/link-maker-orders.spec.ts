/**
 * #3062 — a dedicated instance asks JYT for a maker to ship part of an order.
 * Through the real routes: the link token (bound to the body), the tables,
 * the partner's lock, and the "paid, or it does not ship" rule.
 */
import { generateKeyPairSync } from "node:crypto"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { __resetLinkJtis, signLinkToken } from "../../src/lib/jyt-link"
import { createStep, createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  placeMakerOrderStep,
  recordDepositEntryWorkflow,
  type PlaceMakerOrderWorkflowInput,
} from "../../src/workflows/jyt-link/maker-orders"

// The carrier is a stand-in: no real courier is called, and each call is recorded.
const mockCarrier = {
  createShipment: jest.fn(),
  cancelShipment: jest.fn(),
  getRates: jest.fn(),
  getLabel: jest.fn(),
  track: jest.fn(),
}
jest.mock("../../src/modules/shipping-providers/resolver", () => ({
  ...jest.requireActual("../../src/modules/shipping-providers/resolver"),
  resolveShippingProvider: jest.fn(async () => mockCarrier),
}))

// A bigger workflow whose LAST step fails: what the maker-order step wrote must be undone.
const failAfterPlacingStep = createStep("test-3062-fail-after-placing", async () => {
  throw new Error("label booking failed")
})
const placeThenFailWorkflow = createWorkflow("test-3062-place-then-fail", (input: PlaceMakerOrderWorkflowInput) => {
  const placed = placeMakerOrderStep(input)
  failAfterPlacingStep()
  return new WorkflowResponse(placed)
})
import { JYT_LINK_MODULE } from "../../src/modules/jyt_link"

jest.setTimeout(120 * 1000)

const pair = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  return {
    priv: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    pub: publicKey.export({ type: "spki", format: "pem" }).toString(),
  }
}
const SILA = { ...pair(), partner_id: "ptr_link_sila", audience: "sila-api.test" }
const OTHER = { ...pair(), partner_id: "ptr_link_other", audience: "other-api.test" }
const ENV_KEYS = ["JYT_INSTANCE_PROFILE", "JYT_DEDICATED_INSTANCES", "JYT_LINK_PRIVATE_KEY", "JYT_INSTANCE_AUDIENCE", "JYT_LINK_PARTNER_ID"] as const
const SAVED = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))

const TO = { name: "Buyer", phone: "9000000002", address_1: "2 Road", city: "Pune", state: "MH", pincode: "411001" }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  /** A token as that instance would sign it, bound to `signedBody`. */
  const tokenFor = (who: typeof SILA, signedBody?: unknown) => {
    process.env.JYT_LINK_PRIVATE_KEY = who.priv
    process.env.JYT_INSTANCE_AUDIENCE = who.audience
    process.env.JYT_LINK_PARTNER_ID = who.partner_id
    return signLinkToken(signedBody)
  }
  const NO_FINGERPRINT = Symbol("no fingerprint")
  const call = async (who: typeof SILA, method: "get" | "post", path: string, body?: unknown, signedBody: unknown = body) => {
    const headers = { authorization: `Bearer ${tokenFor(who, signedBody === NO_FINGERPRINT ? undefined : signedBody)}` }
    try {
      const r = method === "get" ? await api.get(path, { headers }) : await api.post(path, body, { headers })
      return { status: r.status, data: r.data }
    } catch (e: any) {
      return { status: e.response?.status, data: e.response?.data }
    }
  }

  /** JYT staff record money, through the workflow the admin route runs. */
  const recordMoney = async (partnerId: string, entry: { kind: "deposit"; amount: number; reason: string }) => {
    const { result } = await recordDepositEntryWorkflow(getContainer()).run({ input: { partner_id: partnerId, ...entry } })
    return result as any
  }

  let quiltId: string
  beforeEach(async () => {
    __resetLinkJtis()
    delete process.env.JYT_INSTANCE_PROFILE
    process.env.JYT_DEDICATED_INSTANCES = JSON.stringify(
      [SILA, OTHER].map((i) => ({
        partner_id: i.partner_id,
        audience: i.audience,
        api_url: `https://${i.audience}`,
        instance_public_key: i.pub,
      }))
    )
    const svc: any = getContainer().resolve(JYT_LINK_MODULE)
    const item = await svc.createLinkMakerItems({
      partner_id: SILA.partner_id,
      maker_partner_id: "ptr_maker_a",
      title: "Quilt",
      unit_price: 2000,
      courier_estimate: 200,
      weight_grams: 1800,
      paid_by: "jyt",
    })
    quiltId = item.id
  })
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (SAVED[k] === undefined) delete process.env[k]
      else process.env[k] = SAVED[k]
    }
  })

  const order = (extra: Record<string, unknown> = {}) => ({
    reference_id: "order_1",
    display_ref: "#1001",
    to: TO,
    lines: [{ item_id: quiltId, quantity: 1 }],
    ...extra,
  })

  describe("POST /link/maker-orders", () => {
    it("waits without a deposit, then is released when JYT records one", async () => {
      const placed = await call(SILA, "post", "/link/maker-orders", order())
      expect(placed.status).toBe(200)
      expect(placed.data.orders).toHaveLength(1)
      expect(placed.data.orders[0]).toMatchObject({ status: "awaiting_funds", maker_pay: 2000, needs: 2200, held_amount: 0 })
      expect(placed.data.deposit).toMatchObject({ balance: 0, available: 0 })

      const paid = await recordMoney(SILA.partner_id, {
        kind: "deposit",
        amount: 2500,
        reason: "Bank transfer, test",
      })
      expect(paid.released.map((o: any) => o.reference_id)).toEqual(["order_1"])

      const status = await call(SILA, "get", "/link/maker-orders/order_1")
      expect(status.status).toBe(200)
      expect(status.data.orders[0]).toMatchObject({ status: "released", held_amount: 2200 })
      expect(status.data.deposit).toMatchObject({ balance: 2500, held: 2200, available: 300 })

      // A repeat send is the same one row.
      const again = await call(SILA, "post", "/link/maker-orders", order())
      expect(again.data.orders[0].id).toBe(placed.data.orders[0].id)
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      expect(await svc.listLinkMakerOrders({ partner_id: SILA.partner_id })).toHaveLength(1)
    })

    it("sets the maker's share aside from a buyer payment JYT holds", async () => {
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      await svc.createLinkPayments({
        partner_id: SILA.partner_id,
        instance_audience: SILA.audience,
        txnid: "tx_it_1",
        reference: "payses_1",
        amount: 3000,
        merchant: "jyt",
        status: "captured",
        verified_amount: 3000,
      })
      const placed = await call(SILA, "post", "/link/maker-orders", order({ payment_txnid: "tx_it_1" }))
      expect(placed.status).toBe(200)
      expect(placed.data.payment).toMatchObject({ txnid: "tx_it_1", funded: 2200, reason: null })
      expect(placed.data.orders[0].status).toBe("released")
      const entries = await svc.listLinkDepositEntries({ partner_id: SILA.partner_id })
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({ kind: "deposit", source_ref: "link_payment:tx_it_1" })
      expect(Number(entries[0].amount)).toBe(2200)
    })

    it("refuses a body changed after the token was signed, and a token with no fingerprint", async () => {
      const tampered = await call(SILA, "post", "/link/maker-orders", order({ lines: [{ item_id: quiltId, quantity: 50 }] }), order())
      expect(tampered.status).toBe(401)
      const unsigned = await call(SILA, "post", "/link/maker-orders", order(), NO_FINGERPRINT)
      expect(unsigned.status).toBe(401)
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      expect(await svc.listLinkMakerOrders({})).toHaveLength(0)
    })

    it("refuses a price or a maker in the body, and another partner's agreement", async () => {
      const priced = await call(SILA, "post", "/link/maker-orders", order({ lines: [{ item_id: quiltId, quantity: 1, unit_price: 1 }] }))
      expect(priced.status).toBe(400)
      const theirs = await call(OTHER, "post", "/link/maker-orders", order())
      expect(theirs.status).toBe(400)
      expect(theirs.data.message).toMatch(/not one of your maker items/)
    })
  })

  describe("the seller pays the maker directly (the default for an agreement)", () => {
    it("holds only the courier cost: no balance, no label", async () => {
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      const shawl = await svc.createLinkMakerItems({
        partner_id: SILA.partner_id,
        maker_partner_id: "ptr_maker_b",
        title: "Shawl",
        unit_price: 1500,
        weight_grams: 1400,
      })
      expect(shawl.paid_by).toBe("partner")
      const placed = await call(SILA, "post", "/link/maker-orders", order({ lines: [{ item_id: shawl.id, quantity: 1 }] }))
      expect(placed.status).toBe(200)
      expect(placed.data.orders[0]).toMatchObject({ status: "awaiting_funds", maker_paid_by: "partner", needs: 150, held_amount: 0 })

      const paid = await recordMoney(SILA.partner_id, {
        kind: "deposit",
        amount: 500,
        reason: "Courier balance, test",
      })
      expect(paid.released).toHaveLength(1)
      const status = await call(SILA, "get", "/link/maker-orders/order_1")
      expect(status.data.orders[0]).toMatchObject({ status: "released", held_amount: 150 })
      expect(status.data.deposit).toMatchObject({ balance: 500, held: 150, available: 350 })
    })
  })

  describe("included parcels and adding to the deposit", () => {
    it("a light parcel is released with no balance at all", async () => {
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      const scarf = await svc.createLinkMakerItems({
        partner_id: SILA.partner_id,
        maker_partner_id: "ptr_maker_b",
        title: "Scarf",
        unit_price: 400,
        weight_grams: 300,
      })
      const placed = await call(SILA, "post", "/link/maker-orders", order({ lines: [{ item_id: scarf.id, quantity: 2 }] }))
      expect(placed.data.orders[0]).toMatchObject({ status: "released", courier_included: true, weight_grams: 600, needs: 0 })
    })

    it("a PayU top-up is started on JYT's account and marked as a top-up; nothing is credited until PayU confirms", async () => {
      const saved = { k: process.env.PAYU_MERCHANT_KEY, s: process.env.PAYU_MERCHANT_SALT }
      process.env.PAYU_MERCHANT_KEY = "jytkey_test"
      process.env.PAYU_MERCHANT_SALT = "jytsalt_test"
      try {
        const body = {
          amount: 1000,
          firstname: "Sila",
          email: "owner@sila.test",
          surl: `https://${SILA.audience}/payu/ok`,
          furl: `https://${SILA.audience}/payu/fail`,
        }
        const started = await call(SILA, "post", "/link/deposit/topup", body)
        expect(started.status).toBe(200)
        expect(started.data).toMatchObject({ merchant: "jyt", key: "jytkey_test", amount: "1000.00" })
        expect(JSON.stringify(started.data)).not.toContain("jytsalt_test")
        const svc: any = getContainer().resolve(JYT_LINK_MODULE)
        const [row] = await svc.listLinkPayments({ txnid: started.data.txnid })
        expect(row).toMatchObject({ partner_id: SILA.partner_id, merchant: "jyt", status: "pending", metadata: { purpose: "deposit_topup" } })
        expect((await call(SILA, "get", "/link/deposit")).data.deposit.balance).toBe(0)
      } finally {
        if (saved.k === undefined) delete process.env.PAYU_MERCHANT_KEY
        else process.env.PAYU_MERCHANT_KEY = saved.k
        if (saved.s === undefined) delete process.env.PAYU_MERCHANT_SALT
        else process.env.PAYU_MERCHANT_SALT = saved.s
      }
    })

    it("JYT staff can record money and set a credit limit, only for a real partner", async () => {
      await createAdminUser(getContainer())
      const headers = await getAuthHeaders(api)
      const admin = async (method: "get" | "post", path: string, body?: unknown) => {
        try {
          const r = method === "get" ? await api.get(path, headers) : await api.post(path, body, headers)
          return { status: r.status, data: r.data }
        } catch (e: any) {
          return { status: e.response?.status, data: e.response?.data }
        }
      }
      const ghost = await admin("post", "/admin/partners/ptr_nobody/link-deposit", { amount: 500, reason: "Bank transfer" })
      expect(ghost.status).toBe(404)

      const partners: any = getContainer().resolve("partner")
      const partner = await partners.createPartners({ name: "Sila Test", handle: `sila-test-${Date.now()}` })
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      await svc.createLinkMakerOrders({
        partner_id: partner.id,
        instance_audience: "x",
        reference_id: "order_w",
        maker_partner_id: "ptr_maker_a",
        status: "awaiting_funds",
        maker_paid_by: "partner",
        ship_to: TO,
        lines: [],
        maker_pay: 0,
        courier_estimate: 150,
        held_amount: 0,
      })

      const noReason = await admin("post", `/admin/partners/${partner.id}/link-deposit`, { amount: 500 })
      expect(noReason.status).toBe(400)

      const paid = await admin("post", `/admin/partners/${partner.id}/link-deposit`, { amount: 100, reason: "Bank transfer 26 Dec" })
      expect(paid.status).toBe(201)
      expect(paid.data.released).toHaveLength(0)
      expect(paid.data.deposit).toMatchObject({ balance: 100, available: 100 })

      const limit = await admin("post", `/admin/partners/${partner.id}/link-deposit/credit-limit`, { credit_limit: 100, note: "trial" })
      expect(limit.status).toBe(200)
      expect(limit.data.released.map((o: any) => o.reference_id)).toEqual(["order_w"])

      const statement = await admin("get", `/admin/partners/${partner.id}/link-deposit`)
      expect(statement.status).toBe(200)
      expect(statement.data.deposit).toMatchObject({ balance: 100, credit_limit: 100, held: 150, available: 50 })
      expect(statement.data.entries).toHaveLength(1)
      expect(statement.data.entries[0].created_by).toBeTruthy()
      expect(statement.data.waiting).toHaveLength(0)
    })
  })

  describe("JYT's own store (house)", () => {
    it("staff mark it: its maker orders go out with no deposit, the charge is still written down, and JYT keeps no fee on its buyer money", async () => {
      await createAdminUser(getContainer())
      const headers = await getAuthHeaders(api)
      const admin = async (method: "get" | "post", path: string, body?: unknown) => {
        try {
          const r = method === "get" ? await api.get(path, headers) : await api.post(path, body, headers)
          return { status: r.status, data: r.data }
        } catch (e: any) {
          return { status: e.response?.status, data: e.response?.data }
        }
      }
      const partners: any = getContainer().resolve("partner")
      const partner = await partners.createPartners({ name: "House Store", handle: `house-${Date.now()}` })
      const HOUSE = { ...SILA, partner_id: partner.id }
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        { partner_id: HOUSE.partner_id, audience: HOUSE.audience, api_url: `https://${HOUSE.audience}`, instance_public_key: HOUSE.pub },
      ])
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      const quilt = await svc.createLinkMakerItems({
        partner_id: HOUSE.partner_id,
        maker_partner_id: "ptr_maker_a",
        title: "Quilt",
        unit_price: 2000,
        courier_estimate: 200,
        weight_grams: 1800,
        paid_by: "jyt",
      })
      const houseOrder = (ref: string) => ({ reference_id: ref, display_ref: ref, to: TO, lines: [{ item_id: quilt.id, quantity: 1 }] })

      // Before: an ordinary store with no money waits.
      const before = await call(HOUSE, "post", "/link/maker-orders", houseOrder("order_h1"))
      expect(before.status).toBe(200)
      expect(before.data.orders[0]).toMatchObject({ status: "awaiting_funds", held_amount: 0 })

      // A bad value is refused; staff mark it, and the waiting order goes out at once.
      expect((await admin("post", `/admin/partners/${partner.id}/link-deposit/credit-limit`, { credit_limit: 0, house: "yes" })).status).toBe(400)
      const marked = await admin("post", `/admin/partners/${partner.id}/link-deposit/credit-limit`, { credit_limit: 0, house: true, note: "JYT's own store" })
      expect(marked.status).toBe(200)
      expect(marked.data.released.map((o: any) => o.reference_id)).toEqual(["order_h1"])
      expect(marked.data.deposit).toMatchObject({ balance: 0, credit_limit: 0, held: 2200, available: -2200, house: true })
      const [account] = await svc.listLinkAccounts({ partner_id: partner.id })
      expect(account.house).toBe(true)

      // A new order goes straight out with nothing on the balance.
      const next = await call(HOUSE, "post", "/link/maker-orders", houseOrder("order_h2"))
      expect(next.data.orders[0]).toMatchObject({ status: "released", held_amount: 2200 })
      expect(next.data.deposit).toMatchObject({ held: 4400, house: true })

      // Changing the limit without the flag keeps it.
      await admin("post", `/admin/partners/${partner.id}/link-deposit/credit-limit`, { credit_limit: 500 })
      expect((await svc.listLinkAccounts({ partner_id: partner.id }))[0].house).toBe(true)

      // Buyer money JYT collected for it, brought by JYT: nothing kept.
      await svc.createLinkPayments({
        partner_id: partner.id,
        instance_audience: HOUSE.audience,
        reference: "payses_house",
        txnid: `tx_house_${Date.now()}`,
        status: "captured",
        merchant: "jyt",
        amount: 5000,
        verified_amount: 5000,
        verified_at: new Date(Date.now() - 8 * 86_400_000),
        currency_code: "inr",
        jyt_brought: true,
      })
      const owed = await admin("get", `/admin/partners/${partner.id}/link-payments?include_all=true`)
      expect(owed.status).toBe(200)
      expect(owed.data).toMatchObject({ gateway_fee_bps: 0, commission_bps: 0, house: true })
      expect(owed.data.payments[0]).toMatchObject({ paid: 5000, gateway_fee: 0, commission: 0, owed: 5000 })

      // Staff unmark it: the next order waits for money again, and the fee is back.
      await admin("post", `/admin/partners/${partner.id}/link-deposit/credit-limit`, { credit_limit: 0, house: false })
      const after = await call(HOUSE, "post", "/link/maker-orders", houseOrder("order_h3"))
      expect(after.data.orders[0]).toMatchObject({ status: "awaiting_funds", held_amount: 0 })
      const owedAfter = await admin("get", `/admin/partners/${partner.id}/link-payments?include_all=true`)
      expect(owedAfter.data.payments[0]).toMatchObject({ paid: 5000, gateway_fee: 100 })
    })
  })

  describe("as workflows", () => {
    it("a later step failing undoes the order AND the money moved onto the deposit for it", async () => {
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      await svc.createLinkPayments({
        partner_id: SILA.partner_id,
        instance_audience: SILA.audience,
        txnid: "tx_it_rollback",
        reference: "payses_r",
        amount: 3000,
        merchant: "jyt",
        status: "captured",
        verified_amount: 3000,
      })
      const { errors } = await placeThenFailWorkflow(getContainer()).run({
        input: {
          caller: { partner_id: SILA.partner_id, audience: SILA.audience, api_url: `https://${SILA.audience}` },
          order: order({ payment_txnid: "tx_it_rollback" }) as any,
        },
        throwOnError: false,
      })
      expect(errors.map((e: any) => e.error?.message)).toEqual(["label booking failed"])
      expect(await svc.listLinkMakerOrders({ partner_id: SILA.partner_id })).toHaveLength(0)
      expect(await svc.listLinkDepositEntries({ partner_id: SILA.partner_id })).toHaveLength(0)

      // Without the failing step the same input does write both.
      const ok = await call(SILA, "post", "/link/maker-orders", order({ payment_txnid: "tx_it_rollback" }))
      expect(ok.data.orders[0].status).toBe("released")
      expect(await svc.listLinkDepositEntries({ partner_id: SILA.partner_id })).toHaveLength(1)
    })
  })

  describe("the partner's own view, from the portal", () => {
    const signedInPartner = async () => {
      const unique = Date.now()
      const email = `jyt-balance-${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" })
      const login = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
      const created = await api.post(
        "/partners",
        { name: `Balance ${unique}`, handle: `balance-${unique}`, admin: { email, first_name: "Asha", last_name: "P" } },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      const relogin = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
      return { id: created.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${relogin.data.token}` } } }
    }
    const attempt = async (p: Promise<any>) => {
      try {
        const r = await p
        return { status: r.status, data: r.data, headers: r.headers }
      } catch (e: any) {
        return { status: e.response?.status, data: e.response?.data, headers: e.response?.headers }
      }
    }

    it("shows their balance and movements, and only theirs; needs a sign-in", async () => {
      const me = await signedInPartner()
      await recordMoney(me.id, { kind: "deposit", amount: 750, reason: "NEFT test" })
      await recordMoney(SILA.partner_id, { kind: "deposit", amount: 9999, reason: "someone else" })

      const out = await attempt(api.get("/partners/jyt-balance", me.headers))
      expect(out.status).toBe(200)
      expect(out.data.balance).toMatchObject({ balance: 750, held: 0, credit_limit: 0, available: 750 })
      expect(out.data.included_parcels).toEqual({ used: 0, per_month: 5, max_kg: 1 })
      expect(out.data.entries).toHaveLength(1)
      expect(out.data.entries[0]).toMatchObject({ kind: "deposit", amount: 750, reason: "NEFT test" })
      expect(out.data.entries[0]).not.toHaveProperty("created_by")

      expect((await attempt(api.get("/partners/jyt-balance"))).status).toBe(401)
    })

    it("starts a top-up on JYT's PayU account that returns to JYT's own backend", async () => {
      const saved = { k: process.env.PAYU_MERCHANT_KEY, s: process.env.PAYU_MERCHANT_SALT }
      process.env.PAYU_MERCHANT_KEY = "jytkey_test"
      process.env.PAYU_MERCHANT_SALT = "jytsalt_test"
      try {
        const me = await signedInPartner()
        const tooSmall = await attempt(api.post("/partners/jyt-balance/topup", { amount: 5 }, me.headers))
        expect(tooSmall.status).toBe(400)
        const extra = await attempt(api.post("/partners/jyt-balance/topup", { amount: 500, surl: "https://evil.test" }, me.headers))
        expect(extra.status).toBe(400)

        const out = await attempt(api.post("/partners/jyt-balance/topup", { amount: 500 }, me.headers))
        expect(out.status).toBe(200)
        expect(out.data.payment_provider).toBe("payu")
        expect(out.data.payment_url).toMatch(/payu\.in\/_payment$/)
        expect(out.data.payment_data).toMatchObject({ key: "jytkey_test", amount: "500.00", firstname: "Asha" })
        expect(out.data.payment_data.surl).toMatch(/\/partners\/jyt-balance\/topup\/return$/)
        expect(out.data.payment_data.furl).toBe(out.data.payment_data.surl)
        expect(JSON.stringify(out.data)).not.toContain("jytsalt_test")

        const svc: any = getContainer().resolve(JYT_LINK_MODULE)
        const [row] = await svc.listLinkPayments({ txnid: out.data.payment_data.txnid })
        expect(row).toMatchObject({ partner_id: me.id, merchant: "jyt", status: "pending", instance_audience: "jyt-portal", metadata: { purpose: "deposit_topup" } })
        // Nothing is credited by starting a payment.
        expect((await attempt(api.get("/partners/jyt-balance", me.headers))).data.balance.balance).toBe(0)
      } finally {
        if (saved.k === undefined) delete process.env.PAYU_MERCHANT_KEY
        else process.env.PAYU_MERCHANT_KEY = saved.k
        if (saved.s === undefined) delete process.env.PAYU_MERCHANT_SALT
        else process.env.PAYU_MERCHANT_SALT = saved.s
      }
    })

    it("PayU's return with a txnid JYT never started sends the browser to the portal with an error, no sign-in needed", async () => {
      const out = await attempt(
        api.post("/partners/jyt-balance/topup/return", "txnid=tx_made_up&status=success", {
          headers: { "content-type": "application/x-www-form-urlencoded" },
          maxRedirects: 0,
          validateStatus: (s: number) => s < 400,
        })
      )
      expect(out.status).toBe(302)
      expect(out.headers.location).toMatch(/\/settings\/jyt-balance\?payment=error$/)
    })
  })

  describe("the maker's side: agreement, list, accept, label", () => {
    const partner = async (tag: string) => {
      const unique = `${tag}-${Date.now()}-${Math.round(Math.random() * 1e6)}`
      const email = `${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" })
      const login = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
      const created = await api.post(
        "/partners",
        { name: `P ${unique}`, handle: unique, admin: { email, first_name: "Asha", last_name: "P" } },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      const relogin = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
      return { id: created.data.partner.id as string, name: `P ${unique}`, headers: { headers: { Authorization: `Bearer ${relogin.data.token}` } } }
    }
    const attempt = async (p: Promise<any>) => {
      try {
        const r = await p
        return { status: r.status, data: r.data }
      } catch (e: any) {
        return { status: e.response?.status, data: e.response?.data }
      }
    }
    const workshop = async () => {
      const locations: any = getContainer().resolve("stock_location")
      const loc = await locations.createStockLocations({
        name: "Maker workshop",
        address: { address_1: "5 Loom Lane", city: "Jaipur", province: "RJ", postal_code: "302001", country_code: "in", phone: "9000000009" },
      })
      return loc.id as string
    }
    /** Staff make an agreement for SILA with a real maker; SILA sends one order for it. */
    const setUp = async (agreement: Record<string, unknown> = {}) => {
      const { createAdminUser, getAuthHeaders } = require("../helpers/create-admin-user")
      await createAdminUser(getContainer())
      const admin = await getAuthHeaders(api)
      const seller = await partner("seller")
      const maker = await partner("maker")
      const who = { ...SILA, partner_id: seller.id }
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        { partner_id: seller.id, audience: SILA.audience, api_url: `https://${SILA.audience}`, instance_public_key: SILA.pub },
      ])
      const made = await attempt(
        api.post(
          `/admin/partners/${seller.id}/link-maker-items`,
          { maker_partner_id: maker.id, title: "Direct shawl", unit_price: 1500, weight_grams: 1800, ...agreement },
          admin
        )
      )
      return { admin, seller, maker, who, made }
    }
    const send = (who: typeof SILA, itemId: string) =>
      call(who, "post", "/link/maker-orders", { reference_id: "order_m1", display_ref: "#77", to: TO, lines: [{ item_id: itemId, quantity: 2 }] })

    beforeEach(() => {
      for (const fn of Object.values(mockCarrier)) fn.mockReset()
      mockCarrier.getRates.mockResolvedValue([{ courier_id: 1, amount: 180, currency_code: "inr" }])
      mockCarrier.createShipment.mockResolvedValue({
        awb: "D900123",
        tracking_url: "https://track.test/D900123",
        label_url: "https://label.test/D900123.pdf",
        provider_refs: { courier_rate: 172.5 },
      })
      mockCarrier.cancelShipment.mockResolvedValue({ success: true })
      mockCarrier.getLabel.mockResolvedValue({ label_url: "https://label.test/D900123.pdf" })
    })

    it("staff make, read, change and pause an agreement; a bad one is refused", async () => {
      const { admin, seller, maker, made } = await setUp()
      expect(made.status).toBe(201)
      expect(made.data.agreement).toMatchObject({
        partner_id: seller.id,
        maker_partner_id: maker.id,
        maker_name: maker.name,
        title: "Direct shawl",
        unit_price: 1500,
        paid_by: "partner",
        weight_grams: 1800,
        status: "active",
      })
      const id = made.data.agreement.id

      const base = `/admin/partners/${seller.id}/link-maker-items`
      expect((await attempt(api.post(base, { maker_partner_id: seller.id, title: "x", unit_price: 5 }, admin))).status).toBe(400)
      expect((await attempt(api.post(base, { maker_partner_id: "ptr_nobody", title: "x", unit_price: 5 }, admin))).status).toBe(404)
      expect((await attempt(api.post(base, { maker_partner_id: maker.id, title: "x", unit_price: 0 }, admin))).status).toBe(400)
      expect((await attempt(api.post(base, { maker_partner_id: maker.id, title: "x", unit_price: 5, partner_id: "ptr_x" }, admin))).status).toBe(400)

      const asSeller = await attempt(api.get(base, admin))
      expect(asSeller.data.agreements.map((a: any) => a.id)).toEqual([id])
      const asMaker = await attempt(api.get(`/admin/partners/${maker.id}/link-maker-items?role=maker`, admin))
      expect(asMaker.data.agreements.map((a: any) => a.id)).toEqual([id])

      // Another seller cannot be used to change it.
      expect((await attempt(api.post(`/admin/partners/${maker.id}/link-maker-items/${id}`, { unit_price: 1 }, admin))).status).toBe(404)
      expect((await attempt(api.post(`${base}/${id}`, { maker_partner_id: "ptr_x" }, admin))).status).toBe(400)
      const changed = await attempt(api.post(`${base}/${id}`, { unit_price: 1600, status: "paused" }, admin))
      expect(changed.data.agreement).toMatchObject({ unit_price: 1600, status: "paused", title: "Direct shawl" })
    })

    it("a maker sees the order only once the seller's balance covers the courier, then accepts it", async () => {
      const { admin, seller, maker, who, made } = await setUp()
      const placed = await send(who, made.data.agreement.id)
      expect(placed.data.orders[0]).toMatchObject({ status: "awaiting_funds", maker_paid_by: "partner", maker_pay: 3000, needs: 150 })
      const orderId = placed.data.orders[0].id

      expect((await attempt(api.get("/partners/dropship-shipments", maker.headers))).data.shipments).toEqual([])
      expect((await attempt(api.get(`/partners/dropship-shipments/${orderId}`, maker.headers))).status).toBe(404)

      await recordMoney(seller.id, { kind: "deposit", amount: 500, reason: "NEFT test" })
      const list = await attempt(api.get("/partners/dropship-shipments", maker.headers))
      expect(list.data.shipments).toHaveLength(1)
      expect(list.data.shipments[0]).toMatchObject({
        source: "link",
        order_id: orderId,
        display_ref: "#77",
        seller_name: seller.name,
        status: "new",
        can_accept: true,
        items: [{ title: "Direct shawl", quantity: 2 }],
        ship_to: { city: "Pune", postal_code: "411001" },
        pay: { amount: 3000, paid_by: "seller", confirmed_at: null },
      })
      // The maker was told: one bell, one push and (since #3099) one email. More money coming in later does not tell them again.
      const notes: any = getContainer().resolve("notification")
      const told = async () => (await notes.listNotifications({ resource_id: orderId })).map((n: any) => n.channel).sort()
      expect(await told()).toEqual(["email", "feed", "push"])
      await recordMoney(seller.id, { kind: "deposit", amount: 10, reason: "NEFT test 2" })
      expect(await told()).toEqual(["email", "feed", "push"])

      // Not the seller's to see as a maker, and not another partner's.
      expect((await attempt(api.get(`/partners/dropship-shipments/${orderId}`, seller.headers))).status).toBe(404)
      expect((await attempt(api.post(`/partners/dropship-shipments/${orderId}/accept`, {}, seller.headers))).status).toBe(404)

      const accepted = await attempt(api.post(`/partners/dropship-shipments/${orderId}/accept`, {}, maker.headers))
      expect(accepted.status).toBe(200)
      expect(accepted.data).toMatchObject({ shipment: { status: "accepted", can_accept: false }, supplier_pay: { amount: 3000, currency: "inr" } })

      // The seller's instance sees it was accepted; staff see it from both sides.
      const status = await call(who, "get", "/link/maker-orders/order_m1")
      expect(status.data.orders[0]).toMatchObject({ status: "accepted" })
      const staff = await attempt(api.get(`/admin/partners/${maker.id}/link-maker-orders?role=maker&status=accepted`, admin))
      expect(staff.data.orders).toHaveLength(1)
      expect(staff.data.orders[0]).toMatchObject({ id: orderId, partner_name: seller.name, maker_name: maker.name, ship_to: { city: "Pune", pincode: "411001" } })
      expect((await attempt(api.get(`/admin/partners/${seller.id}/link-maker-orders?status=released`, admin))).data.orders).toEqual([])
    })

    it("no ship-from address: the order can be accepted but a label is refused before any courier is called", async () => {
      const { seller, maker, who, made } = await setUp()
      await recordMoney(seller.id, { kind: "deposit", amount: 500, reason: "NEFT test" })
      const orderId = (await send(who, made.data.agreement.id)).data.orders[0].id
      const one = await attempt(api.get(`/partners/dropship-shipments/${orderId}`, maker.headers))
      expect(one.data.shipment).toMatchObject({ can_accept: true, can_book: false })
      expect(one.data.shipment.blocked_reason).toMatch(/ship-from location/)
      const label = await attempt(api.post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "dtdc", weight_grams: 1800 }, maker.headers))
      expect(label.status).toBe(400)
      expect(mockCarrier.createShipment).not.toHaveBeenCalled()
    })

    it("booking the label books the courier once, marks the maker as paid by the seller and charges only the courier", async () => {
      const from = await workshop()
      const { seller, maker, who, made } = await setUp({ from_location_id: from })
      await recordMoney(seller.id, { kind: "deposit", amount: 500, reason: "NEFT test" })
      const orderId = (await send(who, made.data.agreement.id)).data.orders[0].id
      const url = `/partners/dropship-shipments/${orderId}/label`

      expect((await attempt(api.post(url, { carrier: "dtdc" }, maker.headers))).status).toBe(400)
      expect((await attempt(api.get(url, maker.headers))).status).toBe(404)
      expect(mockCarrier.createShipment).not.toHaveBeenCalled()

      const booked = await attempt(api.post(url, { carrier: "dtdc", weight_grams: 1800 }, maker.headers))
      expect(booked.status).toBe(200)
      expect(booked.data.shipment).toMatchObject({
        status: "label_booked",
        can_book: false,
        shipment: { carrier: "dtdc", awb: "D900123", tracking_url: "https://track.test/D900123" },
        pay: { amount: 3000, paid_by: "seller" },
      })
      expect(booked.data.shipment.pay.confirmed_at).toBeTruthy()
      expect(mockCarrier.createShipment).toHaveBeenCalledTimes(1)
      const sent = mockCarrier.createShipment.mock.calls[0][0]
      expect(sent).toMatchObject({
        payment_mode: "prepaid",
        weight_grams: 1800,
        from: { city: "Jaipur", pincode: "302001" },
        to: { city: "Pune", pincode: "411001" },
      })

      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      // Charged from the balance, and NOT also put on the monthly bill.
      expect(await svc.listLinkShipments({ partner_id: seller.id })).toHaveLength(0)
      const charges = (await svc.listLinkDepositEntries({ partner_id: seller.id })).filter((e: any) => e.kind === "charge")
      expect(charges.map((e: any) => Number(e.amount))).toEqual([-172.5])
      const status = await call(who, "get", "/link/maker-orders/order_m1")
      expect(status.data.orders[0]).toMatchObject({ status: "label_booked", awb: "D900123", charged_amount: 172.5, held_amount: 0 })
      expect(status.data.orders[0].maker_paid_confirmed_at).toBeTruthy()

      // A second try books nothing more.
      expect((await attempt(api.post(url, { carrier: "dtdc", weight_grams: 1800 }, maker.headers))).status).toBe(400)
      expect(mockCarrier.createShipment).toHaveBeenCalledTimes(1)
      expect((await attempt(api.get(url, maker.headers))).data).toMatchObject({ label_url: "https://label.test/D900123.pdf", tracking_number: "D900123" })
      // The seller can no longer cancel it.
      const cancel = await call(who, "post", "/link/maker-orders/cancel", { reference_id: "order_m1" })
      expect(cancel.data.orders[0]).toMatchObject({ canceled: false })
    })

    it("JYT pays the maker: owed nothing until the courier has the parcel, then it is on the payout list, once", async () => {
      const { syncMakerOrderTracking } = require("../../src/lib/jyt-link-maker-shipments")
      const from = await workshop()
      const { admin, seller, maker, who, made } = await setUp({ from_location_id: from, paid_by: "jyt" })
      await recordMoney(seller.id, { kind: "deposit", amount: 5000, reason: "NEFT test" })
      const placed = await send(who, made.data.agreement.id)
      expect(placed.data.orders[0]).toMatchObject({ status: "released", maker_paid_by: "jyt", needs: 3150 })
      const orderId = placed.data.orders[0].id
      const payable = () => attempt(api.get(`/admin/payment-submissions/payable-dropship?partner_id=${maker.id}`, admin))

      const booked = await attempt(api.post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "dtdc", weight_grams: 1800 }, maker.headers))
      expect(booked.data.shipment).toMatchObject({ status: "label_booked", pay: { paid_by: "jyt", confirmed_at: null } })
      // The seller's balance paid the maker's 3,000 and the courier's 172.50.
      expect((await call(who, "get", "/link/deposit")).data.deposit).toMatchObject({ balance: 1827.5, held: 0 })
      // A label is not a shipped parcel: nothing is owed yet.
      expect((await payable()).data).toMatchObject({ count: 0, total_payable: 0 })
      const early = await attempt(api.post("/admin/payment-submissions", { partner_id: maker.id, dropship_lines: [{ order_id: orderId }] }, admin))
      expect(early.status).toBeGreaterThanOrEqual(400)

      mockCarrier.track.mockResolvedValue({ carrier: "dtdc", awb: "D900123", current_status: "In Transit", events: [] })
      expect(await syncMakerOrderTracking(getContainer())).toMatchObject({ advanced: 1 })
      expect((await call(who, "get", "/link/maker-orders/order_m1")).data.orders[0]).toMatchObject({ status: "shipped" })

      const owed = await payable()
      expect(owed.data).toMatchObject({ count: 1, total_payable: 3000 })
      expect(owed.data.payable_dropship[0]).toMatchObject({ source: "link", order_id: orderId, display_ref: "#77", seller_name: seller.name, amount: 3000, payable: 3000, collected_by: "jyt" })
      // The seller is not owed it, and neither is anyone else.
      expect((await attempt(api.get(`/admin/payment-submissions/payable-dropship?partner_id=${seller.id}`, admin))).data.count).toBe(0)

      const tooMuch = await attempt(api.post("/admin/payment-submissions", { partner_id: maker.id, dropship_lines: [{ order_id: orderId, amount: 3001 }] }, admin))
      expect(tooMuch.status).toBe(400)
      const payout = await attempt(api.post("/admin/payment-submissions", { partner_id: maker.id, dropship_lines: [{ order_id: orderId }] }, admin))
      expect(payout.status).toBeLessThan(300)
      expect((await payable()).data).toMatchObject({ count: 0, total_payable: 0 })
      const again = await attempt(api.post("/admin/payment-submissions", { partner_id: maker.id, dropship_lines: [{ order_id: orderId }] }, admin))
      expect(again.status).toBe(400)

      mockCarrier.track.mockResolvedValue({ carrier: "dtdc", awb: "D900123", current_status: "Delivered", events: [] })
      await syncMakerOrderTracking(getContainer())
      expect((await call(who, "get", "/link/maker-orders/order_m1")).data.orders[0]).toMatchObject({ status: "delivered" })
      // Delivered moved no more money.
      expect((await call(who, "get", "/link/deposit")).data.deposit).toMatchObject({ balance: 1827.5 })
    })

    it("the seller paid the maker directly: a shipped order is never on JYT's payout list", async () => {
      const { syncMakerOrderTracking } = require("../../src/lib/jyt-link-maker-shipments")
      const from = await workshop()
      const { admin, seller, maker, who, made } = await setUp({ from_location_id: from })
      await recordMoney(seller.id, { kind: "deposit", amount: 500, reason: "NEFT test" })
      const orderId = (await send(who, made.data.agreement.id)).data.orders[0].id
      await attempt(api.post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "dtdc", weight_grams: 1800 }, maker.headers))
      mockCarrier.track.mockResolvedValue({ carrier: "dtdc", awb: "D900123", current_status: "In Transit", events: [] })
      await syncMakerOrderTracking(getContainer())
      const owed = await attempt(api.get(`/admin/payment-submissions/payable-dropship?partner_id=${maker.id}&include_paid=true`, admin))
      expect(owed.data).toMatchObject({ count: 1, total_payable: 0 })
      expect(owed.data.payable_dropship[0]).toMatchObject({ order_id: orderId, collected_by: "seller", payable: 0 })
      const payout = await attempt(api.post("/admin/payment-submissions", { partner_id: maker.id, dropship_lines: [{ order_id: orderId }] }, admin))
      expect(payout.status).toBe(400)
      expect(payout.data.message).toMatch(/seller pays the maker/)
    })

    it("a balance that does not cover the real courier cost: refused, and the courier is never called", async () => {
      const from = await workshop()
      const { seller, maker, who, made } = await setUp({ from_location_id: from })
      await recordMoney(seller.id, { kind: "deposit", amount: 150, reason: "NEFT test" })
      const orderId = (await send(who, made.data.agreement.id)).data.orders[0].id
      mockCarrier.getRates.mockResolvedValue([{ courier_id: 1, amount: 420, currency_code: "inr" }])
      const out = await attempt(api.post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "dtdc", weight_grams: 4000 }, maker.headers))
      expect(out.status).toBe(400)
      expect(out.data.message).toMatch(/balance with JYT does not cover/)
      expect(mockCarrier.createShipment).not.toHaveBeenCalled()
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      const [row] = await svc.listLinkMakerOrders({ id: orderId })
      expect(row).toMatchObject({ status: "released", awb: null })
      expect(Number(row.held_amount)).toBe(150)
    })

    it("the courier booked but the order could not be written: the booking is cancelled and the money set aside goes back", async () => {
      const from = await workshop()
      const { seller, maker, who, made } = await setUp({ from_location_id: from })
      await recordMoney(seller.id, { kind: "deposit", amount: 500, reason: "NEFT test" })
      const orderId = (await send(who, made.data.agreement.id)).data.orders[0].id
      const svc: any = getContainer().resolve(JYT_LINK_MODULE)
      // The carrier answers, then the ledger write fails.
      const original = svc.createLinkDepositEntries.bind(svc)
      const spy = jest.spyOn(svc, "createLinkDepositEntries").mockImplementation(async (row: any) => {
        if (row.kind === "charge") throw new Error("ledger down")
        return original(row)
      })
      try {
        const out = await attempt(api.post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "dtdc", weight_grams: 1800 }, maker.headers))
        expect(out.status).toBeGreaterThanOrEqual(400)
      } finally {
        spy.mockRestore()
      }
      expect(mockCarrier.createShipment).toHaveBeenCalledTimes(1)
      expect(mockCarrier.cancelShipment).toHaveBeenCalledWith(expect.objectContaining({ awb: "D900123" }))
      const [row] = await svc.listLinkMakerOrders({ id: orderId })
      expect(row).toMatchObject({ status: "released", awb: null, maker_paid_confirmed_at: null })
      expect(Number(row.held_amount)).toBe(150)
      expect((await svc.listLinkDepositEntries({ partner_id: seller.id })).filter((e: any) => e.kind === "charge")).toHaveLength(0)
    })
  })

  describe("what one instance can see of another's", () => {
    it("nothing: orders read as not found, agreements and deposit are its own", async () => {
      await recordMoney(SILA.partner_id, { kind: "deposit", amount: 5000, reason: "test" })
      await call(SILA, "post", "/link/maker-orders", order())

      expect((await call(OTHER, "get", "/link/maker-orders/order_1")).status).toBe(404)
      const cancel = { reference_id: "order_1" }
      expect((await call(OTHER, "post", "/link/maker-orders/cancel", cancel)).status).toBe(404)
      expect((await call(OTHER, "get", "/link/maker-items")).data.items).toEqual([])
      expect((await call(OTHER, "get", "/link/deposit")).data.deposit).toMatchObject({ balance: 0, available: 0 })

      expect((await call(SILA, "get", "/link/maker-items")).data.items).toEqual([
        expect.objectContaining({ id: quiltId, title: "Quilt", unit_price: 2000 }),
      ])
      const mine = await call(SILA, "post", "/link/maker-orders/cancel", cancel)
      expect(mine.status).toBe(200)
      expect(mine.data.orders[0]).toMatchObject({ canceled: true, status: "canceled" })
      expect(mine.data.deposit).toMatchObject({ balance: 5000, held: 0, available: 5000 })
    })
  })
})
