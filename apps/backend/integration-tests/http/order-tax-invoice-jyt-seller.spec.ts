import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { PARTNER_MODULE } from "../../src/modules/partner"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

const settle = (p: Promise<any>) => p.catch((e: any) => e.response)

/**
 * A JYT tax invoice for an order on a partner's store: refused, unless staff
 * marked JYT as its seller AND JYT collected all the money AND the partner has
 * no GST number of their own.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("JYT as the seller of a partner-store order", () => {
    let admin: { headers: any }
    let shop: QuoteFixture
    let identity: any
    let captor: string

    const partners = () => getContainer().resolve(PARTNER_MODULE) as any
    const taxNumber = (tax_id: string | null, tax_id_type: string | null = null) =>
      partners().updatePartners({ id: shop.partnerId, tax_id, tax_id_type })

    beforeAll(async () => {
      await createAdminUser(getContainer())
      admin = { headers: (await getAuthHeaders(api)).headers }
      shop = await setupQuoteFixture(api, getContainer)
      captor = (await api.get("/admin/users/me", admin)).data.user.id
      const list = (await api.get("/admin/platform-tax-identities", admin)).data.platform_tax_identities
      identity = list.find((i: any) => i.id === "ptid_jyt_in")
      await api.post(
        `/admin/platform-tax-identities/${identity.id}/registered-address`,
        { address_1: "1 Test Road", city: "New Delhi", province: "Delhi", postal_code: "110001" },
        admin
      )
    })
    beforeEach(() => taxNumber(null))

    type Pay = { amount?: number; data?: any; provider?: string; by?: string | null; capture?: boolean }
    /** 2 × ₹1,000 + 5% GST on the partner's store, with these payments on it. */
    const placed = async (payments: Pay[] = [{}]) => {
      const container = getContainer()
      const order = await (container.resolve(Modules.ORDER) as any).createOrders({
        sales_channel_id: shop.salesChannelId,
        currency_code: "inr",
        email: "asha@example.com",
        status: "pending",
        shipping_address: {
          first_name: "Asha",
          last_name: "Rao",
          address_1: "1 Test Road",
          city: "Bengaluru",
          province: "Karnataka",
          postal_code: "560001",
          country_code: "in",
        },
        items: [
          { title: "Stole", quantity: 2, unit_price: 1000, tax_lines: [{ rate: 5, code: "GST", description: "GST" }] },
        ],
      })
      const payment: any = container.resolve(Modules.PAYMENT)
      const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      for (const p of payments) {
        const amount = p.amount ?? 2100
        const pc = await payment.createPaymentCollections({ currency_code: "inr", amount })
        const session = await payment.createPaymentSession(pc.id, {
          provider_id: "pp_system_default",
          currency_code: "inr",
          amount,
          data: {},
        })
        const row = await payment.authorizePaymentSession(session.id, {})
        if (p.capture !== false) await payment.capturePayment({ payment_id: row.id, captured_by: p.by ?? undefined })
        // The online providers are not on in tests: write down which one took it.
        await pg.raw(`update payment set provider_id = ?, data = ? where id = ?`, [
          p.provider ?? "pp_payu_payu",
          JSON.stringify(p.data ?? {}),
          row.id,
        ])
        await (container.resolve(ContainerRegistrationKeys.LINK) as any).create({
          [Modules.ORDER]: { order_id: order.id },
          [Modules.PAYMENT]: { payment_collection_id: pc.id },
        })
      }
      return order.id as string
    }
    const mark = (id: string, body: any = { jyt_is_seller: true, reason: "Agreed with the accountant" }, who: any = admin) =>
      settle(api.post(`/admin/orders/${id}/jyt-seller`, body, who))
    const read = async (id: string) => (await api.get(`/admin/orders/${id}/jyt-seller`, admin)).data.jyt_seller
    const bill = (id: string, body: any = {}) => settle(api.post(`/admin/orders/${id}/tax-invoices`, body, admin))
    const issued = async (id: string) => (await api.get(`/admin/orders/${id}/tax-invoices`, admin)).data.tax_invoices

    it("not marked: refused, with the reason, even when everything else holds", async () => {
      const id = await placed()
      expect(await read(id)).toMatchObject({ own_store: false, marked: false, blockers: [] })
      for (const body of [{}, { preview: true }]) {
        const res = await bill(id, body)
        expect(res.status).toBe(400)
        expect(res.data.message).toContain("The partner is the seller")
      }
      expect(await issued(id)).toEqual([])
      // Asking did not mark it.
      expect((await read(id)).marked).toBe(false)
    })

    it("marked, paid to JYT, partner has no GST number: billed under JYT's identity on record", async () => {
      const id = await placed()
      const marked = await mark(id)
      expect(marked.data.jyt_seller).toMatchObject({
        marked: true,
        reason: "Agreed with the accountant",
        marked_by: captor,
        blockers: [],
      })
      const res = await bill(id)
      expect([res.status, res.data?.message]).toEqual([200, undefined])
      expect(res.data.created).toBe(true)
      const second = await placed()
      await mark(second)
      const { preview } = (await bill(second, { preview: true })).data
      expect(preview.seller.gstin).toBe(identity.tax_id)
      expect(preview.seller.legal_name ?? preview.seller.name).toBe(identity.legal_name)
      expect(preview.totals).toMatchObject({ taxable: 2000, tax: 100, grand_total: 2100 })

      // The next order on the same store is not marked by this one.
      expect((await bill(await placed())).status).toBe(400)

      // An issued invoice keeps the mark.
      const undo = await mark(id, { jyt_is_seller: false })
      expect(undo.status).toBe(400)
      expect(undo.data.message).toContain("already issued")
      expect((await read(id)).marked).toBe(true)
    })

    it.each<[string, Pay[], string]>([
      ["the partner's own PayU", [{ data: { partner_merchant_key: "k" } }], "partner collected"],
      ["part to each", [{ amount: 1050 }, { amount: 1050, data: { partner_merchant_key: "k" } }], "partner collected"],
      ["half paid", [{ amount: 1050 }], "not fully paid"],
      ["not captured", [{ capture: false }], "not fully paid"],
      ["never paid", [], "not fully paid"],
      ["cash the partner wrote down", [{ provider: "pp_system_default", by: "partner_1" }], "recorded by hand"],
    ])("marked, but %s: still refused", async (_name, payments, why) => {
      const id = await placed(payments)
      const state = (await mark(id)).data.jyt_seller
      expect(state.marked).toBe(true)
      expect(state.blockers.join(" ")).toContain(why)
      const res = await bill(id)
      expect(res.status).toBe(400)
      expect(res.data.message).toContain(why)
      expect(await issued(id)).toEqual([])
    })

    it("cash JYT staff recorded counts as collected by JYT", async () => {
      const id = await placed([{ provider: "pp_system_default", by: captor }])
      expect((await mark(id)).data.jyt_seller.blockers).toEqual([])
      expect((await bill(id)).status).toBe(200)
    })

    it("a partner with their own GST number bills it, also when the number comes after the mark", async () => {
      const id = await placed()
      await mark(id)
      await taxNumber("29ABCDE1234F1Z5", "GSTIN")
      const res = await bill(id)
      expect(res.status).toBe(400)
      expect(res.data.message).toContain("their own GST number")
      expect(res.data.message).not.toContain("29ABCDE")
      await taxNumber("ABCDE1234F", "PAN")
      expect((await bill(id)).status).toBe(200)
    })

    it("taking the mark off refuses again; a reason is needed; only staff, never the partner", async () => {
      const id = await placed()
      for (const body of [{ jyt_is_seller: true }, { jyt_is_seller: true, reason: " " }, {}, { reason: "x" }]) {
        expect((await mark(id, body)).status).toBe(400)
      }
      expect((await mark(id, undefined, { headers: shop.headers })).status).toBe(401)
      expect((await read(id)).marked).toBe(false)
      await mark(id)
      await mark(id)
      expect((await mark(id, { jyt_is_seller: false })).data.jyt_seller.marked).toBe(false)
      expect((await bill(id)).status).toBe(400)
      expect((await mark("order_none")).status).toBe(404)
    })
  })
})
