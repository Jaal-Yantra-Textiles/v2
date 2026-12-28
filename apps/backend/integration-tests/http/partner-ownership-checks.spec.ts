import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

const TEST_PARTNER_PASSWORD = "supersecret"

jest.setTimeout(120 * 1000)

/**
 * Two partners, each with a store, a sales channel and one product. Every case
 * below is partner A reaching for something of partner B's.
 */
async function createPartnerWithProduct(api: any, adminHeaders: Record<string, any>, label: string) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `partner-own-${label}-${unique}@medusa-test.com`

  await api.post("/auth/partner/emailpass/register", { email, password: TEST_PARTNER_PASSWORD })
  const login1 = await api.post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
  let headers: Record<string, string> = { Authorization: `Bearer ${login1.data.token}` }

  const partnerRes = await api.post(
    "/partners",
    {
      name: `OwnTest ${label} ${unique}`,
      handle: `owntest-${label}-${unique}`,
      admin: { email, first_name: "Admin", last_name: label },
    },
    { headers }
  )
  const partnerId = partnerRes.data.partner.id

  const login2 = await api.post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
  headers = { Authorization: `Bearer ${login2.data.token}` }

  const currenciesRes = await api.get("/admin/currencies", adminHeaders)
  const currencies = currenciesRes.data.currencies || []
  const usd = currencies.find((c: any) => c.code?.toLowerCase() === "usd")
  const currencyCode = String((usd || currencies[0]).code).toLowerCase()

  const storeRes = await api.post(
    "/partners/stores",
    {
      store: {
        name: `OwnStore ${label} ${unique}`,
        supported_currencies: [{ currency_code: currencyCode, is_default: true }],
      },
      sales_channel: { name: `OwnChannel ${label} ${unique}`, description: "Default" },
      region: { name: "Default Region", currency_code: currencyCode, countries: ["us"] },
      location: {
        name: "Warehouse",
        address: { address_1: "1 Main St", city: "NY", postal_code: "10001", country_code: "US" },
      },
    },
    { headers }
  )
  const storeId = storeRes.data.store.id
  const salesChannelId =
    storeRes.data.sales_channel?.id || storeRes.data.store.default_sales_channel_id

  const productRes = await api.post(
    `/partners/stores/${storeId}/products`,
    {
      title: `Own Product ${label} ${unique}`,
      handle: `own-prod-${label}-${unique}`,
      status: ProductStatus.PUBLISHED,
      options: [{ title: "Size", values: ["S"] }],
      variants: [
        {
          title: "Small",
          sku: `OWN-${label}-${unique}`,
          manage_inventory: false,
          options: { Size: "S" },
          prices: [{ amount: 1000, currency_code: currencyCode }],
        },
      ],
    },
    { headers }
  )
  const variantId = productRes.data.product?.variants?.[0]?.id

  return { headers, partnerId, storeId, salesChannelId, currencyCode, variantId, unique }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner API - ownership checks across two partners", () => {
    let adminHeaders: Record<string, any>
    let a: Awaited<ReturnType<typeof createPartnerWithProduct>>
    let b: Awaited<ReturnType<typeof createPartnerWithProduct>>

    const asA = () => ({ headers: a.headers, validateStatus: () => true })
    const asB = () => ({ headers: b.headers, validateStatus: () => true })

    beforeEach(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
      a = await createPartnerWithProduct(api, adminHeaders, "a")
      b = await createPartnerWithProduct(api, adminHeaders, "b")
      expect(a.variantId).toBeTruthy()
      expect(b.variantId).toBeTruthy()
      expect(a.salesChannelId).toBeTruthy()
      expect(b.salesChannelId).toBeTruthy()
    })

    describe("price lists", () => {
      const priceList = (variantIds: string[], currencyCode: string) => ({
        title: "Wholesale",
        description: "Wholesale prices",
        prices: variantIds.map((variant_id) => ({ variant_id, currency_code: currencyCode, amount: 500 })),
      })

      it("accepts a list that names the partner's own variant", async () => {
        const res = await api.post("/partners/price-lists", priceList([a.variantId], a.currencyCode), asA())
        expect(res.status).toBe(201)
      })

      it("refuses a list that names another partner's variant, and writes nothing", async () => {
        const res = await api.post(
          "/partners/price-lists",
          priceList([a.variantId, b.variantId], a.currencyCode),
          asA()
        )
        expect(res.status).toBe(404)

        const list = await api.get("/partners/price-lists", asA())
        expect(list.data.price_lists).toHaveLength(0)
      })
    })

    describe("storefront keys", () => {
      let sharedKeyId: string
      let bOwnKeyId: string

      beforeEach(async () => {
        const created = await api.post(
          "/admin/api-keys",
          { title: "Shared key", type: "publishable" },
          adminHeaders
        )
        sharedKeyId = created.data.api_key.id
        await api.post(
          `/admin/api-keys/${sharedKeyId}/sales-channels`,
          { add: [a.salesChannelId, b.salesChannelId] },
          adminHeaders
        )

        const own = await api.post("/partners/api-keys", { title: "B's key" }, asB())
        expect(own.status).toBe(201)
        bOwnKeyId = own.data.api_key.id
      })

      it("a key that also carries another partner's channel can be read but not changed", async () => {
        const read = await api.get(`/partners/api-keys/${sharedKeyId}`, asA())
        expect(read.status).toBe(200)

        const rename = await api.post(`/partners/api-keys/${sharedKeyId}`, { title: "Mine now" }, asA())
        const revoke = await api.post(`/partners/api-keys/${sharedKeyId}/revoke`, {}, asA())
        const channels = await api.post(
          `/partners/api-keys/${sharedKeyId}/sales-channels`,
          { remove: [b.salesChannelId] },
          asA()
        )
        const del = await api.delete(`/partners/api-keys/${sharedKeyId}`, asA())
        for (const res of [rename, revoke, channels, del]) {
          expect(res.status).toBe(400)
        }

        // Unchanged, and still working for the other partner.
        const after = await api.get(`/partners/api-keys/${sharedKeyId}`, asB())
        expect(after.status).toBe(200)
        expect(after.data.api_key.title).toBe("Shared key")
        expect(after.data.api_key.revoked_at).toBeFalsy()
        expect(after.data.api_key.sales_channels.map((c: any) => c.id).sort()).toEqual(
          [a.salesChannelId, b.salesChannelId].sort()
        )
      })

      it("another partner's own key cannot be seen or changed", async () => {
        const read = await api.get(`/partners/api-keys/${bOwnKeyId}`, asA())
        const revoke = await api.post(`/partners/api-keys/${bOwnKeyId}/revoke`, {}, asA())
        const del = await api.delete(`/partners/api-keys/${bOwnKeyId}`, asA())
        for (const res of [read, revoke, del]) {
          expect(res.status).toBe(404)
        }

        const list = await api.get("/partners/api-keys", asA())
        expect(list.data.api_keys.map((k: any) => k.id)).not.toContain(bOwnKeyId)

        const after = await api.get(`/partners/api-keys/${bOwnKeyId}`, asB())
        expect(after.status).toBe(200)
        expect(after.data.api_key.revoked_at).toBeFalsy()
      })

      it("a partner's own key cannot take or drop another partner's channel", async () => {
        const own = await api.post("/partners/api-keys", { title: "A's key" }, asA())
        const keyId = own.data.api_key.id

        const add = await api.post(
          `/partners/api-keys/${keyId}/sales-channels`,
          { add: [b.salesChannelId] },
          asA()
        )
        const remove = await api.post(
          `/partners/api-keys/${keyId}/sales-channels`,
          { remove: [b.salesChannelId] },
          asA()
        )
        expect(add.status).toBe(404)
        expect(remove.status).toBe(404)
      })
    })

    describe("product tags", () => {
      it("a partner's tag list holds their own tags only", async () => {
        const value = `own-tag-${b.unique}`

        const created = await api.post("/partners/product-tags", { value }, asB())
        expect(created.status).toBe(201)
        const tagId = created.data.product_tag.id

        const listB = await api.get("/partners/product-tags", asB())
        expect(listB.status).toBe(200)
        expect(listB.data.product_tags.map((t: any) => t.id)).toContain(tagId)

        const listA = await api.get("/partners/product-tags", asA())
        expect(listA.status).toBe(200)
        expect(listA.data.product_tags.map((t: any) => t.id)).not.toContain(tagId)

        const searchA = await api.get(`/partners/product-tags?q=${encodeURIComponent(value)}`, asA())
        expect(searchA.data.product_tags).toHaveLength(0)
        expect(searchA.data.count).toBe(0)
      })

      it("adding a value that already exists reuses the tag rather than failing", async () => {
        const value = `shared-tag-${a.unique}`

        const first = await api.post("/partners/product-tags", { value }, asB())
        const second = await api.post("/partners/product-tags", { value }, asA())
        expect(first.status).toBe(201)
        expect(second.status).toBe(201)
        expect(second.data.product_tag.id).toBe(first.data.product_tag.id)

        const listA = await api.get("/partners/product-tags", asA())
        expect(listA.data.product_tags.map((t: any) => t.id)).toContain(first.data.product_tag.id)
      })

      it("refuses an empty value and a signed-out caller", async () => {
        const empty = await api.post("/partners/product-tags", { value: "  " }, asA())
        expect(empty.status).toBe(400)

        const anonymous = await api.post(
          "/partners/product-tags",
          { value: "x" },
          { validateStatus: () => true }
        )
        expect(anonymous.status).toBe(401)
      })
    })

    describe("store defaults", () => {
      const DEFAULTS = ["default_sales_channel_id", "default_region_id", "default_location_id"] as const

      const storeRow = async (storeId: string, as: () => any) => {
        const res = await api.get(`/partners/stores/${storeId}`, as())
        expect(res.status).toBe(200)
        return res.data.store
      }

      /** A region that belongs to one partner only (store setup may share a region row). */
      const regionOf = async (partnerId: string, label: string) => {
        const container = getContainer()
        const regionService: any = container.resolve(Modules.REGION)
        const region = await regionService.createRegions({
          name: `Own Region ${label} ${Date.now()}`,
          currency_code: a.currencyCode,
        })
        const link: any = container.resolve(ContainerRegistrationKeys.LINK)
        await link.create({
          partner: { partner_id: partnerId },
          [Modules.REGION]: { region_id: region.id },
        })
        return region.id as string
      }

      it("a store cannot take another partner's channel, region or location", async () => {
        const before = await storeRow(a.storeId, asA)
        const theirs = await storeRow(b.storeId, asB)
        const theirRegionId = await regionOf(b.partnerId, "b")

        for (const key of DEFAULTS) expect(before[key]).toBeTruthy()
        expect(theirs.default_sales_channel_id).not.toBe(before.default_sales_channel_id)
        expect(theirs.default_location_id).toBeTruthy()
        expect(theirs.default_location_id).not.toBe(before.default_location_id)

        const attempts: Array<Record<string, string>> = [
          { default_sales_channel_id: theirs.default_sales_channel_id },
          { default_region_id: theirRegionId },
          { default_location_id: theirs.default_location_id },
          { default_sales_channel_id: "sc_does_not_exist" },
          { default_region_id: "reg_does_not_exist" },
          { default_location_id: "sloc_does_not_exist" },
        ]
        for (const attempt of attempts) {
          const res = await api.post(
            `/partners/stores/${a.storeId}`,
            { name: "Renamed with a refused default", ...attempt },
            asA()
          )
          expect({ attempt, status: res.status }).toEqual({ attempt, status: 404 })
        }

        const after = await storeRow(a.storeId, asA)
        expect(after.name).toBe(before.name)
        for (const key of DEFAULTS) expect(after[key]).toBe(before[key])
      })

      it("a store can still be renamed, with its current defaults sent back", async () => {
        const before = await storeRow(a.storeId, asA)

        const renamed = await api.post(`/partners/stores/${a.storeId}`, { name: "Renamed Store" }, asA())
        expect(renamed.status).toBe(200)

        const resent = await api.post(
          `/partners/stores/${a.storeId}`,
          {
            name: "Renamed Again",
            default_sales_channel_id: before.default_sales_channel_id,
            default_region_id: before.default_region_id,
            default_location_id: before.default_location_id,
          },
          asA()
        )
        expect(resent.status).toBe(200)

        const after = await storeRow(a.storeId, asA)
        expect(after.name).toBe("Renamed Again")
        for (const key of DEFAULTS) expect(after[key]).toBe(before[key])
      })

      it("a store can take another region of the same partner", async () => {
        const ownRegionId = await regionOf(a.partnerId, "a")

        const res = await api.post(
          `/partners/stores/${a.storeId}`,
          { default_region_id: ownRegionId },
          asA()
        )
        expect(res.status).toBe(200)
        expect((await storeRow(a.storeId, asA)).default_region_id).toBe(ownRegionId)
      })
    })
  })
})
