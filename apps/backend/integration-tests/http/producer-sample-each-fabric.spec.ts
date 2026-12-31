import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

import { sampleWorld } from "../helpers/sample-world"

jest.setTimeout(240 * 1000)

/**
 * One sample request, one sample in each of several fabrics (founder,
 * 2026-12-31): one maker price a piece, the pattern once, a result for each
 * fabric, and the full order in one that passed. Invented names and figures.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const w = sampleWorld(api, getContainer)

  /** Two pieces in linen (500 a metre), one in cotton (300), 1.5 m each. */
  const setup = async () => {
    const t = await w.setup({ cost: 500, metres: 1.5 })
    const cotton = (await t.cloth("Edge cotton", { cost: 300, stock: 40 })).id
    await api.post(`/admin/designs/${t.designId}/inventory`, { inventoryIds: [cotton] }, t.admin)
    const linen = t.plain.id
    const materials = [
      { ...t.material(linen), pieces: 2 },
      { ...t.material(cotton, "Edge cotton"), pieces: 1 },
    ]
    const body = (over: any = {}, facets: any = {}) => ({ fabric_mode: "each", ...over, facets: { materials, ...facets } })
    const accepted = async () => {
      const request = await t.ask(body(), 3)
      expect((await t.price(request.id)).status).toBe(200)
      const shown = await t.read(request.id)
      const took = await t.accept(request)
      expect([took.status, took.data.message]).toEqual([201, undefined])
      return { request, shown, bill: took.data.bill, jobId: took.data.job_id as string }
    }
    const made = async () => {
      const s = await accepted()
      await w.payBill(s.bill.id)
      const runId = (await w.jobRow(s.jobId)).production_run_id as string
      await w.finishJob(t.maker, runId, 3)
      expect((await t.countIn(runId)).status).toBe(200)
      await w.checkable(s.jobId)
      return { ...s, runId }
    }
    const decide = (id: string, decision: string, fabric_id?: string) => t.act(id, "sample-decision", { decision, ...(fabric_id ? { fabric_id } : {}) })
    return { ...t, linen, cotton, materials, body, accepted, made, decide }
  }

  it("prices each fabric on its own metres, the pattern once, and takes only fabrics that add up", async () => {
    const t = await setup()
    for (const [body, pieces, why] of [
      [t.body(), 4, /add up to 3 pieces, and you asked for 4/],
      [t.body({}, { materials: [t.materials[0]] }), 2, /at least two fabrics/],
      [t.body({ purpose: "production", full_quantity: null }), 3, /Only a sample/],
      [t.body({ pick_one_fabric: true }), 3, /not both/],
      [t.body({ fabric_mode: "all" }), 3, /only said when/],
    ] as const) {
      const r = await t.send(body, pieces)
      expect([r.status, r.data.message]).toEqual([400, expect.stringMatching(why)])
    }

    const { request, shown, bill, jobId } = await t.accepted()
    expect(shown).toMatchObject({ fabric_mode: "each", fabric_pick: null })
    const price = shown.estimates[0].sample_price
    // Two pieces of linen are 3 m; one of cotton is 1.5 m, billed at the 3 m JYT sells at least.
    expect(price.fabric.map((f: any) => [f.name, f.metres_used, f.metres_billed, f.amount])).toEqual([
      ["Edge cloth", 3, 3, 1733],
      ["Edge cotton", 1.5, 3, 1040],
    ])
    expect(price.job).toMatchObject({ maker_amount: 2560, pattern_amount: 1000 })
    expect(price.total).toBe(5459)
    expect(bill.total).toBe(2686)
    expect((await w.jobRow(jobId)).fabric_pieces).toEqual([
      { inventory_item_id: t.linen, name: "Edge cloth", pieces: 2, fabric_extra: 150 },
      { inventory_item_id: t.cotton, name: "Edge cotton", pieces: 1, fabric_extra: 90 },
    ])

    const seen = (await api.get(`/partners/inquiries/${request.id}`, t.maker.headers)).data.inquiry
    expect(seen.facets.materials).toEqual([
      expect.objectContaining({ name: "Edge cloth", pieces: 2, metres: 3 }),
      expect.objectContaining({ name: "Edge cotton", pieces: 1, metres: 1.5 }),
    ])
    expect(JSON.stringify(seen)).not.toContain(t.linen)
  })

  it("one fabric fails: the good one goes on at once, the failed one never, and only it is made again", async () => {
    const t = await setup()
    const { request, jobId, runId } = await t.made()

    expect((await t.check(jobId, { result: "failed", notes: "Crooked hem" })).data.message).toMatch(/Say which fabrics/)
    expect((await t.check(jobId, { result: "failed", notes: "Crooked hem", failed_fabric_ids: ["iitem_other"] })).data.message).toMatch(/not part of this sample/)
    expect((await t.decide(request.id, "approve", t.linen)).status).toBe(400)
    const asked = await t.check(jobId, { result: "failed", notes: "Crooked hem", failed_fabric_ids: [t.cotton] })
    expect([asked.status, asked.data.check?.outcome]).toEqual([201, "asked_maker"])
    const told = (await api.get("/partners/notifications", t.maker.headers)).data.notifications
    expect(JSON.stringify(told)).toContain("Please answer about your sample")

    // The maker reads which fabric, and never its stock item.
    const quality = (await api.get(`/partners/production-runs/${runId}/quality-failures`, t.maker.headers)).data
    expect(quality.job.checks[0]).toMatchObject({ failed_fabrics: ["Edge cotton"], failed_remedy: "redo" })
    expect(JSON.stringify(quality)).not.toContain(t.cotton)

    const now = (await t.read(request.id)).sample
    expect(now).toMatchObject({ can_decide: true, can_stop: false })
    expect(now.fabrics.map((f: any) => [f.name, f.state])).toEqual([["Edge cloth", "passed"], ["Edge cotton", "failed"]])
    for (const [decision, fabric, why] of [
      ["stop", undefined, /not settled yet/],
      ["approve", undefined, /which fabric the full order/],
      ["approve", t.cotton, /did not pass/],
      ["approve", "iitem_other", /not made in that fabric/],
    ] as const) {
      const r = await t.decide(request.id, decision, fabric)
      expect([r.status, r.data.message]).toEqual([400, expect.stringMatching(why)])
    }
    expect((await t.read(request.id)).sample).toMatchObject({ decision: null, full_order_fabric_id: null })

    const [one, two] = await Promise.all([t.decide(request.id, "approve", t.linen), t.decide(request.id, "approve", t.linen)])
    expect([one.status, two.status].filter((s) => s < 300)).toHaveLength(1)
    const after = await t.list()
    expect(after.find((r) => r.id === request.id).sample).toMatchObject({ full_order_fabric_id: t.linen })
    const full = after.filter((r) => r.sample_of_request_id === request.id)
    expect(full).toHaveLength(1)
    expect(full[0]).toMatchObject({ purpose: "production", fabric_mode: "all", facets: { quantity: 60 } })
    expect(full[0].facets.materials).toEqual([expect.objectContaining({ inventory_item_id: t.linen, metres_per_piece: 1.5 })])
    expect(full[0].facets.materials[0].pieces ?? null).toBeNull()

    // The failed piece is still made again, at the maker's cost.
    expect((await t.reply(jobId, { my_mistake: true })).data.reply.outcome).toBe("rework")
    const row = await w.jobRow(jobId)
    const task = (await api.get(`/partners/assigned-tasks/${row.rework_task_id}`, t.maker.headers)).data.task
    expect(task.description).toContain("Only the pieces in: Edge cotton")
    await api.post(`/partners/assigned-tasks/${row.rework_task_id}/finish`, {}, t.maker.headers)
    await w.checkable(jobId)
    expect((await t.check(jobId, { result: "passed" })).status).toBe(201)
    expect((await t.read(request.id)).sample.fabrics.map((f: any) => f.state)).toEqual(["passed", "passed"])
    expect((await w.jobRow(jobId)).bill.adjustments).toHaveLength(0)
  })

  it("one fabric is not wanted again: only its pieces come off, once, and the pattern stays paid", async () => {
    const t = await setup()
    const { request, jobId, runId, bill } = await t.made()
    expect((await t.check(jobId, { result: "failed", notes: "Wrong hand", failed_fabric_ids: [t.linen, t.cotton], failed_remedy: "credit" })).data.message).toMatch(/Every fabric failed/)
    expect((await t.check(jobId, { result: "failed", notes: "Wrong hand", failed_fabric_ids: [t.cotton], failed_remedy: "credit" })).status).toBe(201)
    // Nothing comes back before the maker has answered.
    expect((await w.jobRow(jobId)).bill.adjustments).toHaveLength(0)
    const [a, b] = await Promise.all([t.reply(jobId, { my_mistake: true }), t.reply(jobId, { my_mistake: true })])
    expect([a.status, b.status].filter((s) => s < 300)).toHaveLength(1)

    const row = await w.jobRow(jobId)
    expect(row.bill.adjustments.map((x: any) => [x.kind, Number(x.amount)])).toEqual([["credit", 572]])
    expect(row.checks.filter((c: any) => c.outcome === "partial_credit").map((c: any) => [Number(c.credit_amount), Number(c.credit_jyt_amount)])).toEqual([[572, 42]])
    expect(row.rework_task_id).toBeNull()
    expect(Number((await w.runs().retrieveProductionRun(runId)).partner_cost_estimate)).toBe(2030)
    expect(Number((await w.bills().retrievePurchaseBill(bill.id)).total)).toBe(2686)

    expect((await t.read(request.id)).sample).toMatchObject({ can_decide: true, can_stop: true })
    expect((await t.decide(request.id, "approve", t.cotton)).data.message).toMatch(/did not pass/)
    expect((await t.decide(request.id, "approve", t.linen)).status).toBe(201)
  })

  it("all pass: the full order still needs one fabric chosen, and a stop chooses none", async () => {
    const t = await setup()
    const { request, jobId } = await t.made()
    const plan = async () => (await api.get(`/partners/designs/${t.designId}/plan`, t.producer.headers)).data.plan
    // The activity page names no single fabric, and does not ask for one that is not to be chosen yet.
    const before = await plan()
    expect(before.needs).toEqual([])
    expect(before.phases.find((p: any) => p.key === "sample")).toMatchObject({ pieces: 3, fabric: null })
    expect(before.fabric_options.filter((o: any) => o.chosen)).toEqual([])
    expect((await t.check(jobId, { result: "passed", failed_fabric_ids: [t.cotton] })).data.message).toMatch(/no failed fabric/)
    expect((await t.check(jobId, { result: "passed" })).status).toBe(201)
    expect((await t.decide(request.id, "approve")).data.message).toMatch(/which fabric the full order/)
    expect((await t.decide(request.id, "stop", t.cotton)).data.message).toMatch(/no fabric to choose/)
    expect((await t.decide(request.id, "approve", t.cotton)).status).toBe(201)
    const [full] = (await t.list()).filter((r) => r.sample_of_request_id === request.id)
    expect(full.facets.materials.map((m: any) => m.inventory_item_id)).toEqual([t.cotton])
    expect((await plan()).fabric_options.filter((o: any) => o.chosen).map((o: any) => o.material_id)).toEqual([t.cotton])
  })
})
