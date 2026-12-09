import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { SELLER_TERMS_VERSION, SUPPLY_TERMS_VERSION } from "../../src/lib/seller-terms"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"

jest.setTimeout(120 * 1000)

/**
 * #2732 — "Making and supplying for JYT": a second terms document, asked only
 * of partners JYT sends work to, accepted separately from the seller terms.
 */
setupSharedTestSuite(() => {
  describe("supply terms for partners who make for JYT (#2732)", () => {
    async function partner(unique: number) {
      const { api } = getSharedTestEnv()
      const email = `supply-terms-${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" })
      const login = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
      const created = await api.post(
        "/partners",
        { name: `Supply ${unique}`, handle: `supply-${unique}`, admin: { email, first_name: "Ravi", last_name: "K" } },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      const relogin = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
      return {
        id: created.data.partner.id as string,
        headers: { headers: { Authorization: `Bearer ${relogin.data.token}` } },
      }
    }

    it("is not asked of a partner with no work from JYT", async () => {
      const { api } = getSharedTestEnv()
      const p = await partner(Date.now())
      const res = await api.get("/partners/details", p.headers)
      expect(res.data.supply_terms).toMatchObject({ kind: "supply", applies: false, needs_acceptance: false })
    })

    it("a maker with a production run accepts it, separately from the seller terms", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const p = await partner(Date.now() + 1)
      const designs: any = getContainer().resolve("design")
      const design = await designs.createDesigns({
        name: "Supply terms test",
        description: "supply terms",
        status: "In_Development",
        product_type: "jacket",
      })
      await (getContainer().resolve("production_runs") as any).createProductionRuns({
        design_id: design.id,
        partner_id: p.id,
        status: "sent_to_partner",
        run_type: "production",
        quantity: 5,
        snapshot: {},
        captured_at: new Date(),
      })

      const before = await api.get("/partners/details", p.headers)
      expect(before.data.supply_terms).toMatchObject({
        applies: true,
        needs_acceptance: true,
        current_version: SUPPLY_TERMS_VERSION,
        url: "https://www.jaalyantra.com/supply-terms",
      })

      // The seller version is refused for the supply document.
      const wrong = await api
        .post("/partners/terms/accept", { version: SELLER_TERMS_VERSION, accepted: true, kind: "supply" }, p.headers)
        .catch((e: any) => e.response)
      expect(wrong.status).toBe(400)

      const ok = await api.post(
        "/partners/terms/accept",
        { version: SUPPLY_TERMS_VERSION, accepted: true, kind: "supply" },
        p.headers
      )
      expect(ok.data.terms).toMatchObject({ kind: "supply", needs_acceptance: false })

      const after = await api.get("/partners/details", p.headers)
      expect(after.data.supply_terms.needs_acceptance).toBe(false)
      expect(after.data.supply_terms.accepted_version).toBe(SUPPLY_TERMS_VERSION)
      // Seller terms are a different document: this new partner accepted them at sign-up or not, untouched here.
      expect(after.data.terms.accepted_version).toBe(before.data.terms.accepted_version)

      // Older apps send no kind: that still means the seller terms.
      const seller = await api.post("/partners/terms/accept", { version: SELLER_TERMS_VERSION, accepted: true }, p.headers)
      expect(seller.data.terms).toMatchObject({ current_version: SELLER_TERMS_VERSION, needs_acceptance: false })
      const end = await api.get("/partners/details", p.headers)
      expect(end.data.supply_terms.needs_acceptance).toBe(false)
    })

    it("a supplier with only an inventory order is asked too, and gets ONE terms email per version", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const container = getContainer()
      await createAdminUser(container)
      const adminHeaders = await getAuthHeaders(api)
      const p = await partner(Date.now() + 2)
      const orders: any = container.resolve(ORDER_INVENTORY_MODULE)
      const order = await orders.createInventoryOrders({
        quantity: 10,
        total_price: 2000,
        status: "Pending",
        order_date: new Date(),
      })
      await container.resolve(ContainerRegistrationKeys.LINK).create({
        [PARTNER_MODULE]: { partner_id: p.id },
        [ORDER_INVENTORY_MODULE]: { inventory_orders_id: order.id },
      })

      const details = await api.get("/partners/details", p.headers)
      expect(details.data.supply_terms).toMatchObject({ applies: true, needs_acceptance: true })

      const run = (dry_run: boolean) =>
        api.post(
          "/admin/ops/maintenance-jobs/notify-partners-terms/run",
          { dry_run, params: { partner_ids: p.id } },
          adminHeaders
        )
      const preview = await run(true)
      const row = preview.data.result.changes.find((c: any) => c.id === p.id)
      expect(row.note).toBe("would_send")
      expect(row.after.docs).toEqual(expect.arrayContaining([`supply@${SUPPLY_TERMS_VERSION}`]))
      expect(row.after.to).toEqual([expect.stringContaining("supply-terms-")])

      const notifications: any = container.resolve(Modules.NOTIFICATION)
      const before = await notifications.listNotifications({ template: "partner-terms-update" })
      const sent = await run(false)
      expect(sent.data.result.changes.find((c: any) => c.id === p.id).note).toBe("sent")
      const after = await notifications.listNotifications({ template: "partner-terms-update" })
      const mine = after.filter((n: any) => !before.some((b: any) => b.id === n.id))
      expect(mine).toHaveLength(1)
      expect(mine[0].data._template_html_content).toContain("/settings/terms")
      expect(mine[0].data._template_html_content).toContain("Making and supplying for JYT")

      const again = await run(false)
      expect(again.data.result.changes.find((c: any) => c.id === p.id).note).toBe("skipped: already mailed")
      const end = await notifications.listNotifications({ template: "partner-terms-update" })
      expect(end).toHaveLength(after.length)
    })
  })
})
