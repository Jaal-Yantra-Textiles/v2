/**
 * The unified copy of an inventory order or a design work order is stamped with
 * its SOURCE's currency when it is made. It used to take the house store's
 * default (EUR) when the source named none at that moment, so a rupee job read
 * in euros everywhere the copy is shown (#342, #2263).
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import {
  collateRunsIntoWorkOrder,
  projectRunToUnifiedOrder,
} from "../../src/workflows/production-runs/dual-write-unified-run-order"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(90 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const read = async (entity: string, id: string, fields: string[]) => {
    const { data } = await (getContainer().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
      entity,
      fields,
      filters: { id },
    })
    return data[0]
  }

  /** What the admin and partner screens read: the core order and its typed row. */
  const stamped = async (orderId: string) => {
    const order = await read("order", orderId, ["id", "currency_code", "metadata", "region.currency_code"])
    const rows = await (getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any).raw(
      `select currency_code from work_order where id = ?`,
      [orderId]
    )
    return { order: order.currency_code, row: rows.rows[0]?.currency_code, assumed: order.metadata.currency_assumed, region: order.region.currency_code }
  }

  beforeEach(async () => {
    // As on the live site: the house store sells in euros by default.
    const c = getContainer()
    const [store] = await c.resolve(Modules.STORE).listStores({}, { take: 1 })
    const region = await c.resolve(Modules.REGION).createRegions({ name: "Europe", currency_code: "eur", countries: [] })
    await c.resolve(Modules.STORE).updateStores(store.id, {
      default_region_id: region.id,
      supported_currencies: [{ currency_code: "eur", is_default: true }],
    })
  })

  it("an inventory order's copy carries the order's currency, stated or not", async () => {
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    const item = await api.post("/admin/inventory-items", { title: "Raw Cotton", sku: `RAW-${Date.now()}` }, admin)
    const location = await api.post("/admin/stock-locations", { name: "Main Warehouse" }, admin)
    const copyOf = async (extra: Record<string, unknown>) => {
      const res = await api.post(
        "/admin/inventory-orders",
        {
          order_lines: [{ inventory_item_id: item.data.inventory_item.id, quantity: 2, price: 100 }],
          quantity: 2,
          total_price: 200,
          status: "Pending",
          expected_delivery_date: new Date().toISOString(),
          order_date: new Date().toISOString(),
          shipping_address: {},
          stock_location_id: location.data.stock_location.id,
          ...extra,
        },
        admin
      )
      return stamped((await read("inventory_orders", res.data.inventoryOrder.id, ["id", "order.id"])).order.id)
    }
    expect(await copyOf({})).toEqual({ order: "inr", row: "inr", assumed: false, region: "eur" })
    expect(await copyOf({ currency_code: "aud" })).toEqual({ order: "aud", row: "aud", assumed: false, region: "eur" })
  })

  it("a run's copy takes the run's currency, then its design's, then rupees", async () => {
    const c = getContainer()
    const run = async (runCurrency: string | null, designCurrency: string | null) => {
      const design = await (c.resolve("design") as any).createDesigns({
        name: "Block print shirt",
        description: "Sample",
        design_type: "Original",
        status: "Approved",
        priority: "Medium",
        cost_currency: designCurrency,
      })
      return (c.resolve("production_runs") as any).createProductionRuns({
        design_id: design.id,
        quantity: 2,
        partner_cost_estimate: 100,
        cost_type: "per_unit",
        cost_currency: runCurrency,
        snapshot: { design: { name: "Block print shirt" } },
        captured_at: new Date(),
      })
    }
    const alone = async (r: any) => (await stamped((await projectRunToUnifiedOrder(c as any, r.id)).unified_order_id!)).order
    expect(await alone(await run("aud", "usd"))).toBe("aud")
    expect(await alone(await run(null, "aud"))).toBe("aud")
    expect(await alone(await run(null, null))).toBe("inr")

    const together = async (...runs: any[]) => (await stamped((await collateRunsIntoWorkOrder(c as any, runs)).unified_order_id!)).order
    expect(await together(await run("aud", null), await run(null, "aud"))).toBe("aud")
    // Two currencies on one order: no single answer, but never the store's.
    expect(await together(await run("aud", null), await run("usd", null))).toBe("inr")
  })
})
