/**
 * Material ON LOAN to a run: out to the partner, used, the rest comes home.
 *
 * The case (2026-12-01): dye bought for Dharamshala goes to Bharani for one
 * painting run. Bharani uses some; the rest must come back. Before this, the
 * return was a second transfer someone had to remember, with a quantity
 * someone had to work out by hand.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { syncLoanReturns } from "../../src/lib/material-loans"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("material on loan to a run comes back when the run is done", () => {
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

    const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
      let last = await read()
      for (let i = 0; i < 40 && !ok(last); i++) {
        await new Promise((r) => setTimeout(r, 250))
        last = await read()
      }
      return last
    }

    const returnsFor = async (loanId: string) => {
      const service: any = getContainer().resolve("fullfilled_orders")
      return (await service.listGoodsTransfers({ returns_transfer_id: loanId })) as any[]
    }

    const seed = async () => {
      const unique = Date.now() + Math.floor(Math.random() * 1000)
      const email = `loan-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD }, {})
      const login = await post("/auth/partner/emailpass", { email, password: PASSWORD }, {})
      const partner = await post(
        "/partners",
        {
          name: `Loan Partner ${unique}`,
          handle: `loan-partner-${unique}`,
          admin: { email, first_name: "L", last_name: "P" },
        },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      const partnerId = partner.data.partner.id as string

      const home = (await post("/admin/stock-locations", { name: `Home ${unique}` })).data
        .stock_location.id as string
      const bench = (await post("/admin/stock-locations", { name: `Bench ${unique}` })).data
        .stock_location.id as string
      await post("/admin/location-ownership", { stock_location_id: home, is_core: true })
      await post("/admin/location-ownership", { stock_location_id: bench, is_core: false })
      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await link.create([
        {
          [PARTNER_MODULE]: { partner_id: partnerId },
          [Modules.STOCK_LOCATION]: { stock_location_id: bench },
        },
      ])

      const item = (
        await post("/admin/inventory-items", { title: "Indigo dye", sku: `dye-${unique}` })
      ).data.inventory_item.id as string
      await post(`/admin/inventory-items/${item}/location-levels`, {
        location_id: home,
        stocked_quantity: 10,
      })

      const design = await post("/admin/designs", {
        name: `Dyed scarf ${unique}`,
        description: "x",
        design_type: "Original",
        status: "Approved",
        priority: "Medium",
      })
      const run = await post("/admin/production-runs", {
        design_id: design.data.design.id,
        partner_id: partnerId,
        quantity: 5,
      })
      const runId = run.data.production_run.id as string
      const runService: any = getContainer().resolve("production_runs")
      await runService.updateProductionRuns({ id: runId, status: "sent_to_partner" })

      return { home, bench, item, runId }
    }

    beforeAll(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("lend 10 → set aside for the run → use 6 → a draft return of 4 → counted home", async () => {
      const { home, bench, item, runId } = await seed()

      const created = await post("/admin/inventory-transfers", {
        inventory_item_id: item,
        from_location_id: home,
        to_location_id: bench,
        quantity: 10,
        for_production_run_id: runId,
        return_to_origin: true,
      })
      const loanId = created.data.material_transfer.id as string
      expect(created.data.material_transfer).toMatchObject({
        for_production_run_id: runId,
        return_to_origin: true,
        status: "in_transit",
      })
      // Nothing moves on send.
      expect(await levelAt(item, home)).toEqual({ stocked: 10, reserved: 0 })

      await post(`/admin/inventory-transfers/${loanId}/receive`, {})
      expect(await levelAt(item, home)).toEqual({ stocked: 0, reserved: 0 })
      // Counted in at the bench, and set aside for the run it was lent to.
      expect(await levelAt(item, bench)).toEqual({ stocked: 10, reserved: 10 })

      const runService: any = getContainer().resolve("production_runs")
      await runService.updateProductionRuns({ id: runId, status: "in_progress" })
      const done = await post(`/admin/production-runs/${runId}/complete`, {
        produced_quantity: 5,
        partner_cost_estimate: 100,
        cost_type: "per_unit",
        consumptions: [
          {
            inventory_item_id: item,
            quantity: 6,
            quantity_basis: "total",
            unit_cost: 50,
            unit_of_measure: "Liter",
            location_id: bench,
          },
        ],
      })
      expect(done.status).toBe(200)

      // 6 used: 4 left at the bench, no longer set aside.
      expect(
        await until(
          () => levelAt(item, bench),
          (v) => v.stocked === 4 && v.reserved === 0
        )
      ).toEqual({ stocked: 4, reserved: 0 })

      // The trip home is drafted for exactly what is left — and moves nothing.
      const returns = await until(
        () => returnsFor(loanId),
        (rows) => rows.length === 1 && Number(rows[0].quantity) === 4
      )
      expect(returns).toHaveLength(1)
      expect(returns[0]).toMatchObject({
        status: "draft",
        from_location_id: bench,
        to_location_id: home,
        inventory_item_id: item,
      })
      expect(Number(returns[0].quantity)).toBe(4)
      expect(await levelAt(item, home)).toEqual({ stocked: 0, reserved: 0 })

      // Listed for the admin, alongside the loan.
      const listed = await api.get(
        `/admin/inventory-transfers?inventory_item_id=${item}`,
        adminHeaders
      )
      expect(listed.data.material_transfers.map((t: any) => t.id).sort()).toEqual(
        [loanId, returns[0].id].sort()
      )

      // The run page reads the same story in one call.
      const page = await api.get(`/admin/production-runs/${runId}/material-loans`, adminHeaders)
      expect(page.data.suggested_to_location_id).toBe(bench)
      expect(page.data.material_loans).toHaveLength(1)
      expect(page.data.material_loans[0]).toMatchObject({
        id: loanId,
        status: "delivered",
        return_to_origin: true,
        balance: { received: 10, used: 6, left: 4 },
        inventory_item: { id: item, title: "Indigo dye" },
      })
      expect(page.data.material_loans[0].returns.map((r: any) => r.id)).toEqual([returns[0].id])

      // Counted in at home: the stock is back where it came from.
      await post(`/admin/inventory-transfers/${returns[0].id}/receive`, {})
      expect(await levelAt(item, home)).toEqual({ stocked: 4, reserved: 0 })
      expect(await levelAt(item, bench)).toEqual({ stocked: 0, reserved: 0 })
    })

    it("a cancelled run sends the whole loan back", async () => {
      const { home, bench, item, runId } = await seed()
      const created = await post("/admin/inventory-transfers", {
        inventory_item_id: item,
        from_location_id: home,
        to_location_id: bench,
        quantity: 10,
        for_production_run_id: runId,
        return_to_origin: true,
      })
      const loanId = created.data.material_transfer.id as string
      await post(`/admin/inventory-transfers/${loanId}/receive`, {})

      await post(`/admin/production-runs/${runId}/cancel`, { reason: "test" })

      const returns = await until(
        () => returnsFor(loanId),
        (rows) => rows.length === 1
      )
      expect(Number(returns[0].quantity)).toBe(10)
      expect(
        await until(
          () => levelAt(item, bench),
          (v) => v.reserved === 0
        )
      ).toEqual({ stocked: 10, reserved: 0 })
    })

    it("cancel: a loan on its way moves nothing; a cancelled return is final; a counted-in loan is refused", async () => {
      const { home, bench, item, runId } = await seed()

      // A loan cancelled on its way: the stock never left home.
      const wrong = await post("/admin/inventory-transfers", {
        inventory_item_id: item,
        from_location_id: home,
        to_location_id: bench,
        quantity: 3,
        for_production_run_id: runId,
        return_to_origin: true,
      })
      const wrongId = wrong.data.material_transfer.id as string
      const cancelled = await post(`/admin/inventory-transfers/${wrongId}/cancel`, {
        reason: "sent the wrong colour",
      })
      expect(cancelled.data.material_transfer.status).toBe("cancelled")
      expect(cancelled.data.material_transfer.notes).toMatch(/wrong colour/)
      expect(await levelAt(item, home)).toEqual({ stocked: 10, reserved: 0 })
      await expect(post(`/admin/inventory-transfers/${wrongId}/receive`, {})).rejects.toThrow(
        /cancelled/
      )

      // A real loan, counted in, then the run is cancelled → return drafted.
      const loan = await post("/admin/inventory-transfers", {
        inventory_item_id: item,
        from_location_id: home,
        to_location_id: bench,
        quantity: 10,
        for_production_run_id: runId,
        return_to_origin: true,
      })
      const loanId = loan.data.material_transfer.id as string
      await post(`/admin/inventory-transfers/${loanId}/receive`, {})
      await expect(
        post(`/admin/inventory-transfers/${loanId}/cancel`, { reason: "too late" })
      ).rejects.toThrow(/already counted in/)

      await post(`/admin/production-runs/${runId}/cancel`, { reason: "test" })
      const [draft] = await until(
        () => returnsFor(loanId),
        (rows) => rows.length === 1
      )
      await post(`/admin/inventory-transfers/${draft.id}/cancel`, {
        reason: "partner keeps the leftover",
      })

      // Re-running the reconciler must NOT draft it again.
      const again = await syncLoanReturns(getContainer() as any, runId)
      expect(again.plan.create).toEqual([])
      const rows = await returnsFor(loanId)
      expect(rows.map((r: any) => r.status)).toEqual(["cancelled"])
      // The partner keeps it: still on the bench, no longer set aside.
      expect(await levelAt(item, bench)).toEqual({ stocked: 10, reserved: 0 })
    })

    it("refuses a loan to a finished run, and a return with no run to measure it by", async () => {
      const { home, bench, item, runId } = await seed()
      const runService: any = getContainer().resolve("production_runs")
      await runService.updateProductionRuns({ id: runId, status: "completed" })

      await expect(
        post("/admin/inventory-transfers", {
          inventory_item_id: item,
          from_location_id: home,
          to_location_id: bench,
          quantity: 1,
          for_production_run_id: runId,
        })
      ).rejects.toThrow(/completed/)

      await expect(
        post("/admin/inventory-transfers", {
          inventory_item_id: item,
          from_location_id: home,
          to_location_id: bench,
          quantity: 1,
          return_to_origin: true,
        })
      ).rejects.toThrow(/for_production_run_id/)
    })
  })
})
