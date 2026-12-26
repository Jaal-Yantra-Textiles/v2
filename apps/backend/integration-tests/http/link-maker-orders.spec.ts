/**
 * #3062 — a dedicated instance asks JYT for a maker to ship part of an order.
 * Through the real routes: the link token (bound to the body), the tables,
 * the partner's lock, and the "paid, or it does not ship" rule.
 */
import { generateKeyPairSync } from "node:crypto"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { __resetLinkJtis, signLinkToken } from "../../src/lib/jyt-link"
import { containerMakerOrderDeps, recordDepositEntry } from "../../src/lib/jyt-link-maker-orders"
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

      const paid = await recordDepositEntry(containerMakerOrderDeps(getContainer()), SILA.partner_id, {
        kind: "deposit",
        amount: 2500,
        reason: "Bank transfer, test",
      })
      expect(paid.released.map((o) => o.reference_id)).toEqual(["order_1"])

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

      const paid = await recordDepositEntry(containerMakerOrderDeps(getContainer()), SILA.partner_id, {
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

  describe("what one instance can see of another's", () => {
    it("nothing: orders read as not found, agreements and deposit are its own", async () => {
      await recordDepositEntry(containerMakerOrderDeps(getContainer()), SILA.partner_id, { kind: "deposit", amount: 5000, reason: "test" })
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
