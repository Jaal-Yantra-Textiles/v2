/**
 * ADVERSARIAL round 2 — a dedicated store's own emails (#3105).
 *
 * The process plays the store (`JYT_INSTANCE_PROFILE=store`) as the builder's
 * spec does. Each test asserts what SHOULD happen; a bug is an it.todo naming
 * the file:line, its repro kept as it.skip.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/adversarial-store-emails-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createOrderWorkflow } from "@medusajs/medusa/core-flows"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { EMAIL_TEMPLATES_MODULE } from "../../src/modules/email_templates"
import { STORE_EMAIL_TEMPLATE_KEYS } from "../../src/lib/store-email-templates"
import { PARTNER_MODULE } from "../../src/modules/partner"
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
  describe("adversarial: a dedicated store's emails", () => {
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


    /** Place an order on the store and return the order-placed email the buyer got. */
    const orderPlacedEmail = async () => {
      const email = `buyer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`
      const { result: order }: any = await createOrderWorkflow(container()).run({
        input: {
          status: "pending",
          email,
          region_id: seller.regionId,
          sales_channel_id: seller.salesChannelId,
          currency_code: seller.currencyCode,
          items: [{ title: "Silk top", quantity: 1, unit_price: 8000 }] as any,
          shipping_address: { first_name: "Asha", last_name: "K", address_1: "1 Test St", city: "Mumbai", postal_code: "400001", country_code: seller.countryCode },
        } as any,
      })
      await orderPlacedHandler({ event: { data: { id: order.id } }, container: container() } as any)
      return (await findEmail(email, "order-placed"))?.data as any
    }

    it("a store name carrying HTML is shown as text, never as markup, in the email body", async () => {
      asStore()
      await installStoreEmailTemplates(container())
      const partners: any = container().resolve(PARTNER_MODULE)
      const before = (await partners.retrievePartner(seller.partnerId)).name
      await partners.updatePartners({ id: seller.partnerId, name: `Asha <img src=x onerror=alert(1)> Silks` })
      __resetStoreEmailBranding()
      try {
        const data = await orderPlacedEmail()
        expect(data).toBeTruthy()
        expect(data._template_html_content).not.toContain("<img src=x onerror")
        expect(data._template_html_content).toContain("Asha")
      } finally {
        await partners.updatePartners({ id: seller.partnerId, name: before })
        __resetStoreEmailBranding()
      }
    })

    it("with no seller configured and no support address, emails fall back to the shop's own name — never JYT — and reply to nobody rather than JYT", async () => {
      asStore()
      await installStoreEmailTemplates(container())
      const saved = { p: process.env.JYT_LINK_PARTNER_ID, s: process.env.STORE_SUPPORT_EMAIL, u: process.env.JYT_LINK_STOREFRONT_URL }
      delete process.env.JYT_LINK_PARTNER_ID
      delete process.env.STORE_SUPPORT_EMAIL
      delete process.env.JYT_LINK_STOREFRONT_URL
      __resetStoreEmailBranding()
      try {
        const brand = await storeEmailBranding(container())
        const data = await orderPlacedEmail()
        // eslint-disable-next-line no-console
        console.log(`[adversarial] fallback brand name "${brand.name}", reply_to ${JSON.stringify(data?._template_reply_to ?? null)}, url ${brand.url}`)
        expect(brand.name).not.toMatch(JYT_WORDS)
        expect(data._template_html_content).not.toMatch(JYT_WORDS)
        expect(String(data._template_reply_to ?? "")).not.toMatch(JYT_WORDS)
      } finally {
        process.env.JYT_LINK_PARTNER_ID = saved.p
        process.env.STORE_SUPPORT_EMAIL = saved.s
        process.env.JYT_LINK_STOREFRONT_URL = saved.u
        __resetStoreEmailBranding()
      }
    })

    it("a row the shop wrote that fakes the set's metadata.source is never replaced", async () => {
      asStore()
      await templates().createEmailTemplates({
        name: "Ours, with a copied stamp",
        template_key: "order-canceled",
        subject: "Our own cancel mail",
        html_content: "<p>ours</p>",
        from: "",
        template_type: "order",
        locale: "en",
        metadata: { source: "store-email-templates", version: 0 },
      })
      await installStoreEmailTemplates(container(), { updateUntouched: true })
      const row = await rowFor("order-canceled")
      expect([row.subject, row.html_content]).toEqual(["Our own cancel mail", "<p>ours</p>"])
      expect(await templates().listEmailTemplates({ template_key: "order-canceled" })).toHaveLength(1)
    })

    it.todo(
      'BUG: an email template the shop deleted comes back within 10 minutes and starts sending again — the install reads live rows only, so a soft-deleted key looks missing and is re-created. src/lib/store-email-templates/install.ts:73 (listEmailTemplates without withDeleted)'
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("an email the shop deleted stays deleted: the 10-minute install does not bring it back", async () => {
      asStore()
      await installStoreEmailTemplates(container())
      const row = await rowFor("order-canceled")
      await templates().softDeleteEmailTemplates([row.id])
      const again: any = await installStoreEmailTemplates(container())
      const live = await templates().listEmailTemplates({ template_key: "order-canceled" })
      // eslint-disable-next-line no-console
      console.log(`[adversarial] after delete, install created ${JSON.stringify(again.created)}; live rows ${live.length}`)
      expect(again.created).not.toContain("order-canceled")
      expect(live).toHaveLength(0)
    })
  })
})
