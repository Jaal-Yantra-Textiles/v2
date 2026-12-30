/**
 * One price for the finished design (founder, 2026-12-29).
 *
 * Rina, a producer, has a design. She takes 12.5 m of JYT's mulmul (₹5,775 with
 * fee and GST) and buys 4.8 m of silk from Loomhouse, another partner
 * (₹4,800). Neemstitch prices 8 pieces at ₹1,000. She sees ₹18,575, ₹2,321.88 a
 * piece, and pays once: ₹14,575 now (all the fabric and half the making),
 * ₹4,000 after she has checked the work. JYT still owes the weaver ₹4,800 and
 * the maker ₹6,800 (₹8,000 less its 15%), each on their own.
 *
 * Real routes; only PayU's answer is stubbed.
 *
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/clubbed-design-price-scenario.spec.ts
 */
import { answer, clubbedWorld } from "../helpers/clubbed-design"
import { getInventoryOrderRoute } from "../../src/workflows/inventory_orders/lib/repoint-route"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  it("fabric from JYT and from another partner, with the making, on one bill", async () => {
    const container = getContainer()
    const w = await clubbedWorld({ api, container })
    const { rina, loom, neem } = w
    const designId = await w.design(rina, "Mulmul silk top")
    const est = await w.estimate(rina, designId, neem)

    // ── what she sees before accepting ───────────────────────────────────
    const jyt = await w.jytFabric(rina, designId)
    const silk = await w.buySilk(rina, 4.8, { design_id: designId })
    const price = await w.finishedPrice(rina, designId)
    expect(price.fabric.map((f: any) => [f.kind, f.state, f.amount, f.seller.name, f.for_this_design])).toEqual([
      ["jyt_material", "unpaid", 5775, "JYT", true],
      ["purchase", "unpaid", 4800, loom.name, true],
    ])
    expect(price.quotes).toHaveLength(1)
    expect(price.quotes[0]).toMatchObject({
      response_id: est.responseId,
      making: 8000,
      fabric_total: 10575,
      finished_total: 18575,
      per_piece: 2321.88,
      to_pay: 18575,
      deposit: { pct: 50, due_now: 14575, balance: 4000 },
    })
    // Nobody else reads it.
    expect((await answer(api.get(`/partners/designs/${designId}/finished-price`, neem.headers))).status).toBeGreaterThanOrEqual(400)

    // ── one bill ─────────────────────────────────────────────────────────
    const oldBillId = jyt.bill_id as string
    const res = await w.accept(rina, designId, est, { jyt_material_line_ids: [jyt.id], purchase_ids: [silk.id] })
    expect(res.status).toBe(201)
    const billId = res.data.bill.id as string
    expect(res.data.bill).toMatchObject({
      total: 18575,
      first_payment_amount: 14575,
      due_now: { kind: "deposit", amount: 14575 },
      status: "awaiting_payment",
    })
    expect(res.data.bill.materials).toHaveLength(1)
    expect(res.data.bill.jobs).toHaveLength(1)
    expect(res.data.bill.orders).toEqual([
      expect.objectContaining({ id: silk.id, title: "Loom silk", supplier: { id: loom.id, name: loom.name }, deliver_to: { id: neem.id, name: neem.name } }),
    ])
    // The fabric's own bill is closed, with nothing left to pay on it.
    const old = await w.bill(oldBillId)
    expect(old).toMatchObject({ status: "cancelled", merged_into_bill_id: billId })
    expect(old.payments.filter((p: any) => p.status === "pending")).toHaveLength(0)
    // The silk now goes to the maker's room, and is on the design.
    expect((await getInventoryOrderRoute(container, silk.id)).toId).toBe(neem.home)
    // The fabric no longer offers its own payment.
    const lineView = (await api.get(`/partners/designs/${designId}/jyt-materials`, rina.headers)).data.materials[0]
    expect(lineView).toMatchObject({ paid_with_making: true, pay_link: null, bill_id: billId })
    // One thing to pay on her home page, and it opens the design.
    const asks = (await api.get("/partners/asks", rina.headers)).data
    const toPay = JSON.stringify(asks).match(/"kind":"bill_to_pay"/g) ?? []
    expect(toPay).toHaveLength(1)

    // Nothing has gone out yet.
    expect((await w.bills.retrieveInventoryOrder(silk.id)).status).toBe("Pending")
    expect((await w.bills.listPurchaseBillJobs({ bill_id: billId }))[0].status).toBe("awaiting_payment")

    // ── one payment ──────────────────────────────────────────────────────
    expect(await w.payBill(billId)).toBe(14575)
    let bill = await w.bill(billId)
    expect(bill.status).toBe("deposit_paid")
    expect(bill.materials[0]).toMatchObject({ status: "active", maker_partner_id: neem.id })
    // The silk order reached the weaver, addressed to the maker.
    const loomView = (await api.get(`/partners/inventory-orders/${silk.id}`, loom.headers)).data.inventoryOrder
    expect(loomView.ship_to).toMatchObject({ name: neem.name, is_maker: true })
    expect(JSON.stringify(loomView)).not.toMatch(/14575|18575|5775/) // never what she pays in all
    // The job waits for JYT's fabric to be counted in; the balance waits with it.
    expect(bill.jobs[0].status).toBe("awaiting_payment")
    const early = await answer(api.post(`/partners/purchase-bills/${billId}/pay`, {}, rina.headers))
    expect(early.status).toBe(400)

    // ── the silk arrives before the job has started ──────────────────────
    const silkLine = loomView.order_lines[0].id as string
    expect((await api.post(`/partners/inventory-orders/${silk.id}/start`, {}, loom.headers)).status).toBe(200)
    expect((await api.post(`/partners/inventory-orders/${silk.id}/complete`, { lines: [{ order_line_id: silkLine, quantity: 4.8 }] }, loom.headers)).status).toBe(200)
    const counted = await api.post(`/partners/incoming-deliveries/${silk.id}/receive`, { lines: [{ order_line_id: silkLine, quantity: 4.8 }] }, neem.headers)
    expect(counted.status).toBe(200)
    expect((await w.level(w.silk, neem.home)).stocked).toBe(4.8)
    expect((await w.level(w.silk, rina.home)).stocked).toBe(0)

    // ── the maker counts JYT's mulmul in: the job starts ─────────────────
    const got = await api.post(`/partners/incoming-materials/${jyt.id}/receive`, { counted: 12.5, photos: ["https://example.com/m.jpg"] }, neem.headers)
    expect(got.status).toBe(200)
    const job = await w.until(async () => (await w.bills.listPurchaseBillJobs({ bill_id: billId }))[0], (j: any) => j.status === "sent" && !!j.production_run_id)
    expect(job.status).toBe("sent")
    const runId = job.production_run_id as string
    // The silk is tied to the maker's run and set aside for it.
    const tied = await w.until(() => w.bills.retrieveInventoryOrder(silk.id), (o: any) => o.for_production_run_id === runId)
    expect(tied).toMatchObject({ for_production_run_id: runId, deliver_to_partner_id: neem.id })
    expect(await w.until(() => w.level(w.silk, neem.home), (v) => v.reserved === 4.8)).toEqual({ stocked: 4.8, reserved: 4.8 })

    // ── made ─────────────────────────────────────────────────────────────
    for (const step of ["accept", "start", "finish"]) await api.post(`/partners/production-runs/${runId}/${step}`, {}, neem.headers)
    const done = await answer(
      api.post(
        `/partners/production-runs/${runId}/complete`,
        {
          produced_quantity: 8,
          consumptions: [
            { inventory_item_id: w.silk, quantity: 4.8, quantity_basis: "total", unit_cost: 1000, unit_of_measure: "Meter", location_id: neem.home },
          ],
        },
        neem.headers
      )
    )
    expect(done.status).toBe(200)
    await w.until(
      async () => (await w.bills.listPurchaseBillJobs({ id: job.id }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )

    // ── checked, then the balance ────────────────────────────────────────
    expect((await answer(api.post(`/partners/purchase-bills/${billId}/pay`, {}, rina.headers))).status).toBe(400)
    expect((await api.post(`/partners/estimate-jobs/${job.id}/quality-check`, { result: "passed" }, rina.headers)).status).toBeLessThan(300)
    const due = await api.post(`/partners/purchase-bills/${billId}/pay`, {}, rina.headers)
    expect(due.data.bill.due_now).toEqual({ kind: "balance", amount: 4000 })
    expect(await w.payBill(billId)).toBe(4000)
    bill = await w.bill(billId)
    expect(bill.status).toBe("paid")
    const paid = bill.payments.filter((p: any) => p.status === "paid").reduce((s: number, p: any) => s + Number(p.amount), 0)
    expect(paid).toBe(18575)

    // ── JYT still pays the maker and the weaver separately ───────────────
    const adminJob = (await api.get(`/admin/estimate-jobs/${job.id}`, w.admin)).data.estimate_job
    expect(adminJob).toMatchObject({ maker_owed: 6800, commission_bps: 1500, jyt_commission: 1200 })
    expect(adminJob.payout_hold?.reason ?? null).toBeNull()
    const offered = async () =>
      (await api.get("/partners/payment-submissions/payable-inventory-orders", loom.headers)).data.payable_inventory_orders.find(
        (r: any) => r.inventory_order_id === silk.id
      )
    await api.post(`/admin/inventory-orders/${silk.id}/quality-checks`, { result: "passed" }, w.admin)
    expect(Number((await offered())?.amount)).toBe(4800)

    // The maker never sees what the fabric cost her, nor the bill.
    expect((await answer(api.get(`/partners/purchase-bills/${billId}`, neem.headers))).status).toBe(404)
  })

  it("leaving the fabric out works as before: a bill for the work alone, and the fabric on its own", async () => {
    const w = await clubbedWorld({ api, container: getContainer() })
    const designId = await w.design(w.rina, "Plain top")
    const est = await w.estimate(w.rina, designId, w.neem)
    const jyt = await w.jytFabric(w.rina, designId)
    const res = await w.accept(w.rina, designId, est)
    expect(res.status).toBe(201)
    expect(res.data.bill).toMatchObject({ total: 8000, first_payment_amount: null, due_now: { kind: "deposit", amount: 4000 }, orders: [], materials: [] })
    expect(await w.bill(jyt.bill_id)).toMatchObject({ status: "awaiting_payment", merged_into_bill_id: null })
    expect(await w.payBill(jyt.bill_id)).toBe(5775)
  })

  it("paid in full: everything now, no balance, and the job goes at once when only another partner's fabric is on it", async () => {
    const w = await clubbedWorld({ api, container: getContainer() })
    const designId = await w.design(w.rina, "Silk top")
    const est = await w.estimate(w.rina, designId, w.neem)
    const silk = await w.buySilk(w.rina)
    const res = await w.accept(w.rina, designId, est, { payment_mode: "full", purchase_ids: [silk.id] })
    expect(res.data.bill).toMatchObject({ total: 12800, due_now: { kind: "full", amount: 12800 } })
    await w.payBill(res.data.bill.id)
    const bill = await w.bill(res.data.bill.id)
    expect(bill.status).toBe("paid")
    expect(bill.jobs[0].status).toBe("sent")
    expect((await w.bills.retrieveInventoryOrder(silk.id)).for_production_run_id).toBe(bill.jobs[0].production_run_id)
  })
})
