/**
 * Settings > Providers over the real routes and a real database: several
 * accounts, one in use, scoping, and a partner's own Delhivery account booking,
 * tracking and cancelling their own shop's parcels while everybody else's stay
 * on JYT's. Delhivery is the in-process stub; no request leaves the machine.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { delhiveryStubState, resetDelhiveryStub } from "../../src/modules/shipping-providers/delhivery/stub-fetch"
import { PARTNER_BILLING_MODULE } from "../../src/modules/partner_billing"
import { SOCIALS_MODULE } from "../../src/modules/socials"

jest.setTimeout(180_000)

const JYT = "jyt-env-token-0000"
const OWN = "own-invented-token-1111"
const NEXT = "own-invented-token-2222"
const ENV = { DELHIVERY_STUB: "1", DELHIVERY_API_TOKEN: JYT, PARTNER_EMAIL_VERIFICATION: "false" } as Record<string, string>

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const saved: Record<string, string | undefined> = {}
  let admin: any

  beforeAll(() => {
    for (const k of Object.keys(ENV)) {
      saved[k] = process.env[k]
      process.env[k] = ENV[k]
    }
  })
  afterAll(() => {
    for (const k of Object.keys(ENV)) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })

  const status = (e: any) => {
    if (!e?.response) throw e
    return e.response
  }

  async function createPartner(tag: string) {
    const unique = `${tag}-${Date.now()}${Math.random().toString(36).slice(2, 6)}`
    const login = { email: `${unique}@medusa-test.com`, password: "supersecret" }
    await api.post("/auth/partner/emailpass/register", login)
    const first = await api.post("/auth/partner/emailpass", login)
    const created = await api.post(
      "/partners",
      { name: `Looms ${unique}`, handle: unique, admin: { email: login.email, first_name: "A", last_name: "B" } },
      { headers: { Authorization: `Bearer ${first.data.token}` } }
    )
    const second = await api.post("/auth/partner/emailpass", login)
    return { id: created.data.partner.id as string, unique, h: { headers: { Authorization: `Bearer ${second.data.token}` } } }
  }
  type Partner = Awaited<ReturnType<typeof createPartner>>

  async function createShop(p: Partner, country = "us") {
    const res = await api.post(
      "/partners/stores",
      {
        store: { name: `Shop ${p.unique}`, supported_currencies: [{ currency_code: "usd", is_default: true }] },
        sales_channel: { name: `Channel ${p.unique}`, description: "Default" },
        region: { name: `Region ${p.unique}`, currency_code: "usd", countries: [country] },
        location: {
          name: "Workshop",
          address: { address_1: "1 Invented Lane", city: "Dharamshala", province: "HP", postal_code: "176215", country_code: "IN", phone: "9800000000" },
        },
      },
      p.h
    )
    const locationId = res.data.location.id
    const loc = await api.get(`/admin/stock-locations/${locationId}?fields=id,*fulfillment_sets.service_zones`, admin)
    const zone = loc.data.stock_location.fulfillment_sets.flatMap((f: any) => f.service_zones || [])[0].id
    const profile = (await api.get("/admin/shipping-profiles?limit=1", admin)).data.shipping_profiles[0].id
    await api.post(
      "/admin/shipping-options",
      {
        name: "Standard", service_zone_id: zone, shipping_profile_id: profile, provider_id: "manual_manual", price_type: "flat",
        type: { label: "Standard", description: "Std", code: "standard" }, prices: [{ currency_code: "usd", amount: 10 }],
      },
      admin
    )
    return { regionId: res.data.region.id, channelId: res.data.sales_channel.id, locationId }
  }

  async function createOrder(shop: Awaited<ReturnType<typeof createShop>>, metadata?: any) {
    const draft = await api.post(
      "/admin/draft-orders",
      {
        email: "buyer@medusa-test.com", region_id: shop.regionId, sales_channel_id: shop.channelId, currency_code: "usd", metadata,
        shipping_address: { first_name: "Asha", last_name: "Buyer", address_1: "2 Invented Road", city: "Pune", province: "MH", postal_code: "411001", country_code: "in", phone: "9800000001" },
        items: [{ title: "Stole", quantity: 1, unit_price: 1500 }],
      },
      admin
    )
    const id = draft.data.draft_order.id
    await api.post(`/admin/draft-orders/${id}/convert-to-order`, {}, admin)
    return id as string
  }

  const add = (p: Partner, body: any) => api.post("/partners/providers", body, p.h).then((r: any) => r.data.provider)
  const list = (p: Partner) => api.get("/partners/providers", p.h).then((r: any) => r.data)
  const row = async (p: Partner, category: string) => (await list(p)).categories.find((c: any) => c.category === category)
  const email = (n: number, more = {}) => ({ category: "email", provider: "resend", api_key: `re_invented_${n}_abcd`, from_email: "hello@shop.example", ...more })
  const courier = (key = OWN, more = {}) => ({ category: "shipping", provider: "delhivery", api_key: key, mode: "live", ...more })
  const tokens = () => [...new Set(delhiveryStubState.tokens)]

  let a: Partner
  let b: Partner
  beforeEach(async () => {
    await createAdminUser(getContainer())
    admin = await getAuthHeaders(api)
    await api.post("/admin/shipping-profiles", { name: `default-${Date.now()}`, type: "default" }, admin).catch(() => undefined)
    a = await createPartner("prov-a")
    b = await createPartner("prov-b")
    resetDelhiveryStub()
  })

  describe("accounts", () => {
    it("several, one in use; switching, editing and testing never lose the owner", async () => {
      const first = await add(a, email(1, { from_name: "Shop" }))
      const second = await add(a, email(2))
      expect([first.is_default, second.is_default]).toEqual([true, false])

      const moved = (await api.post(`/partners/providers/${second.id}/default`, {}, a.h)).data.provider
      expect(moved.is_default).toBe(true)
      await api.post(`/partners/providers/${second.id}`, { from_email: "orders@shop.example" }, a.h)

      const data = await list(a)
      expect(data.providers.map((p: any) => [p.id, p.is_default])).toEqual([[second.id, true], [first.id, false]])
      expect(data.providers[0]).toMatchObject({ from_email: "orders@shop.example", api_key_hint: "…abcd" })
      expect(JSON.stringify(data)).not.toMatch(/re_invented|encrypted/)

      // The columns merge: the owner is still written on the row.
      const socials: any = getContainer().resolve(SOCIALS_MODULE)
      const [stored] = await socials.listSocialPlatforms({ id: second.id })
      expect(stored.metadata).toMatchObject({ partner_id: a.id, owner: "partner" })
      expect(stored.metadata.default_at).toBeTruthy()
      expect(JSON.stringify(stored)).not.toContain("re_invented_2")

      await api.delete(`/partners/providers/${second.id}`, a.h)
      expect(await row(a, "email")).toMatchObject({ status: "own", provider_id: first.id })
      await api.delete(`/partners/providers/${first.id}`, a.h)
      expect(await row(a, "email")).toMatchObject({ status: "default", provider_id: null })
    })

    it("switches at the same moment leave one in use", async () => {
      const ids = [(await add(a, email(1))).id, (await add(a, email(2))).id, (await add(a, email(3))).id]
      await Promise.all([...ids, ...ids].map((id) => api.post(`/partners/providers/${id}/default`, {}, a.h)))
      const inUse = (await list(a)).providers.filter((p: any) => p.is_default)
      expect(inUse).toHaveLength(1)
      expect((await row(a, "email")).provider_id).toBe(inUse[0].id)
    })

    it("another partner, or nobody, can read or change nothing of it", async () => {
      const mine = await add(a, courier())
      expect((await list(b)).providers).toEqual([])
      const attempts = [
        api.post(`/partners/providers/${mine.id}`, { mode: "test" }, b.h),
        api.post(`/partners/providers/${mine.id}/default`, {}, b.h),
        api.post(`/partners/providers/${mine.id}/test`, {}, b.h),
        api.delete(`/partners/providers/${mine.id}`, b.h),
      ]
      for (const r of await Promise.all(attempts.map((p) => p.catch(status)))) expect(r.status).toBe(404)
      for (const path of ["default", "test"]) {
        expect((await api.post(`/partners/providers/${mine.id}/${path}`, {}).catch(status)).status).toBe(401)
      }
      expect(delhiveryStubState.tokens).toEqual([])
      expect((await list(a)).providers[0]).toMatchObject({ id: mine.id, mode: "live" })
    })

    it("never takes a key nothing uses, nor an owner from the body", async () => {
      for (const category of ["storage", "social_login", "payment"]) {
        const r = await api.post("/partners/providers", { category, provider: "s3", api_key: "invented_key_123" }, a.h).catch(status)
        expect(r.status).toBe(400)
      }
      const r = await api.post("/partners/providers", { ...email(1), metadata: { partner_id: b.id } }, a.h).catch(status)
      expect((await list(b)).providers).toEqual([])
      if (r.status === 201) expect((await list(a)).providers).toHaveLength(1)
      const data = await list(a)
      expect(data.categories.find((c: any) => c.category === "social_login").status).toBe("not_available")
      // No payment method works in this test world, and the row says so instead of "JYT default".
      expect(data.categories.find((c: any) => c.category === "payment")).toMatchObject({ status: "not_set_up", accounts: [], methods: [] })
    })

    it("Test asks Delhivery on that account and keeps the answer", async () => {
      const mine = await add(a, courier())
      const res = (await api.post(`/partners/providers/${mine.id}/test`, {}, a.h)).data
      expect(res.check).toMatchObject({ ok: true, message: "The token works." })
      expect(res.provider.last_check.ok).toBe(true)
      expect(tokens()).toEqual([OWN])
    })
  })

  describe("their own Delhivery account", () => {
    const fulfillmentOf = async (orderId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "order", fields: ["fulfillments.*"], filters: { id: orderId } })
      return data[0].fulfillments[0]
    }
    const label = (p: Partner, orderId: string) =>
      api.post(`/partners/orders/${orderId}/shiprocket-label`, { carrier: "delhivery" }, p.h)
    const charges = async (orderId: string) => {
      const billing: any = getContainer().resolve(PARTNER_BILLING_MODULE)
      const all = await billing.listPartnerFees({ order_id: orderId })
      return all.filter((f: any) => Number(f.shipping_amount ?? f.shipping_cost ?? 0) !== 0)
    }

    it("prices, books, labels, tracks and cancels there, with no JYT courier cost", async () => {
      const shop = await createShop(a)
      const orderId = await createOrder(shop)
      const mine = await add(a, courier())
      delhiveryStubState.tokens = []

      const rates = await api.get(`/partners/orders/${orderId}/shiprocket-rates?carrier=delhivery`, a.h)
      expect(rates.data.origin_pincode ?? rates.data.rates?.origin_pincode).toBe("176215")
      expect((await label(a, orderId)).status).toBe(200)
      expect(tokens()).toEqual([OWN])
      expect(delhiveryStubState.lastWarehouseBody.pin ?? delhiveryStubState.lastWarehouseBody.pincode).toBe("176215")

      const f = await fulfillmentOf(orderId)
      expect(f.data).toMatchObject({ waybill: "STUBWBN123", provider_refs: { partner_account_id: mine.id } })
      expect(JSON.stringify(f.data)).not.toContain(OWN)
      expect(await charges(orderId)).toEqual([])

      // They switch to another account: this parcel stays with the first.
      await add(a, courier(NEXT, { make_default: true }))
      delhiveryStubState.tokens = []
      await api.get(`/partners/orders/${orderId}/fulfillments/${f.id}/tracking`, a.h)
      await api.get(`/partners/orders/${orderId}/fulfillments/${f.id}/label`, a.h)
      expect(tokens()).toEqual([OWN])

      // They remove it: gone from the list, still able to follow the parcel.
      const removed = await api.delete(`/partners/providers/${mine.id}`, a.h)
      expect(removed.data.kept_for_open_parcels).toBe(true)
      expect((await list(a)).providers.map((p: any) => p.id)).not.toContain(mine.id)
      expect((await api.post(`/partners/providers/${mine.id}/default`, {}, a.h).catch(status)).status).toBe(404)
      delhiveryStubState.tokens = []
      await api.post(`/partners/orders/${orderId}/fulfillments/${f.id}/cancel`, {}, a.h)
      expect(tokens()).toEqual([OWN])
      const after = await fulfillmentOf(orderId)
      expect(after.canceled_at).toBeTruthy()
      expect(after.data.waybill ?? null).toBeNull()
    })

    it("another shop's order, and cash on delivery, stay on JYT's account", async () => {
      await add(a, courier())
      const other = await createOrder(await createShop(b, "gb"))
      const cod = await createOrder(await createShop(a), { payment_mode: "cod" })
      delhiveryStubState.tokens = []
      for (const [p, id] of [[b, other], [a, cod]] as const) {
        await label(p, id).catch(status)
        const refs = (await fulfillmentOf(id))?.data?.provider_refs ?? {}
        expect(refs.partner_account_id).toBeUndefined()
      }
      expect(tokens()).not.toContain(OWN)
      expect(tokens()).toContain(JYT)
    })
  })
})
