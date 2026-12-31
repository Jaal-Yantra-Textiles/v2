/**
 * A buyer on a partner's own shop sends a buying request (#2984): the switch,
 * what is stored, who can see it, and what is refused. Money is in
 * buying-request-deposit-scenario.spec.ts.
 */
import { installStripeStub } from "../helpers/stripe-stub"
import { __clearExchangeRateCache } from "../../src/lib/fx/exchange-rate"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { answer, buyer, depositEnv, openShop, requestBody } from "../helpers/buying-request-world"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
const env = depositEnv()

jest.setTimeout(300 * 1000)

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("buying request from a partner's shop", () => {
    let admin: any
    let shop: QuoteFixture
    let other: QuoteFixture
    let asha: ReturnType<typeof buyer>

    beforeAll(async () => {
      env.install()
      await createAdminUser(getContainer())
      admin = (await getAuthHeaders(api)).headers
      shop = await setupQuoteFixture(api, getContainer)
      other = await setupQuoteFixture(api, getContainer, { currencyCode: "aud", countryCode: "au" })
      await openShop(api, admin, shop)
      asha = buyer(api, getContainer, env, shop)
    })
    beforeEach(() => {
      env.state.rate = 0.018
      __clearExchangeRateCache()
    })
    afterAll(() => env.restore())

    const upload = (token: string, file: Record<string, any>, headers = asha.store) =>
      answer(api.post(`/store/b2b/buying-requests/${token}/files`, { name: "photo.png", type: "image/png", content_base64: PNG.toString("base64"), ...file }, headers))

    // ───────────────────────────── the switch ─────────────────────────────

    it("is off until the partner switches it on, per shop, and only for their own shop", async () => {
      const mine = await api.get("/partners/b2b-request-settings", { headers: other.headers })
      expect(mine.data.stores).toEqual([expect.objectContaining({ store_id: other.storeId, receives_b2b_requests: false })])
      expect(mine.data.refund_days).toBe(7)

      const theirs = { headers: { "x-publishable-api-key": other.publishableKey } }
      expect((await api.get("/store/b2b/buying-requests/settings?country=au", theirs)).data).toEqual({ enabled: false, deposit: null })
      const sent = await answer(api.post("/store/b2b/buying-requests", requestBody(other, { country_code: "au" }), theirs))
      expect([sent.status, sent.data.message]).toEqual([400, "This shop does not take buying requests."])

      const steal = await answer(
        api.post("/partners/b2b-request-settings", { store_id: shop.storeId, receives_b2b_requests: false }, { headers: other.headers })
      )
      expect(steal.status).toBe(404)
      expect((await api.get("/store/b2b/buying-requests/settings?country=in", asha.store)).data.enabled).toBe(true)
      expect((await answer(api.get("/partners/b2b-request-settings"))).status).toBe(401)
    })

    it("only JYT opens it for a shop: the partner cannot, and loses the switch when JYT closes it", async () => {
      const theirs = { headers: { "x-publishable-api-key": other.publishableKey } }
      const partner = { headers: other.headers }
      const set = (body: any) => answer(api.post("/partners/b2b-request-settings", { store_id: other.storeId, ...body }, partner))
      const staff = (body: any, partnerId = other.partnerId) =>
        answer(api.post(`/admin/partners/${partnerId}/b2b-request-settings`, { store_id: other.storeId, ...body }, { headers: admin }))
      const open = async () => (await api.get("/store/b2b/buying-requests/settings?country=au", theirs)).data.enabled

      const early = await set({ receives_b2b_requests: true })
      expect([early.status, early.data.message]).toEqual([400, "JYT has not opened buying requests for this store yet."])
      expect((await set({ receives_b2b_requests: true, allowed: true })).status).toBe(400)
      expect((await answer(api.post(`/admin/partners/${other.partnerId}/b2b-request-settings`, { store_id: other.storeId, allowed: true }, partner))).status).toBe(401)
      expect(await open()).toBe(false)

      expect((await staff({ receives_b2b_requests: true })).status).toBe(400)
      expect((await staff({ allowed: true }, shop.partnerId)).status).toBe(404)
      const allowed = await staff({ allowed: true })
      expect(allowed.data.stores[0]).toMatchObject({ allowed: true, receives_b2b_requests: false })
      expect(await open()).toBe(false)
      expect((await set({ receives_b2b_requests: true })).status).toBe(200)
      expect(await open()).toBe(true)

      // Closed by JYT, and opening it again does not switch it on by itself.
      expect((await staff({ allowed: false })).data.stores[0]).toMatchObject({ allowed: false, receives_b2b_requests: false })
      expect(await open()).toBe(false)
      await staff({ allowed: true })
      expect(await open()).toBe(false)
      await staff({ allowed: false })

      // The shop's own request route asks for the permission too, whatever the switch says.
      const settings: any = getContainer().resolve(PARTNER_QUOTE_MODULE)
      const [row] = await settings.listPartnerQuoteStoreSettings({ store_id: other.storeId })
      await settings.updatePartnerQuoteStoreSettings({ id: row.id, receives_b2b_requests: true })
      expect(await open()).toBe(false)
      const sent = await answer(api.post("/store/b2b/buying-requests", requestBody(other, { country_code: "au" }), theirs))
      expect([sent.status, sent.data.message]).toEqual([400, "This shop does not take buying requests."])
      await settings.updatePartnerQuoteStoreSettings({ id: row.id, receives_b2b_requests: false })
    })

    it("says what the deposit is: the limits at today's rate abroad, and nothing when it cannot be taken", async () => {
      const at = async (country: string) => (await api.get(`/store/b2b/buying-requests/settings?country=${country}`, asha.store)).data.deposit
      const smallest = { refund_days: 7, basis: "no_price", percent: 5 }
      expect(await at("in")).toEqual({ ...smallest, amount: 200, min_amount: 200, max_amount: 5000, currency_code: "inr" })

      // Australia: only a cash-like provider, so no deposit can be taken there.
      await api.post(`/admin/regions/${other.regionId}`, { payment_providers: ["pp_system_default"] }, { headers: admin })
      expect(await at("au")).toBeNull()
      await api.post(`/admin/regions/${other.regionId}`, { payment_providers: ["pp_stripe_stripe"] }, { headers: admin })
      expect(await at("au")).toEqual({ ...smallest, amount: 3.6, min_amount: 3.6, max_amount: 90, currency_code: "aud" })
      // Priced in rupees only: abroad these pieces have no listed price.
      expect((await asha.deposit({ country_code: "au" })).data.deposit).toMatchObject({ amount: 3.6, basis: "no_price" })

      // No rate: refuse, never 200 dollars.
      env.state.rate = null
      __clearExchangeRateCache()
      expect(await at("au")).toBeNull()
      const sent = await asha.send({ country_code: "au" })
      expect([sent.status, /cannot be paid from your country/.test(sent.data.message)]).toEqual([400, true])
      expect(await at("zz")).toBeNull()
    })

    it("is 5% of our own listed price at that quantity, within the limits", async () => {
      const of = async (lines: any[]) => (await asha.deposit({ lines })).data.deposit
      const [a, b] = [shop.variantA.id, shop.variantB.id]
      // 1 × 35,000 is 1,750. 19 is the last piece at the walk-up price; 20 is the tier.
      expect(await of([{ variant_id: a, quantity: 1 }])).toMatchObject({ amount: 1750, basis: "percent", currency_code: "inr" })
      expect(await of([{ variant_id: a, quantity: 1 }, { variant_id: b, quantity: 1 }])).toMatchObject({ amount: 3850, basis: "percent" })
      expect(await of([{ variant_id: a, quantity: 25 }])).toMatchObject({ amount: 5000, basis: "maximum" })
      expect(await of([])).toMatchObject({ amount: 200, basis: "no_price" })

      // The quantity price is the one that counts, so lift the limit to see it.
      process.env.B2B_DEPOSIT_MAX_INR = "1000000"
      process.env.B2B_DEPOSIT_PERCENT = "10"
      try {
        expect(await of([{ variant_id: a, quantity: 20 }])).toMatchObject({ amount: 56000, percent: 10 })
        expect(await of([{ variant_id: a, quantity: 19 }])).toMatchObject({ amount: 66500 })
        // The same piece on two lines: each at its own quantity.
        expect(await of([{ variant_id: a, quantity: 20 }, { variant_id: a, quantity: 1 }])).toMatchObject({ amount: 59500 })
      } finally {
        delete process.env.B2B_DEPOSIT_MAX_INR
        delete process.env.B2B_DEPOSIT_PERCENT
      }
      const strict = await answer(
        api.post("/store/b2b/buying-requests/deposit", { lines: [], country_code: "in", amount: 1 }, asha.store)
      )
      expect(strict.status).toBe(400)
    })

    it("never charges another amount than the page showed, and never the page's own", async () => {
      const lines = [{ variant_id: shop.variantA.id, quantity: 1 }]
      const before = await getContainer().resolve(PARTNER_QUOTE_MODULE).listPartnerQuoteEnquiries({})
      for (const shown_deposit of [1, 200, 1749.99, 999999]) {
        const r = await asha.send({ lines, shown_deposit })
        expect([r.status, r.data.type, r.data.deposit?.amount]).toEqual([409, "deposit_changed", 1750])
      }
      // An older page sends no amount: it showed the smallest one.
      expect((await asha.send({ lines, shown_deposit: undefined })).status).toBe(409)
      expect(await getContainer().resolve(PARTNER_QUOTE_MODULE).listPartnerQuoteEnquiries({})).toHaveLength(before.length)
      const ok = await asha.send({ lines, shown_deposit: 1750 })
      expect([ok.status, ok.data.request.deposit.amount]).toEqual([201, 1750])
      const words = await asha.send({ lines: [], shown_deposit: undefined })
      expect([words.status, words.data.request.deposit.amount]).toEqual([201, 200])
    })

    // ───────────────────────────── the request ─────────────────────────────

    it("stores the pieces from our own catalogue and shows the partner nothing before the deposit", async () => {
      const sent = await asha.send()
      expect(sent.status).toBe(201)
      expect(sent.data.request).toMatchObject({ status: "awaiting_deposit", deposit: { amount: 5000, currency_code: "inr", status: "awaiting_payment" } })
      const id = sent.data.request.id

      const row = await asha.enquiryOf(id)
      expect(row).toMatchObject({
        buyer_partner_id: null,
        store_id: shop.storeId,
        created_by_type: "customer",
        status: "awaiting_deposit",
        quantity: 29,
        for_customer_email: `asha-${shop.unique}@buyer.test`,
        for_customer_company: "Verma Interiors",
        for_customer_tax_id: "TAX-0001",
        suppliers: [],
      })
      expect(row.lines.sort((a: any, b: any) => a.position - b.position)).toEqual([
        expect.objectContaining({ product_id: shop.productId, variant_id: shop.variantA.id, quantity: 25, note: "Two shades if you can", options: [{ label: "Weave", value: "Twill" }] }),
        expect.objectContaining({ variant_id: shop.variantB.id, quantity: 4, options: [{ label: "Weave", value: "Diamond" }] }),
      ])

      const list = await api.get("/partners/enquiries?role=supplier", { headers: shop.headers })
      expect(list.data.enquiries).toEqual([])
      expect((await answer(api.get(`/partners/enquiries/${id}`, { headers: shop.headers }))).status).toBe(404)
      expect(await asha.notes((n) => n.resource_id === id)).toEqual([])
      // Staff do not see abandoned forms either, unless they ask for them.
      const adminList = async (q = "") => (await api.get(`/admin/quote-enquiries${q}`, { headers: admin })).data.enquiries.map((e: any) => e.id)
      expect(await adminList()).not.toContain(id)
      expect(await adminList("?status=awaiting_deposit")).toContain(id)

      // The token is stored only as a hash.
      const deposit = await asha.depositOf(id)
      expect(JSON.stringify(deposit)).not.toContain(sent.data.token)

      // Nobody can open it by hand before the money is there.
      for (const patch of [{ status: "open" }, { supplier_partner_ids: [other.partnerId] }]) {
        const r = await answer(api.post(`/admin/quote-enquiries/${id}`, patch, { headers: admin }))
        expect([r.status, /not paid the deposit/.test(r.data.message)]).toEqual([400, true])
      }
    })

    it("refuses another shop's piece, a tampered amount, junk and an empty list", async () => {
      const line = { variant_id: shop.variantA.id, quantity: 1 }
      const bad: Array<[string, Record<string, any>]> = [
        ["another shop's variant", { lines: [line, { variant_id: other.variantA.id, quantity: 1 }] }],
        ["an unknown variant", { lines: [{ variant_id: "variant_nope", quantity: 1 }] }],
        ["a price on a line", { lines: [{ ...line, unit_price: 1 }] }],
        ["a deposit amount", { amount: 1 }],
        ["a deposit object", { deposit: { amount: 1, currency_code: "inr" } }],
        ["a partner id", { partner_id: other.partnerId }],
        ["a status", { status: "open" }],
        ["zero pieces", { lines: [{ ...line, quantity: 0 }] }],
        ["a negative number of pieces", { lines: [{ ...line, quantity: -5 }] }],
        ["half a piece", { lines: [{ ...line, quantity: 1.5 }] }],
        ["31 lines", { lines: Array.from({ length: 31 }, () => line) }],
        ["no list and no words", { lines: [], message: "   " }],
        ["no name", { name: "\n\t " }],
        ["a bad email", { email: "asha" }],
        ["an extra the piece does not have", { lines: [{ ...line, choices: { embroidery: "Gold" } }] }],
        ["a colour the piece does not have", { lines: [{ ...line, color: "Neon" }] }],
        ["a very long message", { message: "x".repeat(5001) }],
        ["a country that is not one", { country_code: "india" }],
      ]
      for (const [what, over] of bad) {
        const r = await asha.send(over)
        expect([what, r.status]).toEqual([what, 400])
      }
      // The answer does not say that the piece exists in someone else's shop.
      const [mine, unknown] = [bad[0][1], bad[1][1]]
      expect((await asha.send(mine)).data.message).toBe((await asha.send(unknown)).data.message)
    })

    it("carries an extra only when the partner offers it on that piece", async () => {
      const spec = await answer(
        api.post(
          `/partners/products/${shop.productId}/spec`,
          {
            accepting_custom_orders: true,
            colors: [{ name: "Saffron" }],
            options: [
              { key: "embroidery", label: "Embroidery", values: [{ label: "Cuff only", price_per_piece: 1000, setup_fee: 500, price_currency_code: "inr" }, { label: "All over", available: false }] },
              { key: "fringe", label: "Fringe", variant_ids: [shop.variantB.id], values: [{ label: "Long" }] },
            ],
          },
          { headers: shop.headers }
        )
      )
      expect([200, 201]).toContain(spec.status)
      const one = (over: Record<string, any>) => asha.send({ lines: [{ variant_id: shop.variantA.id, quantity: 2, ...over }] })
      const ok = await one({ color: "saffron", choices: { embroidery: "cuff only" } })
      expect(ok.status).toBe(201)
      expect(ok.data.request.lines[0].options).toEqual([
        { label: "Weave", value: "Twill" },
        { label: "Colour", value: "Saffron" },
        { label: "Embroidery", value: "Cuff only" },
      ])
      // 2 × (35,000 + 1,000) + 500 = 72,500; 5% of it.
      expect(ok.data.request.deposit.amount).toBe(3625)
      expect((await one({ choices: { embroidery: "All over" } })).status).toBe(400)
      // Offered on the other variant only.
      expect((await one({ choices: { fringe: "Long" } })).status).toBe(400)
    })

    it("keeps script as plain text and line breaks out of one-line fields", async () => {
      const nasty = `<script>alert(1)</script>`
      const sent = await asha.send({ name: `${nasty}\r\nBcc: x@y.test`, company: nasty, message: `${nasty}\nsecond line` })
      expect(sent.status).toBe(201)
      const row = await asha.enquiryOf(sent.data.request.id)
      expect(row.for_customer_name).toBe(`${nasty} Bcc: x@y.test`)
      expect(row.details).toBe(`${nasty}\nsecond line`)
      const page = await answer(api.get(`/stripe/pay/collection/${asha.collectionIdOf(sent.data.request.pay_url)}`))
      expect(page.status).toBe(200)
      expect(String(page.data)).not.toContain(nasty)
      expect(String(page.data)).toContain("Refundable deposit")
    })

    // ───────────────────────────── photos ─────────────────────────────

    it("takes photos before the deposit, and refuses what is not one", async () => {
      const { token, request } = (await asha.send()).data
      const good = await upload(token, { name: "../../etc/my photo.png" })
      expect(good.status).toBe(201)
      expect(good.data.request.files).toEqual([{ url: expect.any(String), name: "my-photo.png", type: "image/png" }])

      const bad: Array<[string, Record<string, any>]> = [
        ["a web page called a photo", { content_base64: Buffer.from("<html><script>1</script>").toString("base64") }],
        ["svg", { type: "image/svg+xml", content_base64: Buffer.from("<svg onload='x()'/>").toString("base64") }],
        ["html", { type: "text/html" }],
        ["png bytes called jpeg", { type: "image/jpeg" }],
        // What Safari sends when the file was let go too early.
        ["nothing inside", { content_base64: "====" }],
        ["over 10 MB", { content_base64: Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]).toString("base64") }],
      ]
      for (const [what, file] of bad) {
        const r = await upload(token, file)
        expect([what, r.status]).toEqual([what, 400])
        expect(r.data.message).toBeTruthy()
      }
      // Two at once: neither is lost.
      await Promise.all([upload(token, { name: "a.png" }), upload(token, { name: "b.png" })])
      const files = (await asha.enquiryOf(request.id)).files
      expect(files.map((f: any) => f.name).sort()).toEqual(["a.png", "b.png", "my-photo.png"])
      for (let i = files.length; i < 10; i++) expect((await upload(token, {})).status).toBe(201)
      expect((await upload(token, {})).status).toBe(400)
      expect((await upload("not-a-token", {})).status).toBe(404)
    })

    it("another shop and a wrong token learn nothing", async () => {
      const { token } = (await asha.send()).data
      const theirs = { headers: { "x-publishable-api-key": other.publishableKey } }
      expect((await asha.status(token)).status).toBe(200)
      expect((await asha.status(token, theirs)).status).toBe(404)
      expect((await upload(token, {}, theirs)).status).toBe(404)
      expect((await asha.status(`${token}x`)).status).toBe(404)
    })

    it("the JYT key of a shop comes back with its address, so a moved shop can still reach JYT", async () => {
      await getContainer().resolve("partner").updatePartners({ id: shop.partnerId, storefront_domain: `shop-${shop.unique}.example.test` })
      const r = await api.get(`/web/storefront/resolve?host=shop-${shop.unique}.example.test`)
      expect(r.data.jyt_publishable_key).toBe(shop.publishableKey)
      expect(r.data.publishable_key).toBe(shop.publishableKey)
    })
  })
})
