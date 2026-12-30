import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

/**
 * What partner-ui's price screen relies on (`lib/variant-price-grid.ts`): it
 * sends every price back by id, WITHOUT the quantity step or region, for the
 * prices it did not change. Those details must survive.
 */
jest.setTimeout(120 * 1000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  it("🔴 a price sent back by id keeps its quantity step and its region", async () => {
    await createAdminUser(getContainer())
    await getAuthHeaders(api)
    const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
    const email = `partner-grid-${unique}@medusa-test.com`
    const login = async () => ({ Authorization: `Bearer ${(await api.post("/auth/partner/emailpass", { email, password: PASSWORD })).data.token}` })
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    await api.post("/partners", { name: `Grid ${unique}`, handle: `grid-${unique}`, admin: { email, first_name: "A", last_name: "B" } }, { headers: await login() })
    const headers = await login()
    const made = await api.post(
      "/partners/stores",
      {
        store: { name: `Grid ${unique}`, supported_currencies: [{ currency_code: "usd", is_default: true }] },
        sales_channel: { name: `Grid ${unique}`, description: "Default" },
        region: { name: "Default Region", currency_code: "usd", countries: ["us"] },
        location: { name: "Warehouse", address: { address_1: "1 Main St", city: "NY", postal_code: "10001", country_code: "US" } },
      },
      { headers }
    )
    const storeId = made.data.store.id
    const regionId = "reg_grid_test"
    const product = (
      await api.post(
        "/partners/products",
        {
          store_id: storeId,
          product: {
            title: `Grid ${unique}`,
            handle: `grid-${unique}`,
            status: "published",
            options: [{ title: "Size", values: ["One"] }],
            variants: [
              {
                title: "One",
                options: { Size: "One" },
                prices: [
                  { amount: 1000, currency_code: "usd" },
                  { amount: 800, currency_code: "usd", min_quantity: 50, max_quantity: 99 },
                  { amount: 900, currency_code: "usd", rules: { region_id: regionId } },
                ],
              },
            ],
          },
        },
        { headers }
      )
    ).data.product
    const productPath = `/partners/stores/${storeId}/products/${product.id}`

    // The screen's own read: it must be told about the step and the region.
    const prices = (await api.get(productPath, { headers })).data.product.variants[0].prices as any[]
    const plain = prices.find((p) => p.min_quantity == null && !Object.keys(p.rules ?? {}).length)
    const step = prices.find((p) => p.min_quantity != null)
    const region = prices.find((p) => p.rules?.region_id === regionId)
    expect([plain, step, region].every(Boolean)).toBe(true)

    await api.post(
      `${productPath}/variants/batch?fields=id`,
      {
        update: [
          {
            id: product.variants[0].id,
            prices: [
              { id: plain.id, currency_code: "usd", amount: 1200 },
              { id: region.id, currency_code: "usd", amount: 900 },
              { id: step.id, currency_code: "usd", amount: 800 },
            ],
          },
        ],
      },
      { headers }
    )

    const { data } = await (getContainer().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
      entity: "product_variants",
      filters: { id: product.variants[0].id },
      fields: ["price_set.prices.*", "price_set.prices.price_rules.*"],
    })
    const after = Object.fromEntries(
      data[0].price_set.prices.map((p: any) => [
        p.id,
        [Number(p.amount), Number(p.min_quantity ?? 0), Number(p.max_quantity ?? 0), (p.price_rules ?? []).map((r: any) => `${r.attribute}=${r.value}`)],
      ])
    )
    expect(after).toEqual({
      [plain.id]: [1200, 0, 0, []],
      [step.id]: [800, 50, 99, []],
      [region.id]: [900, 0, 0, [`region_id=${regionId}`]],
    })
    // The conversion job must finish before the database goes away.
    await new Promise((done) => setTimeout(done, 1500))
  })
})
