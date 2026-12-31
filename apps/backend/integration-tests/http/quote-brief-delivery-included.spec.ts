import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

/**
 * "Delivery is included in the price" on a brief: off until staff say so, and
 * the buyer's page is told, so it stops printing "Freight and taxes not included".
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("brief: delivery included", () => {
    let seed: QuoteFixture
    let admin: { headers: any }
    let store: { headers: any }

    beforeAll(async () => {
      await createAdminUser(getContainer())
      admin = { headers: (await getAuthHeaders(api)).headers }
      seed = await setupQuoteFixture(api, getContainer)
      store = { headers: { "x-publishable-api-key": seed.publishableKey } }
      await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id: seed.partnerId, storefront_domain: `brief-${seed.unique}.example.com` })
    })

    const newBrief = async () => {
      const { data } = await api.post(
        "/admin/quote-briefs",
        {
          partner_id: seed.partnerId,
          title: "Stoles",
          destination_country_code: "in",
          options: [{ title: "Plain", steps: [{ label: "Weaving", choices: [] }] }],
        },
        admin
      )
      return data.brief
    }
    const stored = async (id: string) =>
      (await (getContainer().resolve(PARTNER_QUOTE_MODULE) as any).retrievePartnerQuoteBrief(id)).delivery_included

    it("is off by default, staff turn it on and off, and the buyer's page is told", async () => {
      const brief = await newBrief()
      const id = brief.id
      expect(brief.delivery_included).toBe(false)
      const opened = await api.post(`/admin/quote-briefs/${id}/open`, {}, admin)
      const token = String(opened.data.url).split("/briefs/")[1].split("?")[0]
      const buyerSees = async () => (await api.get(`/store/b2b/briefs/${token}`, store)).data.brief.delivery_included
      expect(await buyerSees()).toBe(false)

      const on = await api.post(`/admin/quote-briefs/${id}`, { delivery_included: true }, admin)
      expect(on.data.brief.delivery_included).toBe(true)
      expect([await stored(id), await buyerSees()]).toEqual([true, true])

      // Another edit leaves it alone, and the buyer cannot change it.
      await api.post(`/admin/quote-briefs/${id}`, { title: "Stoles, plain" }, admin)
      await api.post(`/store/b2b/briefs/${token}`, { delivery_included: false }, store).catch(() => null)
      expect(await stored(id)).toBe(true)

      const bad = await api
        .post(`/admin/quote-briefs/${id}`, { delivery_included: null }, admin)
        .catch((e: any) => e.response)
      expect(bad.status).toBe(400)

      await api.post(`/admin/quote-briefs/${id}`, { delivery_included: false }, admin)
      expect(await buyerSees()).toBe(false)
    })
  })
})
