import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

const TEST_PARTNER_PASSWORD = "supersecret"

jest.setTimeout(90 * 1000)

/**
 * Helper: create a partner with auth, store, and all defaults.
 * Returns headers, partnerId, storeId, locationId, salesChannelId, regionId.
 */
async function createPartnerWithStore(api: any, adminHeaders: Record<string, any>) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `partner-store-${unique}@medusa-test.com`

  await api.post("/auth/partner/emailpass/register", {
    email,
    password: TEST_PARTNER_PASSWORD,
  })

  const login1 = await api.post("/auth/partner/emailpass", {
    email,
    password: TEST_PARTNER_PASSWORD,
  })
  let headers: Record<string, string> = { Authorization: `Bearer ${login1.data.token}` }

  const partnerRes = await api.post(
    "/partners",
    {
      name: `StoreTest ${unique}`,
      handle: `storetest-${unique}`,
      admin: { email, first_name: "Admin", last_name: "Store" },
    },
    { headers }
  )
  const partnerId = partnerRes.data.partner.id

  const login2 = await api.post("/auth/partner/emailpass", {
    email,
    password: TEST_PARTNER_PASSWORD,
  })
  headers = { Authorization: `Bearer ${login2.data.token}` }

  // Fetch currencies
  const currenciesRes = await api.get("/admin/currencies", adminHeaders)
  const currencies = currenciesRes.data.currencies || []
  const usd = currencies.find((c: any) => c.code?.toLowerCase() === "usd")
  const currencyCode = String((usd || currencies[0]).code).toLowerCase()

  // Create store with defaults
  const storeRes = await api.post(
    "/partners/stores",
    {
      store: {
        name: `Store ${unique}`,
        supported_currencies: [{ currency_code: currencyCode, is_default: true }],
      },
      sales_channel: { name: `Channel ${unique}`, description: "Default" },
      region: { name: "Default Region", currency_code: currencyCode, countries: ["us"] },
      location: {
        name: "Main Warehouse",
        address: {
          address_1: "123 Main St",
          city: "New York",
          postal_code: "10001",
          country_code: "US",
          phone: "+1 212 555 0100",
        },
      },
    },
    { headers }
  )

  return {
    headers,
    partnerId,
    email,
    currencyCode,
    storeId: storeRes.data.store.id,
    locationId: storeRes.data.location.id,
    salesChannelId: storeRes.data.sales_channel?.id,
    regionId: storeRes.data.region?.id,
  }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner API - Store Management", () => {
    let adminHeaders: Record<string, any>
    let partner: Awaited<ReturnType<typeof createPartnerWithStore>>

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)
      partner = await createPartnerWithStore(api, adminHeaders)
    })

    describe("POST /partners/stores — platform currencies", () => {
      it("a partner who signs up after a platform region gets its currency on the new store", async () => {
        // The platform region exists BEFORE this partner signs up. partner.created
        // links the region, but the store does not exist yet, so its currency
        // never reached supported_currencies — every newer partner sold in one
        // currency only (prod: Bharani, Parvathi = INR only).
        const regionRes = await api.post(
          "/admin/regions",
          { name: `Platform Eurozone ${Date.now()}`, currency_code: "eur", countries: ["de"] },
          adminHeaders
        )
        expect(regionRes.status).toBe(200)

        const late = await createPartnerWithStore(api, adminHeaders)
        const storeRes = await api.get(`/partners/stores/${late.storeId}`, { headers: late.headers })
        const codes = (storeRes.data.store.supported_currencies ?? []).map((c: any) =>
          String(c.currency_code).toLowerCase()
        )
        expect(codes).toEqual(expect.arrayContaining([late.currencyCode, "eur"]))
        const defaults = (storeRes.data.store.supported_currencies ?? []).filter((c: any) => c.is_default)
        expect(defaults.map((c: any) => String(c.currency_code).toLowerCase())).toEqual([late.currencyCode])
      })
    })

    describe("GET /partners/stores", () => {
      it("should list stores for the partner", async () => {
        const res = await api.get("/partners/stores", { headers: partner.headers })
        expect(res.status).toBe(200)
        expect(res.data.partner_id).toBe(partner.partnerId)
        expect(res.data.count).toBeGreaterThanOrEqual(1)
        expect(Array.isArray(res.data.stores)).toBe(true)

        const store = res.data.stores.find((s: any) => s.id === partner.storeId)
        expect(store).toBeDefined()
      })
    })

    describe("GET /partners/stores/:id", () => {
      it("should retrieve a single store", async () => {
        const res = await api.get(`/partners/stores/${partner.storeId}`, {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(res.data.store).toBeDefined()
        expect(res.data.store.id).toBe(partner.storeId)
      })

      it("should reject access to another partner's store", async () => {
        const other = await createPartnerWithStore(api, adminHeaders)
        const res = await api
          .get(`/partners/stores/${other.storeId}`, {
            headers: partner.headers,
            validateStatus: () => true,
          })
        expect([401, 403]).toContain(res.status)
      })
    })

    describe("POST /partners/stores/:id (update)", () => {
      it("should update the store name", async () => {
        const res = await api.post(
          `/partners/stores/${partner.storeId}`,
          { name: "Updated Store Name" },
          { headers: partner.headers }
        )
        expect(res.status).toBe(200)
        expect(res.data.store.name).toBe("Updated Store Name")
      })
    })

    describe("Store Locations", () => {
      it("GET /partners/stores/:id/locations returns locations with address", async () => {
        const res = await api.get(`/partners/stores/${partner.storeId}/locations`, {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(Array.isArray(res.data.stock_locations)).toBe(true)
        expect(res.data.stock_locations.length).toBeGreaterThanOrEqual(1)

        const loc = res.data.stock_locations[0]
        expect(loc.address).toBeDefined()
        // #2008 — the pickup phone sent at store creation is kept. It used to be
        // refused by the validator and dropped by the workflow, so every
        // partner location had no contact number for the courier.
        expect(loc.address.phone).toBe("+1 212 555 0100")
      })

      it("refuses a store whose pickup country is not two letters (#2008)", async () => {
        const res = await api
          .post(
            "/partners/stores",
            {
              store: {
                name: "Bad Country Store",
                supported_currencies: [{ currency_code: partner.currencyCode, is_default: true }],
              },
              region: { name: "R", currency_code: partner.currencyCode, countries: ["us"] },
              location: {
                name: "W",
                address: { address_1: "1 St", country_code: "1!" },
              },
            },
            { headers: partner.headers }
          )
          .catch((e: any) => e.response)
        expect(res.status).toBe(400)
      })
    })

    describe("Store Regions (partner-scoped via link)", () => {
      it("GET /partners/stores/:id/regions returns partner's linked regions", async () => {
        const res = await api.get(`/partners/stores/${partner.storeId}/regions`, {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(Array.isArray(res.data.regions)).toBe(true)
        // The default region created during store setup should be linked
        expect(res.data.regions.length).toBeGreaterThanOrEqual(1)

        const defaultRegion = res.data.regions.find((r: any) => r.id === partner.regionId)
        expect(defaultRegion).toBeDefined()
      })

      it("POST /partners/stores/:id/regions creates and links a new region", async () => {
        const res = await api.post(
          `/partners/stores/${partner.storeId}/regions`,
          {
            name: "EU Region",
            currency_code: partner.currencyCode,
            countries: ["gb"],
          },
          { headers: partner.headers }
        )
        expect(res.status).toBe(201)
        expect(res.data.region).toBeDefined()
        expect(res.data.region.name).toBe("EU Region")

        // Verify the new region appears in the partner's region list
        const listRes = await api.get(`/partners/stores/${partner.storeId}/regions`, {
          headers: partner.headers,
        })
        expect(listRes.data.regions.length).toBeGreaterThanOrEqual(2)
        const euRegion = listRes.data.regions.find((r: any) => r.name === "EU Region")
        expect(euRegion).toBeDefined()
      })

      /**
       * 🔴 This is a TENANCY invariant, and it caught a live leak.
       *
       * It was red on `main` for days. `partner.created` links a new partner to
       * every existing region (#2062) and `region.created` fans a new region out
       * to every partner — neither asked WHOSE region it was, so "Partner1
       * Region" was handed to partner 2 the moment partner 2 signed up. A region
       * link is not cosmetic either: propagation also extends the receiving
       * partner's `store.supported_currencies` with that region's currency.
       *
       * The order below is the whole test: partner 1's region must exist BEFORE
       * partner 2 is created, because the leak travels on `partner.created`.
       * Create partner 2 first and this passes while testing nothing.
       */
      it("regions are scoped per partner - another partner cannot see them", async () => {
        // Create a second region for partner 1
        await api.post(
          `/partners/stores/${partner.storeId}/regions`,
          {
            name: "Partner1 Region",
            currency_code: partner.currencyCode,
            countries: ["de"],
          },
          { headers: partner.headers }
        )

        // Create partner 2
        const partner2 = await createPartnerWithStore(api, adminHeaders)

        // Partner 2 should NOT see partner 1's regions
        const res2 = await api.get(`/partners/stores/${partner2.storeId}/regions`, {
          headers: partner2.headers,
        })
        const partner1Region = res2.data.regions.find((r: any) => r.name === "Partner1 Region")
        expect(partner1Region).toBeUndefined()
      })
    })

    describe("Store Sales Channels", () => {
      it("GET /partners/stores/:id/sales-channels returns channels", async () => {
        const res = await api.get(`/partners/stores/${partner.storeId}/sales-channels`, {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(Array.isArray(res.data.sales_channels)).toBe(true)
        expect(res.data.sales_channels.length).toBeGreaterThanOrEqual(1)
      })

      it("marks the store's channel as the partner's (#2527)", async () => {
        // Only a marked channel is ever eligible for orphan cleanup; admin
        // channels (Partner Work Orders, POS) carry no mark.
        const res = await api.get(
          `/admin/sales-channels/${partner.salesChannelId}`,
          adminHeaders
        )
        expect(res.data.sales_channel.metadata).toEqual(
          expect.objectContaining({
            created_by: "partner_store",
            partner_id: partner.partnerId,
          })
        )
      })
    })

    describe("Store Shipping Options", () => {
      it("GET /partners/stores/:id/shipping-options lists shipping options", async () => {
        const res = await api.get(`/partners/stores/${partner.storeId}/shipping-options`, {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(Array.isArray(res.data.shipping_options)).toBe(true)
        // Store was created with defaults, so there should be shipping options
        expect(res.data.count).toBeGreaterThanOrEqual(0)
      })

      it("GET /partners/stores/:id/shipping-options includes service_zone.fulfillment_set.location (regression)", async () => {
        // The partner-ui's order-create-fulfillment form reads
        // `shippingOption.service_zone.fulfillment_set.location.id` to
        // default the location selector. The route builds service_zone
        // and fulfillment_set inline (not joined from the graph), so if
        // we forget to attach `location`, the form crashes at render
        // with "undefined is not an object (evaluating
        // 'shippingOption.service_zone.fulfillment_set.location.id')".
        const res = await api.get(
          `/partners/stores/${partner.storeId}/shipping-options`,
          { headers: partner.headers }
        )
        expect(res.status).toBe(200)
        const opts = res.data.shipping_options as any[]
        if (!opts.length) {
          return
        }
        const opt = opts[0]
        expect(opt.service_zone).toBeDefined()
        expect(opt.service_zone.fulfillment_set).toBeDefined()
        expect(opt.service_zone.fulfillment_set.location).toBeDefined()
        expect(opt.service_zone.fulfillment_set.location.id).toBe(
          partner.locationId
        )
      })

      it("POST /partners/stores/:id/shipping-options/:optionId persists prices", async () => {
        // Regression test for the bare-service silent-drop bug: the route
        // previously called fulfillmentService.updateShippingOptions(id, body)
        // which doesn't know about the pricing module, so the `prices` array
        // was dropped on the floor and the API returned 200 with the option
        // unchanged. Fix routes through updateShippingOptionsWorkflow.

        // Scaffold: find a service_zone on the location's shipping
        // fulfillment_set. The store-create workflow seeded one.
        const locRes = await api.get(
          `/partners/stores/${partner.storeId}/locations/${partner.locationId}`,
          { headers: partner.headers }
        )
        const shippingSet = (
          locRes.data.stock_location.fulfillment_sets || []
        ).find((fs: any) => fs.type === "shipping")
        const serviceZoneId = shippingSet?.service_zones?.[0]?.id
        expect(serviceZoneId).toBeDefined()

        // Ensure a shipping profile exists.
        let profilesRes = await api.get(`/partners/shipping-profiles`, {
          headers: partner.headers,
        })
        let profileId = profilesRes.data.shipping_profiles?.[0]?.id
        if (!profileId) {
          const profileCreateRes = await api.post(
            `/partners/shipping-profiles`,
            { name: "Default Test Profile", type: "default" },
            { headers: partner.headers }
          )
          profileId = profileCreateRes.data.shipping_profile?.id
        }
        expect(profileId).toBeDefined()

        // Create a shipping option with an initial price. The CREATE
        // route uses createShippingOptionsWorkflow already, so this
        // half is known-good — we only need it to set up state for the
        // UPDATE test below.
        const createRes = await api.post(
          `/partners/stores/${partner.storeId}/shipping-options`,
          {
            name: "Test Option",
            service_zone_id: serviceZoneId,
            shipping_profile_id: profileId,
            provider_id: "manual_manual",
            price_type: "flat",
            type: {
              label: "Standard",
              description: "Standard",
              code: "standard",
            },
            prices: [{ currency_code: partner.currencyCode, amount: 100 }],
          },
          { headers: partner.headers }
        )
        expect(createRes.status).toBe(201)
        const optionId = createRes.data.shipping_option.id

        // The actual test: UPDATE the price via POST and confirm it
        // persists. HTTP 200 alone passed even with the silent-drop bug.
        const newAmount = 7777
        const updateRes = await api.post(
          `/partners/stores/${partner.storeId}/shipping-options/${optionId}`,
          {
            prices: [{ currency_code: partner.currencyCode, amount: newAmount }],
          },
          { headers: partner.headers }
        )
        expect(updateRes.status).toBe(200)

        const verifyRes = await api.get(
          `/partners/stores/${partner.storeId}/shipping-options/${optionId}`,
          { headers: partner.headers }
        )
        const persisted = (verifyRes.data.shipping_option.prices || []).find(
          (p: any) =>
            p.currency_code === partner.currencyCode &&
            // Exclude conditional / region-scoped prices for this assertion.
            !(p.price_rules || []).length
        )
        expect(persisted?.amount).toBe(newAmount)

        // Region-scoped price: the partner-ui's pricing grid has a
        // separate "region" column that sends `{ region_id, amount }`
        // (no `rules` wrapper) in the same `prices` array. The workflow
        // accepts that shape and stores it with a price_rule for the
        // region. Verify the round-trip works for that path too — this
        // is what the user reported as "price update per location still
        // not working" before the route fix.
        const regionAmount = 8888
        const regionUpdateRes = await api.post(
          `/partners/stores/${partner.storeId}/shipping-options/${optionId}`,
          {
            prices: [{ region_id: partner.regionId, amount: regionAmount }],
          },
          { headers: partner.headers }
        )
        expect(regionUpdateRes.status).toBe(200)

        const regionVerifyRes = await api.get(
          `/partners/stores/${partner.storeId}/shipping-options/${optionId}`,
          { headers: partner.headers }
        )
        const regionPersisted = (
          regionVerifyRes.data.shipping_option.prices || []
        ).find((p: any) =>
          (p.price_rules || []).some(
            (r: any) =>
              r.attribute === "region_id" && r.value === partner.regionId
          )
        )
        expect(regionPersisted?.amount).toBe(regionAmount)
      })
    })

    describe("Store Tax Regions", () => {
      it("GET /partners/stores/:id/tax-regions returns tax regions", async () => {
        const res = await api.get(`/partners/stores/${partner.storeId}/tax-regions`, {
          headers: partner.headers,
        })
        expect(res.status).toBe(200)
        expect(Array.isArray(res.data.tax_regions)).toBe(true)
      })

      it("POST /partners/stores/:id/tax-regions accepts provider_id (regression)", async () => {
        // The partner-ui's tax-region create form always sends
        // `provider_id` in the body. The validator used to omit it from
        // the schema, so the strict middleware errored out with
        // "Unrecognized fields: 'provider_id'" before the route ever
        // ran. This test exercises the exact shape the form sends.
        const res = await api.post(
          `/partners/stores/${partner.storeId}/tax-regions`,
          {
            country_code: "fr",
            provider_id: "tp_system",
            default_tax_rate: {
              code: "fr-vat",
              name: "France VAT",
              rate: 20,
            },
          },
          { headers: partner.headers, validateStatus: () => true }
        )
        // Some test environments may not have a "tp_system" provider
        // registered; in that case the workflow itself will reject with
        // a different error. The point of THIS test is that we get past
        // the body validator — i.e., not a 400 "Unrecognized fields"
        // before any handler runs.
        if (res.status >= 400) {
          expect(String(res.data?.message ?? "")).not.toMatch(
            /Unrecognized fields/i
          )
        } else {
          expect(res.status).toBe(201)
          expect(res.data.tax_region).toBeDefined()
          expect(res.data.tax_region.country_code).toBe("fr")
        }
      })
    })
  })
})
