/**
 * What the sampling flow gets WRONG today. Each test says what should happen,
 * so each one FAILS until the code it names is put right. Then it moves to
 * producer-sample-edges.spec.ts. Real routes, invented figures.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-sample-edge-bugs
 */
import { generateKeyPairSync } from "node:crypto"

import { __resetLinkJtis, linkRequest } from "../../src/lib/jyt-link"
import { sampleWorld } from "../helpers/sample-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

// No payment provider is ever called from here.
jest.mock("../../src/api/admin/lib/create-payu-link", () => ({
  ...jest.requireActual("../../src/api/admin/lib/create-payu-link"),
  createPayuLink: jest.fn(async (i: any) => ({ payment_link: "https://pay.example/x", invoice_number: i?.invoiceNumber ?? "x" })),
}))
jest.mock("../../src/lib/payments/payu-link-admin", () => ({
  ...jest.requireActual("../../src/lib/payments/payu-link-admin"),
  deactivatePayuLink: jest.fn(async () => undefined),
}))

jest.setTimeout(300 * 1000)
const DAY = 24 * 60 * 60 * 1000

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const w = sampleWorld(api as any, getContainer)

  // lib/sample-price.ts, sampleJobs: a job still waiting for payment counts as "pattern made".
  it("the pattern is paid by the sample that is made, not by one that was never paid", async () => {
    const t = await w.setup()
    const unpaid = await t.accepted()
    const made = await t.paid()
    // Paying the second took the unpaid one back already: nothing is left to withdraw.
    expect((await t.act(unpaid.request.id, "withdraw")).status).toBe(400)
    expect((await w.jobRow(unpaid.jobId)).status).toBe("cancelled")
    const live = (await w.bills().listPurchaseBillJobs({ design_id: t.designId })).filter((j: any) => j.status !== "cancelled")
    expect(live.map((j: any) => j.id)).toEqual([made.jobId])
    // The maker cut a pattern for this one.
    expect(Number(live[0].pattern_amount)).toBe(1000)
  })

  // lib/sample-price.ts, fabricLines: any line of the design counts, also one taken for another sample.
  it("a second sample is not shown the first sample's cloth as its own", async () => {
    const t = await w.setup({ held: 11.8 })
    const first = await t.ask()
    await t.price(first.id)
    const line = (await t.attach({ earmark_id: t.plain.earmark, quantity: 2, sample_response_id: first.estimates[0].response_id })).data.material
    const took = await t.accept(first, { jyt_material_line_ids: [line.id] })
    await w.payBill(took.data.bill.id)

    const second = await t.ask()
    await t.price(second.id)
    // It needs 2 m of its own, and 9.8 m are still held for this producer.
    const [fabric] = (await t.read(second.id)).estimates[0].sample_price.fabric
    expect(fabric).toMatchObject({ taken: false, line_id: null, metres_used: 2, metres_billed: 2 })
  })

  // workflows/inventory_orders/attach-jyt-material.ts, noMinimum: nothing asks for at least the sample's metres.
  it("a sample's cloth at the maker cannot be taken for less than the sample uses", async () => {
    const t = await w.setup({ held: 11.8 })
    const request = await t.ask()
    await t.price(request.id)
    const part = await t.attach({ earmark_id: t.plain.earmark, quantity: 0.5, sample_response_id: request.estimates[0].response_id })
    const { fabric } = (await t.read(request.id)).estimates[0].sample_price
    expect(part.data.message).toBe("This sample needs 2 m of this fabric. Take at least that much.")
    // Refused, or the price goes on to say that 2 m are paid for.
    expect({ refused: part.status >= 400, billed: fabric.reduce((s: number, f: any) => s + f.metres_billed, 0) }).toMatchObject({ billed: 2 })
  })

  // lib/sample-price.ts, fabricLines: a line shorter than the sample needs is the whole of its cloth.
  it("cloth taken before, but too little for the sample, is not the whole price", async () => {
    const t = await w.setup()
    const request = await t.ask({}, 3)
    await t.price(request.id)
    expect((await t.attach({ quantity: 3 })).status).toBe(201)
    const p = (await t.read(request.id)).estimates[0].sample_price
    const billed = p.fabric.reduce((s: number, f: any) => s + f.metres_billed, 0)
    // 3 pieces use 6 m. Either all of it is in the price, or the price is not called complete.
    expect({ used: p.fabric[0].metres_used, complete: p.total != null && billed < 6 }).toEqual({ used: 6, complete: false })
  })

  // workflows/design-inquiries/accept-estimate.ts, priceOfJob: only a request with a choice of fabrics is refused.
  it("a sample whose cloth has no price now is not billed without the maker's 10% on it", async () => {
    const t = await w.setup({ stock: 0 })
    const request = await t.ask()
    await t.price(request.id)
    const [e] = (await t.read(request.id)).estimates
    expect(e.sample_price).toMatchObject({ fabric_not_priced: ["Edge cloth"], total: null })
    const took = await t.accept(request)
    const extra = took.status === 201 ? Number((await w.jobRow(took.data.job_id)).maker_extra_amount) : null
    // Not refused: 10% of what JYT will bill, 3 m at 600, and of 400 (both halves are on the metres billed).
    expect(extra).toBe(220)
  })

  // api/partners/inquiries/[inquiryId]/submit: the maker's own `quantity` is taken, the cloth is for the producer's.
  it("the maker cannot price another number of sample pieces than was asked", async () => {
    const t = await w.setup()
    const request = await t.ask()
    const five = await t.price(request.id, { quantity: 5 })
    const [e] = (await t.read(request.id)).estimates
    // Refused, or the cloth follows: 5 pieces use 10 m.
    if (five.status === 200) expect({ pieces: e.quantity, metres: e.sample_price.fabric[0].metres_used }).toEqual({ pieces: e.quantity, metres: 2 * e.quantity })
    else expect(five.status).toBe(400)
  })

  // api/partners/inquiries/[inquiryId]/submit: "cannot make" clears the agreed price, and with it the guard.
  it("a price agreed with the sample cannot be raised by saying no first", async () => {
    const t = await w.setup()
    const s = await t.made()
    await t.check(s.jobId, { result: "passed" })
    const [full] = (await t.act(s.request.id, "sample-decision", { decision: "approve" })).data.full_requests
    const higher = () => t.price(full.id, { unit_price: 700, full_order: undefined })
    expect((await higher()).data.message).toMatch(/not raise it/)
    await t.price(full.id, { verdict: "cannot_make", unit_price: undefined, full_order: undefined })
    expect((await higher()).status).toBe(400)
  })

  // workflows/design-inquiries/sample-fault.ts, decideSampleFault: waits for the hourly job, not for the date it names.
  it("JYT can decide as soon as the maker's two days are over", async () => {
    const t = await w.setup()
    const s = await t.made()
    await t.check(s.jobId, { result: "failed", notes: "Crooked hem" })
    await w.bills().updatePurchaseBillJobs({ id: s.jobId, fault_told_at: new Date(Date.now() - 2 * DAY - 60_000) })
    const r = await t.rule(s.jobId, { maker_at_fault: true, reason: "The hem is crooked" })
    expect([r.status, r.data.message]).toEqual([201, undefined])
  })

  describe("over the link", () => {
    const KEYS = ["JYT_INSTANCE_PROFILE", "JYT_DEDICATED_INSTANCES", "JYT_LINK_PRIVATE_KEY", "JYT_INSTANCE_AUDIENCE", "JYT_LINK_PARTNER_ID", "JYT_LINK_URL"]
    const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]))
    afterEach(() => {
      for (const k of KEYS) {
        if (saved[k] === undefined) delete process.env[k]
        else process.env[k] = saved[k]
      }
      __resetLinkJtis()
    })
    const asStore = (partnerId: string) => {
      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
      const audience = `${partnerId.toLowerCase()}.test`
      delete process.env.JYT_INSTANCE_PROFILE
      process.env.JYT_LINK_URL = String((api as any).defaults?.baseURL ?? "").replace(/\/+$/, "")
      process.env.JYT_LINK_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString()
      process.env.JYT_INSTANCE_AUDIENCE = audience
      process.env.JYT_LINK_PARTNER_ID = partnerId
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        { partner_id: partnerId, audience, api_url: `https://${audience}`, instance_public_key: publicKey.export({ type: "spki", format: "pem" }).toString() },
      ])
      return (path: string, body?: unknown) =>
        linkRequest(path, { body }).then((data: any) => ({ status: 200, data }), (e: any) => ({ status: e.status as number, data: e.body }))
    }

    // lib/jyt-link-production.ts, linkAcceptEstimate: `expected_amount` is accepted and never looked at.
    it("a store that names the amount it saw is not billed another", async () => {
      const t = await w.setup()
      const request = await t.ask()
      await t.price(request.id)
      const link = asStore(t.producer.id)
      const r = await link(`/link/production/estimate-requests/${request.id}/accept`, { response_id: request.estimates[0].response_id, expected_amount: 5 })
      expect(r.status).toBe(400)
      expect((await t.read(request.id)).estimates[0].accepted_at).toBeNull()
    })

    // lib/jyt-link-production.ts, linkSendEstimateRequest: `pick_one_fabric` is accepted and dropped.
    it("a choice of fabrics is refused, not sent as an order in all of them", async () => {
      const t = await w.setup()
      const link = asStore(t.producer.id)
      const r = await link("/link/production/estimate-requests", {
        reference_id: "edge-pick",
        design_id: t.designId,
        maker_ids: [t.maker.id],
        facets: { technique: "stitching", quantity: 6, materials: [t.material()] },
        pick_one_fabric: true,
      })
      expect(r.status).toBe(400)
      expect(await t.list()).toHaveLength(0)
    })
  })
})
