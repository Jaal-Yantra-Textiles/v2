/**
 * Trying to break the clubbed price (founder, 2026-12-29): double taps, money
 * landing on the fabric's old link before, during and after the move, holds
 * lapsing, withdrawing, declining, somebody else's fabric, and rounding.
 *
 * The rule every case checks: what was paid is on exactly one live bill, and
 * the producer is never asked for the same rupee twice.
 *
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/adversarial-clubbed-design-price-scenario.spec.ts
 */
import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { lapseExpiredMaterialHolds } from "../../src/lib/jyt-materials"
import { billRefundDue, nextBillStep } from "../../src/modules/inventory_orders/lib/purchase-bill"
import { withdrawEstimateAcceptanceWorkflow } from "../../src/workflows/design-inquiries/withdraw-estimate-acceptance"
import { getInventoryOrderRoute } from "../../src/workflows/inventory_orders/lib/repoint-route"
import { answer, clubbedWorld, payuPaid, type ClubbedWorld } from "../helpers/clubbed-design"
import { settlePurchaseBillPayment } from "../../src/lib/payments/purchase-bill-payu"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = () => clubbedWorld({ api, container: getContainer() })

  /** A design with JYT mulmul (₹5,775), silk (₹4,800) and an ₹8,000 firm price. */
  const ready = async (w: ClubbedWorld, opts: { silkBill?: boolean } = {}) => {
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem)
    const jyt = await w.jytFabric(w.rina, designId)
    const silk = await w.buySilk(w.rina, 4.8, { design_id: designId })
    let silkBillId: string | null = null
    if (opts.silkBill) {
      silkBillId = (await api.post("/partners/purchase-bills", { purchase_ids: [silk.id], payment_mode: "full" }, w.rina.headers)).data.bill.id
    }
    return { designId, est, jyt, silk, silkBillId, all: { jyt_material_line_ids: [jyt.id], purchase_ids: [silk.id] } }
  }
  const due = (b: any) => nextBillStep(b, b.payments, b.adjustments)
  const paidOn = (b: any) => b.payments.filter((p: any) => p.status === "paid").reduce((s: number, p: any) => s + Number(p.amount), 0)
  const billsOf = (w: ClubbedWorld) => w.bills.listPurchaseBills({ buyer_partner_id: w.rina.id }, { relations: ["payments", "adjustments"], take: null })
  /** Everything as it was before the fabric was put on a shared bill. */
  const expectApart = async (w: ClubbedWorld, r: Awaited<ReturnType<typeof ready>>) => {
    const [line] = await w.bills.listPurchaseBillMaterials({ id: r.jyt.id })
    expect(line).toMatchObject({ bill_id: r.jyt.bill_id, origin_bill_id: null, status: "awaiting_payment" })
    expect(await w.bill(r.jyt.bill_id)).toMatchObject({ status: "awaiting_payment", merged_into_bill_id: null })
    const order = await w.bills.retrieveInventoryOrder(r.silk.id, { relations: ["bill"] })
    expect(order).toMatchObject({ deliver_to_partner_id: null, origin_bill_id: null, origin_location_id: null, status: "Pending" })
    expect(order.bill?.id ?? order.bill_id ?? null).toBe(r.silkBillId)
    expect(await getInventoryOrderRoute(getContainer(), r.silk.id)).toEqual({ fromId: w.loomHome, toId: w.rina.home })
  }

  it("a double tap makes one bill, with the fabric on it once", async () => {
    const w = await world()
    const r = await ready(w, { silkBill: true })
    const taps = await Promise.all([1, 2, 3].map(() => w.accept(w.rina, r.designId, r.est, r.all)))
    expect(taps.filter((t) => t.status === 201)).toHaveLength(1)
    expect(taps.every((t) => t.status < 500)).toBe(true)
    const live = (await billsOf(w)).filter((b: any) => b.status !== "cancelled")
    expect(live).toHaveLength(1)
    expect(Number(live[0].total)).toBe(18575)
    expect(live[0].payments.filter((p: any) => p.status === "pending")).toHaveLength(1)
    expect(await w.payBill(live[0].id)).toBe(14575)
  })

  it("money on the fabric's OLD link after it moved is on the shared bill, and only the rest is asked", async () => {
    const w = await world()
    const r = await ready(w, { silkBill: true })
    const oldJyt = await w.pendingPayment(r.jyt.bill_id)
    const oldSilk = await w.pendingPayment(r.silkBillId!)
    const billId = (await w.accept(w.rina, r.designId, r.est, r.all)).data.bill.id

    expect((await w.payRow(oldJyt.id)).completed).toBe(true)
    let bill = await w.bill(billId)
    expect(paidOn(bill)).toBe(5775)
    expect(due(bill)).toEqual({ kind: "deposit", amount: 8800 })
    // The shared bill's first link asked for 14,575: it is off.
    expect(bill.payments.filter((p: any) => p.status === "pending")).toHaveLength(0)
    // Part of the first payment sends nothing out: JYT fronts no fabric.
    expect(bill.materials[0].status).toBe("awaiting_payment")
    expect(bill.jobs[0].status).toBe("awaiting_payment")
    expect((await w.bills.retrieveInventoryOrder(r.silk.id, { relations: [] })).status).toBe("Pending")
    // PayU sends it twice: counted once.
    await w.payRow(oldJyt.id)
    expect(paidOn(await w.bill(billId))).toBe(5775)
    // Once money is in it cannot be taken back quietly.
    const back = await answer(api.post(`/partners/designs/${r.designId}/estimate-requests/${r.est.requestId}/withdraw`, {}, w.rina.headers))
    expect(back.status).toBe(400)

    // The other old link too.
    expect((await w.payRow(oldSilk.id)).completed).toBe(true)
    const pay = await api.post(`/partners/purchase-bills/${billId}/pay`, {}, w.rina.headers)
    expect(pay.data.bill.due_now).toEqual({ kind: "deposit", amount: 4000 })
    expect(await w.payBill(billId)).toBe(4000)
    bill = await w.bill(billId)
    expect(bill.status).toBe("deposit_paid")
    expect(paidOn(bill)).toBe(14575)
    expect(bill.materials[0].status).toBe("active")
    expect(billRefundDue(bill, bill.payments, bill.adjustments)).toBe(0)
  })

  it("money landing DURING the move is never lost and never asked for twice", async () => {
    const w = await world()
    for (let i = 0; i < 4; i++) {
      const r = await ready(w)
      const old = await w.pendingPayment(r.jyt.bill_id)
      const late = async () => {
        await new Promise((x) => setTimeout(x, i * 60))
        return w.payRow(old.id)
      }
      const [res, hook] = await Promise.all([w.accept(w.rina, r.designId, r.est, r.all), late()])
      expect(res.status).toBeLessThan(500)
      expect(hook.completed).toBe(true)
      const row = await w.bills.retrievePurchaseBillPayment(old.id)
      expect(row.status).toBe("paid")
      const owner = await w.bill(row.bill_id)
      expect(owner.status).not.toBe("cancelled")
      if (res.status === 201) {
        expect(owner.id).toBe(res.data.bill.id)
        expect(paidOn(owner)).toBe(5775)
        expect(due(owner)).toEqual({ kind: "deposit", amount: 8800 })
      } else {
        // Paid first: the fabric stays on its own paid bill and the estimate is still free to take.
        expect(owner.id).toBe(r.jyt.bill_id)
        expect(owner.materials[0].status).toBe("active")
        const again = await w.accept(w.rina, r.designId, r.est, { purchase_ids: [r.silk.id] })
        expect(again.status).toBe(201)
        expect(again.data.bill.total).toBe(12800)
      }
    }
  })

  it("the webhook had read the old link just before the move: the money still reaches the shared bill", async () => {
    const w = await world()
    const r = await ready(w)
    const old = await w.pendingPayment(r.jyt.bill_id)
    let billId = ""
    // PayU's answer arrives only after the fabric has moved.
    const out = await settlePurchaseBillPayment(getContainer(), old.id, { txnid: "T-slow" }, {
      verifyTransaction: async (t, m, ref) => {
        if (!billId) billId = (await w.accept(w.rina, r.designId, r.est, r.all)).data.bill.id
        return payuPaid(t, m, ref)
      },
    })
    expect(out).toMatchObject({ settled: true, bill_id: billId })
    expect(paidOn(await w.bill(billId))).toBe(5775)
  })

  describe("PayU knows more than we do about the old link", () => {
    const saved = { ...process.env }
    const realFetch = global.fetch
    afterEach(() => {
      global.fetch = realFetch
      for (const k of ["PAYU_CLIENT_ID", "PAYU_CLIENT_SECRET", "PAYU_MERCHANT_ID"]) {
        if (saved[k] === undefined) delete process.env[k]
        else process.env[k] = saved[k]
      }
    })
    const payuSays = (txns: any[]) => {
      Object.assign(process.env, { PAYU_CLIENT_ID: "test", PAYU_CLIENT_SECRET: "test", PAYU_MERCHANT_ID: "test" })
      global.fetch = (async (url: any, init: any) => {
        const u = String(url)
        if (!/payu/i.test(u)) return realFetch(url, init)
        const body = /token/.test(u) ? { access_token: "t" } : /txn/i.test(u) ? { status: 0, result: { data: txns } } : { status: 0, result: { status: "active", active: true } }
        return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })
      }) as any
    }

    it("already paid there: it is recorded, and the fabric is not charged again", async () => {
      const w = await world()
      const r = await ready(w)
      const old = await w.pendingPayment(r.jyt.bill_id)
      await w.bills.updatePurchaseBillPayments({ id: old.id, payu_link: "https://example.com/l", payu_invoice: "INV-paid" })
      payuSays([{ status: "success", amount: 5775, settledAmount: 5775, transactionId: `T-${old.id}`, merchantReferenceId: `T-${old.id}`, createdOn: "2026-12-29 10:00:00" }])
      const res = await w.accept(w.rina, r.designId, r.est, r.all)
      global.fetch = realFetch
      expect(res.status).toBe(400)
      expect(res.data.message).toMatch(/has just come through, so it is not charged again/)
      expect(await w.bills.retrievePurchaseBillPayment(old.id)).toMatchObject({ status: "paid", bill_id: r.jyt.bill_id })
      expect((await w.bills.listPurchaseBillMaterials({ id: r.jyt.id }))[0]).toMatchObject({ status: "active", bill_id: r.jyt.bill_id })
      // Taken without it, the estimate is still free.
      expect((await w.accept(w.rina, r.designId, r.est, { purchase_ids: [r.silk.id] })).status).toBe(201)
    })

    it("an attempt still running: refused, and nothing has moved", async () => {
      const w = await world()
      const r = await ready(w)
      const old = await w.pendingPayment(r.jyt.bill_id)
      await w.bills.updatePurchaseBillPayments({ id: old.id, payu_link: "https://example.com/l", payu_invoice: "INV-running" })
      const now = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ")
      payuSays([{ status: "initiated", amount: 5775, createdOn: now, addedOn: now, created_at: now, createdAt: now }])
      const res = await w.accept(w.rina, r.designId, r.est, r.all)
      global.fetch = realFetch
      expect(res.status).toBe(400)
      expect(res.data.message).toMatch(/started a few minutes ago/)
      await expectApart(w, r)
      expect((await w.bills.retrievePurchaseBillPayment(old.id)).status).toBe("pending")
    })
  })

  it("the fabric hold lapses on the shared bill: it comes off, and the old amount cannot be asked", async () => {
    const w = await world()
    const r = await ready(w)
    const billId = (await w.accept(w.rina, r.designId, r.est, r.all)).data.bill.id
    const first = await w.pendingPayment(billId)
    await w.bills.updatePurchaseBillMaterials({ id: r.jyt.id, expires_at: new Date(Date.now() - 1000) })
    expect(await lapseExpiredMaterialHolds(getContainer())).toContain(r.jyt.id)
    expect((await w.level(w.mulmul, w.jytHome)).reserved).toBe(0)
    expect((await w.bills.retrievePurchaseBillPayment(first.id)).status).toBe("cancelled")
    const view = (await api.post(`/partners/purchase-bills/${billId}/pay`, {}, w.rina.headers)).data.bill
    expect(view).toMatchObject({ owed_total: 12800, due_now: { kind: "deposit", amount: 8800 } })
    // Never both: running the sweep again credits nothing more.
    await lapseExpiredMaterialHolds(getContainer())
    expect(await w.payBill(billId)).toBe(8800)
    const bill = await w.bill(billId)
    expect(bill.jobs[0].status).toBe("sent")
    expect(due(bill)).toEqual({ kind: "balance", amount: 4000 })
  })

  it("the hold lapses, but she had already paid the old amount: the difference is owed back to her", async () => {
    const w = await world()
    const r = await ready(w)
    const billId = (await w.accept(w.rina, r.designId, r.est, r.all)).data.bill.id
    const first = await w.pendingPayment(billId)
    await w.bills.updatePurchaseBillMaterials({ id: r.jyt.id, expires_at: new Date(Date.now() - 1000) })
    await lapseExpiredMaterialHolds(getContainer())
    expect((await w.payRow(first.id)).completed).toBe(true) // 14,575 on a bill that now owes 12,800
    const bill = await w.bill(billId)
    expect(paidOn(bill)).toBe(14575)
    expect(billRefundDue(bill, bill.payments, bill.adjustments)).toBe(1775)
    expect(due(bill)).toBeNull()
  })

  it("withdrawing before payment puts every piece of fabric back, and it can be done all over again", async () => {
    const w = await world()
    const r = await ready(w, { silkBill: true })
    const billId = (await w.accept(w.rina, r.designId, r.est, r.all)).data.bill.id
    const shared = await w.pendingPayment(billId)
    const undo = () => answer(api.post(`/partners/designs/${r.designId}/estimate-requests/${r.est.requestId}/withdraw`, {}, w.rina.headers))
    const taps = await Promise.all([undo(), undo()])
    expect(taps.filter((t) => t.status < 300)).toHaveLength(1)
    await expectApart(w, r)
    expect((await w.bill(billId)).status).toBe("cancelled")
    // The shared link is dead: money on it is flagged to a person, never counted as this fabric's.
    expect((await w.payRow(shared.id)).completed).toBe(false)

    // Payable on its own again...
    const own = (await api.post(`/partners/purchase-bills/${r.jyt.bill_id}/pay`, {}, w.rina.headers)).data.bill
    expect(own.due_now).toEqual({ kind: "full", amount: 5775 })
    // ...or together again.
    const again = await w.accept(w.rina, r.designId, r.est, r.all)
    expect(again.status).toBe(201)
    expect(again.data.bill.total).toBe(18575)
    expect(await w.payBill(again.data.bill.id)).toBe(14575)
  })

  it("the payment lands while she is withdrawing: the withdrawal is refused, and the job still goes to the maker", async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem)
    const silk = await w.buySilk(w.rina)
    const billId = (await w.accept(w.rina, designId, est, { purchase_ids: [silk.id] })).data.bill.id
    const pending = await w.pendingPayment(billId)
    const original = w.bills.listPurchaseBillJobs.bind(w.bills)
    let paid = false
    // The withdraw has read the bill as unpaid; then the money is recorded.
    w.bills.listPurchaseBillJobs = async (...args: any[]) => {
      const rows = await original(...args)
      if (!paid) {
        paid = true
        await w.bills.updatePurchaseBillPayments({ id: pending.id, status: "paid", paid_at: new Date() })
      }
      return rows
    }
    const error = await withdrawEstimateAcceptanceWorkflow(getContainer())
      .run({ input: { producer_partner_id: w.rina.id, design_id: designId, inquiry_id: est.requestId } })
      .then(() => null, (e: any) => e)
      .finally(() => void (w.bills.listPurchaseBillJobs = original))
    expect(String(error?.message)).toMatch(/Money has already come in/)
    const bill = await w.bill(billId)
    expect(bill.status).not.toBe("cancelled")
    expect(bill.orders.map((o: any) => o.id)).toEqual([silk.id])
    expect(bill.jobs[0].status).toBe("sent")
    expect(paidOn(bill)).toBe(8800)
  })

  it("something fails half way through accepting, or withdrawing: everything is as it was", async () => {
    const w = await world()
    const r = await ready(w, { silkBill: true })
    const inquiries: any = getContainer().resolve(DESIGN_INQUIRY_MODULE)
    const close = jest.spyOn(inquiries, "updateDesignInquiries").mockRejectedValueOnce(new Error("disk full"))
    const res = await w.accept(w.rina, r.designId, r.est, r.all)
    close.mockRestore()
    expect(res.status).toBeGreaterThanOrEqual(400)
    await expectApart(w, r)
    expect((await inquiries.listDesignInquiryResponses({ id: r.est.responseId }))[0].accepted_at).toBeNull()

    const billId = (await w.accept(w.rina, r.designId, r.est, r.all)).data.bill.id
    const release = jest.spyOn(inquiries, "updateDesignInquiryResponses").mockRejectedValueOnce(new Error("disk full"))
    const undo = await answer(api.post(`/partners/designs/${r.designId}/estimate-requests/${r.est.requestId}/withdraw`, {}, w.rina.headers))
    release.mockRestore()
    expect(undo.status).toBeGreaterThanOrEqual(400)
    const bill = await w.bill(billId)
    expect(bill.status).toBe("awaiting_payment")
    expect(bill.materials.map((m: any) => m.id)).toEqual([r.jyt.id])
    expect(bill.orders.map((o: any) => o.id)).toEqual([r.silk.id])
    expect((await getInventoryOrderRoute(getContainer(), r.silk.id)).toId).toBe(w.neem.home)
    expect(await w.payBill(billId)).toBe(14575)
  })

  it("the maker turns the job down after payment: only the making comes back", async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem)
    const silk = await w.buySilk(w.rina)
    const billId = (await w.accept(w.rina, designId, est, { purchase_ids: [silk.id] })).data.bill.id
    expect(await w.payBill(billId)).toBe(8800)
    const job = (await w.bill(billId)).jobs[0]
    await api.post(`/partners/production-runs/${job.production_run_id}/decline`, { reason: "other", notes: "Machine broke" }, w.neem.headers)
    const bill = await w.until(() => w.bill(billId), (b: any) => b.adjustments.length > 0)
    expect(bill.adjustments.map((a: any) => [a.kind, a.reason, Number(a.amount)])).toEqual([["credit", "maker_declined", 8000]])
    expect(billRefundDue(bill, bill.payments, bill.adjustments)).toBe(4000)
    expect(due(bill)).toBeNull()
    // The weaver's order stands.
    expect((await w.bills.retrieveInventoryOrder(silk.id)).status).not.toBe("Cancelled")
  })

  it("somebody else's fabric, design or order, and fabric at another maker, are refused and nothing moves", async () => {
    const w = await world()
    const r = await ready(w)
    const other = await w.producer("Otherco")
    const theirDesign = await w.design(other, "Theirs")
    const theirLine = await w.jytFabric(other, theirDesign, 5)
    const theirSilk = await w.buySilk(other, 2)
    const mySecond = await w.design(w.rina, "Second")
    const secondLine = await w.jytFabric(w.rina, mySecond, 5)
    const secondSilk = await w.buySilk(w.rina, 3, { design_id: mySecond })

    const tryWith = (body: any) => w.accept(w.rina, r.designId, r.est, body)
    expect((await tryWith({ jyt_material_line_ids: [theirLine.id] })).status).toBe(404)
    expect((await tryWith({ purchase_ids: [theirSilk.id] })).status).toBe(404)
    expect((await tryWith({ jyt_material_line_ids: [secondLine.id] })).status).toBe(404)
    expect((await tryWith({ purchase_ids: [secondSilk.id] })).status).toBe(400)
    expect((await tryWith({ jyt_material_line_ids: ["pbmat_made_up"] })).status).toBe(404)
    // A good id with a bad one: all or nothing.
    expect((await tryWith({ jyt_material_line_ids: [r.jyt.id], purchase_ids: [theirSilk.id] })).status).toBe(404)
    // Another producer cannot accept on her design, or read its price.
    expect((await w.accept(other, r.designId, r.est, r.all)).status).toBeGreaterThanOrEqual(400)
    expect((await answer(api.get(`/partners/designs/${r.designId}/finished-price`, other.headers))).status).toBeGreaterThanOrEqual(400)
    // Buying "for" a design that is not hers.
    const wrong = await answer(
      api.post("/partners/purchases", { supplier_partner_id: w.loom.id, order_lines: [{ inventory_item_id: w.silk, quantity: 1, price: 1 }], design_id: theirDesign }, w.rina.headers)
    )
    expect(wrong.status).toBeGreaterThanOrEqual(400)
    await expectApart(w, r)

    // Set aside for another maker: refused for this one, in words.
    const asha = await w.maker("Ashaworks")
    await w.bills.updatePurchaseBillMaterials({ id: r.jyt.id, maker_partner_id: asha.id })
    const atOther = await tryWith(r.all)
    expect(atOther.status).toBe(400)
    expect(atOther.data.message).toMatch(/already with another maker/)
    const q = (await w.finishedPrice(w.rina, r.designId)).quotes[0]
    expect(q.fabric.find((f: any) => f.key === `jyt:${r.jyt.id}`)).toMatchObject({ can_add: false })
    expect(q.to_pay).toBe(12800)
    // On the shared bill, the fabric cannot be pointed at a different maker.
    await w.bills.updatePurchaseBillMaterials({ id: r.jyt.id, maker_partner_id: null })
    expect((await tryWith(r.all)).status).toBe(201)
    const point = await answer(api.post(`/partners/designs/${r.designId}/jyt-materials/${r.jyt.id}/maker`, { maker_partner_id: asha.id }, w.rina.headers))
    expect(point.status).toBe(400)
  })

  it("fabric already paid for, or on account, is shown and never charged again", async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem)
    const paidLine = await w.jytFabric(w.rina, designId)
    await w.payBill(paidLine.bill_id)
    await api.put(`/admin/partners/${w.rina.id}`, { materials_on_account: true, materials_on_account_limit: 100000 }, w.admin)
    const owed = await w.jytFabric(w.rina, designId, 5, { terms: "on_account" })
    const silk = await w.buySilk(w.rina, 4.8, { design_id: designId })
    const silkBill = (await api.post("/partners/purchase-bills", { purchase_ids: [silk.id], payment_mode: "deposit" }, w.rina.headers)).data.bill
    await w.payBill(silkBill.id) // half of it

    const price = await w.finishedPrice(w.rina, designId)
    expect(price.fabric.map((f: any) => f.state).sort()).toEqual(["on_account", "paid", "part_paid"])
    expect(price.quotes[0]).toMatchObject({ fabric_total: 0, to_pay: 8000, deposit: { due_now: 4000 } })
    for (const body of [{ jyt_material_line_ids: [paidLine.id] }, { jyt_material_line_ids: [owed.id] }, { purchase_ids: [silk.id] }]) {
      const res = await w.accept(w.rina, designId, est, body)
      expect(res.status).toBe(400)
      expect(res.data.message).toMatch(/already paid for or on account/)
    }
    expect((await w.accept(w.rina, designId, est)).data.bill.total).toBe(8000)
  })

  it("purchases that share a bill move together or not at all; a later stage and the seller's own fabric are refused", async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem)
    const [a, b] = [await w.buySilk(w.rina, 1), await w.buySilk(w.rina, 2)]
    await api.post("/partners/purchase-bills", { purchase_ids: [a.id, b.id], payment_mode: "full" }, w.rina.headers)
    const half = await w.accept(w.rina, designId, est, { purchase_ids: [a.id] })
    expect(half.status).toBe(400)
    expect(half.data.message).toMatch(/on one bill together/)

    const both = await w.accept(w.rina, designId, est, { purchase_ids: [a.id, b.id] })
    expect(both.data.bill.total).toBe(11000)
    await w.payBill(both.data.bill.id)
    const later = await w.estimate(w.rina, designId, w.neem, 8, 100, est.requestId)
    const more = await w.jytFabric(w.rina, designId, 5)
    const stage2 = await w.accept(w.rina, designId, later, { jyt_material_line_ids: [more.id] })
    expect(stage2.status).toBe(400)
    expect(stage2.data.message).toMatch(/first stage/)
    expect((await w.accept(w.rina, designId, later)).data.bill).toMatchObject({ total: 800, first_payment_amount: null })
  })

  it("rounds to the rupee: what was shown is what is asked, and the payments add up", async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Top")
    const est = await w.estimate(w.rina, designId, w.neem, 3, 333.33) // 999.99
    const silk = await w.buySilk(w.rina, 0.3335, { design_id: designId }) // 333.5
    const q = (await w.finishedPrice(w.rina, designId)).quotes[0]
    const res = await w.accept(w.rina, designId, est, { purchase_ids: [silk.id], deposit_pct: 33 })
    expect(res.status).toBe(201)
    expect(res.data.bill.total).toBe(q.to_pay)
    expect(q.to_pay).toBe(1000 + q.fabric_total)
    expect(res.data.bill.due_now.amount).toBe(q.fabric_total + 330)
    const first = await w.payBill(res.data.bill.id)
    expect(first + due(await w.bill(res.data.bill.id))!.amount).toBe(q.to_pay)
  })

  it("JYT staff waive the first payment: it all goes out, as if it were paid", async () => {
    const w = await world()
    const r = await ready(w)
    const billId = (await w.accept(w.rina, r.designId, r.est, r.all)).data.bill.id
    const out = await answer(api.post(`/admin/purchase-bills/${billId}/waive`, { reason: "Goodwill, first order" }, w.admin))
    expect(out.status).toBeLessThan(300)
    const bill = await w.bill(billId)
    expect(bill.status).toBe("deposit_paid")
    expect(bill.materials[0].status).toBe("active")
    expect(bill.orders[0].deliver_to_partner_id).toBe(w.neem.id)
    expect(due(bill)).toEqual({ kind: "balance", amount: 4000 })
  })
})
