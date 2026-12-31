/**
 * "Ask for a sample first" after a full-order price is in, accepted or not, and
 * what a price request now asks: sizes, finishing, whether the fabric is there.
 * Real routes throughout; money only through the webhook handler, no PayU call.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-sample-before-order
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { settlePurchaseBillPayment } from "../../src/lib/payments/purchase-bill-payu"
import { readRequestFabric } from "../../src/lib/request-fabric"
import { repairHalfSentSamples } from "../../src/lib/sample-first"
import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { tellMakersOfRequest } from "../../src/workflows/design-inquiries/create-estimate-request"
import { type ClubbedWorld, type Person, answer, clubbedWorld, payuPaid } from "../helpers/clubbed-design"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.mock("../../src/api/admin/lib/create-payu-link", () => ({
  ...jest.requireActual("../../src/api/admin/lib/create-payu-link"),
  createPayuLink: jest.fn(async (i: any) => ({ payment_link: "https://pay.example/x", invoice_number: i?.invoiceNumber ?? "x" })),
}))
jest.mock("../../src/lib/payments/payu-link-admin", () => ({
  ...jest.requireActual("../../src/lib/payments/payu-link-admin"),
  deactivatePayuLink: jest.fn(async () => true),
}))

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = () => clubbedWorld({ api, container: getContainer() })
  const inquiries = () => getContainer().resolve(DESIGN_INQUIRY_MODULE) as any
  const notes = async (q: any) =>
    (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(q, { take: null })) as any[]
  const asked = async (who: Person) => (await notes({ receiver_id: who.id, channel: "feed", trigger_type: "estimate_request" })).length
  const alerts = async (text: string) =>
    (await notes({ channel: "feed", template: "admin-ui" })).filter((n) => String(n.data?.description).includes(text))

  const ask = (w: ClubbedWorld, designId: string, body: any, who: Person = w.rina) =>
    answer(
      api.post(
        `/partners/designs/${designId}/estimate-requests`,
        { maker_ids: [w.neem.id], ...body, facets: { technique: "stitching", quantity: 1, ...(body.facets ?? {}) } },
        who.headers
      )
    )
  const sampleFirst = (w: ClubbedWorld, designId: string, responseId: string, over: any = {}, who?: Person) =>
    ask(w, designId, { purpose: "sample", full_quantity: 8, instead_of_response_id: responseId, ...over }, who)
  const list = async (w: ClubbedWorld, designId: string) =>
    (await api.get(`/partners/designs/${designId}/estimate-requests`, w.rina.headers)).data.estimate_requests as any[]
  const est = async (w: ClubbedWorld, designId: string, requestId: string) =>
    (await list(w, designId)).find((r) => r.id === requestId)?.estimates[0]
  const price = (w: ClubbedWorld, requestId: string, body: any = {}, who: Person = w.neem) =>
    answer(
      api.post(`/partners/inquiries/${requestId}/submit`, { verdict: "can_make", unit_price: 1500, full_order: { unit_price: 950 }, ...body }, who.headers)
    )
  const cancel = (w: ClubbedWorld, designId: string, id: string) =>
    answer(api.post(`/partners/designs/${designId}/estimate-requests/${id}/cancel`, {}, w.rina.headers))
  const live = async (designId: string) =>
    (await inquiries().listDesignInquiries({ design_id: designId, purpose: "sample" }, { take: null })) as any[]
  const start = async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Top")
    return { w, designId, e: await w.estimate(w.rina, designId, w.neem) }
  }

  it("a price not accepted yet: it waits, the maker finds it filled in, and it counts only as their new answer", async () => {
    const { w, designId, e } = await start()
    const before = await est(w, designId, e.requestId)
    const heard = await asked(w.neem)
    const sent = await sampleFirst(w, designId, e.responseId)
    expect([sent.status, sent.data.message]).toEqual([201, undefined])
    const sample = sent.data.estimate_request
    expect(await asked(w.neem)).toBe(heard + 1)

    expect(await est(w, designId, e.requestId)).toMatchObject({ state: "waiting_sample", sample_request_id: sample.id })
    const no = await w.accept(w.rina, designId, e)
    expect([no.status, no.data.message]).toEqual([400, expect.stringMatching(/sample first/)])
    expect((await sampleFirst(w, designId, e.responseId)).data.message).toMatch(/already asked/)

    const form = (await api.get(`/partners/inquiries/${sample.id}`, w.neem.headers)).data
    expect(form.inquiry.before_earlier_price).toBe(true)
    expect(form.response.full_prefill).toMatchObject({ unit_price: 1000, total: 8000, from_earlier_price: true })
    // Filled in is not given: nothing holds until they send it.
    expect((await est(w, designId, sample.id)).full_order ?? null).toBeNull()
    const old = (await api.get(`/partners/inquiries/${e.requestId}`, w.neem.headers)).data
    expect(old.inquiry.sample_first_request_id).toBe(sample.id)
    expect((await price(w, e.requestId, { unit_price: 700, full_order: undefined })).data.message).toMatch(/sample first/)

    expect((await price(w, sample.id)).status).toBe(200)
    const now = await est(w, designId, sample.id)
    expect(now.full_order).toMatchObject({ unit_price: 950, quantity: 8, holds: true })
    expect(new Date(now.full_order.firm_until).getTime()).toBeGreaterThan(new Date(before.firm_until).getTime() + 60 * 86400000)
    expect((await est(w, designId, e.requestId)).state).toBe("replaced")

    // 🔴 The producer drops the sample: the earlier price does not come back.
    expect((await cancel(w, designId, sample.id)).status).toBe(200)
    expect((await est(w, designId, e.requestId)).state).toBe("replaced")
    expect((await w.accept(w.rina, designId, e)).data.message).toMatch(/new price/)
    expect((await sampleFirst(w, designId, e.responseId)).data.message).toMatch(/new price/)
  })

  it("taken back, or refused, before a new price: the earlier price is back with its own end date", async () => {
    for (const how of ["cancel", "refuse"]) {
      const { w, designId, e } = await start()
      const before = await est(w, designId, e.requestId)
      const sample = (await sampleFirst(w, designId, e.responseId)).data.estimate_request
      if (how === "cancel") expect((await cancel(w, designId, sample.id)).status).toBe(200)
      else expect((await price(w, sample.id, { verdict: "cannot_make", unit_price: undefined, full_order: undefined })).status).toBe(200)
      expect(await est(w, designId, e.requestId)).toMatchObject({ state: "firm", firm_until: before.firm_until, sample_request_id: null })
      expect((await w.accept(w.rina, designId, e)).status).toBe(201)
    }
  })

  it("accepted, not paid: the acceptance and its pay link go, the fabric stays the producer's, the maker gets one message", async () => {
    const { w, designId, e } = await start()
    const silk = await w.buySilk(w.rina)
    const bill = (await w.accept(w.rina, designId, e, { purchase_ids: [silk.id] })).data.bill
    const pending = await w.pendingPayment(bill.id)
    const heard = await asked(w.neem)
    const feed = (await notes({ receiver_id: w.neem.id })).length

    const sent = await sampleFirst(w, designId, e.responseId)
    expect([sent.status, sent.data.message]).toEqual([201, undefined])
    expect((await w.bill(bill.id)).status).toBe("cancelled")
    expect((await w.bills.retrievePurchaseBillPayment(pending.id)).status).toBe("cancelled")
    expect((await w.bills.listPurchaseBillJobs({ bill_id: bill.id })).map((j: any) => j.status)).toEqual(["cancelled"])
    expect((await w.bills.retrieveInventoryOrder(silk.id)).status).toBe("Pending")
    expect(await est(w, designId, e.requestId)).toMatchObject({ state: "waiting_sample", accepted_at: null })
    expect(await asked(w.neem)).toBe(heard + 1)
    // Nothing that reads as the job being lost: only the request itself.
    const said = (await notes({ receiver_id: w.neem.id })).slice()
    expect(said.length).toBeGreaterThan(feed)
    expect([...new Set(said.map((n) => n.trigger_type))]).toEqual(["estimate_request"])

    // 🔴 The pay page was still open and the money came in: staff are told, the maker gets no job.
    const out = await settlePurchaseBillPayment(getContainer(), pending.id, { txnid: `late-${pending.id}` }, { verifyTransaction: payuPaid })
    expect(out.settled).toBe(false)
    expect(await alerts(bill.id)).not.toHaveLength(0)
    expect((await w.bills.listPurchaseBillJobs({ bill_id: bill.id })).map((j: any) => j.status)).toEqual(["cancelled"])
    expect(await est(w, designId, e.requestId)).toMatchObject({ state: "waiting_sample", accepted_at: null })
  })

  it("🔴 money that lands while the acceptance is being taken back goes to staff, and the maker gets no job", async () => {
    const { w, designId, e } = await start()
    const bill = (await w.accept(w.rina, designId, e)).data.bill
    const pending = await w.pendingPayment(bill.id)
    const original = w.bills.updatePurchaseBills.bind(w.bills)
    let paid = false
    w.bills.updatePurchaseBills = async (data: any, ...rest: any[]) => {
      if (!paid && data?.id === bill.id && data.status === "cancelled") {
        paid = true
        await w.payRow(pending.id)
      }
      return original(data, ...rest)
    }
    const res = await sampleFirst(w, designId, e.responseId)
    w.bills.updatePurchaseBills = original
    expect([paid, res.status]).toEqual([true, 201])
    expect((await w.bills.retrievePurchaseBillPayment(pending.id)).status).toBe("paid")
    expect((await alerts(bill.id)).map((n) => n.data.title)).toContain("Payment on a withdrawn estimate")
    const [job] = await w.bills.listPurchaseBillJobs({ bill_id: bill.id })
    expect([job.status, job.production_run_id ?? null]).toEqual(["cancelled", null])
    expect(await est(w, designId, e.requestId)).toMatchObject({ state: "waiting_sample", accepted_at: null })
  })

  it("🔴 paid wins: before the press, and at the same moment", async () => {
    const { w, designId, e } = await start()
    const bill = (await w.accept(w.rina, designId, e)).data.bill
    const heard = await asked(w.neem)
    const pending = await w.pendingPayment(bill.id)
    // The last read said unpaid; the money lands before the job is taken back.
    const original = w.bills.listPurchaseBillJobs.bind(w.bills)
    let reads = 0
    w.bills.listPurchaseBillJobs = async (...args: any[]) => {
      const rows = await original(...args)
      // Reads 1 and 2 check the rules, the third is the taking back itself.
      if (args[0]?.design_inquiry_response_id && ++reads === 3) await w.payRow(pending.id)
      return rows
    }
    const res = await sampleFirst(w, designId, e.responseId)
    w.bills.listPurchaseBillJobs = original
    expect(reads).toBeGreaterThanOrEqual(3)
    expect(res.status).toBe(400)
    expect(await live(designId)).toHaveLength(0)
    expect(await asked(w.neem)).toBe(heard)
    expect((await original({ bill_id: bill.id })).map((j: any) => j.status)).toEqual(["sent"])
    expect(await est(w, designId, e.requestId)).toMatchObject({ state: "accepted" })

    const again = await sampleFirst(w, designId, e.responseId)
    expect([again.status, again.data.message]).toEqual([400, expect.stringMatching(/already has the full job/)])
  })

  it("🔴 something fails on the way: the accepted price is still there and nobody was told", async () => {
    const { w, designId, e } = await start()
    const bill = (await w.accept(w.rina, designId, e)).data.bill
    const heard = await asked(w.neem)
    const boom = jest.spyOn(inquiries(), "updateDesignInquiryResponses").mockRejectedValueOnce(new Error("disk full"))
    const res = await sampleFirst(w, designId, e.responseId)
    boom.mockRestore()
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(await live(designId)).toHaveLength(0)
    expect(await asked(w.neem)).toBe(heard)
    expect(await est(w, designId, e.requestId)).toMatchObject({ state: "accepted" })
    expect((await w.bill(bill.id)).status).toBe("awaiting_payment")
    expect(await w.payBill(bill.id)).toBeGreaterThan(0)
    // The lock was given back: the next press is answered, not timed out.
    expect((await sampleFirst(w, designId, e.responseId)).data.message).toMatch(/already has the full job/)
  })

  it("three presses at once, and a press racing an accept: one sample, never both open", async () => {
    const { w, designId, e } = await start()
    const presses = await Promise.all([1, 2, 3].map(() => sampleFirst(w, designId, e.responseId)))
    expect(presses.map((p) => p.status).sort()).toEqual([201, 400, 400])
    expect(await live(designId)).toHaveLength(1)

    for (let i = 0; i < 3; i++) {
      const id = await w.design(w.rina, "Race")
      const r = await w.estimate(w.rina, id, w.neem)
      const [a, s] = await Promise.all([w.accept(w.rina, id, r), sampleFirst(w, id, r.responseId)])
      expect(s.status).toBeLessThan(500)
      expect(a.status).toBeLessThan(500)
      const now = await est(w, id, r.requestId)
      const held = (await live(id)).length
      // Either the sample stands in front and nothing is accepted, or the accept won and no sample was sent.
      expect([held, now.state]).toEqual(s.status === 201 ? [1, "waiting_sample"] : [0, "accepted"])
    }
  })

  it("🔴 stopped half way: unseen by the maker, and put right by the next press or the job", async () => {
    const { w, designId, e } = await start()
    const bill = (await w.accept(w.rina, designId, e)).data.bill
    const draft = async (ago = 20) => {
      const inquiry = await inquiries().createDesignInquiries({
        design_id: designId, title: "Sample: Top", status: "open", kind: "estimate", requested_by_partner_id: w.rina.id,
        facets: { technique: "stitching", quantity: 1 }, purpose: "sample", full_quantity: 8, sent_by: "partner",
        sample_instead_of_response_id: e.responseId, waits_to_send_at: new Date(Date.now() - ago * 60000),
      })
      await inquiries().createDesignInquiryResponses({ inquiry_id: inquiry.id, partner_id: w.neem.id, invited_at: new Date() })
      return inquiry.id as string
    }
    const repair = () => repairHalfSentSamples(getContainer(), (id) => tellMakersOfRequest(getContainer(), id))
    const heard = await asked(w.neem)

    // Stopped before the taking back: the producer keeps what they had.
    const first = await draft()
    expect((await answer(api.get(`/partners/inquiries/${first}`, w.neem.headers))).status).toBe(404)
    expect((await price(w, first)).status).toBe(404)
    const mine = (await api.get("/partners/inquiries", w.neem.headers)).data.inquiries
    expect(mine.map((i: any) => i.id)).not.toContain(first)
    expect((await list(w, designId)).map((r) => r.id)).not.toContain(first)
    expect((await repair()).removed).toContain(first)
    expect((await w.bill(bill.id)).status).toBe("awaiting_payment")

    // One still under way is left alone.
    const fresh = await draft(1)
    const none = await repair()
    expect([...none.removed, ...none.sent, ...none.for_staff]).not.toContain(fresh)

    // A second press cleans up and goes through; the acceptance is taken back once.
    const sent = await sampleFirst(w, designId, e.responseId)
    expect(sent.status).toBe(201)
    expect((await live(designId)).map((i) => i.id)).toEqual([sent.data.estimate_request.id])
    expect(await asked(w.neem)).toBe(heard + 1)

    // Stopped after the taking back: it is sent now, once.
    await cancel(w, designId, sent.data.estimate_request.id)
    const second = await draft()
    // Meanwhile the earlier price cannot be taken.
    expect((await w.accept(w.rina, designId, e)).status).toBe(400)
    const [a, b] = await Promise.all([repair(), repair()])
    expect([...a.sent, ...b.sent].filter((id) => id === second)).toHaveLength(1)
    expect(await asked(w.neem)).toBe(heard + 2)
    expect((await price(w, second)).status).toBe(200)
    await cancel(w, designId, second)
  })

  it("accepted with its job gone: a person is told once, and a press does not make it worse", async () => {
    const { w, designId, e } = await start()
    const bill = (await w.accept(w.rina, designId, e)).data.bill
    const [job] = await w.bills.listPurchaseBillJobs({ bill_id: bill.id })
    await w.bills.updatePurchaseBillJobs({ id: job.id, status: "cancelled" })
    const inquiry = await inquiries().createDesignInquiries({
      design_id: designId, title: "Sample: Top", status: "open", kind: "estimate", requested_by_partner_id: w.rina.id,
      facets: { technique: "stitching", quantity: 1 }, purpose: "sample", full_quantity: 8, sent_by: "partner",
      sample_instead_of_response_id: e.responseId, waits_to_send_at: new Date(Date.now() - 20 * 60000),
    })
    await inquiries().createDesignInquiryResponses({ inquiry_id: inquiry.id, partner_id: w.neem.id, invited_at: new Date() })
    const repair = () => repairHalfSentSamples(getContainer(), async () => { throw new Error("must not send") })
    expect((await repair()).for_staff).toEqual([inquiry.id])
    await repair()
    expect(await alerts(inquiry.id)).toHaveLength(1)
    expect((await sampleFirst(w, designId, e.responseId)).data.message).toMatch(/half taken back/)
    await inquiries().deleteDesignInquiries(inquiry.id)
  })

  it("only this maker, this work, this producer, and never a chain of stages", async () => {
    const { w, designId, e } = await start()
    const other = await w.maker("Otherstitch")
    const stranger = await w.producer("Stranger")
    const elsewhere = await w.design(stranger, "Theirs")
    expect((await sampleFirst(w, elsewhere, e.responseId, {}, stranger)).status).toBe(404)
    expect((await sampleFirst(w, designId, e.responseId, {}, stranger)).status).toBeGreaterThanOrEqual(400)
    expect((await sampleFirst(w, designId, e.responseId, { maker_ids: [other.id] })).data.message).toMatch(/nobody else/)
    expect((await sampleFirst(w, designId, e.responseId, { maker_ids: [w.neem.id, other.id] })).data.message).toMatch(/nobody else/)
    expect((await sampleFirst(w, designId, e.responseId, { facets: { technique: "hand_embroidery" } })).data.message).toMatch(/same work/)
    expect((await sampleFirst(w, designId, e.responseId, { purpose: "production", full_quantity: null })).data.message).toMatch(/Only a sample/)
    const waiting = await ask(w, designId, { facets: { quantity: 8 } })
    expect((await sampleFirst(w, designId, waiting.data.estimate_request.estimates[0].response_id)).status).toBe(400)
    await inquiries().updateDesignInquiryResponses({ id: e.responseId, firm_until: new Date(Date.now() - 1000) })
    expect((await sampleFirst(w, designId, e.responseId)).data.message).toMatch(/no longer holds/)

    const two = await w.design(w.rina, "Two stages")
    const a = await w.estimate(w.rina, two, w.neem)
    const b = await w.estimate(w.rina, two, other, 8, 300, a.requestId)
    expect((await sampleFirst(w, two, a.responseId)).data.message).toMatch(/several stages/)
    expect((await sampleFirst(w, two, b.responseId, { maker_ids: [other.id] })).data.message).toMatch(/several stages/)
    expect(await live(two)).toHaveLength(0)
  })

  it("sizes: they add up, come from the design, and adding one never touches the others", async () => {
    const w = await world()
    const designId = await w.design(w.rina, "Shirt")
    const add = (body: any, who: Person = w.rina) => answer(api.post(`/partners/designs/${designId}/sizes`, body, who.headers))
    const designs: any = getContainer().resolve(DESIGN_MODULE)
    // The older way of writing sizes, before size sets.
    await designs.updateDesigns({ id: designId, custom_sizes: { M: { chest: 40, length: 0 } } })
    expect((await add({ size_label: "S" }, w.neem)).status).toBeGreaterThanOrEqual(400)
    expect((await add({ size_label: "S", measurements: { chest: 0 } })).status).toBe(400)
    const taps = await Promise.all([1, 2, 3].map(() => add({ size_label: "S" })))
    expect(taps.map((t) => t.status)).toEqual([201, 201, 201])
    expect(taps[2].data.sizes).toEqual([
      { label: "M", measurements: { chest: 40 }, unit: null },
      { label: "S", measurements: null, unit: "cm" },
    ])
    expect((await designs.retrieveDesign(designId)).custom_sizes).toMatchObject({ M: { chest: 40 } })
    expect((await add({ size_label: "s ", measurements: { chest: 96.5 } })).data.sizes[1]).toEqual({ label: "S", measurements: { chest: 96.5 }, unit: "cm" })
    expect((await add({ size_label: "M", measurements: { chest: 1 } })).data.message).toMatch(/already has measurements/)
    expect((await designs.listDesignSizeSets({ design_id: designId })).length).toBe(2)

    const facets = (over: any) => ({ facets: { quantity: 60, ...over } })
    expect((await ask(w, designId, facets({ sizes: [{ label: "S", pieces: 20 }, { label: "M", pieces: 39 }] }))).data.message).toMatch(/add up to 59/)
    expect((await ask(w, designId, facets({ sizes: [{ label: "S", pieces: 30 }, { label: "s", pieces: 30 }] }))).data.message).toMatch(/twice/)
    expect((await ask(w, designId, facets({ sizes: [{ label: "XXL", pieces: 60 }] }))).data.message).toMatch(/Add the size XXL/)
    expect((await ask(w, designId, facets({ full_sizes: [{ label: "S", pieces: 60 }] }))).data.message).toMatch(/Only a sample/)
    // Measurements are the design's own, whatever the browser sends.
    const ok = await ask(w, designId, facets({ sizes: [{ label: "s", pieces: 20, measurements: { chest: 5 } }, { label: "M", pieces: 40 }], washing: "undecided", shrinkage_test: "lab", sends_reference_piece: true }))
    expect(ok.status).toBe(201)
    const id = ok.data.estimate_request.id
    const seen = (await api.get(`/partners/inquiries/${id}`, w.neem.headers)).data.inquiry.facets
    expect(seen).toMatchObject({ size: "S 20, M 40", washing: "undecided", shrinkage_test: "lab", sends_reference_piece: true })
    expect(seen.sizes).toEqual([
      { label: "S", pieces: 20, measurements: { chest: 96.5 }, unit: "cm" },
      { label: "M", pieces: 40, measurements: { chest: 40 }, unit: null },
    ])
    const amend = (body: any) => answer(api.post(`/partners/designs/${designId}/estimate-requests/${id}`, body, w.rina.headers))
    expect((await amend({ sizes: [{ label: "S", pieces: 1 }] })).data.message).toMatch(/add up to 1/)
    expect((await amend({ sizes: [{ label: "S", pieces: 60 }], washing: "washed" })).status).toBe(200)
    expect((await api.get(`/partners/inquiries/${id}`, w.neem.headers)).data.inquiry.facets).toMatchObject({ size: "S 60", washing: "washed", shrinkage_test: "lab" })
    // The old free text still shows.
    const old = await ask(w, designId, { facets: { quantity: 5, size: "Free size, loose" } })
    expect((await api.get(`/partners/inquiries/${old.data.estimate_request.id}`, w.neem.headers)).data.inquiry.facets.size).toBe("Free size, loose")
  })

  it("the fabric: stock held for this producer is there for them, the sample and the full order are judged apart", async () => {
    const w = await world()
    const post = (url: string, body: any) => api.post(url, body, w.admin)
    const designId = await w.design(w.rina, "Shirt")
    const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    const { INVENTORY_ITEM } = { INVENTORY_ITEM: "inventory_item_id" }
    const attach = (item: string) => link.create({ [DESIGN_MODULE]: { design_id: designId }, [Modules.INVENTORY]: { [INVENTORY_ITEM]: item } })
    // 12 m, all of it at the maker's and reserved for Rina: free stock reads 0.
    const linen = (await post("/admin/inventory-items", { title: "Invented linen", sku: `linen-${w.tag}` })).data.inventory_item.id
    await post(`/admin/inventory-items/${linen}/rawmaterials`, { rawMaterialData: { name: "Invented linen", composition: "test", unit_of_measure: "Meter", unit_cost: 100, cost_currency: "inr" } })
    await (getContainer().resolve(Modules.INVENTORY) as any).createInventoryLevels([{ inventory_item_id: linen, location_id: w.neem.home, stocked_quantity: 12 }])
    await post("/admin/material-earmarks", { inventory_item_id: linen, holder_partner_id: w.neem.id, held_for_partner_id: w.rina.id, quantity: 12 })
    expect(await w.level(linen, w.neem.home)).toEqual({ stocked: 12, reserved: 12 })
    await attach(linen)

    const look = async (metres: number | null, who: Person = w.rina, id = designId) =>
      (
        await readRequestFabric(getContainer(), {
          producer_partner_id: who.id,
          design_id: id,
          asks: [{ id: "ask", materials: [{ inventory_item_id: linen, name: "Invented linen", metres_per_piece: metres, source: "jyt" }], pieces: 1, full_pieces: 60 }],
        })
      ).get("ask")
    expect(await look(1.75)).toEqual([
      {
        inventory_item_id: linen, name: "Invented linen", ready: 12,
        asked: { metres: 1.75, state: "in_stock", missing: 0 },
        full: { metres: 105, state: "woven_to_order", missing: 93 },
        held_at: { [w.neem.id]: 12 },
      },
    ])
    expect((await look(null))![0].asked).toEqual({ metres: null, state: "unknown", missing: 0 })
    // Held for Rina means not there for anybody else.
    const stranger = await w.producer("Stranger")
    const theirs = await w.design(stranger, "Theirs")
    await link.create({ [DESIGN_MODULE]: { design_id: theirs }, [Modules.INVENTORY]: { inventory_item_id: linen } })
    expect((await look(1.75, stranger, theirs))![0]).toMatchObject({ ready: 0, asked: { state: "woven_to_order", missing: 1.75 } })

    const materials = [{ name: "Invented linen", inventory_item_id: linen, metres_per_piece: 1.75, source: "jyt" }]
    const sent = await ask(w, designId, { purpose: "sample", full_quantity: 60, facets: { materials } })
    expect(sent.status).toBe(201)
    const id = sent.data.estimate_request.id
    expect((await list(w, designId))[0].fabric[0]).toMatchObject({ asked: { state: "in_stock" }, full: { state: "woven_to_order", missing: 93 } })
    // 🔴 The maker reads ready or to be woven; no amount in stock, no item, no supplier.
    const seen = (await api.get(`/partners/inquiries/${id}`, w.neem.headers)).data
    expect(seen.inquiry.facets.materials).toEqual([
      { name: "Invented linen", metres_per_piece: 1.75, metres: 1.75, full_metres: 105, you_supply: false, fabric: "in_stock", full_fabric: "woven_to_order" },
    ])
    expect(JSON.stringify(seen)).not.toMatch(/"ready"|"missing"|"held_at"|inventory_item_id/)
    // Nothing was ordered or taken by asking.
    expect(await w.level(linen, w.neem.home)).toEqual({ stocked: 12, reserved: 12 })
  })
})
