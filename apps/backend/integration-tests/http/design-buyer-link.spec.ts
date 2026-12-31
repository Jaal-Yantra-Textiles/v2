import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { IRegionModuleService } from "@medusajs/types"
import { createOrderWorkflow } from "@medusajs/medusa/core-flows"

import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { linkDesignBuyerFromOrder } from "../../src/workflows/designs/link-design-buyer-from-order"
import designCustomerLink from "../../src/links/design-customer-link"
import { DESIGN_MODULE } from "../../src/modules/designs"

jest.setTimeout(120 * 1000)

/**
 * The buyer of a design order owns the design (founder 2026-12-05) — the
 * design ↔ customer link is how production emails find their recipient, and
 * Lars's order #5022 never wrote it. Needs a booted runtime: link entryPoints
 * are empty in a unit test.
 */
setupSharedTestSuite(() => {
  describe("design buyer link from an order", () => {
    let adminHeaders: { headers: Record<string, string> }
    let regionId: string
    const { api, getContainer } = getSharedTestEnv()

    const makeDesign = async (name: string) => {
      const res = await api.post(
        "/admin/designs",
        { name, description: "buyer-link spec", design_type: "Custom", status: "Approved", priority: "Medium" },
        adminHeaders
      )
      expect(res.status).toBe(201)
      return res.data.design.id as string
    }
    const makeCustomer = async (tag: string) => {
      const customers: any = getContainer().resolve(Modules.CUSTOMER)
      const c = await customers.createCustomers({ email: `buyer-${tag}-${Date.now()}@jyt.test`, first_name: tag })
      return c.id as string
    }
    const makeOrder = async (customerId: string | undefined, designIds: string[]) => {
      const { result: order }: any = await createOrderWorkflow(getContainer()).run({
        input: {
          is_draft_order: true,
          status: "draft",
          no_notification: true,
          region_id: regionId,
          currency_code: "inr",
          customer_id: customerId,
          items: designIds.map((design_id, i) => ({
            title: `Item ${i}`, quantity: 1, unit_price: 100, metadata: { design_id },
          })) as any,
        } as any,
      })
      return order.id as string
    }
    const ownersOf = async (designId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: designCustomerLink.entryPoint,
        fields: ["customer_id"],
        filters: { design_id: designId },
      })
      return (data || []).map((r: any) => r.customer_id)
    }

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)
      const regions = await api.get("/admin/regions", adminHeaders)
      if (regions.data.regions?.length) regionId = regions.data.regions[0].id
      else {
        const rs = container.resolve(Modules.REGION) as IRegionModuleService
        regionId = (await rs.createRegions({ name: "Buyer Link Region", currency_code: "inr", countries: ["in"] })).id
      }
    })

    beforeEach(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("attaches the order's customer to designs with no owner — preview first, then apply, idempotent", async () => {
      const buyer = await makeCustomer("rune")
      const a = await makeDesign(`Kethiya trouser ${Date.now()}`)
      const b = await makeDesign(`Denim trouser ${Date.now()}`)
      const orderId = await makeOrder(buyer, [a, b])

      const run = async (dry_run: boolean) => {
        const res = await api.post(
          "/admin/ops/maintenance-jobs/link-design-buyers-from-orders/run",
          { dry_run, params: { order_ids: orderId } },
          adminHeaders
        )
        expect(res.status).toBeLessThan(300)
        return res.data.result
      }

      const preview = await run(true)
      expect(preview.changes.map((c: any) => c.id).sort()).toEqual([a, b].sort())
      expect(await ownersOf(a)).toEqual([]) // preview wrote nothing

      const applied = await run(false)
      expect(applied.applied).toBe(true)
      expect(await ownersOf(a)).toEqual([buyer])
      expect(await ownersOf(b)).toEqual([buyer])

      const again = await run(false)
      expect(again.changes).toHaveLength(0)
      expect(await ownersOf(a)).toEqual([buyer])
    })

    it("never reassigns a design that already has an owner, and skips an order with no customer", async () => {
      const owner = await makeCustomer("owner")
      const other = await makeCustomer("other")
      const d = await makeDesign(`Owned design ${Date.now()}`)
      const remoteLink: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await remoteLink.create({ [DESIGN_MODULE]: { design_id: d }, [Modules.CUSTOMER]: { customer_id: owner } })

      const r = await linkDesignBuyerFromOrder(getContainer(), await makeOrder(other, [d]))
      expect(r.link).toEqual([])
      expect(r.owned_by_other).toEqual([{ design_id: d, customer_id: owner }])
      expect(await ownersOf(d)).toEqual([owner])

      const free = await makeDesign(`No-buyer design ${Date.now()}`)
      const none = await linkDesignBuyerFromOrder(getContainer(), await makeOrder(undefined, [free]))
      expect(none.skipped_reason).toBe("no_customer")
      expect(await ownersOf(free)).toEqual([])
    })
  })
})
