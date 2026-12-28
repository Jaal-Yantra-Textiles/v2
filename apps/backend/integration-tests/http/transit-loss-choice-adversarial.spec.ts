/**
 * Adversarial pass on the producer's transit-loss choice (founder 2026-12-28).
 * Tries to get a producer paid twice, or someone else's loss settled:
 *  - double choose (same choice twice; credit and replacement at the same time);
 *  - another producer, and the maker who shipped, choosing on the loss;
 *  - credit then replacement;
 *  - a courier claim recovered after credit (JYT's cost drops, the producer's credit stands);
 *  - one credit spent on two bills accepted at the same time;
 *  - a withdrawn bill gives its credit back; a bill the credit covers in full sends the job;
 *  - a replacement sent to the producer themselves leaves the choice open.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/transit-loss-choice-adversarial
 */
import { cancelTransitLossCreditAdjustments } from "../../src/lib/transit-loss-choice"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { makeTransitLossFixture } from "../helpers/transit-loss-job"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let admin: any
  const fx = makeTransitLossFixture(api, getContainer, () => admin)
  const { fail } = fx

  beforeAll(async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    admin = await getAuthHeaders(api)
  })

  const choose = (id: string, body: any, headers: any) => fail(api.post(`/partners/transit-losses/${id}/choose`, body, headers))
  const replacementJobs = async (bills: any, lossId: string) => bills.listPurchaseBillJobs({ replaces_transit_loss_id: lossId })
  const transitCredits = async (bills: any, billId: string) =>
    (await bills.retrievePurchaseBill(billId, { relations: ["adjustments"] })).adjustments.filter(
      (a: any) => a.reason === "transit_loss_credit" && a.status === "active"
    )

  it("double choose, another producer, the maker, and credit-then-replacement are all refused", async () => {
    const job = await fx.stageJob("adv-double")
    const loss = await job.loseOne()

    // Not yours: 404, and it is not on your list. The maker who shipped is not the producer either.
    const stranger = await fx.makeProducer("adv-stranger")
    expect((await choose(loss.id, { choice: "credit" }, stranger.headers)).status).toBe(404)
    expect((await api.get("/partners/transit-losses", stranger.headers)).data.transit_losses).toHaveLength(0)
    expect((await choose(loss.id, { choice: "replacement" }, job.makerA.headers)).status).toBe(404)
    expect((await choose(loss.id, { choice: "credit" }, job.makerB.headers)).status).toBe(404)
    expect((await job.transfers.listTransitLosses({ id: loss.id }))[0].producer_choice).toBeNull()

    // Credit and replacement at the same time: exactly one wins.
    const both = await Promise.all([
      choose(loss.id, { choice: "credit" }, job.producer.headers),
      choose(loss.id, { choice: "replacement" }, job.producer.headers),
      api.post(`/admin/transit-losses/${loss.id}/choose`, { choice: "credit" }, admin).catch((e: any) => e.response),
    ])
    expect(both.filter((r) => r.status === 200)).toHaveLength(1)
    const [row] = await job.transfers.listTransitLosses({ id: loss.id })
    const jobs = await replacementJobs(job.bills, loss.id)
    if (row.producer_choice === "credit") {
      expect(jobs).toHaveLength(0)
      expect(row.replacement_bill_id).toBeNull()
    } else {
      expect(jobs).toHaveLength(1)
      expect(row.credit_amount).toBeNull()
    }

    // Afterwards: the same choice again, and the other choice, are refused and change nothing.
    expect((await choose(loss.id, { choice: "credit" }, job.producer.headers)).status).toBe(400)
    expect((await choose(loss.id, { choice: "replacement" }, job.producer.headers)).status).toBe(400)
    expect((await replacementJobs(job.bills, loss.id)).length).toBe(jobs.length)
    expect((await job.transfers.listTransitLosses({ id: loss.id }))[0].producer_choice).toBe(row.producer_choice)
  })

  it("credit, then the insured claim is recovered: JYT's cost drops, the producer's credit stands", async () => {
    const job = await fx.stageJob("adv-claim")
    const loss = await job.loseOne({ lrnum: "323456789", insured: true })
    expect(loss.status).toBe("claim_open")
    expect((await choose(loss.id, { choice: "credit" }, job.producer.headers)).status).toBe(200)

    const closed = await api.post(`/admin/transit-losses/${loss.id}/resolve`, { outcome: "claimed", recovered_amount: 500 }, admin)
    expect(Number(closed.data.transit_loss.absorbed_by_jyt_amount)).toBe(300)
    const mine = (await api.get("/partners/transit-losses", job.producer.headers)).data.transit_losses.find((t: any) => t.id === loss.id)
    expect(mine).toMatchObject({ producer_choice: "credit", credit_amount: 800, credit_remaining: 800, recovered_amount: 500 })
  })

  it("one ₹800 credit is never spent twice, even by two acceptances at once; a withdrawn bill gives it back", async () => {
    const job = await fx.stageJob("adv-spend")
    const loss = await job.loseOne()
    expect((await choose(loss.id, { choice: "credit" }, job.producer.headers)).status).toBe(200)

    const d1 = await fx.newDesign(job.producer, "spend-1")
    const d2 = await fx.newDesign(job.producer, "spend-2")
    const { req: r1 } = await fx.askAndQuote(job.producer, job.makerA, d1, { quantity: 2, unit_price: 800 })
    const { req: r2 } = await fx.askAndQuote(job.producer, job.makerA, d2, { quantity: 2, unit_price: 800 })
    const [a1, a2] = await Promise.all([fx.accept(job.producer, d1, r1), fx.accept(job.producer, d2, r2)])
    expect(a1.status).toBe(201)
    expect(a2.status).toBe(201)
    const c1 = await transitCredits(job.bills, a1.data.bill.id)
    const c2 = await transitCredits(job.bills, a2.data.bill.id)
    const spent = [...c1, ...c2].reduce((s: number, a: any) => s + Number(a.amount), 0)
    expect(spent).toBe(800)

    // Withdraw the bill that got the credit (nothing paid yet): the credit is open again.
    const [withCredit, design, req] = c1.length ? [a1, d1, r1] : [a2, d2, r2]
    const w = await fail(api.post(`/partners/designs/${design}/estimate-requests/${req.id}/withdraw`, {}, job.producer.headers))
    expect(w.status).toBeLessThan(300)
    expect((await job.bills.retrievePurchaseBill(withCredit.data.bill.id)).status).toBe("cancelled")
    const mine = (await api.get("/partners/transit-losses", job.producer.headers)).data.transit_losses.find((t: any) => t.id === loss.id)
    expect(mine).toMatchObject({ credit_used: 0, credit_remaining: 800 })
  })

  it("a bill the credit covers in full asks for no money and sends the job", async () => {
    const job = await fx.stageJob("adv-cover")
    const loss = await job.loseOne()
    expect((await choose(loss.id, { choice: "credit" }, job.producer.headers)).status).toBe(200)
    const d = await fx.newDesign(job.producer, "cover")
    const { req } = await fx.askAndQuote(job.producer, job.makerA, d, { quantity: 1, unit_price: 800 })
    const res = await fx.accept(job.producer, d, req)
    expect(res.status).toBe(201)
    const billId = res.data.bill.id
    expect(await fx.pendingPayments(billId)).toHaveLength(0)
    const [j] = await job.bills.listPurchaseBillJobs({ bill_id: billId })
    expect(j.status).toBe("sent")
    expect(j.production_run_id).toBeTruthy()

    // Paid, by credit: never "awaiting payment", no money due, no PayU link on asking.
    const stored = await job.bills.retrievePurchaseBill(billId)
    expect(stored.status).toBe("paid")
    expect(stored.paid_by_credit_at).toBeTruthy()
    const view = (await api.get(`/partners/purchase-bills/${billId}`, job.producer.headers)).data.bill
    expect(view).toMatchObject({ status: "paid", paid_by_credit: true, due_now: null, pay_link: null })
    const pay = await fail(api.post(`/partners/purchase-bills/${billId}/pay`, {}, job.producer.headers))
    expect(pay.status).toBe(400)
    expect(await fx.pendingPayments(billId)).toHaveLength(0)

    // The credit is withdrawn later: the bill owes ₹800 again and says so; the credit is open again.
    const adjIds = (await transitCredits(job.bills, billId)).map((a: any) => a.id)
    await cancelTransitLossCreditAdjustments(getContainer(), adjIds)
    const reopened = await job.bills.retrievePurchaseBill(billId)
    expect(reopened.status).toBe("awaiting_payment")
    expect(reopened.paid_by_credit_at).toBeNull()
    const view2 = (await api.get(`/partners/purchase-bills/${billId}`, job.producer.headers)).data.bill
    expect(view2).toMatchObject({ paid_by_credit: false, due_now: { kind: "full", amount: 800 } })
    const mine = (await api.get("/partners/transit-losses", job.producer.headers)).data.transit_losses.find((t: any) => t.id === loss.id)
    expect(mine).toMatchObject({ credit_used: 0, credit_remaining: 800 })
  })

  it("a bill the credit covers only in part asks for the rest, and is not paid by credit", async () => {
    const job = await fx.stageJob("adv-part")
    const loss = await job.loseOne()
    expect((await choose(loss.id, { choice: "credit" }, job.producer.headers)).status).toBe(200)
    const d = await fx.newDesign(job.producer, "part")
    const { req } = await fx.askAndQuote(job.producer, job.makerA, d, { quantity: 3, unit_price: 800 })
    const res = await fx.accept(job.producer, d, req, "deposit")
    const billId = res.data.bill.id
    const stored = await job.bills.retrievePurchaseBill(billId)
    expect(stored.status).toBe("awaiting_payment")
    expect(stored.paid_by_credit_at).toBeNull()
    const view = (await api.get(`/partners/purchase-bills/${billId}`, job.producer.headers)).data.bill
    // ₹2,400 less ₹800 credit = ₹1,600 owed; the deposit (50% of 2,400 = 1,200) never exceeds it.
    expect(view).toMatchObject({ paid_by_credit: false, credits: 800, owed_total: 1600 })
    expect(view.due_now.amount).toBeLessThanOrEqual(1600)
    const [pending] = await fx.pendingPayments(billId)
    expect(Number(pending.amount)).toBe(view.due_now.amount)
    await fx.payBill(billId)
    const after = (await api.get(`/partners/purchase-bills/${billId}`, job.producer.headers)).data.bill
    expect(after.due_now.amount).toBe(1600 - view.due_now.amount)
  })

  it("a replacement sent to the producer themselves is refused and the choice stays open", async () => {
    const job = await fx.stageJob("adv-self")
    const loss = await job.loseOne()
    const res = await choose(loss.id, { choice: "replacement", maker_partner_id: job.producer.id }, job.producer.headers)
    expect(res.status).toBe(400)
    const [row] = await job.transfers.listTransitLosses({ id: loss.id })
    expect(row.producer_choice).toBeNull()
    expect(await replacementJobs(job.bills, loss.id)).toHaveLength(0)
    // A credit with a maker is nonsense and refused before anything happens.
    expect((await choose(loss.id, { choice: "credit", maker_partner_id: job.makerA.id }, job.producer.headers)).status).toBe(400)
    // It can still be settled properly afterwards.
    expect((await choose(loss.id, { choice: "credit" }, job.producer.headers)).status).toBe(200)
  })
})
