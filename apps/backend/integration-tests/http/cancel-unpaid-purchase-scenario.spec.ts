/**
 * An admin cancels a producer's purchase that is not paid for yet (founder,
 * 2026-12-29): its bill goes down by it, whether it stands alone or is part of
 * a finished design's bill. The link for the old amount stops working, a bill
 * with nothing left on it closes, and money that lands meanwhile is counted
 * once or a person is told.
 *
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/cancel-unpaid-purchase-scenario.spec.ts
 */
import { Modules } from "@medusajs/framework/utils"

import { billEffectiveTotal, billRefundDue, nextBillStep } from "../../src/modules/inventory_orders/lib/purchase-bill"
import { answer, clubbedWorld, type ClubbedWorld } from "../helpers/clubbed-design"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = () => clubbedWorld({ api, container: getContainer() })
  const cancel = (w: ClubbedWorld, id: string) =>
    answer(api.post(`/admin/inventory-orders/${id}/cancel`, { reason: "The weaver has no yarn" }, w.admin))
  const due = (b: any) => nextBillStep(b, b.payments, b.adjustments)
  const owed = (b: any) => billEffectiveTotal(b, b.adjustments)
  const refund = (b: any) => billRefundDue(b, b.payments, b.adjustments)
  const paidOn = (b: any) => b.payments.filter((p: any) => p.status === "paid").reduce((s: number, p: any) => s + Number(p.amount), 0)
  const pending = (b: any) => b.payments.filter((p: any) => p.status === "pending")
  const order = (w: ClubbedWorld, id: string) => w.bills.retrieveInventoryOrder(id, { relations: [] })
  const billFor = async (w: ClubbedWorld, purchase_ids: string[], payment_mode = "full") =>
    (await api.post("/partners/purchase-bills", { purchase_ids, payment_mode }, w.rina.headers)).data.bill
  const alerts = async () => {
    const n: any = getContainer().resolve(Modules.NOTIFICATION)
    return ((await n.listNotifications({ channel: "feed", template: "admin-ui" }, { take: 500 })) as any[]).map((r) => `${r.data?.title}: ${r.data?.description}`)
  }
  /** The ₹18,575 design: JYT fabric 5,775, silk 4,800, making 8,000 for 40 pieces. */
  const clubbed = async (w: ClubbedWorld, payment_mode: "deposit" | "full" = "deposit") => {
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem, 40, 200)
    const jyt = await w.jytFabric(w.rina, designId)
    const silk = await w.buySilk(w.rina, 4.8, { design_id: designId })
    const res = await w.accept(w.rina, designId, est, { jyt_material_line_ids: [jyt.id], purchase_ids: [silk.id], payment_mode })
    expect(res.data.bill.total).toBe(18575)
    return { designId, est, jyt, silk, billId: res.data.bill.id as string }
  }

  it("alone on its bill: the bill closes and its link is dead; a second cancel changes nothing", async () => {
    const w = await world()
    const silk = await w.buySilk(w.rina)
    const { id } = await billFor(w, [silk.id])
    const old = await w.pendingPayment(id)
    const taps = await Promise.all([cancel(w, silk.id), cancel(w, silk.id)])
    expect(taps.map((t) => t.status).sort()).toEqual([200, 409])
    const bill = await w.bill(id)
    expect(bill.status).toBe("cancelled")
    expect(pending(bill)).toHaveLength(0)
    expect(due(bill)).toBeNull()
    expect((await order(w, silk.id)).status).toBe("Cancelled")
    expect((await answer(api.post(`/partners/purchase-bills/${id}/pay`, {}, w.rina.headers))).status).toBeGreaterThanOrEqual(400)
    expect((await cancel(w, silk.id)).status).toBe(409)
    // Paid on the dead link all the same: a person is told, by bill.
    expect((await w.payRow(old.id)).completed).toBe(false)
    expect((await alerts()).some((a) => a.startsWith("PayU payment on a cancelled bill") && a.includes(id))).toBe(true)
  })

  it("one of two on a bill: only the other is asked for, and half of THAT is the deposit", async () => {
    const w = await world()
    const [a, b] = [await w.buySilk(w.rina, 4), await w.buySilk(w.rina, 2)]
    const { id } = await billFor(w, [a.id, b.id], "deposit")
    expect((await cancel(w, a.id)).status).toBe(200)
    let bill = await w.bill(id)
    expect(owed(bill)).toBe(2000)
    expect(pending(bill)).toHaveLength(0)
    const view = (await api.post(`/partners/purchase-bills/${id}/pay`, {}, w.rina.headers)).data.bill
    expect(view).toMatchObject({ owed_total: 2000, due_now: { kind: "deposit", amount: 1000 } })
    expect(await w.payBill(id)).toBe(1000)
    bill = await w.bill(id)
    expect(bill.status).toBe("deposit_paid")
    expect(due(bill)).toEqual({ kind: "balance", amount: 1000 })
    expect((await order(w, a.id)).status).toBe("Cancelled")
    // Only the one that was kept went to the weaver.
    expect((await order(w, b.id)).partner_assignment_id).toBeTruthy()
    expect((await order(w, a.id)).partner_assignment_id).toBeNull()
  })

  it("on a design's bill with a deposit: total and first payment both drop, and the making is untouched", async () => {
    const w = await world()
    const c = await clubbed(w)
    const old = await w.pendingPayment(c.billId)
    expect(Number(old.amount)).toBe(14575)
    const taps = await Promise.all([cancel(w, c.silk.id), cancel(w, c.silk.id)])
    expect(taps.map((t) => t.status).sort()).toEqual([200, 409])
    let bill = await w.bill(c.billId)
    expect(owed(bill)).toBe(13775)
    expect(due(bill)).toEqual({ kind: "deposit", amount: 9775 })
    expect(pending(bill)).toHaveLength(0)
    expect(bill.jobs[0].status).toBe("awaiting_payment")
    // What the design page shows against "paid".
    const { data } = await api.get(`/partners/designs/${c.designId}/estimate-requests`, w.rina.headers)
    expect(data.estimate_requests[0].estimates[0].bill).toMatchObject({ owed_total: 13775, due_now: { amount: 9775 } })
    await api.post(`/partners/purchase-bills/${c.billId}/pay`, {}, w.rina.headers)
    expect(await w.payBill(c.billId)).toBe(9775)
    bill = await w.bill(c.billId)
    expect(bill.status).toBe("deposit_paid")
    expect(bill.materials[0].status).toBe("active")
    expect(due(bill)).toEqual({ kind: "balance", amount: 4000 })
    const gone = await order(w, c.silk.id)
    expect(gone).toMatchObject({ status: "Cancelled", for_production_run_id: null })
    expect(refund(bill)).toBe(0)
  })

  it("on a design's bill to be paid in full: everything asked is the rest, and the job goes", async () => {
    const w = await world()
    const c = await clubbed(w, "full")
    expect((await cancel(w, c.silk.id)).status).toBe(200)
    expect(due(await w.bill(c.billId))).toEqual({ kind: "full", amount: 13775 })
    await api.post(`/partners/purchase-bills/${c.billId}/pay`, {}, w.rina.headers)
    expect(await w.payBill(c.billId)).toBe(13775)
    expect((await w.bill(c.billId)).status).toBe("paid")
  })

  it("the old link is paid after the cancel: the money is on the bill once, and the extra is owed back", async () => {
    const w = await world()
    const c = await clubbed(w)
    const old = await w.pendingPayment(c.billId)
    await cancel(w, c.silk.id)
    await w.payRow(old.id)
    await w.payRow(old.id)
    const bill = await w.bill(c.billId)
    expect(paidOn(bill)).toBe(14575)
    expect(owed(bill)).toBe(13775)
    expect(refund(bill)).toBe(800)
    expect((await alerts()).some((a) => a.startsWith("PayU payment on a switched-off link") && a.includes(c.billId))).toBe(true)
    expect((await order(w, c.silk.id)).status).toBe("Cancelled")
  })

  it("a payment racing the cancel is counted once: either the purchase is paid and stays, or it is off the bill", async () => {
    const w = await world()
    for (let i = 0; i < 5; i++) {
      const silk = await w.buySilk(w.rina, 1)
      const other = await w.buySilk(w.rina, 2)
      const { id } = await billFor(w, [silk.id, other.id])
      const row = await w.pendingPayment(id)
      const late = async () => {
        await new Promise((r) => setTimeout(r, i * 25))
        return w.payRow(row.id)
      }
      const [res, hook] = await Promise.all([cancel(w, silk.id), late()])
      expect(res.status).toBeLessThan(500)
      expect(hook.completed).toBe(true)
      const bill = await w.bill(id)
      expect(paidOn(bill)).toBe(3000)
      const now = await order(w, silk.id)
      if (res.status === 200 && owed(bill) === 2000) {
        expect(now.status).toBe("Cancelled")
        expect(refund(bill)).toBe(1000)
      } else if (res.status === 409) {
        // Refused in words: the money came first, so the purchase went to the weaver.
        expect(res.data.message).toMatch(/payment .*just come/i)
        expect(now.status).not.toBe("Cancelled")
        expect(owed(bill)).toBe(3000)
      } else {
        // The whole payment was in before the cancel began: a paid purchase, as today.
        expect(now.status).toBe("Cancelled")
        expect(owed(bill)).toBe(3000)
      }
    }
  })

  it("the money lands between the cancel's read and its write: refused, nothing changed, nothing lost", async () => {
    const w = await world()
    const silk = await w.buySilk(w.rina)
    const { id } = await billFor(w, [silk.id])
    const row = await w.pendingPayment(id)
    const original = w.bills.retrievePurchaseBill.bind(w.bills)
    let paid = false
    w.bills.retrievePurchaseBill = async (...args: any[]) => {
      const read = await original(...args)
      if (!paid && args[0] === id) {
        paid = true
        await w.bills.updatePurchaseBillPayments({ id: row.id, status: "paid", paid_at: new Date() })
      }
      return read
    }
    const res = await cancel(w, silk.id).finally(() => void (w.bills.retrievePurchaseBill = original))
    expect(paid).toBe(true)
    expect(res.status).toBe(409)
    expect(res.data.message).toMatch(/payment .*just come/i)
    const bill = await w.bill(id)
    expect(paidOn(bill)).toBe(4800)
    expect(bill.status).not.toBe("cancelled")
    expect(bill.adjustments).toHaveLength(0)
    expect((await order(w, silk.id)).status).toBe("Pending")
  })

  it("part of a design's first payment is in: cancelling the fabric can be what lets the job go", async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem, 40, 200)
    const silk = await w.buySilk(w.rina)
    const own = await billFor(w, [silk.id])
    const old = await w.pendingPayment(own.id)
    const billId = (await w.accept(w.rina, designId, est, { purchase_ids: [silk.id] })).data.bill.id
    await w.payRow(old.id) // the silk's earlier link: 4,800 of the 8,800
    expect((await w.bill(billId)).jobs[0].status).toBe("awaiting_payment")
    expect((await cancel(w, silk.id)).status).toBe(200)
    const bill = await w.bill(billId)
    expect(bill.status).toBe("deposit_paid")
    expect(bill.jobs[0].status).toBe("sent")
    expect(due(bill)).toEqual({ kind: "balance", amount: 3200 })
  })

  it("cancelled while on the design's bill, then the estimate is withdrawn: the other purchase is payable at its own price", async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem, 40, 200)
    const [a, b] = [await w.buySilk(w.rina, 1), await w.buySilk(w.rina, 2)]
    const own = await billFor(w, [a.id, b.id])
    const billId = (await w.accept(w.rina, designId, est, { purchase_ids: [a.id, b.id] })).data.bill.id
    expect((await cancel(w, a.id)).status).toBe(200)
    expect(owed(await w.bill(billId))).toBe(10000)
    expect((await answer(api.post(`/partners/designs/${designId}/estimate-requests/${est.requestId}/withdraw`, {}, w.rina.headers))).status).toBe(200)
    let bill = await w.bill(own.id)
    expect(bill.status).toBe("awaiting_payment")
    expect(due(bill)).toEqual({ kind: "full", amount: 2000 })
    // And put together again at that price.
    const price = await w.finishedPrice(w.rina, designId)
    expect(price.quotes[0].to_pay).toBe(10000)
    const again = await w.accept(w.rina, designId, est, { purchase_ids: [b.id] })
    expect(again.status).toBe(201)
    expect(again.data.bill.total).toBe(10000)
    bill = await w.bill(again.data.bill.id)
    expect(due(bill)).toEqual({ kind: "deposit", amount: 6000 })
  })

  it("already paid: cancelling behaves as before, the bill is not touched", async () => {
    const w = await world()
    const silk = await w.buySilk(w.rina)
    const { id } = await billFor(w, [silk.id])
    await w.payBill(id)
    const before = await w.bill(id)
    expect((await cancel(w, silk.id)).status).toBe(200)
    const after = await w.bill(id)
    expect(after.status).toBe(before.status)
    expect(after.adjustments).toHaveLength(0)
    expect(owed(after)).toBe(4800)
  })

  it("something fails after the bill went down: the bill and the purchase are as they were", async () => {
    const w = await world()
    const [a, b] = [await w.buySilk(w.rina, 4), await w.buySilk(w.rina, 2)]
    const { id } = await billFor(w, [a.id, b.id])
    const update = jest.spyOn(w.bills, "updateInventoryOrders").mockRejectedValueOnce(new Error("disk full"))
    const res = await cancel(w, a.id)
    update.mockRestore()
    expect(res.status).toBeGreaterThanOrEqual(400)
    const bill = await w.bill(id)
    expect(owed(bill)).toBe(6000)
    expect(bill.status).toBe("awaiting_payment")
    expect((await order(w, a.id)).status).toBe("Pending")
    expect((await cancel(w, a.id)).status).toBe(200)
    expect(owed(await w.bill(id))).toBe(2000)
  })

  it("editing its status to Cancelled, or deleting it, is refused while its bill waits: only a cancel moves the bill", async () => {
    const w = await world()
    const silk = await w.buySilk(w.rina)
    const { id } = await billFor(w, [silk.id])
    const edit = await answer(api.put(`/admin/inventory-orders/${silk.id}`, { status: "Cancelled" }, w.admin))
    expect(edit.status).toBeGreaterThanOrEqual(400)
    expect(JSON.stringify(edit.data)).toMatch(/Use Cancel order/)
    expect((await answer(api.delete(`/admin/inventory-orders/${silk.id}`, w.admin))).status).toBe(409)
    expect(due(await w.bill(id))).toEqual({ kind: "full", amount: 4800 })
    expect((await cancel(w, silk.id)).status).toBe(200)
    expect((await answer(api.delete(`/admin/inventory-orders/${silk.id}`, w.admin))).status).toBe(200)
  })

  it("a transit-loss credit bigger than what is left goes back to the producer, not into thin air", async () => {
    const w = await world()
    const c = await clubbed(w)
    // Booked at the old total: 16,000 of the 18,575.
    const loss = `tloss_${w.tag}`
    await w.bills.createPurchaseBillAdjustments({ bill_id: c.billId, kind: "credit", reason: "transit_loss_credit", amount: 16000, transit_loss_id: loss })
    expect((await cancel(w, c.silk.id)).status).toBe(200)
    const bill = await w.bill(c.billId)
    const active = bill.adjustments.filter((a: any) => a.status === "active").reduce((s: number, a: any) => s + Number(a.amount), 0)
    expect(active).toBeLessThanOrEqual(18575)
    expect(bill.adjustments.find((a: any) => a.transit_loss_id === loss).status).toBe("cancelled")
  })
})
