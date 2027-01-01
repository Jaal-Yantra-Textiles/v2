/**
 * A run's issued material is SET ASIDE at the partner's location while the
 * run is live, and released when it is used, finished or cancelled.
 *
 * The prod case, 2026-12-01: Bharani Naturals held 10 blank linen scarves; a
 * painting run was sent for 5 of them. Bharani still showed all 10 available,
 * so nothing on screen said half the shelf was already promised.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("run materials are set aside at the partner's location", () => {
    let adminHeaders: any

    const post = async (url: string, body: any, cfg?: any) => {
      try {
        return await api.post(url, body, cfg ?? adminHeaders)
      } catch (err: any) {
        throw new Error(
          `POST ${url} failed: ${err?.response?.status} ${JSON.stringify(err?.response?.data)}`
        )
      }
    }

    const levelAt = async (itemId: string, locationId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "inventory_level",
        fields: ["stocked_quantity", "reserved_quantity"],
        filters: { inventory_item_id: itemId, location_id: locationId },
      })
      return {
        stocked: Number(data?.[0]?.stocked_quantity ?? 0),
        reserved: Number(data?.[0]?.reserved_quantity ?? 0),
      }
    }

    /** Subscribers run after the request returns — wait for the level to settle. */
    const settled = async (
      itemId: string,
      locationId: string,
      expected: { stocked: number; reserved: number }
    ) => {
      let last = await levelAt(itemId, locationId)
      for (let i = 0; i < 40; i++) {
        if (last.stocked === expected.stocked && last.reserved === expected.reserved) {
          return last
        }
        await new Promise((r) => setTimeout(r, 250))
        last = await levelAt(itemId, locationId)
      }
      return last
    }

    /** Partner with its own bench holding 10 scarves; a design that uses them; a live run. */
    const seed = async () => {
      const unique = Date.now() + Math.floor(Math.random() * 1000)
      const email = `run-hold-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD }, {})
      const login = await post("/auth/partner/emailpass", { email, password: PASSWORD }, {})
      const partner = await post(
        "/partners",
        {
          name: `Run Hold ${unique}`,
          handle: `run-hold-${unique}`,
          admin: { email, first_name: "R", last_name: "H" },
        },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      const partnerId = partner.data.partner.id as string

      const bench = (await post("/admin/stock-locations", { name: `Bench ${unique}` })).data
        .stock_location.id as string
      await post("/admin/location-ownership", { stock_location_id: bench, is_core: false })
      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await link.create([
        {
          [PARTNER_MODULE]: { partner_id: partnerId },
          [Modules.STOCK_LOCATION]: { stock_location_id: bench },
        },
      ])

      const item = (
        await post("/admin/inventory-items", { title: "Linen scarf", sku: `scarf-${unique}` })
      ).data.inventory_item.id as string
      await post(`/admin/inventory-items/${item}/location-levels`, {
        location_id: bench,
        stocked_quantity: 10,
      })

      const design = await post("/admin/designs", {
        name: `Painted scarf ${unique}`,
        description: "x",
        design_type: "Original",
        status: "Approved",
        priority: "Medium",
      })
      const designId = design.data.design.id as string
      await post(`/admin/designs/${designId}/inventory`, { inventoryIds: [item] })

      const run = await post("/admin/production-runs", {
        design_id: designId,
        partner_id: partnerId,
        quantity: 5,
      })
      const runId = run.data.production_run.id as string
      const runService: any = getContainer().resolve("production_runs")
      await runService.updateProductionRuns({ id: runId, status: "sent_to_partner" })

      return { bench, item, runId }
    }

    const allocate = (runId: string, item: string, bench: string) =>
      post(`/admin/production-runs/${runId}`, {
        materials: [{ inventory_item_id: item, planned_quantity: 5, location_id: bench }],
      })

    beforeAll(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("sets 5 of 10 aside when the run is allocated, and frees them on cancel", async () => {
      const { bench, item, runId } = await seed()
      expect(await levelAt(item, bench)).toEqual({ stocked: 10, reserved: 0 })

      const res = await allocate(runId, item, bench)
      expect(res.data.material_hold).toMatch(/set aside 5/)
      expect(await levelAt(item, bench)).toEqual({ stocked: 10, reserved: 5 })

      // Allocating again is a no-op, not a second hold.
      await allocate(runId, item, bench)
      expect(await levelAt(item, bench)).toEqual({ stocked: 10, reserved: 5 })

      await post(`/admin/production-runs/${runId}/cancel`, { reason: "test" })
      expect(await settled(item, bench, { stocked: 10, reserved: 0 })).toEqual({
        stocked: 10,
        reserved: 0,
      })
    })

    it("using the material takes it off stock and releases the hold — never both", async () => {
      const { bench, item, runId } = await seed()
      await allocate(runId, item, bench)
      expect(await levelAt(item, bench)).toEqual({ stocked: 10, reserved: 5 })

      const runService: any = getContainer().resolve("production_runs")
      await runService.updateProductionRuns({ id: runId, status: "in_progress" })

      const res = await post(`/admin/production-runs/${runId}/complete`, {
        produced_quantity: 5,
        partner_cost_estimate: 1300,
        cost_type: "per_unit",
        consumptions: [
          {
            inventory_item_id: item,
            quantity: 5,
            quantity_basis: "total",
            unit_cost: 450,
            unit_of_measure: "Piece",
            location_id: bench,
          },
        ],
      })
      expect(res.status).toBe(200)

      // 10 on the shelf, 5 painted: 5 left, all of them free.
      expect(await settled(item, bench, { stocked: 5, reserved: 0 })).toEqual({
        stocked: 5,
        reserved: 0,
      })
    })
  })
})
