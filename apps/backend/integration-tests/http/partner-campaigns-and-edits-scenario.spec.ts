import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { makeSeller, Seller, settle } from "./partner-api-parity/_seller"

jest.setTimeout(180 * 1000)

/** What a partner does in a day, start to finish, each step read back. */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("a partner runs a campaign, and changes orders", () => {
    let admin: Record<string, any>
    let seller: Seller

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      seller = await makeSeller(api, admin, "day")
    })

    it("makes a campaign, puts a coupon in at creation, and moves another in from the coupon", async () => {
      const campaign = await seller.makeCampaign({ budget: { type: "usage", limit: 10 } })
      const first = await seller.makeCoupon({ campaign_id: campaign.id })
      expect(first.campaign?.id ?? first.campaign_id).toBe(campaign.id)

      const second = await seller.makeCoupon()
      await api.post(`/partners/promotions/${second.id}`, { campaign_id: campaign.id }, seller.auth)
      const read = (await api.get(`/partners/campaigns/${campaign.id}?fields=%2Bpromotions.id`, seller.auth)).data.campaign
      expect(read.promotions.map((p: any) => p.id).sort()).toEqual([first.id, second.id].sort())

      await api.post(`/partners/promotions/${second.id}`, { campaign_id: null }, seller.auth)
      const after = (await api.get(`/partners/campaigns/${campaign.id}?fields=%2Bpromotions.id`, seller.auth)).data.campaign
      expect(after.promotions.map((p: any) => p.id)).toEqual([first.id])
    })

    it("a campaign made together with a coupon belongs to the partner", async () => {
      const coupon = await seller.makeCoupon({ campaign: { name: "Inline", campaign_identifier: `inline-${Date.now()}` } })
      const list = (await api.get("/partners/campaigns", seller.auth)).data.campaigns
      expect(list.map((c: any) => c.name)).toEqual(["Inline"])
      expect(coupon.campaign?.id ?? coupon.campaign_id).toBe(list[0].id)
    })

    it("searches campaigns by name", async () => {
      await seller.makeCampaign({ name: "Monsoon sale" })
      await seller.makeCampaign({ name: "Winter sale" })
      const hit = (await api.get("/partners/campaigns?q=Monsoon", seller.auth)).data
      expect(hit.campaigns.map((c: any) => c.name)).toEqual(["Monsoon sale"])
      expect(hit.count).toBe(1)
    })

    it("adds shipping and a coupon to a draft, changes the shipping price, then places it", async () => {
      const draft = await seller.makeDraft()
      const coupon = await seller.makeCoupon()
      const E = `/partners/draft-orders/${draft.id}/edit`
      const totalOf = async () => Number((await api.get(`/partners/draft-orders/${draft.id}`, seller.auth)).data.draft_order.total)
      const before = await totalOf()

      await api.post(E, {}, seller.auth)
      await api.post(`${E}/shipping-methods`, { shipping_option_id: seller.optionId }, seller.auth)
      expect(await totalOf()).toBeCloseTo(before, 2) // staged, not applied
      await api.post(`${E}/confirm`, {}, seller.auth)
      expect(await totalOf()).toBeGreaterThanOrEqual(before + 120)

      const method = (await api.get(`/admin/orders/${draft.id}?fields=*shipping_methods`, admin)).data.order.shipping_methods[0]
      await api.post(E, {}, seller.auth)
      await api.post(`${E}/shipping-methods/method/${method.id}`, { shipping_option_id: seller.optionId, custom_amount: 80 }, seller.auth)
      await api.post(`${E}/promotions`, { promo_codes: [coupon.code] }, seller.auth)
      await api.post(`${E}/confirm`, {}, seller.auth)

      const placed = (await api.post(`/partners/draft-orders/${draft.id}/convert-to-order`, {}, seller.auth)).data.order
      expect(placed.id).toBe(draft.id)
      const order = (await api.get(`/admin/orders/${draft.id}?fields=*shipping_methods,discount_total`, admin)).data.order
      expect(order.shipping_methods.map((m: any) => Number(m.amount))).toEqual([80])
      expect(Number(order.discount_total)).toBeGreaterThan(0)
    })

    it("adds shipping to a placed order: the total moves only on confirm, and the buyer then owes the difference", async () => {
      const orderId = await seller.makeOrder()
      const read = async () => (await api.get(`/partners/orders/${orderId}`, seller.auth)).data.order
      const before = Number((await read()).total)

      await api.post("/partners/order-edits", { order_id: orderId }, seller.auth)
      await api.post(`/partners/order-edits/${orderId}/shipping-method`, { shipping_option_id: seller.optionId, custom_amount: 60 }, seller.auth)
      expect(Number((await read()).total)).toBeCloseTo(before, 2)

      await api.post(`/partners/order-edits/${orderId}/request`, {}, seller.auth)
      await api.post(`/partners/order-edits/${orderId}/confirm`, {}, seller.auth)
      const after = await read()
      expect(Number(after.total)).toBeGreaterThanOrEqual(before + 60)
      expect(Number(after.summary.pending_difference)).toBeCloseTo(Number(after.total), 2)

      // What the buyer is asked for follows the new total.
      const link = await api.post(`/partners/orders/${orderId}/payment-link`, { confirm: true, send_email: false }, seller.auth)
      const collection = (await api.get(`/admin/orders/${orderId}?fields=*payment_collections`, admin)).data.order.payment_collections
        .find((c: any) => c.id === link.data.payment_collection_id)
      expect(Number(collection.amount)).toBeCloseTo(Number(after.total), 2)
    })

    it("the phone apps' draft routes still work beside the new ones", async () => {
      const draft = await seller.makeDraft()
      // An edit left open by the portal does not block the app's one-step edit.
      await api.post(`/partners/draft-orders/${draft.id}/edit`, {}, seller.auth)
      const edited = await api.post(`/partners/draft-orders/${draft.id}/items`, { update: [{ id: draft.items[0].id, quantity: 4 }] }, seller.auth)
      expect(edited.data.draft_order.items[0].quantity).toBe(4)
      const converted = await settle(api.post(`/partners/draft-orders/${draft.id}/convert`, {}, seller.auth))
      expect(converted.status).toBe(200)
    })
  })
})
