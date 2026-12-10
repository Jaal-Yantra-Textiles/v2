/**
 * #2766 — a dye job, end to end.
 *
 * The case (2026-12-05): 11.5 m of undyed Cotton Linen 44" went from Ksaman to
 * Sahil Rangrez to be dyed black, as a plain transfer; the swap, the dyer's
 * pay and the return were all by hand. Founder 2026-12-09: pay on metres SENT
 * (rate × metres + batch fee), and check the fabric before the dyer is paid.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../src/modules/payment_submissions"
import RawMaterialInventoryLink from "../../src/links/raw-material-data-inventory"
import { reviewPaymentSubmissionWorkflow } from "../../src/workflows/payment_submissions/review-payment-submission"
import { settleDyeJob } from "../../src/workflows/dye-jobs/dye-job"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("dye job (#2766)", () => {
    let adminHeaders: any

    const post = async (url: string, body: any, cfg?: any) => {
      try {
        return await api.post(url, body, cfg ?? adminHeaders)
      } catch (err: any) {
        throw new Error(`POST ${url} failed: ${err?.response?.status} ${JSON.stringify(err?.response?.data)}`)
      }
    }
    const attempt = (url: string, body: any, cfg?: any) =>
      api.post(url, body, cfg ?? adminHeaders).catch((e: any) => e.response)

    const levelAt = async (itemId: string, locationId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "inventory_level",
        fields: ["stocked_quantity", "reserved_quantity"],
        filters: { inventory_item_id: itemId, location_id: locationId },
      })
      return Number(data?.[0]?.stocked_quantity ?? 0)
    }

    const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
      let last = await read()
      for (let i = 0; i < 60 && !ok(last); i++) {
        await new Promise((r) => setTimeout(r, 250))
        last = await read()
      }
      return last
    }

    beforeAll(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("send 11.5 m to dye black → dyer completes with 10.8 m → swapped, return drafted, paid on 11.5 m only after a passed check", async () => {
      const container = getContainer()
      const unique = Date.now() + Math.floor(Math.random() * 1000)

      // The dyer, with their unit.
      const email = `dyer-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD }, {})
      const login = await post("/auth/partner/emailpass", { email, password: PASSWORD }, {})
      const partner = await post(
        "/partners",
        { name: `Sahil Dyer ${unique}`, handle: `sahil-dyer-${unique}`, admin: { email, first_name: "S", last_name: "R" } },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      const dyerId = partner.data.partner.id as string
      // A fresh token carries the partner just created.
      const relogin = await post("/auth/partner/emailpass", { email, password: PASSWORD }, {})
      const dyer = { headers: { Authorization: `Bearer ${relogin.data.token}` } }

      const home = (await post("/admin/stock-locations", { name: `Ksaman ${unique}` })).data.stock_location.id as string
      const vat = (await post("/admin/stock-locations", { name: `Sahil unit ${unique}` })).data.stock_location.id as string
      await post("/admin/location-ownership", { stock_location_id: home, is_core: true })
      await post("/admin/location-ownership", { stock_location_id: vat, is_core: false })
      const link: any = container.resolve(ContainerRegistrationKeys.LINK)
      await link.create([
        { [PARTNER_MODULE]: { partner_id: dyerId }, [Modules.STOCK_LOCATION]: { stock_location_id: vat } },
      ])

      // The fabric: undyed Cotton Linen in a colour group, 20 m at Ksaman.
      const group = (await post("/admin/raw-material-groups", { name: `Cotton Linen 44 ${unique}` })).data.raw_material_group
      const withUndyed = (
        await post(`/admin/raw-material-groups/${group.id}/colors`, { name: `Cotton Linen 44 ${unique}`, color: "Undyed" })
      ).data.raw_material_group
      const undyedRm = withUndyed.raw_materials.find((r: any) => r.color === "Undyed")
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const itemOf = async (rawMaterialId: string) =>
        (
          await query.graph({
            entity: RawMaterialInventoryLink.entryPoint,
            fields: ["inventory_item.id"],
            filters: { raw_materials_id: rawMaterialId },
          })
        ).data[0].inventory_item.id as string
      const undyed = await itemOf(undyedRm.id)
      await post(`/admin/inventory-items/${undyed}/location-levels`, { location_id: home, stocked_quantity: 20 })

      const job = {
        input_inventory_item_id: undyed,
        metres: 11.5,
        from_location_id: home,
        dyer_partner_id: dyerId,
        target_color: "Black",
        rate_per_m: 40,
        batch_fee: 200,
      }

      // Refusals.
      expect((await attempt("/admin/dye-jobs", { ...job, rate_per_m: 0, batch_fee: 0 })).status).toBe(400)
      expect((await attempt("/admin/dye-jobs", { ...job, target_color: "undyed" })).status).toBe(400)
      expect((await attempt("/admin/dye-jobs", { ...job, metres: 0 })).status).toBe(400)
      expect((await attempt("/admin/dye-jobs", { ...job, surprise: 1 })).status).toBe(400)

      // Send it.
      const created = await post("/admin/dye-jobs", job)
      expect(created.status).toBe(201)
      const d = created.data.dye_job
      expect(d).toMatchObject({ pay: 660, output_created: true })
      const runId = d.production_run_id as string
      const black = d.output_inventory_item_id as string

      // The dyed colour joined the same group.
      const groupAfter = (await api.get(`/admin/raw-material-groups/${group.id}`, adminHeaders)).data.raw_material_group
      expect(groupAfter.raw_materials.map((r: any) => r.color).sort()).toEqual(["Black", "Undyed"])

      // A second job to black finds that colour instead of making a second one.
      const again = await post("/admin/dye-jobs", { ...job, metres: 2, target_color: " black " })
      expect(again.data.dye_job).toMatchObject({ output_created: false, output_inventory_item_id: black, pay: 280 })

      // The run: the dyer's, sent, paid on metres SENT, no design.
      const runs: any = container.resolve("production_runs")
      const run = await runs.retrieveProductionRun(runId)
      expect(run).toMatchObject({ partner_id: dyerId, status: "sent_to_partner", role: "dyeing", design_id: null, quantity: 11.5, cost_type: "total" })
      expect(Number(run.partner_cost_estimate)).toBe(660)

      // The fabric is on its way, nothing moved yet.
      const loanId = d.loan_transfer_id as string
      expect(await levelAt(undyed, home)).toBe(20)
      await post(`/admin/inventory-transfers/${loanId}/receive`, {})
      expect(await levelAt(undyed, home)).toBe(8.5)
      expect(await levelAt(undyed, vat)).toBe(11.5)

      // The dyer sees it and works it in the portal; 10.8 m came out.
      const seen = await api.get(`/partners/production-runs/${runId}`, dyer)
      expect(seen.status).toBe(200)
      await post(`/partners/production-runs/${runId}/accept`, {}, dyer)
      await post(`/partners/production-runs/${runId}/start`, {}, dyer)
      await post(`/partners/production-runs/${runId}/finish`, {}, dyer)
      const done = await post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 10.8 }, dyer)
      expect(done.data.production_run.status).toBe("completed")

      // Swapped at the dyer's unit: undyed used up, black in.
      const settled = await until(
        async () => (await api.get(`/admin/dye-jobs/${runId}`, adminHeaders)).data.dye_job,
        (j: any) => !!j.dye_job.settled_at
      )
      expect(settled.dye_job).toMatchObject({ metres_received: 11.5, metres_out: 10.8, check: { status: "awaiting" } })
      expect(settled.payout_hold).toBe("awaiting_check")
      expect(await levelAt(undyed, vat)).toBe(0)
      expect(await levelAt(black, vat)).toBe(10.8)

      // The return of the dyed fabric is drafted, and moves nothing yet.
      const transfers: any = container.resolve("fullfilled_orders")
      const [ret] = await transfers.listGoodsTransfers({ id: settled.dye_job.return_transfer_id })
      expect(ret).toMatchObject({ status: "draft", inventory_item_id: black, from_location_id: vat, to_location_id: home })
      expect(Number(ret.quantity)).toBe(10.8)
      expect(await levelAt(black, home)).toBe(0)

      // A repeated completion event moves nothing twice.
      expect(await settleDyeJob(container, runId)).toMatchObject({ settled: false, reason: "already_settled" })
      expect(await levelAt(black, vat)).toBe(10.8)

      // Pay: drafted on completion at 660 (11.5 m × 40 + 200), held until checked.
      const submissions: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
      const drafted = await until(
        () => submissions.listPaymentSubmissions({ partner_id: dyerId }) as Promise<any[]>,
        (rows) => rows.length > 0
      )
      expect(drafted).toHaveLength(1)
      expect(Number(drafted[0].total_amount)).toBe(660)
      const submissionId = drafted[0].id as string
      await submissions.updatePaymentSubmissions({ id: submissionId, status: "Pending" })
      await post(`/admin/payments/partners/${dyerId}/methods`, {
        type: "bank_account",
        account_name: "Sahil",
        account_number: "123456789",
        bank_name: "Test Bank",
        ifsc_code: "TEST0001234",
      })
      const approve = () =>
        reviewPaymentSubmissionWorkflow(container)
          .run({ input: { submission_id: submissionId, action: "approve", reviewed_by: "test-admin" } })
          .then(() => null)
          .catch((e: any) => String(e?.message ?? e))
      expect(await approve()).toMatch(/dye job.*has not been checked yet/)

      // A failed check needs a reason, and keeps the pay held.
      expect((await attempt(`/admin/dye-jobs/${runId}/check`, { result: "fail" })).status).toBe(400)
      await post(`/admin/dye-jobs/${runId}/check`, { result: "fail", note: "Patchy black on one edge" })
      expect(await approve()).toMatch(/last check failed/)

      // Redyed and passed → the dyer can be paid.
      const passed = await post(`/admin/dye-jobs/${runId}/check`, { result: "pass" })
      expect(passed.data.check).toMatchObject({ status: "passed" })
      expect(passed.data.check.history).toHaveLength(2)
      expect(await approve()).toBeNull()
      expect((await submissions.retrievePaymentSubmission(submissionId)).status).toBe("Approved")

      // Listed for the admin.
      const listed = await api.get(`/admin/dye-jobs?partner_id=${dyerId}`, adminHeaders)
      expect(listed.data.dye_jobs.map((j: any) => j.production_run_id)).toContain(runId)
      // …in names and numbers the admin screen shows, not bare ids.
      const row = listed.data.dye_jobs.find((j: any) => j.production_run_id === runId)
      expect(row).toMatchObject({
        partner_name: `Sahil Dyer ${unique}`,
        target_color: "Black",
        metres_sent: 11.5,
        metres_received: 11.5,
        metres_out: 10.8,
        pay: 660,
        check: "passed",
        payout_hold: null,
        settling: false,
      })
      expect(row.created_at).toBeTruthy()
    })
  })
})
