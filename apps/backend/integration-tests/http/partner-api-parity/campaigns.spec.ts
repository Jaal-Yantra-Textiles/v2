import { getSharedTestEnv, setupSharedTestSuite } from "../shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../../helpers/create-admin-user"
import { assertEnvelopeShape, assertResourceShape } from "./_helpers"
import { makeSeller, Seller, settle } from "./_seller"

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner ↔ Admin parity: campaigns", () => {
    let admin: Record<string, any>
    let seller: Seller

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      seller = await makeSeller(api, admin, "camp")
    })

    const body = (id: string) => ({
      name: "Festive",
      campaign_identifier: id,
      budget: { type: "spend", currency_code: "inr", limit: 5000 },
      starts_at: "2030-01-01T00:00:00.000Z",
    })

    it("create, list and read answer in admin's shape", async () => {
      const a = await api.post("/admin/campaigns", body(`a-${Date.now()}`), admin)
      const p = await api.post("/partners/campaigns", body(`p-${Date.now()}`), seller.auth)
      expect(p.status).toBe(a.status)
      assertEnvelopeShape(a.data, p.data)
      assertResourceShape(a.data.campaign, p.data.campaign)
      expect(p.data.campaign.budget).toMatchObject({ type: "spend", currency_code: "inr", limit: 5000 })

      const al = await api.get("/admin/campaigns?limit=5&offset=0", admin)
      const pl = await api.get("/partners/campaigns?limit=5&offset=0", seller.auth)
      assertEnvelopeShape(al.data, pl.data)
      assertResourceShape(al.data.campaigns[0], pl.data.campaigns[0])
      expect(pl.data).toMatchObject({ count: 1, limit: 5, offset: 0 })

      const ag = await api.get(`/admin/campaigns/${a.data.campaign.id}?fields=%2Bpromotions.id`, admin)
      const pg = await api.get(`/partners/campaigns/${p.data.campaign.id}?fields=%2Bpromotions.id`, seller.auth)
      assertEnvelopeShape(ag.data, pg.data)
      assertResourceShape(ag.data.campaign, pg.data.campaign)
      expect(pg.data.campaign.promotions).toEqual([])
    })

    it("update, add/remove coupons and delete answer in admin's shape", async () => {
      const a = (await api.post("/admin/campaigns", body(`a-${Date.now()}`), admin)).data.campaign
      const p = (await api.post("/partners/campaigns", body(`p-${Date.now()}`), seller.auth)).data.campaign
      const coupon = await seller.makeCoupon({ application_method: { type: "fixed", target_type: "order", value: 50, currency_code: "inr" } })

      const patch = { name: "Renamed", budget: { limit: 9000 } }
      const au = await api.post(`/admin/campaigns/${a.id}`, patch, admin)
      const pu = await api.post(`/partners/campaigns/${p.id}`, patch, seller.auth)
      assertEnvelopeShape(au.data, pu.data)
      assertResourceShape(au.data.campaign, pu.data.campaign)
      expect(pu.data.campaign).toMatchObject({ name: "Renamed", budget: { limit: 9000 } })

      const pa = await api.post(`/partners/campaigns/${p.id}/promotions`, { add: [coupon.id] }, seller.auth)
      expect(pa.status).toBe(200)
      expect(Object.keys(pa.data)).toEqual(["campaign"])
      const inIt = async () =>
        (await api.get(`/partners/campaigns/${p.id}?fields=%2Bpromotions.id`, seller.auth)).data.campaign.promotions.map((x: any) => x.id)
      expect(await inIt()).toEqual([coupon.id])
      await api.post(`/partners/campaigns/${p.id}/promotions`, { remove: [coupon.id] }, seller.auth)
      expect(await inIt()).toEqual([])

      const ad = await api.delete(`/admin/campaigns/${a.id}`, admin)
      const pd = await api.delete(`/partners/campaigns/${p.id}`, seller.auth)
      expect(ad.data).toEqual({ id: a.id, object: "campaign", deleted: true })
      expect(pd.data).toEqual({ id: p.id, object: "campaign", deleted: true })
    })

    it("refuses what admin refuses, the same way", async () => {
      const cases: Array<[string, any]> = [
        ["no name", { campaign_identifier: "x" }],
        ["spend without currency", { name: "x", campaign_identifier: "x", budget: { type: "spend", limit: 1 } }],
        ["unknown key", { name: "x", campaign_identifier: "x", colour: "red" }],
      ]
      for (const [label, bad] of cases) {
        const a = await settle(api.post("/admin/campaigns", bad, admin))
        const p = await settle(api.post("/partners/campaigns", bad, seller.auth))
        expect([label, p.status, p.data]).toEqual([label, a.status, a.data])
      }
      const a = await settle(api.get("/admin/campaigns/procamp_none", admin))
      const p = await settle(api.get("/partners/campaigns/procamp_none", seller.auth))
      expect([p.status, p.data]).toEqual([a.status, a.data])
    })
  })
})
