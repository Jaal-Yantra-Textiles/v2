/**
 * A dedicated store's own emails (#343).
 *
 * The store set ships in the backend image (src/lib/store-email-templates) and
 * is installed on a store instance: every missing key is created, a row that
 * exists is never replaced. Every email then renders with the shop's own name,
 * address and reply-to, and sends from the instance's own address.
 *
 * One process plays the store: `JYT_INSTANCE_PROFILE=store` and
 * `JYT_LINK_PARTNER_ID` (the seller) are set after the fixture is built.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createOrderWorkflow } from "@medusajs/medusa/core-flows"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { EMAIL_TEMPLATES_MODULE } from "../../src/modules/email_templates"
import { STORE_EMAIL_TEMPLATE_KEYS } from "../../src/lib/store-email-templates"
import { __resetStoreEmailBranding, storeEmailBranding } from "../../src/lib/store-email-templates/branding"
import { installStoreEmailTemplates } from "../../src/lib/store-email-templates/install"
import orderPlacedHandler from "../../src/subscribers/order-placed"
import { sendShipmentStatusEmail } from "../../src/workflows/email/workflows/send-shipment-status-email"

jest.setTimeout(240 * 1000)

const ENV_KEYS = ["JYT_INSTANCE_PROFILE", "JYT_LINK_PARTNER_ID", "JYT_LINK_STOREFRONT_URL", "STORE_SUPPORT_EMAIL"] as const
const SAVED = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))
const SHOP = "https://shop.seller.test"
const SUPPORT = "hello@shop.seller.test"
const JYT_WORDS = /jaal\s*yantra|jaalyantra|cicilabel|\bJYT\b/i

setupSharedTestSuite(() => {
  describe("a dedicated store's own emails: installed once, never overwritten, branded as the shop", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()
    const attempt = async (p: Promise<any>) => {
      try {
        const r = await p
        return { status: r.status as number, data: r.data }
      } catch (e: any) {
        return { status: e.response?.status as number, data: e.response?.data }
      }
    }
    const asStore = () => {
      process.env.JYT_INSTANCE_PROFILE = "store"
    }
    const asJyt = () => {
      delete process.env.JYT_INSTANCE_PROFILE
    }
    const templates = () => container().resolve(EMAIL_TEMPLATES_MODULE) as any
    const rowFor = async (key: string) => (await templates().listEmailTemplates({ template_key: key, locale: "en" }))[0]

    /** The notification row IS the evidence: the local provider stores one per send in test. */
    const findEmail = async (to: string, template: string) => {
      const notifications: any = container().resolve(Modules.NOTIFICATION)
      for (let i = 0; i < 25; i++) {
        const rows = await notifications.listNotifications({ to })
        const hit = (rows || []).find((n: any) => n.template === template)
        if (hit) return hit
        await new Promise((r) => setTimeout(r, 200))
      }
      return null
    }

    let seller: QuoteFixture
    let admin: { headers: Record<string, string> }

    beforeAll(async () => {
      seller = await setupQuoteFixture(api(), container)
      await createAdminUser(container())
      admin = await getAuthHeaders(api())
      process.env.JYT_LINK_PARTNER_ID = seller.partnerId
      process.env.JYT_LINK_STOREFRONT_URL = SHOP
      process.env.STORE_SUPPORT_EMAIL = SUPPORT
      __resetStoreEmailBranding()
      // A clean slate for the store set's keys.
      const existing = await templates().listEmailTemplates({ template_key: [...STORE_EMAIL_TEMPLATE_KEYS] })
      if (existing.length) await templates().deleteEmailTemplates(existing.map((r: any) => r.id))
    })

    afterAll(() => {
      for (const k of ENV_KEYS) {
        if (SAVED[k] === undefined) delete process.env[k]
        else process.env[k] = SAVED[k]
      }
    })

    it("on JYT nothing is installed: the route refuses and the job part is a no-op", async () => {
      asJyt()
      const r = await attempt(api().post("/admin/email-templates/sync", {}, admin))
      expect(r.status).toBe(400)
      expect(await installStoreEmailTemplates(container())).toEqual({ ran: false, reason: expect.any(String) })
      expect(await rowFor("order-placed")).toBeUndefined()
    })

    it("a store installs every missing email once; a second run installs nothing; an edited or own row survives", async () => {
      asStore()
      // The shop already wrote its own refund email before the set arrived.
      await templates().createEmailTemplates({
        name: "Our refund mail",
        template_key: "order-refunded",
        subject: "Your money is back",
        html_content: "<p>ours</p>",
        from: "",
        template_type: "payment",
        locale: "en",
      })

      const first = await attempt(api().post("/admin/email-templates/sync", {}, admin))
      expect(first.status).toBe(200)
      expect(first.data.ran).toBe(true)
      const expected = STORE_EMAIL_TEMPLATE_KEYS.filter((k) => k !== "order-refunded").sort()
      expect([...first.data.created].sort()).toEqual(expected)
      expect(first.data.skipped).toEqual([{ template_key: "order-refunded", reason: "own", version: undefined }])

      // Read the rows back: stamped, active, sending from the instance's own address.
      const placed = await rowFor("order-placed")
      expect(placed.is_active).toBe(true)
      expect(placed.from).toBe("")
      expect(placed.metadata).toMatchObject({ source: "store-email-templates", version: 1 })
      expect(placed.html_content).not.toMatch(JYT_WORDS)

      // The shop edits its cancellation email in the admin.
      const canceled = await rowFor("order-canceled")
      const edit = await attempt(
        api().post(`/admin/email-templates/${canceled.id}`, { subject: "Sorry, order {{orderRef order_display_id}} is off" }, admin)
      )
      expect(edit.status).toBe(200)

      const second = await attempt(api().post("/admin/email-templates/sync", { update_untouched: true }, admin))
      expect(second.status).toBe(200)
      expect(second.data.created).toEqual([])
      expect(second.data.updated).toEqual([])
      expect(second.data.skipped).toEqual(
        expect.arrayContaining([
          { template_key: "order-canceled", reason: "edited", version: 1 },
          { template_key: "order-refunded", reason: "own", version: undefined },
          { template_key: "order-placed", reason: "present", version: 1 },
        ])
      )
      expect((await rowFor("order-canceled")).subject).toBe("Sorry, order {{orderRef order_display_id}} is off")
      expect((await rowFor("order-refunded")).subject).toBe("Your money is back")
      expect(await templates().listEmailTemplates({ template_key: "order-placed" })).toHaveLength(1)
    })

    it("#3131 r2: an email the shop deleted stays deleted — the sync and the 10-minute job never bring it back; ?restore= does", async () => {
      asStore()
      expect((await attempt(api().post("/admin/email-templates/sync", {}, admin))).status).toBe(200)
      const canceled = await rowFor("order-canceled")
      expect(canceled).toBeTruthy()

      // The shop deletes its cancellation email in the admin.
      expect((await attempt(api().delete(`/admin/email-templates/${canceled.id}`, admin))).status).toBe(200)
      expect(await templates().listEmailTemplates({ template_key: "order-canceled" })).toHaveLength(0)

      // The admin sync and the job's install both leave it deleted.
      const synced = await attempt(api().post("/admin/email-templates/sync", { update_untouched: true }, admin))
      expect(synced.status).toBe(200)
      expect(synced.data.created).not.toContain("order-canceled")
      expect(synced.data.skipped).toEqual(expect.arrayContaining([{ template_key: "order-canceled", reason: "deleted" }]))
      const job: any = await installStoreEmailTemplates(container())
      expect(job.created).not.toContain("order-canceled")
      expect(await templates().listEmailTemplates({ template_key: "order-canceled" })).toHaveLength(0)

      // Asked for on purpose, it comes back — once.
      const restored = await attempt(api().post("/admin/email-templates/sync?restore=order-canceled", {}, admin))
      expect(restored.status).toBe(200)
      expect(restored.data.created).toEqual(["order-canceled"])
      const live = await templates().listEmailTemplates({ template_key: "order-canceled" })
      expect(live).toHaveLength(1)
      expect(live[0].is_active).toBe(true)
    })

    it("an order on the store sends order-placed in the shop's name, from its own address, replies to the shop", async () => {
      asStore()
      // The runner restores the database before each test: install again, as the job would.
      const installed: any = await installStoreEmailTemplates(container())
      expect(installed.created).toHaveLength(STORE_EMAIL_TEMPLATE_KEYS.length)
      const brand = await storeEmailBranding(container())
      expect(brand.name).not.toBe("Our shop")
      expect(brand.url).toBe(SHOP)

      const email = `buyer-${Date.now()}@example.test`
      const { result: order }: any = await createOrderWorkflow(container()).run({
        input: {
          status: "pending",
          email,
          region_id: seller.regionId,
          sales_channel_id: seller.salesChannelId,
          currency_code: seller.currencyCode,
          items: [{ title: "Silk top", quantity: 1, unit_price: 8000 }] as any,
          shipping_address: {
            first_name: "Asha",
            last_name: "K",
            address_1: "1 Test St",
            city: "Mumbai",
            postal_code: "400001",
            country_code: seller.countryCode,
          },
        } as any,
      })

      await orderPlacedHandler({ event: { data: { id: order.id } }, container: container() } as any)

      const sent = await findEmail(email, "order-placed")
      expect(sent).toBeTruthy()
      const data = sent.data as any
      expect(data._template_processed).toBe(true)
      expect(data._template_subject).toBe(`Thank you for your order #${order.display_id} · ${brand.name}`)
      expect(data._template_html_content).toContain(brand.name)
      expect(data._template_html_content).toContain(SHOP)
      expect(data._template_html_content).toContain("Hi Asha,")
      expect(data._template_html_content).toContain("Silk top")
      expect(data._template_html_content).not.toMatch(JYT_WORDS)
      // Empty sender: the provider uses the instance's RESEND_FROM_EMAIL / MAILJET_FROM_EMAIL.
      expect(data._template_from).toBe("")
      expect(data._template_reply_to).toBe(SUPPORT)

      // Shipped: tracking link, the shop's name, still no JYT.
      const locations: any = container().resolve(Modules.STOCK_LOCATION)
      const locationId =
        seller.locationId || (await locations.createStockLocations({ name: "Shop floor" })).id
      const fulfillment: any = container().resolve(Modules.FULFILLMENT)
      const f = await fulfillment.createFulfillment({
        location_id: locationId,
        provider_id: "manual_manual",
        delivery_address: { first_name: "Asha", address_1: "1 Test St", city: "Mumbai", country_code: seller.countryCode },
        items: [],
        labels: [{ tracking_number: "7D138870718", tracking_url: "https://track.example/7D138870718", label_url: "https://track.example/label" }],
        order: {},
      })
      await (container().resolve(ContainerRegistrationKeys.LINK) as any).create({
        [Modules.ORDER]: { order_id: order.id },
        [Modules.FULFILLMENT]: { fulfillment_id: f.id },
      })
      await sendShipmentStatusEmail(container()).run({ input: { shipment_id: f.id, status: "shipped" } as any })

      const shipped = await findEmail(email, "order-shipment-created")
      expect(shipped).toBeTruthy()
      const s = shipped.data as any
      expect(s._template_subject).toBe(`Your order #${order.display_id} is on its way`)
      expect(s._template_html_content).toContain(brand.name)
      expect(s._template_html_content).toContain("https://track.example/7D138870718")
      expect(s._template_html_content).not.toMatch(JYT_WORDS)
      expect(s._template_reply_to).toBe(SUPPORT)
    })
  })
})
