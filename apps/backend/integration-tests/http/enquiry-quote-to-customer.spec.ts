import { Modules } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import {
  setupQuoteFixture,
  mintBody,
  TEST_PARTNER_PASSWORD,
  type QuoteFixture,
} from "../helpers/setup-quote-fixture"

jest.setTimeout(240 * 1000)

/**
 * A buying request FOR the producer's own customer (Richa's stoles).
 *
 * With `for_customer_email` on the request, the supplier's quote is addressed
 * to the customer: she gets the link, accepts it on the public quote page, and
 * the sale is the supplier's. The producer still sees the quote under their
 * request, but cannot accept it as their own purchase. Without the email
 * nothing changes: the quote goes to the producer (covered in
 * producer-enquiries.spec.ts, and re-checked here side by side).
 */

const loud = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn()
  } catch (e: any) {
    console.log(`[${label}] ${e.response?.status}`, JSON.stringify(e.response?.data))
    throw e
  }
}

const responseOf = async (p: Promise<any>): Promise<{ status: number; data: any }> => {
  try {
    const r = await p
    return { status: r.status, data: r.data }
  } catch (e: any) {
    return { status: e.response?.status ?? -1, data: e.response?.data }
  }
}

const createPartner = async (api: any, label: string) => {
  const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  const email = `enqc-${label}-${unique}@medusa-test.com`
  await api.post("/auth/partner/emailpass/register", { email, password: TEST_PARTNER_PASSWORD })
  const login1 = await api.post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
  const res = await api.post(
    "/partners",
    {
      name: `Producer ${label} ${unique}`,
      handle: `enqc-${label}-${unique}`,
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
  describe("buying request quote addressed to the producer's customer", () => {
    let adminHeaders: any
    let supplier: QuoteFixture
    let producer: Awaited<ReturnType<typeof createPartner>>
    let customerEnquiryId: string
    let producerEnquiryId: string
    let customerQuoteId: string
    let customerToken: string
    let producerQuoteId: string
    const customerEmail = `richa-${Date.now()}@jaalyantra.test`

    beforeAll(async () => {
      const { api, getContainer } = getSharedTestEnv()
      await createAdminUser(getContainer())
      adminHeaders = (await getAuthHeaders(api)).headers
      supplier = await setupQuoteFixture(api, getContainer)
      producer = await createPartner(api, "saransh")

      // Seeded in beforeAll: the runner restores the DB to this point before each test.
      const forCustomer = await loud("seed-enquiry-customer", () =>
        api.post(
          "/admin/quote-enquiries",
          {
            buyer_partner_id: producer.id,
            title: "5 stoles for Richa",
            quantity: 5,
            destination_country_code: "IN",
            for_customer_name: "Richa",
            // Mixed case on purpose: stored and addressed lower-case.
            for_customer_email: customerEmail.toUpperCase(),
            for_customer_phone: "98450 00000",
            ship_to_address_1: "12 MG Road",
            ship_to_city: "Bengaluru",
            ship_to_postal_code: "560001",
            supplier_partner_ids: [supplier.partnerId],
          },
          { headers: adminHeaders }
        )
      )
      customerEnquiryId = forCustomer.data.enquiry.id

      const forProducer = await loud("seed-enquiry-producer", () =>
        api.post(
          "/admin/quote-enquiries",
          {
            buyer_partner_id: producer.id,
            title: "5 stoles for stock",
            quantity: 5,
            for_customer_name: "Richa",
            supplier_partner_ids: [supplier.partnerId],
          },
          { headers: adminHeaders }
        )
      )
      producerEnquiryId = forProducer.data.enquiry.id

      // The supplier's form sends the producer's email and company, and the
      // fixture's Mumbai destination is stripped so the request's ship-to fills it.
      const { destination_city, destination_postal_code, ...body } = mintBody(supplier, {
        buyer_email: producer.email,
        recipient_company: null,
      })
      void destination_city
      void destination_postal_code
      const minted = await loud("seed-mint-customer", () =>
        api.post("/partners/quotes", { ...body, enquiry_id: customerEnquiryId }, { headers: supplier.headers })
      )
      customerQuoteId = minted.data.quote.id
      customerToken = minted.data.token

      const { buyer_email, ...producerBody } = mintBody(supplier)
      void buyer_email
      const mintedP = await loud("seed-mint-producer", () =>
        api.post("/partners/quotes", { ...producerBody, enquiry_id: producerEnquiryId }, { headers: supplier.headers })
      )
      producerQuoteId = mintedP.data.quote.id
    })

    it("stores the customer's contact on the request", async () => {
      const { api } = getSharedTestEnv()
      const res = await api.get(`/admin/quote-enquiries/${customerEnquiryId}`, { headers: adminHeaders })
      const e = res.data.enquiry
      expect(e.for_customer_email).toBe(customerEmail.toLowerCase())
      expect(e.for_customer_phone).toBe("98450 00000")
      expect(e.ship_to_address_1).toBe("12 MG Road")
      expect(e.quotes_go_to).toBe("customer")

      // Clearing the email sends later quotes back to the producer.
      const cleared = await loud("clear-email", () =>
        api.post(`/admin/quote-enquiries/${customerEnquiryId}`, { for_customer_email: "" }, { headers: adminHeaders })
      )
      expect(cleared.data.enquiry.for_customer_email).toBeNull()
      expect(cleared.data.enquiry.quotes_go_to).toBe("producer")
    })

    it("the supplier's quote is addressed to the customer, not the producer", async () => {
      const { getContainer } = getSharedTestEnv()
      const service: any = getContainer().resolve(PARTNER_QUOTE_MODULE)
      const row = await service.retrievePartnerQuote(customerQuoteId)
      expect(row.email_sent_to).toBe(customerEmail.toLowerCase())
      expect(row.recipient_name).toBe("Richa")
      expect(row.recipient_company).toBeNull()
      expect(row.destination_city).toBe("Bengaluru")
      expect(row.destination_postal_code).toBe("560001")
      // Still under the producer's request, but NOT the producer's purchase.
      expect(row.enquiry_id).toBe(customerEnquiryId)
      expect(row.buyer_partner_id).toBeNull()

      // The quote's customer is the end customer.
      const customers: any = getContainer().resolve(Modules.CUSTOMER)
      const [customer] = await customers.listCustomers({ id: row.customer_id })
      expect(customer.email).toBe(customerEmail.toLowerCase())
    })

    it("the producer sees it under the request as sent to the customer, and is told", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const one = await api.get(`/partners/enquiries/${customerEnquiryId}`, { headers: producer.headers })
      const q = one.data.enquiry.quotes.find((x: any) => x.id === customerQuoteId)
      expect(q).toBeTruthy()
      expect(q.addressed_to).toBe("customer")
      expect(q.sent_to_name).toBe("Richa")
      expect(q.sent_to_email).toBe(customerEmail.toLowerCase())
      expect(q.viewed_at).toBeNull()

      const notifications: any = getContainer().resolve(Modules.NOTIFICATION)
      const rows = await notifications.listNotifications({ receiver_id: producer.id, channel: "feed" })
      expect(rows.some((n: any) => n.resource_id === customerEnquiryId && /Richa/.test(n.data?.title ?? ""))).toBe(true)
    })

    it("the producer cannot accept the customer's quote through the request", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const res = await responseOf(
        api.post(`/partners/enquiries/${customerEnquiryId}/quotes/${customerQuoteId}/accept`, {}, { headers: producer.headers })
      )
      expect(res.status).toBe(400)
      expect(JSON.stringify(res.data)).toMatch(/customer/i)

      const service: any = getContainer().resolve(PARTNER_QUOTE_MODULE)
      const row = await service.retrievePartnerQuote(customerQuoteId)
      expect(row.accepted_cart_id).toBeNull()
    })

    it("the customer accepts it from her link", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const res = await loud("customer-accept", () =>
        api.post(
          `/store/b2b/quotes/${customerToken}/accept`,
          {},
          { headers: { "x-publishable-api-key": supplier.publishableKey } }
        )
      )
      expect(res.status).toBe(201)
      const cartId = res.data.acceptance.cart_id
      expect(cartId).toBeTruthy()

      const service: any = getContainer().resolve(PARTNER_QUOTE_MODULE)
      const row = await service.retrievePartnerQuote(customerQuoteId)
      expect(row.accepted_cart_id).toBe(cartId)

      const carts: any = getContainer().resolve(Modules.CART)
      const cart = await carts.retrieveCart(cartId)
      expect(cart.email).toBe(customerEmail.toLowerCase())

      // The producer's view shows it accepted, still with no Accept for them.
      const one = await api.get(`/partners/enquiries/${customerEnquiryId}`, { headers: producer.headers })
      const q = one.data.enquiry.quotes.find((x: any) => x.id === customerQuoteId)
      expect(q.accepted_cart_id).toBe(cartId)
      expect(q.addressed_to).toBe("customer")
    })

    it("without a customer email the quote still goes to the producer, who can accept it", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const service: any = getContainer().resolve(PARTNER_QUOTE_MODULE)
      const row = await service.retrievePartnerQuote(producerQuoteId)
      expect(row.buyer_partner_id).toBe(producer.id)
      expect(row.email_sent_to).toBe(producer.email.toLowerCase())

      const one = await api.get(`/partners/enquiries/${producerEnquiryId}`, { headers: producer.headers })
      expect(one.data.enquiry.quotes_go_to).toBe("producer")
      expect(one.data.enquiry.quotes[0].addressed_to).toBe("producer")

      const res = await loud("producer-accept", () =>
        api.post(`/partners/enquiries/${producerEnquiryId}/quotes/${producerQuoteId}/accept`, {}, { headers: producer.headers })
      )
      expect(res.status).toBe(201)
      expect(res.data.acceptance?.cart_id).toBeTruthy()
    })
  })
})
