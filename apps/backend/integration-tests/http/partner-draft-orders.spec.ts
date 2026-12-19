import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

const PASSWORD = "supersecret"

jest.setTimeout(120 * 1000)

async function createPartnerWithStore(api: any, adminHeaders: Record<string, any>, tag: string) {
  const unique = `${tag}${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  const email = `partner-draft-${unique}@medusa-test.com`

  await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
  const login1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  let headers: Record<string, string> = { Authorization: `Bearer ${login1.data.token}` }

  const partnerRes = await api.post(
    "/partners",
    { name: `Draft ${unique}`, handle: `draft-${unique}`, admin: { email, first_name: "Admin", last_name: "Draft" } },
    { headers }
  )
  const login2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  headers = { Authorization: `Bearer ${login2.data.token}` }

  const currencies = (await api.get("/admin/currencies", adminHeaders)).data.currencies || []
  const inr = currencies.find((c: any) => c.code?.toLowerCase() === "inr")
  const currencyCode = String((inr || currencies[0]).code).toLowerCase()

  const storeRes = await api.post(
    "/partners/stores",
    {
      store: { name: `DStore ${unique}`, supported_currencies: [{ currency_code: currencyCode, is_default: true }] },
      region: { name: "India", currency_code: currencyCode, countries: ["in"] },
      location: {
        name: "Workshop",
        address: { address_1: "1 Mall Rd", city: "Dharamshala", postal_code: "176215", country_code: "IN" },
      },
    },
    { headers }
  )
  return { headers, partnerId: partnerRes.data.partner.id, storeId: storeRes.data.store.id, currencyCode }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner draft orders → order → payment", () => {
    let adminHeaders: Record<string, any>
    let seller: Awaited<ReturnType<typeof createPartnerWithStore>>
    let variantId: string

    beforeEach(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
      seller = await createPartnerWithStore(api, adminHeaders, "s")
      const product = await api.post(
        `/partners/stores/${seller.storeId}/products/quick`,
        { title: "Pashmina Stole", price: 4000, stock_quantity: 10 },
        { headers: seller.headers }
      )
      variantId = product.data.product.variants[0].id
    })

    const createDraft = (overrides: Record<string, any> = {}) =>
      api.post(
        "/partners/draft-orders",
        {
          customer: {
            type: "business",
            email: `buyer-${Date.now()}@kora.in`,
            first_name: "Vikram",
            last_name: "Shah",
            company_name: "Kora Studio",
            gstin: "24aaack0000a1z5",
          },
          items: [
            { variant_id: variantId, quantity: 2, unit_price: 3500 },
            { new_product: { title: "Custom Kurta", price: 2500 }, quantity: 1 },
          ],
          shipping_address: { address_1: "14 Law Garden", city: "Ahmedabad", postal_code: "380006", country_code: "in" },
          ...overrides,
        },
        { headers: seller.headers }
      )

    it("builds a draft for a business buyer, with a product made on the way", async () => {
      const res = await createDraft()
      expect(res.status).toBe(201)
      const draft = res.data.draft_order
      expect(draft.status).toBe("draft")
      expect(draft.is_draft_order).toBe(true)
      expect(draft.metadata).toMatchObject({ customer_type: "business", company_name: "Kora Studio", gstin: "24AAACK0000A1Z5" })
      expect(draft.shipping_address.company).toBe("Kora Studio")

      const lines = draft.items.sort((a: any, b: any) => a.title.localeCompare(b.title))
      expect(lines.map((l: any) => [l.title, l.quantity, Number(l.unit_price)])).toEqual([
        ["Custom Kurta", 1, 2500],
        ["Pashmina Stole", 2, 3500], // the typed price, not the catalogue's 4000
      ])

      // The product made on the way is a real, published product of the store.
      const kurta = lines[0]
      const products = await api.get(`/partners/stores/${seller.storeId}/products`, { headers: seller.headers })
      const made = products.data.products.find((p: any) => p.id === kurta.product_id)
      expect(made?.status).toBe("published")

      // The buyer is now the store's customer.
      const customers = await api.get("/partners/customers", { headers: seller.headers })
      expect(customers.data.customers.map((c: any) => c.email)).toContain(draft.email)

      const list = await api.get("/partners/draft-orders", { headers: seller.headers })
      expect(list.data.draft_orders.map((d: any) => d.id)).toContain(draft.id)
    })

    it("refuses a business without a company name, and a bad GSTIN, writing nothing", async () => {
      const noCompany = await createDraft({
        customer: { type: "business", email: `x-${Date.now()}@kora.in` },
      }).catch((e: any) => e.response)
      expect(noCompany.status).toBe(400)
      expect(noCompany.data.message).toMatch(/company name/)

      const badGstin = await createDraft({
        customer: { type: "business", email: `y-${Date.now()}@kora.in`, company_name: "K", gstin: "123" },
      }).catch((e: any) => e.response)
      expect(badGstin.status).toBe(400)

      const list = await api.get("/partners/draft-orders", { headers: seller.headers })
      expect(list.data.count).toBe(0)
    })

    it("another partner cannot read, edit or convert the draft", async () => {
      const draft = (await createDraft()).data.draft_order
      const other = await createPartnerWithStore(api, adminHeaders, "o")
      for (const call of [
        () => api.get(`/partners/draft-orders/${draft.id}`, { headers: other.headers }),
        () => api.post(`/partners/draft-orders/${draft.id}/items`, { update: [{ id: draft.items[0].id, quantity: 5 }] }, { headers: other.headers }),
        () => api.post(`/partners/draft-orders/${draft.id}/convert`, {}, { headers: other.headers }),
      ]) {
        const res = await call().catch((e: any) => e.response)
        expect(res.status).toBe(404)
      }
    })

    it("edits lines, converts, then records a payment made outside the platform", async () => {
      const draft = (await createDraft()).data.draft_order
      const stole = draft.items.find((i: any) => i.title === "Pashmina Stole")
      const kurta = draft.items.find((i: any) => i.title === "Custom Kurta")

      const edited = await api.post(
        `/partners/draft-orders/${draft.id}/items`,
        { update: [{ id: stole.id, quantity: 3 }, { id: kurta.id, quantity: 0 }] },
        { headers: seller.headers }
      )
      expect(edited.status).toBe(200)
      expect(edited.data.draft_order.items.map((i: any) => [i.title, i.quantity])).toEqual([["Pashmina Stole", 3]])

      const converted = await api.post(`/partners/draft-orders/${draft.id}/convert`, {}, { headers: seller.headers })
      expect(converted.status).toBe(200)
      const orderId = converted.data.order.id

      // No longer a draft: the draft routes let go of it, the order routes own it.
      const asDraft = await api.get(`/partners/draft-orders/${orderId}`, { headers: seller.headers }).catch((e: any) => e.response)
      expect(asDraft.status).toBe(404)

      const order = (await api.get(`/partners/orders/${orderId}`, { headers: seller.headers })).data.order
      expect(order.status).toBe("pending")
      const total = Number(order.total)
      expect(total).toBeGreaterThanOrEqual(10500) // 3 × 3500, plus any tax

      const preview = await api.post(`/partners/orders/${orderId}/mark-paid`, { preview: true }, { headers: seller.headers })
      expect(preview.data).toMatchObject({ preview: true, marked_paid: false })
      expect(preview.data.amount).toBeCloseTo(total, 2)

      const paid = await api.post(`/partners/orders/${orderId}/mark-paid`, { confirm: true }, { headers: seller.headers })
      expect(paid.data.marked_paid).toBe(true)

      // Read the row back: the order is paid.
      const after = (await api.get(`/partners/orders/${orderId}`, { headers: seller.headers })).data.order
      expect(after.payment_status).toBe("captured")

      const again = await api.post(`/partners/orders/${orderId}/mark-paid`, { confirm: true }, { headers: seller.headers }).catch((e: any) => e.response)
      expect(again.status).toBe(400)
      expect(again.data.message).toMatch(/nothing left to pay/)
    })

    it("a payment link is made once and reused, without emailing when asked", async () => {
      const draft = (await createDraft()).data.draft_order
      const orderId = (await api.post(`/partners/draft-orders/${draft.id}/convert`, {}, { headers: seller.headers })).data.order.id

      const refuses = await api.post(`/partners/orders/${orderId}/payment-link`, {}, { headers: seller.headers }).catch((e: any) => e.response)
      expect(refuses.status).toBe(400)

      const first = await api.post(
        `/partners/orders/${orderId}/payment-link`,
        { confirm: true, send_email: false },
        { headers: seller.headers }
      )
      expect(first.data.sent).toBe(false)
      expect(first.data.pay_url).toMatch(/\/payment-collection\/pay_col_/)
      expect(first.data.created_collection).toBe(true)

      const second = await api.post(
        `/partners/orders/${orderId}/payment-link`,
        { confirm: true, send_email: false },
        { headers: seller.headers }
      )
      expect(second.data.payment_collection_id).toBe(first.data.payment_collection_id)
      expect(second.data.created_collection).toBe(false)
    })

    it("ships a converted draft on the store's own shipping option, with tracking", async () => {
      const draft = (await createDraft()).data.draft_order
      const orderId = (await api.post(`/partners/draft-orders/${draft.id}/convert`, {}, { headers: seller.headers })).data.order.id

      const options = (await api.get(`/partners/orders/${orderId}/shipping-options`, { headers: seller.headers })).data.shipping_options
      expect(options.length).toBeGreaterThan(0)
      const manual = options.find((o: any) => String(o.provider_id).includes("manual")) ?? options[0]

      const order = (await api.get(`/partners/orders/${orderId}`, { headers: seller.headers })).data.order
      const items = order.items.map((i: any) => ({ id: i.id, quantity: i.quantity }))

      const fulfilled = await api.post(
        `/partners/orders/${orderId}/fulfillments`,
        { items, shipping_option_id: manual.id },
        { headers: seller.headers }
      )
      // The route answers { order: <the new FULFILMENT> } (the app relies on this).
      const fulfillmentId = fulfilled.data.order.id
      expect(fulfillmentId).toMatch(/^ful_/)

      await api.post(
        `/partners/orders/${orderId}/fulfillments/${fulfillmentId}/shipment`,
        { items, labels: [{ tracking_number: "AWB123", tracking_url: "", label_url: "" }] },
        { headers: seller.headers }
      )

      const after = (await api.get(`/partners/orders/${orderId}`, { headers: seller.headers })).data.order
      expect(after.fulfillment_status).toBe("shipped")
    })

    it("deletes a draft", async () => {
      const draft = (await createDraft()).data.draft_order
      const del = await api.delete(`/partners/draft-orders/${draft.id}`, { headers: seller.headers })
      expect(del.data.deleted).toBe(true)
      const gone = await api.get(`/partners/draft-orders/${draft.id}`, { headers: seller.headers }).catch((e: any) => e.response)
      expect(gone.status).toBe(404)
    })
  })
})
