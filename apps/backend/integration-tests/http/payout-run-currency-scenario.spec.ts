/**
 * A payout is in the currency of the job it pays for: the job's own, then its
 * design's, then INR. It is never converted, never mixed, and a payout already
 * approved or paid is never touched.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { currencyByRun } from "../../src/lib/work-orders/own-currency"
import { autoDraftRunPayout } from "../../src/workflows/payment_submissions/lib/auto-draft-run-payout"
import { describeDeduction } from "../../src/workflows/production-runs/lib/run-quality-failures"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api, getContainer)
  const settle = (p: Promise<any>) => p.catch((e: any) => e.response)
  const runs = (): any => getContainer().resolve("production_runs")
  const payouts = (): any => getContainer().resolve("payment_submissions")
  let admin: any

  beforeEach(async () => {
    await createAdminUser(getContainer())
    admin = await getAuthHeaders(api)
  })

  const design = async (partnerId: string, cost_currency: string | null) => {
    const id = (await (getContainer().resolve("design") as any).createDesigns({
      name: "Sample wrap", description: "Sample", design_type: "Original", status: "Commerce_Ready", priority: "Medium", estimated_cost: 999, cost_currency,
    })).id as string
    await (getContainer().resolve(ContainerRegistrationKeys.LINK) as any).create({ design: { design_id: id }, partner: { partner_id: partnerId } })
    return id
  }
  /** A finished job: 2 pieces at 60 = 120. */
  const job = async (partnerId: string, designId: string, cost_currency: string | null = null) =>
    (await runs().createProductionRuns({
      partner_id: partnerId, design_id: designId, quantity: 2, produced_quantity: 2, partner_cost_estimate: 60, cost_type: "per_unit",
      cost_currency, run_type: "production", role: "stitching", status: "completed", completed_at: new Date(), snapshot: {}, captured_at: new Date(),
    })).id as string
  const raise = (partner_id: string, body: any) => settle(api.post("/admin/payment-submissions", { partner_id, ...body }, admin))
  const claim = (designId: string, runId: string) => ({ design_ids: [designId], production_run_ids: { [designId]: [runId] } })
  const count = async (partner_id: string) => (await payouts().listPaymentSubmissions({ partner_id })).length

  it("🔴 a job that states nothing is paid in its design's currency, through every door", async () => {
    const maker = await world.login("overseas")
    const partner = getContainer().resolve("partner") as any
    // Their own currency says something else, and must not decide.
    await partner.updatePartners({ id: maker.id, currency_code: "inr" })
    const d = await design(maker.id, "AUD")

    // Both payable lists name it, and who-to-pay says it is not a rupee total.
    const first = await job(maker.id, d)
    const mine = (await api.get("/partners/payment-submissions/payable-runs", maker.headers)).data.payable_runs
    const ours = (await api.get(`/admin/payment-submissions/payable-runs?partner_id=${maker.id}`, admin)).data.payable_runs
    expect([mine[0].currency_code, ours[0].currency_code, ours[0].amount]).toEqual(["aud", "aud", 120])
    const owed = (await api.get("/admin/payment-submissions/partners-owed", admin)).data.partners_owed.find((r: any) => r.partner_id === maker.id)
    expect(owed).toMatchObject({ unbilled_work: 120, mixed_currency: true })

    // Staff, by run line and by design; the maker's own claim; the automatic draft.
    const byRun = await raise(maker.id, { run_lines: [{ run_ids: [first], amount: 120 }] })
    expect(byRun.data.payment_submission).toMatchObject({ currency: "aud", total_amount: 120 })
    const second = await job(maker.id, d)
    expect((await raise(maker.id, claim(d, second))).data.payment_submission).toMatchObject({ currency: "aud", total_amount: 120 })
    const third = await job(maker.id, d)
    const own = await settle(api.post("/partners/payment-submissions", claim(d, third), maker.headers))
    expect(own.data.payment_submission).toMatchObject({ currency: "aud", total_amount: 120 })
    const fourth = await job(maker.id, d)
    const auto = await autoDraftRunPayout(getContainer(), fourth)
    expect(auto).toMatchObject({ drafted: true })
    const [draft] = await payouts().listPaymentSubmissions({ id: [auto.submission_id] })
    expect(draft).toMatchObject({ currency: "aud", status: "Draft" })
    const heldPart = await payouts().listPaymentSubmissions({ held_for_run_id: fourth })
    expect(heldPart.every((h: any) => h.currency === "aud")).toBe(true)
  })

  it("the job's own currency beats its design's, and nothing stated is INR whoever the maker is", async () => {
    const maker = await world.login("maker")
    await (getContainer().resolve("partner") as any).updatePartners({ id: maker.id, currency_code: "aud" })
    const d = await design(maker.id, "aud")
    const plain = await design(maker.id, null)
    const own = await job(maker.id, d, "inr")
    const unstated = await job(maker.id, plain)
    const map = await currencyByRun(getContainer(), [own, unstated, "no_such_run"])
    expect([...map]).toEqual(expect.arrayContaining([[own, "inr"], [unstated, "inr"]]))
    expect(map.size).toBe(2)
    expect((await raise(maker.id, claim(d, own))).data.payment_submission.currency).toBe("inr")
    expect((await raise(maker.id, claim(plain, unstated))).data.payment_submission.currency).toBe("inr")
  })

  it("🔴 refuses a mix, and a currency the job is not in; nothing is written", async () => {
    const maker = await world.login("maker")
    const au = await design(maker.id, "aud")
    const inr = await design(maker.id, null)
    const a = await job(maker.id, au)
    const b = await job(maker.id, inr)

    const attempts = [
      { run_lines: [{ run_ids: [a, b], amount: 240 }] },
      { run_lines: [{ run_ids: [a], amount: 120 }, { run_ids: [b], amount: 120 }] },
      { design_ids: [au, inr], production_run_ids: { [au]: [a], [inr]: [b] } },
      { ...claim(inr, b), run_lines: [{ run_ids: [a], amount: 120 }] },
      // Naming a currency does not launder the mix, nor does stating one line's.
      { currency: "inr", run_lines: [{ run_ids: [a], amount: 120, currency: "inr" }] },
    ]
    for (const body of attempts) {
      const res = await raise(maker.id, body)
      expect([res.status, res.data.message]).toEqual([400, expect.stringMatching(/one currency.*mixes/)])
    }
    const wrong = await raise(maker.id, { currency: "inr", ...claim(au, a) })
    expect(wrong.status).toBe(400)
    expect(wrong.data.message).toMatch(/asked for in INR.*AUD.*never converted/)
    expect(await count(maker.id)).toBe(0)
  })

  it("🔴 a corrected currency moves a draft, stops an approval, and never touches what was approved or paid", async () => {
    const maker = await world.login("maker")
    const d = await design(maker.id, null)
    const make = async (status: string) => {
      const id = await job(maker.id, d)
      const s = (await raise(maker.id, { ...claim(d, id), status: "Draft" })).data.payment_submission
      if (status !== "Draft") await payouts().updatePaymentSubmissions({ id: s.id, status })
      return { run: id, payout: s.id as string }
    }
    const [draft, pending, approved, paid] = [await make("Draft"), await make("Pending"), await make("Approved"), await make("Paid")]
    for (const x of [draft, pending, approved, paid]) {
      const res = await settle(api.post(`/admin/production-runs/${x.run}`, { cost_currency: "aud" }, admin))
      expect(res.status).toBe(200)
    }
    const read = async (id: string) => {
      const [s] = await payouts().listPaymentSubmissions({ id: [id] })
      return [s.status, s.currency, Number(s.total_amount)]
    }
    expect(await read(draft.payout)).toEqual(["Draft", "aud", 120])
    expect(await read(pending.payout)).toEqual(["Pending", "inr", 120])
    expect(await read(approved.payout)).toEqual(["Approved", "inr", 120])
    expect(await read(paid.payout)).toEqual(["Paid", "inr", 120])

    const approve = await settle(api.post(`/admin/payment-submissions/${pending.payout}/review`, { action: "approve" }, admin))
    expect(approve.status).toBeGreaterThanOrEqual(400)
    expect(approve.data.message).toMatch(/payout is in INR but job .* is in AUD/)
    expect(await read(pending.payout)).toEqual(["Pending", "inr", 120])
    const reject = await settle(api.post(`/admin/payment-submissions/${pending.payout}/review`, { action: "reject", rejection_reason: "wrong currency" }, admin))
    expect(reject.status).toBe(200)
  })

  it("quality failures and profit shares are written in the job's currency", async () => {
    const maker = await world.login("maker")
    const d = await design(maker.id, "aud")
    const id = await job(maker.id, d)
    await runs().updateProductionRuns({ id, profit_share_percent: 40 })
    const sale = await settle(api.post(`/admin/production-runs/${id}/profit-share/sales`, { quantity: 1, unit_price: 200 }, admin))
    expect(sale.status).toBeLessThan(300)
    const [row] = await runs().listProductionRunSales({ production_run_id: id })
    expect(row.currency_code).toBe("aud")
    const failed = await settle(api.post(`/admin/production-runs/${id}/quality-failures`, { quantity: 1, fault: "not_maker", reason: "Courier damage" }, admin))
    expect(failed.status).toBeLessThan(300)
    const [failure] = await runs().listRunQualityFailures({ production_run_id: id })
    expect(failure).toMatchObject({ currency_code: "aud", amount: 60 })

    // The maker is told the deduction in that currency, not in rupees.
    expect(describeDeduction({ quantity: 1, from_held: 12, to_credit: 48, currency_code: failure.currency_code })).toMatch(/12 AUD.*48 AUD/)
    expect(describeDeduction({ quantity: 1, from_held: 0, to_credit: 1200 })).toContain("₹1,200")
  })
})
