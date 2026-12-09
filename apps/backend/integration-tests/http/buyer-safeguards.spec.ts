import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { IRegionModuleService } from "@medusajs/types"

import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import {
  createTestCustomer,
  getCustomerAuthHeaders,
  getTestCustomerCredentials,
} from "../helpers/create-customer"
import { setupCheckoutInfrastructure } from "../helpers/setup-checkout-infrastructure"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { ORDER_APPROVAL_MODULE } from "../../src/modules/order-approval"
import { PARTNER_MODULE } from "../../src/modules/partner"

jest.setTimeout(120 * 1000)

const DAY = 24 * 60 * 60 * 1000
// A 1×1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
)

/**
 * #2732 buyer safeguards:
 *  - a made-to-order cart asks for the "no change of mind" tick; the server
 *    records it with its own timestamp (cart metadata → order on completion);
 *  - a buyer can report transit damage / a mismatch with photos within 7 days
 *    of delivery; we are alerted; an admin accepts or declines it.
 *
 * One `it`: the shared runner resets the customer key session and carts
 * between `it` blocks (see design-order-approval.spec.ts).
 */
setupSharedTestSuite(() => {
  describe("buyer safeguards (#2732)", () => {
    let adminHeaders: { headers: Record<string, string> }
    let customerHeaders: { headers: Record<string, string> }
    let designId: string
    let regionId: string
    let locationId: string

    const { api, getContainer } = getSharedTestEnv()

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)

      const regionsRes = await api.get("/admin/regions", adminHeaders)
      if (regionsRes.data.regions?.length > 0) {
        regionId = regionsRes.data.regions[0].id
      } else {
        const region = await (container.resolve(Modules.REGION) as IRegionModuleService).createRegions({
          name: "Safeguard Test Region",
          currency_code: "usd",
          countries: ["us"],
        })
        regionId = region.id
      }

      const designRes = await api.post(
        "/admin/designs",
        {
          name: `Safeguard Design ${Date.now()}`,
          description: "safeguard test",
          design_type: "Original",
          status: "Commerce_Ready",
          priority: "Medium",
          estimated_cost: 250,
        },
        adminHeaders
      )
      designId = designRes.data.design.id
      const infra: any = await setupCheckoutInfrastructure(container, regionId)
      locationId =
        infra?.stockLocation?.id ||
        (await (container.resolve(Modules.STOCK_LOCATION) as any).listStockLocations({}, { take: 1 }))[0]?.id

      const { customer } = await createTestCustomer(container)
      customerHeaders = await getCustomerAuthHeaders()
      await (container.resolve(ContainerRegistrationKeys.LINK) as any)
        .create({
          [DESIGN_MODULE]: { design_id: designId },
          [Modules.CUSTOMER]: { customer_id: customer.id },
        })
        .catch(() => {})
    })

    it("records the made-to-order tick, and takes a claim only inside the 7-day window", async () => {
      process.env.BACKEND_URL = process.env.BACKEND_URL || "http://localhost:9000"
      const container = getContainer()
      const credentials = getTestCustomerCredentials()

      // ── Made-to-order tick ───────────────────────────────────────────────
      const cartId = (await api.post("/store/carts", { region_id: regionId }, customerHeaders)).data.cart.id
      const terms = (path = "") => api.get(`/store/carts/${cartId}/made-to-order-terms${path}`, customerHeaders)
      const tick = (body: any) =>
        api.post(`/store/carts/${cartId}/made-to-order-terms`, body, customerHeaders).catch((e: any) => e.response)

      // A cart of nothing made to order does not ask.
      expect((await terms()).data.made_to_order_terms.required).toBe(false)

      const checkout = await api.post(
        `/store/custom/designs/${designId}/checkout`,
        { cart_id: cartId, currency_code: "usd" },
        customerHeaders
      )
      expect(checkout.status).toBe(200)
      const before = (await terms()).data.made_to_order_terms
      expect(before).toEqual(expect.objectContaining({ required: true, accepted: false }))
      expect(before.text).toMatch(/change of mind|changed my mind/)

      expect((await tick({ accepted: false })).status).toBe(400)
      const t0 = Date.now()
      // A client cannot supply its own timestamp.
      expect((await tick({ accepted: true, accepted_at: "1999-01-01T00:00:00Z" })).status).toBe(400)
      const ticked = await tick({ accepted: true })
      expect(ticked.status).toBe(200)
      expect(ticked.data.made_to_order_terms.accepted).toBe(true)
      // The server's clock, not the client's.
      expect(new Date(ticked.data.made_to_order_terms.accepted_at).getTime()).toBeGreaterThanOrEqual(t0 - 5000)

      // Read the row back.
      const cartModule: any = container.resolve(Modules.CART)
      const stored = await cartModule.retrieveCart(cartId)
      expect(stored.metadata.made_to_order_terms).toEqual(
        expect.objectContaining({ accepted: true, version: before.version })
      )

      // ── An order to claim against ───────────────────────────────────────
      await api.post(
        `/store/carts/${cartId}`,
        {
          email: credentials.email,
          shipping_address: {
            first_name: "Test",
            last_name: "Customer",
            address_1: "123 Main St",
            city: "New York",
            postal_code: "10001",
            country_code: "us",
          },
        },
        customerHeaders
      )
      const conv = await api.post(
        `/admin/designs/orders/${checkout.data.line_item_id}/convert`,
        { payment_mode: "cod" },
        adminHeaders
      )
      const orderId = conv.data.design_order_conversion.order_id as string
      expect(orderId).toBeTruthy()

      const fileClaim = (fields: Record<string, string>, photos = 1) => {
        const form = new FormData()
        for (const [k, v] of Object.entries(fields)) form.append(k, v)
        for (let i = 0; i < photos; i++) {
          form.append("photos", new Blob([PNG], { type: "image/png" }), `p${i}.png`)
        }
        return api
          .post(`/store/orders/${orderId}/delivery-claims`, form, customerHeaders)
          .catch((e: any) => e.response)
      }
      const good = {
        kind: "transit_damage",
        description: "The parcel arrived wet and the fabric is stained.",
        email: credentials.email.toUpperCase(),
      }

      // Not delivered yet: closed.
      const notYet = (await api.get(`/store/orders/${orderId}/delivery-claims`, customerHeaders)).data
      expect(notYet.window.open).toBe(false)
      expect((await fileClaim(good)).status).toBe(400)

      // Delivered 3 days ago.
      const fulfillment: any = container.resolve(Modules.FULFILLMENT)
      const f = await fulfillment.createFulfillment({
        location_id: locationId,
        provider_id: "manual_manual",
        delivery_address: { first_name: "Test", address_1: "123 Main St", city: "New York", country_code: "us" },
        items: [],
        labels: [],
        order: {},
        delivered_at: new Date(Date.now() - 3 * DAY),
      })
      await (container.resolve(ContainerRegistrationKeys.LINK) as any).create({
        [Modules.ORDER]: { order_id: orderId },
        [Modules.FULFILLMENT]: { fulfillment_id: f.id },
      })
      const open = (await api.get(`/store/orders/${orderId}/delivery-claims`, customerHeaders)).data
      expect(open.window.open).toBe(true)

      // Refusals: change of mind, wrong email, no photo.
      expect((await fileClaim({ ...good, kind: "changed_mind" })).status).toBe(400)
      expect((await fileClaim({ ...good, email: "someone-else@example.com" })).status).toBe(400)
      expect((await fileClaim(good, 0)).status).toBe(400)

      const filed = await fileClaim(good, 2)
      expect(filed.status).toBe(201)
      const claimId = filed.data.delivery_claim.id

      // Read the row back.
      const svc: any = container.resolve(ORDER_APPROVAL_MODULE)
      const [row] = await svc.listDeliveryClaims({ id: claimId })
      expect(row).toEqual(
        expect.objectContaining({ order_id: orderId, kind: "transit_damage", status: "open" })
      )
      expect(row.photos).toHaveLength(2)
      expect(row.contact_email).toBe(credentials.email.toLowerCase())

      // We were alerted on the feed.
      const feed = await container.resolve(Modules.NOTIFICATION).listNotifications({ channel: "feed" }, { take: 200 })
      expect(
        feed.find(
          (n: any) => n.data?.metadata?.kind === "delivery_claim_filed" && n.data?.metadata?.delivery_claim_id === claimId
        )
      ).toBeTruthy()

      // Admin: sees it with the window; declining needs a note; resolving is once.
      const adminView = (await api.get(`/admin/orders/${orderId}/delivery-claims`, adminHeaders)).data
      expect(adminView.delivery_claims.map((c: any) => c.id)).toEqual([claimId])
      expect(adminView.window.open).toBe(true)
      const resolve = (body: any) =>
        api.post(`/admin/delivery-claims/${claimId}`, body, adminHeaders).catch((e: any) => e.response)
      expect((await resolve({ status: "declined" })).status).toBe(400)
      const accepted = await resolve({ status: "accepted", note: "Replacement from Sharlho" })
      expect(accepted.status).toBe(200)
      expect(accepted.data.delivery_claim.status).toBe("accepted")
      expect((await resolve({ status: "declined", note: "x" })).status).toBe(400)

      // Eight days after delivery: closed.
      const knex: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await knex("fulfillment").where({ id: f.id }).update({ delivered_at: new Date(Date.now() - 8 * DAY) })
      expect((await api.get(`/store/orders/${orderId}/delivery-claims`, customerHeaders)).data.window.open).toBe(false)
      expect((await fileClaim(good)).status).toBe(400)

      // ── Order source: read-only GET, staff reference, no clobbering ─────
      await knex.raw(
        `update "order" set metadata = coalesce(metadata,'{}'::jsonb) || '{"keep_me":"yes"}'::jsonb where id = ?`,
        [orderId]
      )
      const src = (await api.get(`/admin/orders/${orderId}/source`, adminHeaders)).data
      expect(src.source).toEqual(expect.objectContaining({ kind: "jyt_store", jyt_brought: true }))
      expect((await api.post(`/admin/orders/${orderId}/source`, {}, adminHeaders).catch((e: any) => e.response)).status).toBe(400)
      const ref = await api.post(`/admin/orders/${orderId}/source`, { name: "Rune (Melbourne)", note: "friend" }, adminHeaders)
      expect(ref.data.source.via).toBe("reference")
      const [{ metadata }] = (await knex.raw(`select metadata from "order" where id = ?`, [orderId])).rows
      expect(metadata.keep_me).toBe("yes")
      expect(metadata.made_to_order_terms).toEqual(expect.objectContaining({ accepted: true }))
      expect(metadata.acquisition.reference.name).toBe("Rune (Melbourne)")
      // convert's own marker is untouched.
      expect(metadata.source).toBe("design-order-convert")
      expect((await api.get(`/admin/orders/${orderId}/source`, adminHeaders)).data.recorded).toBe(true)

      // ── Onboarded by JYT: on by default, staff can switch it off ─────────
      const partners: any = container.resolve(PARTNER_MODULE)
      const partner = await partners.createPartners({ name: "Safeguard Maker", handle: `safeguard-maker-${Date.now()}` })
      expect((await partners.retrievePartner(partner.id)).onboarded_by_jyt).toBe(true)
      await api.put(`/admin/partners/${partner.id}`, { onboarded_by_jyt: false }, adminHeaders)
      expect((await partners.retrievePartner(partner.id)).onboarded_by_jyt).toBe(false)
    })
  })
})
