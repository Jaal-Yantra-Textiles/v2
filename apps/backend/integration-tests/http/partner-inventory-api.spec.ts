import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

const TEST_PARTNER_PASSWORD = "supersecret"

jest.setTimeout(90 * 1000)

async function createPartnerWithStore(api: any, adminHeaders: Record<string, any>) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `partner-inv-${unique}@medusa-test.com`

  await api.post("/auth/partner/emailpass/register", { email, password: TEST_PARTNER_PASSWORD })
  const login1 = await api.post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
  let headers: Record<string, string> = { Authorization: `Bearer ${login1.data.token}` }

  const partnerRes = await api.post(
    "/partners",
    {
      name: `InvTest ${unique}`,
      handle: `invtest-${unique}`,
      admin: { email, first_name: "Admin", last_name: "Inv" },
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
        name: `InvStore ${unique}`,
        supported_currencies: [{ currency_code: currencyCode, is_default: true }],
      },
      region: { name: "Default Region", currency_code: currencyCode, countries: ["us"] },
      location: {
        name: "Warehouse",
        address: { address_1: "1 Main St", city: "NY", postal_code: "10001", country_code: "US" },
      },
    },
    { headers }
  )

  return {
    headers,
    partnerId,
    storeId: storeRes.data.store.id,
    locationId: storeRes.data.location.id,
    salesChannelId: (storeRes.data.sales_channel?.id ?? storeRes.data.store?.default_sales_channel_id) as string,
  }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner API - Inventory Management", () => {
    let adminHeaders: Record<string, any>
    let partner: Awaited<ReturnType<typeof createPartnerWithStore>>

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)
      partner = await createPartnerWithStore(api, adminHeaders)
    })

    describe("GET /partners/inventory-items", () => {
      it("should list inventory items (initially empty)", async () => {
        const res = await api.get("/partners/inventory-items", {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(Array.isArray(res.data.inventory_items)).toBe(true)
      })
    })

    // #2935 — Inventory shows what a partner makes things FROM: raw materials,
    // their own stock rows, and products they opened to other partners. Any
    // other product (a bed sheet) is hidden unless asked for.
    describe("GET /partners/inventory-items — materials by default", () => {
      it("hides products until the owner opens one to partners; include_products shows all", async () => {
        const unique = Date.now().toString(36)
        const own = await api.post(
          "/partners/inventory-items",
          { title: `Own yarn ${unique}`, sku: `OWN-${unique}` },
          { headers: partner.headers }
        )
        const ownId = own.data.inventory_item.id

        const productWithStock = async (title: string) => {
          const created = await api.post(
            "/admin/products",
            {
              title,
              options: [{ title: "Size", values: ["One"] }],
              variants: [
                { title: "One", sku: `${title}-${unique}`.replace(/\s+/g, "-"), manage_inventory: true, options: { Size: "One" }, prices: [] },
              ],
            },
            adminHeaders
          )
          const product = created.data.product
          const { data: links } = await (getContainer().resolve("query") as any).graph({
            entity: "product_variant_inventory_item",
            fields: ["inventory_item_id"],
            filters: { variant_id: product.variants[0].id },
          })
          const itemId = links[0].inventory_item_id as string
          await api.post(
            `/admin/inventory-items/${itemId}/location-levels`,
            { location_id: partner.locationId, stocked_quantity: 5 },
            adminHeaders
          )
          // Put it in the partner's store so the partner owns it.
          await api.post(
            `/admin/sales-channels/${partner.salesChannelId}/products`,
            { add: [product.id] },
            adminHeaders
          )
          return { itemId, productId: product.id as string }
        }
        const sheet = await productWithStock(`Bed sheet ${unique}`)
        const fabric = await productWithStock(`Cotton yardage ${unique}`)

        const ids = (res: any) => res.data.inventory_items.map((i: any) => i.id)

        const before = await api.get("/partners/inventory-items?limit=100", { headers: partner.headers })
        expect(ids(before)).toContain(ownId)
        expect(ids(before)).not.toContain(sheet.itemId)
        expect(ids(before)).not.toContain(fabric.itemId)
        expect(before.data.hidden_products).toBe(2)

        // The owner opens the fabric to other partners.
        const flip = await api.post(
          `/partners/products/${fabric.productId}/open-to-partners`,
          { open_to_partners: true },
          { headers: partner.headers }
        )
        expect(flip.data.open_to_partners).toBe(true)
        const read = await api.get(`/partners/products/${fabric.productId}/open-to-partners`, { headers: partner.headers })
        expect(read.data.open_to_partners).toBe(true)

        const after = await api.get("/partners/inventory-items?limit=100", { headers: partner.headers })
        expect(ids(after)).toEqual(expect.arrayContaining([ownId, fabric.itemId]))
        expect(ids(after)).not.toContain(sheet.itemId)
        expect(after.data.hidden_products).toBe(1)
        const kinds = Object.fromEntries(after.data.inventory_items.map((i: any) => [i.id, i.kind]))
        expect(kinds[ownId]).toBe("material")
        expect(kinds[fabric.itemId]).toBe("open_to_partners")
        // A product's row is named after the product, not just its variant ("One").
        const titles = Object.fromEntries(after.data.inventory_items.map((i: any) => [i.id, i.title]))
        expect(titles[fabric.itemId]).toBe(`Cotton yardage ${unique} · One`)

        const all = await api.get("/partners/inventory-items?limit=100&include_products=true", { headers: partner.headers })
        expect(ids(all)).toEqual(expect.arrayContaining([ownId, fabric.itemId, sheet.itemId]))
        expect(all.data.hidden_products).toBe(0)

        // Turning it off hides it again.
        await api.post(`/partners/products/${fabric.productId}/open-to-partners`, { open_to_partners: false }, { headers: partner.headers })
        const off = await api.get("/partners/inventory-items?limit=100", { headers: partner.headers })
        expect(ids(off)).not.toContain(fabric.itemId)
      })
    })

    describe("POST /partners/inventory-items", () => {
      it("should create an inventory item", async () => {
        const unique = Date.now()
        const res = await api.post(
          "/partners/inventory-items",
          {
            sku: `TEST-INV-${unique}`,
            title: `Test Item ${unique}`,
          },
          { headers: partner.headers }
        )
        expect(res.status).toBe(201)
        expect(res.data.inventory_item).toBeDefined()
        expect(res.data.inventory_item.sku).toBe(`TEST-INV-${unique}`)
      })

      it("should show created item in list", async () => {
        const unique = Date.now()
        const createRes = await api.post(
          "/partners/inventory-items",
          {
            sku: `LIST-INV-${unique}`,
            title: `List Item ${unique}`,
          },
          { headers: partner.headers }
        )
        const itemId = createRes.data.inventory_item.id

        const listRes = await api.get("/partners/inventory-items", {
          headers: partner.headers,
        })
        expect(listRes.status).toBe(200)
        const found = listRes.data.inventory_items.some((i: any) => i.id === itemId)
        expect(found).toBe(true)
      })

      it("should filter the list by q (search) on sku/title (#484)", async () => {
        const unique = Date.now()
        // Two distinct items at the partner's location.
        const alphaRes = await api.post(
          "/partners/inventory-items",
          { sku: `ALPHA-${unique}`, title: `Cotton Yarn ${unique}` },
          { headers: partner.headers }
        )
        await api.post(
          "/partners/inventory-items",
          { sku: `BETA-${unique}`, title: `Silk Thread ${unique}` },
          { headers: partner.headers }
        )
        const alphaId = alphaRes.data.inventory_item.id

        // Search by title fragment unique to the alpha item.
        const byTitle = await api.get(
          `/partners/inventory-items?q=Cotton Yarn ${unique}`,
          { headers: partner.headers }
        )
        expect(byTitle.status).toBe(200)
        expect(byTitle.data.inventory_items.length).toBe(1)
        expect(byTitle.data.inventory_items[0].id).toBe(alphaId)
        expect(byTitle.data.count).toBe(1)

        // Search by sku fragment also works.
        const bySku = await api.get(
          `/partners/inventory-items?q=ALPHA-${unique}`,
          { headers: partner.headers }
        )
        expect(bySku.status).toBe(200)
        expect(bySku.data.inventory_items.some((i: any) => i.id === alphaId)).toBe(
          true
        )
        expect(
          bySku.data.inventory_items.every((i: any) =>
            String(i.sku).includes(`ALPHA-${unique}`)
          )
        ).toBe(true)

        // A non-matching term returns nothing (not the whole list).
        const none = await api.get(
          `/partners/inventory-items?q=zzz-no-such-item-${unique}`,
          { headers: partner.headers }
        )
        expect(none.status).toBe(200)
        expect(none.data.inventory_items.length).toBe(0)
        expect(none.data.count).toBe(0)
      })
    })

    describe("Inventory Item Details", () => {
      let itemId: string

      beforeEach(async () => {
        const res = await api.post(
          "/partners/inventory-items",
          {
            sku: `DETAIL-${Date.now()}`,
            title: "Detail Item",
          },
          { headers: partner.headers }
        )
        itemId = res.data.inventory_item.id
      })

      it("GET /partners/inventory-items/:id returns item details", async () => {
        const res = await api.get(`/partners/inventory-items/${itemId}`, {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(res.data.inventory_item).toBeDefined()
        expect(res.data.inventory_item.id).toBe(itemId)
      })

      it("GET /partners/inventory-items/:id/levels returns inventory levels", async () => {
        const res = await api.get(`/partners/inventory-items/${itemId}/levels`, {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(Array.isArray(res.data.inventory_levels)).toBe(true)
      })

      it("POST /partners/inventory-items/batch-levels persists stocked_quantity", async () => {
        // Creating the inventory item above auto-seeds a level at the
        // partner's default location, so we go straight to an update.
        const updateRes = await api.post(
          "/partners/inventory-items/batch-levels",
          {
            create: [],
            update: [
              {
                inventory_item_id: itemId,
                location_id: partner.locationId,
                stocked_quantity: 42,
              },
            ],
            delete: [],
          },
          { headers: partner.headers }
        )
        expect(updateRes.status).toBe(200)

        // The persisted level must reflect the new quantity.
        // (Previously the route silently no-op'd — this is the regression
        // test for that bug.)
        const levelsRes = await api.get(
          `/partners/inventory-items/${itemId}/levels`,
          { headers: partner.headers }
        )
        expect(levelsRes.status).toBe(200)
        const level = (levelsRes.data.inventory_levels || []).find(
          (l: any) => l.location_id === partner.locationId
        )
        expect(level).toBeDefined()
        expect(level.stocked_quantity).toBe(42)
      })

      it("POST /partners/inventory-items/batch-levels deletes by level id", async () => {
        // Existing auto-seeded level at the partner's default location.
        const levelsBefore = await api.get(
          `/partners/inventory-items/${itemId}/levels`,
          { headers: partner.headers }
        )
        const levelId = (levelsBefore.data.inventory_levels || []).find(
          (l: any) => l.location_id === partner.locationId
        )?.id
        expect(levelId).toBeDefined()

        // UI sends delete as a flat array of level ids. Verify it works.
        const deleteRes = await api.post(
          "/partners/inventory-items/batch-levels",
          { create: [], update: [], delete: [levelId], force: true },
          { headers: partner.headers }
        )
        expect(deleteRes.status).toBe(200)

        const levelsAfter = await api.get(
          `/partners/inventory-items/${itemId}/levels`,
          { headers: partner.headers }
        )
        const stillThere = (levelsAfter.data.inventory_levels || []).some(
          (l: any) => l.id === levelId
        )
        expect(stillThere).toBe(false)
      })
    })

    describe("GET /partners/inventory-orders", () => {
      it("should list inventory orders (initially empty)", async () => {
        const res = await api.get("/partners/inventory-orders", {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(Array.isArray(res.data.inventory_orders)).toBe(true)
      })
    })
  })
})
