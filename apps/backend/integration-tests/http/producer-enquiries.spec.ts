import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import {
  setupQuoteFixture,
  mintBody,
  TEST_PARTNER_PASSWORD,
  type QuoteFixture,
} from "../helpers/setup-quote-fixture"

jest.setTimeout(240 * 1000)

/**
 * Producer enquiries, end to end (#2856).
 *
 * The producer asks; suppliers A and B are invited; A quotes from the enquiry
 * (with its own store and prices — the quote fixture), B declines. The thing
 * under test is mostly OWNERSHIP: who can see which rows, and that a stranger
 * gets 404 rather than 403.
 */

/** Surfaces the response body on failure — 4xx bodies are otherwise swallowed. */
const loud = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn()
  } catch (e: any) {
    console.log(`[${label}] ${e.response?.status}`, JSON.stringify(e.response?.data))
    throw e
  }
}

/** The HTTP status of a call that is expected to fail. */
const statusOf = async (p: Promise<any>): Promise<number> => {
  try {
    const r = await p
    return r.status
  } catch (e: any) {
    return e.response?.status ?? -1
  }
}

/** A bare partner (no store): register, create, re-login for an actor-bearing token. */
const createPartner = async (api: any, label: string) => {
  const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  const email = `enq-${label}-${unique}@medusa-test.com`
  await api.post("/auth/partner/emailpass/register", { email, password: TEST_PARTNER_PASSWORD })
  const login1 = await api.post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
  const res = await api.post(
    "/partners",
    {
      name: `Enquiry ${label} ${unique}`,
      handle: `enq-${label}-${unique}`,
      admin: { email, first_name: "Owner", last_name: label },
    },
    { headers: { Authorization: `Bearer ${login1.data.token}` } }
  )
  const login2 = await api.post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
  return {
    id: res.data.partner.id as string,
    email,
    headers: { Authorization: `Bearer ${login2.data.token}` },
  }
}

setupSharedTestSuite(() => {
  describe("producer enquiries (#2856)", () => {
    let adminHeaders: any
    let supplierA: QuoteFixture
    let producer: Awaited<ReturnType<typeof createPartner>>
    let supplierB: Awaited<ReturnType<typeof createPartner>>
    let stranger: Awaited<ReturnType<typeof createPartner>>
    let enquiryId: string
    let quoteId: string

    beforeAll(async () => {
      const { api, getContainer } = getSharedTestEnv()
      await createAdminUser(getContainer())
      adminHeaders = (await getAuthHeaders(api)).headers
      supplierA = await setupQuoteFixture(api, getContainer)
      producer = await createPartner(api, "producer")
      supplierB = await createPartner(api, "supplierb")
      stranger = await createPartner(api, "stranger")

      // 🔑 Seeded HERE, not in a test: the runner restores the database to its
      // post-beforeAll template before EVERY test, so state made inside one
      // `it` is gone by the next.
      const created = await loud("seed-enquiry", () =>
        api.post(
          "/admin/quote-enquiries",
          {
            buyer_partner_id: producer.id,
            title: "5 Pashminas",
            quantity: 5,
            supplier_partner_ids: [supplierA.partnerId, supplierB.id],
          },
          { headers: adminHeaders }
        )
      )
      enquiryId = created.data.enquiry.id

      const { buyer_email, ...body } = mintBody(supplierA)
      void buyer_email
      const minted = await loud("seed-mint", () =>
        api.post("/partners/quotes", { ...body, enquiry_id: enquiryId }, { headers: supplierA.headers })
      )
      quoteId = minted.data.quote.id
    })

    it("admin creates an enquiry for the producer with two suppliers", async () => {
      const { api } = getSharedTestEnv()
      const res = await loud("create", () =>
        api.post(
          "/admin/quote-enquiries",
          {
            buyer_partner_id: producer.id,
            title: "5 Pashminas",
            details: "Natural, undyed",
            quantity: 5,
            destination_country_code: "IN",
            supplier_partner_ids: [supplierA.partnerId, supplierB.id],
          },
          { headers: adminHeaders }
        )
      )
      expect(res.status).toBe(201)
      const e = res.data.enquiry
      expect(e.id).toMatch(/^qenq_/)
      expect(e.status).toBe("open")
      expect(e.destination_country_code).toBe("in")
      expect(e.created_by_type).toBe("admin")
      expect(e.buyer_partner?.id).toBe(producer.id)
      expect(e.suppliers.map((s: any) => s.supplier_partner_id).sort()).toEqual(
        [supplierA.partnerId, supplierB.id].sort()
      )
      expect(e.suppliers.every((s: any) => s.status === "invited")).toBe(true)
      expect(e.quotes).toEqual([])

      const list = await api.get(`/admin/quote-enquiries?buyer_partner_id=${producer.id}`, {
        headers: adminHeaders,
      })
      // The seeded one plus this one.
      expect(list.data.count).toBe(2)
      expect(list.data.enquiries.map((x: any) => x.id)).toEqual(expect.arrayContaining([e.id, enquiryId]))
    })

    it("refuses the producer as its own supplier (400)", async () => {
      const { api } = getSharedTestEnv()
      expect(
        await statusOf(
          api.post(
            "/admin/quote-enquiries",
            { buyer_partner_id: producer.id, title: "x", supplier_partner_ids: [producer.id] },
            { headers: adminHeaders }
          )
        )
      ).toBe(400)
    })

    it("the producer lists and edits it", async () => {
      const { api } = getSharedTestEnv()
      const list = await api.get("/partners/enquiries", { headers: producer.headers })
      expect(list.data.enquiries.map((e: any) => e.id)).toContain(enquiryId)

      const one = await api.get(`/partners/enquiries/${enquiryId}`, { headers: producer.headers })
      expect(one.data.role).toBe("buyer")
      expect(one.data.enquiry.suppliers).toHaveLength(2)

      const edited = await loud("edit", () =>
        api.post(
          `/partners/enquiries/${enquiryId}`,
          { title: "6 Pashminas", quantity: 6 },
          { headers: producer.headers }
        )
      )
      expect(edited.data.enquiry.title).toBe("6 Pashminas")
      expect(edited.data.enquiry.quantity).toBe(6)

      // The wording only — a status change from the partner surface is refused.
      expect(
        await statusOf(
          api.post(`/partners/enquiries/${enquiryId}`, { status: "closed" }, { headers: producer.headers })
        )
      ).toBe(400)
    })

    it("supplier A sees it — but never supplier B's row", async () => {
      const { api } = getSharedTestEnv()
      const list = await api.get("/partners/enquiries?role=supplier", { headers: supplierA.headers })
      const mine = list.data.enquiries.find((e: any) => e.id === enquiryId)
      expect(mine).toBeTruthy()
      expect(mine.suppliers.map((s: any) => s.supplier_partner_id)).toEqual([supplierA.partnerId])

      const one = await api.get(`/partners/enquiries/${enquiryId}`, { headers: supplierA.headers })
      expect(one.data.role).toBe("supplier")
      expect(one.data.enquiry.suppliers).toHaveLength(1)
      expect(JSON.stringify(one.data)).not.toContain(supplierB.id)

      // As a buyer, supplier A has no enquiries.
      const asBuyer = await api.get("/partners/enquiries", { headers: supplierA.headers })
      expect(asBuyer.data.enquiries.map((e: any) => e.id)).not.toContain(enquiryId)

      // And a supplier cannot edit.
      expect(
        await statusOf(
          api.post(`/partners/enquiries/${enquiryId}`, { title: "mine now" }, { headers: supplierA.headers })
        )
      ).toBe(400)
    })

    it("a third partner gets 404 on every route", async () => {
      const { api } = getSharedTestEnv()
      const h = { headers: stranger.headers }
      expect(await statusOf(api.get(`/partners/enquiries/${enquiryId}`, h))).toBe(404)
      expect(await statusOf(api.post(`/partners/enquiries/${enquiryId}`, { title: "x" }, h))).toBe(404)
      expect(await statusOf(api.post(`/partners/enquiries/${enquiryId}/decline`, {}, h))).toBe(404)
      expect(
        await statusOf(api.post(`/partners/enquiries/${enquiryId}/quotes/qt_nope/accept`, {}, h))
      ).toBe(404)
      const list = await api.get("/partners/enquiries?role=supplier", h)
      expect(list.data.enquiries).toEqual([])
      // Nor may a stranger quote FROM it.
      expect(
        await statusOf(api.post("/partners/quotes", { ...mintBody(supplierA), enquiry_id: enquiryId }, h))
      ).not.toBe(201)
    })

    it("supplier A's quote from the enquiry carries the link and defaults the buyer email from the producer", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const service: any = getContainer().resolve(PARTNER_QUOTE_MODULE)
      const row = await service.retrievePartnerQuote(quoteId)
      expect(row.enquiry_id).toBe(enquiryId)
      expect(row.buyer_partner_id).toBe(producer.id)
      expect(row.email_sent_to).toBe(producer.email.toLowerCase())

      const one = await api.get(`/partners/enquiries/${enquiryId}`, { headers: supplierA.headers })
      expect(one.data.enquiry.suppliers[0]).toMatchObject({ status: "quoted", quote_id: quoteId })
      expect(one.data.enquiry.quotes.map((q: any) => q.id)).toEqual([quoteId])

      // An ordinary quote (no enquiry_id) still needs buyer_email.
      const { buyer_email, ...noEmail } = mintBody(supplierA)
      void buyer_email
      expect(await statusOf(api.post("/partners/quotes", noEmail, { headers: supplierA.headers }))).toBe(400)
    })

    it("supplier B never sees supplier A's quote", async () => {
      const { api } = getSharedTestEnv()
      const one = await api.get(`/partners/enquiries/${enquiryId}`, { headers: supplierB.headers })
      expect(one.data.role).toBe("supplier")
      expect(one.data.enquiry.quotes).toEqual([])
      expect(JSON.stringify(one.data)).not.toContain(quoteId)
      expect(JSON.stringify(one.data)).not.toContain(supplierA.partnerId)
    })

    it("the producer sees the quote, with lines", async () => {
      const { api } = getSharedTestEnv()
      const one = await api.get(`/partners/enquiries/${enquiryId}`, { headers: producer.headers })
      const q = one.data.enquiry.quotes.find((x: any) => x.id === quoteId)
      expect(q).toBeTruthy()
      expect(q.partner_id).toBe(supplierA.partnerId)
      expect(q.supplier_name).toBeTruthy()
      expect(q.status).toBe("active")
      expect(q.lines.length).toBe(2)
      expect(q.lines[0].title).toBeTruthy()
      expect(Number(q.quoted_subtotal)).toBeGreaterThan(0)
      const a = one.data.enquiry.suppliers.find((s: any) => s.supplier_partner_id === supplierA.partnerId)
      expect(a.status).toBe("quoted")
    })

    it("supplier B declines, and cannot decline twice", async () => {
      const { api } = getSharedTestEnv()
      const res = await loud("decline", () =>
        api.post(`/partners/enquiries/${enquiryId}/decline`, {}, { headers: supplierB.headers })
      )
      expect(res.data.enquiry.suppliers).toEqual([
        expect.objectContaining({ supplier_partner_id: supplierB.id, status: "declined" }),
      ])
      expect(
        await statusOf(api.post(`/partners/enquiries/${enquiryId}/decline`, {}, { headers: supplierB.headers }))
      ).toBe(400)
      // The producer is not a supplier and cannot decline.
      expect(
        await statusOf(api.post(`/partners/enquiries/${enquiryId}/decline`, {}, { headers: producer.headers }))
      ).toBe(400)
    })

    it("replacing suppliers keeps quoted/declined rows", async () => {
      const { api } = getSharedTestEnv()
      // B declines first, so the set holds one quoted (A) and one declined (B).
      await loud("decline-b", () =>
        api.post(`/partners/enquiries/${enquiryId}/decline`, {}, { headers: supplierB.headers })
      )
      const res = await loud("replace", () =>
        api.post(
          `/admin/quote-enquiries/${enquiryId}`,
          { supplier_partner_ids: [stranger.id] },
          { headers: adminHeaders }
        )
      )
      const ids = res.data.enquiry.suppliers.map((s: any) => s.supplier_partner_id).sort()
      expect(ids).toEqual([supplierA.partnerId, supplierB.id, stranger.id].sort())
      // Drop the newcomer again — still invited, so it goes.
      const back = await api.post(
        `/admin/quote-enquiries/${enquiryId}`,
        { supplier_partner_ids: [supplierA.partnerId] },
        { headers: adminHeaders }
      )
      expect(back.data.enquiry.suppliers.map((s: any) => s.supplier_partner_id).sort()).toEqual(
        [supplierA.partnerId, supplierB.id].sort()
      )
    })

    it("accept: wrong buyer gets 404; a supplier with no shop sends the producer to a JYT payment link", async () => {
      const { api, getContainer } = getSharedTestEnv()
      expect(
        await statusOf(
          api.post(`/partners/enquiries/${enquiryId}/quotes/${quoteId}/accept`, {}, { headers: supplierA.headers })
        )
      ).toBe(404)

      // The fixture supplier has a Medusa store but no storefront_domain: no shop
      // the producer could check out on, so no checkout link (#2857).
      const res = await loud("accept", () =>
        api.post(`/partners/enquiries/${enquiryId}/quotes/${quoteId}/accept`, {}, { headers: producer.headers })
      )
      expect(res.status).toBe(201)
      expect(res.data.acceptance?.cart_id).toBeTruthy()
      expect(res.data.acceptance?.already_accepted).toBe(false)
      expect(res.data.checkout_url).toBeNull()
      expect(res.data.payment_via).toBe("jyt_link")

      const service: any = getContainer().resolve(PARTNER_QUOTE_MODULE)
      const row = await service.retrievePartnerQuote(quoteId)
      expect(row.accepted_cart_id).toBe(res.data.acceptance.cart_id)
    })

    it("accept: a supplier with its own shop gives the producer a cart and a checkout URL on that shop", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const domain = `quote-supplier-${Date.now()}.example.com`
      await getContainer()
        .resolve(PARTNER_MODULE)
        .updatePartners({ id: supplierA.partnerId, storefront_domain: domain })

      const res = await loud("accept-shop", () =>
        api.post(`/partners/enquiries/${enquiryId}/quotes/${quoteId}/accept`, {}, { headers: producer.headers })
      )
      expect(res.status).toBe(201)
      expect(res.data.acceptance?.cart_id).toBeTruthy()
      expect(res.data.acceptance?.already_accepted).toBe(false)
      expect(res.data.payment_via).toBe("storefront")
      expect(res.data.checkout_url).toBe(`https://${domain}/in/checkout/cart/${res.data.acceptance.cart_id}`)

      const service: any = getContainer().resolve(PARTNER_QUOTE_MODULE)
      const row = await service.retrievePartnerQuote(quoteId)
      expect(row.accepted_cart_id).toBe(res.data.acceptance.cart_id)
    })
  })
})
