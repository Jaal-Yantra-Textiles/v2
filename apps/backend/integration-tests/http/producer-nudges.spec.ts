/**
 * The four reminders to a producer, on real requests, prices, payments and
 * deliveries: when each goes, that it goes once, and that it stops with what
 * the producer did. Only the clock is moved. Invented names and figures.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-nudges
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { runProducerNudges } from "../../src/lib/producer-nudges"
import { PARTNER_MODULE } from "../../src/modules/partner"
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
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const w = sampleWorld(api as any, getContainer)
  type T = Awaited<ReturnType<typeof w.setup>>

  beforeEach(() => {
    process.env.PRODUCER_NUDGES = new Date(Date.now() - DAY).toISOString()
  })
  afterEach(() => {
    delete process.env.PRODUCER_NUDGES
  })

  /** One round, `days` after `from`. */
  const round = (days: number, from: Date | string | number = Date.now()) =>
    runProducerNudges(getContainer(), new Date(new Date(from).getTime() + days * DAY))
  /** Every reminder this producer got, by the way it came: "title|rest" for the app, the subject for email. */
  const got = async (t: T) => {
    const rows: any[] = await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
      { to: [t.producer.id, t.producer.email] },
      { take: null, order: { created_at: "ASC" } }
    )
    const mine = rows.filter((r) => String(r.trigger_type).startsWith("producer_nudge_"))
    const app = (channel: string) => mine.filter((r) => r.channel === channel).map((r) => [r.data.title, r.data.description].filter(Boolean).join(" "))
    return { bell: app("feed"), push: app("push"), email: mine.filter((r) => r.channel === "email"), others: mine.filter((r) => !["feed", "push", "email"].includes(r.channel)) }
  }
  /** Exactly these sentences, each once in the bell, on the phone and by email, and by nothing else. */
  const expectOnly = async (t: T, sentences: string[]) => {
    const g = await got(t)
    expect({ bell: g.bell, push: g.push }).toEqual({ bell: sentences, push: sentences })
    expect(g.email).toHaveLength(sentences.length)
    g.email.forEach((m, i) => {
      expect(sentences[i].startsWith(m.data._template_subject)).toBe(true)
      expect([m.data.title, m.data.rest].filter(Boolean).join(" ")).toBe(sentences[i])
      expect(m.data._template_html_content).toContain(m.data.design_url)
    })
    expect(g.others).toEqual([])
  }
  const inIndia = (d: Date | string) =>
    new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })

  const PICK = "Choose the fabric for your sample of Edge shirt. The maker starts when you have chosen."
  const PRICE = (until: string, maker = "Edge Tailor 1") => `${maker} has sent a price for Edge shirt. It holds until ${inIndia(until)}.`

  /** A sample asked for with two fabrics to pick from. */
  const choice = async (t: T, name = "Edge dyed") => {
    const dyed = await t.cloth(name, { cost: 700, stock: 40 })
    await api.post(`/admin/designs/${t.designId}/inventory`, { inventoryIds: [dyed.id] }, t.admin)
    const request = await t.ask({ pick_one_fabric: true, facets: { materials: [t.material(), t.material(dyed.id, name)] } })
    return { request, dyed: dyed.id }
  }
  const priced = async (t: T, over: any = {}) => {
    const request = await t.ask(over)
    expect((await t.price(request.id)).status).toBe(200)
    return { request, answer: (await t.read(request.id)).estimates[0] }
  }

  describe("a fabric that is not picked", () => {
    it("is reminded once, 2 days after the request, however often a round runs", async () => {
      const t = await w.setup()
      const { request } = await choice(t)
      expect(await round(2 - 1 / 24, request.created_at)).toEqual([])
      expect(await round(2, request.created_at)).toHaveLength(1)
      await expectOnly(t, [PICK])
      for (const days of [2, 2.1, 5, 9]) expect(await round(days, request.created_at)).toEqual([])
      await expectOnly(t, [PICK])
    })

    it("two rounds at the same moment send one", async () => {
      const t = await w.setup()
      const { request } = await choice(t)
      await Promise.all([1, 2, 3].map(() => round(2, request.created_at)))
      await round(2, request.created_at)
      await expectOnly(t, [PICK])
    })

    // Rounds are a night apart, so "again" is the next night: 24 h later is inside the 36 h, 48 h is not.
    it("an email that did not go out is tried again the next night, and not the night after", async () => {
      const t = await w.setup()
      const { request } = await choice(t)
      const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      const loseEmail = () => pg.raw(`delete from notification where channel = 'email' and "to" = ? and trigger_type like 'producer_nudge%'`, [t.producer.email])
      await round(2, request.created_at)
      await loseEmail()
      await pg.raw(`update notification set created_at = now() - interval '24 hours' where receiver_id = ?`, [t.producer.id])
      await round(3, request.created_at)
      await expectOnly(t, [PICK])
      await loseEmail()
      await pg.raw(`update notification set created_at = now() - interval '48 hours' where receiver_id = ?`, [t.producer.id])
      await round(4, request.created_at)
      const g = await got(t)
      expect([g.bell.length, g.push.length, g.email.length]).toEqual([1, 1, 0])
    })

    it("stops once picked, once taken back, once every maker said no, and after 14 days", async () => {
      const t = await w.setup()
      const picked = await choice(t)
      expect((await t.act(picked.request.id, "fabric", { inventory_item_id: picked.dyed })).status).toBeLessThan(300)
      const { request: gone } = await choice(t, "Edge blue")
      expect((await t.act(gone.id, "cancel")).status).toBeLessThan(300)
      const { request: refused } = await choice(t, "Edge green")
      expect((await t.price(refused.id, { verdict: "cannot_make", unit_price: undefined, full_order: undefined })).status).toBe(200)
      expect(await round(3)).toEqual([])
      const { request: old } = await choice(t, "Edge red")
      expect(await round(14, old.created_at)).toEqual([])
      await expectOnly(t, [])
      // The same request is reminded inside its time: the rounds above did look.
      expect(await round(13.9, old.created_at)).toHaveLength(1)
    })

    it("is not asked for where there is nothing to pick", async () => {
      const t = await w.setup()
      await t.ask()
      expect(await round(3)).toEqual([])
    })
  })

  describe("a price that is not accepted", () => {
    it("is reminded after 2 days and once more after 5, with the day it holds until", async () => {
      const t = await w.setup()
      const { answer } = await priced(t)
      const said = PRICE(answer.firm_until)
      expect(await round(1.9, answer.submitted_at)).toEqual([])
      for (const days of [2, 2.5, 4.9]) await round(days, answer.submitted_at)
      await expectOnly(t, [said])
      for (const days of [5, 5.1, 9, 13.9]) await round(days, answer.submitted_at)
      await expectOnly(t, [said, said])
      expect(await round(14.1, answer.submitted_at)).toEqual([])
    })

    it("the producer and our staff can read back what was sent, by which reminder it was", async () => {
      const t = await w.setup()
      const { answer } = await priced(t)
      await round(2, answer.submitted_at)
      const own = async (trigger_type: string) => (await api.get("/partners/notifications", { ...t.producer.headers, params: { trigger_type } })).data.notifications
      expect((await own("producer_nudge_price_waiting")).map((n: any) => n.trigger_type)).toEqual(["producer_nudge_price_waiting"])
      expect(await own("producer_nudge_price_ending")).toEqual([])
      const staff = async (params: any) =>
        (await api.get("/admin/notifications/custom", { ...t.admin, params })).data.notifications.map((n: any) => n.channel).sort()
      expect(await staff({ receiver_id: t.producer.id, trigger_type: "producer_nudge_price_waiting" })).toEqual(["feed", "push"])
      expect(await staff({ trigger_type: "producer_nudge_price_waiting", channel: "email" })).toEqual(["email"])
      expect(await staff({ receiver_id: t.producer.id, trigger_type: "producer_nudge_price_ending" })).toEqual([])
    })

    it("a job that did not run for a week sends one, not two", async () => {
      const t = await w.setup()
      const { answer } = await priced(t)
      expect(await round(7, answer.submitted_at)).toHaveLength(1)
      await expectOnly(t, [PRICE(answer.firm_until)])
    })

    it("each maker who sent one is named; a maker who said no or nothing is not", async () => {
      const t = await w.setup({ makers: 3 })
      const request = await t.ask()
      await t.price(request.id, {}, t.tailors[1])
      await t.price(request.id, { verdict: "cannot_make", unit_price: undefined, full_order: undefined }, t.tailors[2])
      await round(3)
      const mine = (await t.read(request.id)).estimates.find((e: any) => e.maker.id === t.tailors[1].id)
      await expectOnly(t, [PRICE(mine.firm_until, "Edge Tailor 2")])
    })

    it("stops once accepted, and stays stopped when that is taken back; a new price starts again", async () => {
      const t = await w.setup()
      const { request } = await t.accepted()
      expect(await round(3)).toEqual([])
      expect((await t.act(request.id, "withdraw")).status).toBeLessThan(300)
      expect((await t.read(request.id)).estimates[0]).toMatchObject({ state: "firm", accepted_at: null })
      expect(await round(3)).toEqual([])
      expect(await round(6)).toEqual([])
      await expectOnly(t, [])
      expect((await t.price(request.id, { unit_price: 390 })).status).toBe(200)
      expect(await round(3)).toHaveLength(1)
    })

    it("stops once the request is taken back", async () => {
      const t = await w.setup()
      const { request } = await priced(t)
      await t.act(request.id, "cancel")
      expect(await round(3)).toEqual([])
      await expectOnly(t, [])
    })

    it("is not about the full order's price while a sample stands in front of it", async () => {
      const t = await w.setup()
      const { answer } = await priced(t, { purpose: "production", full_quantity: undefined, facets: { quantity: 60 } })
      const sample = await t.ask({ instead_of_response_id: answer.response_id })
      expect((await t.list()).flatMap((r) => r.estimates).find((e: any) => e.response_id === answer.response_id).state).toBe("waiting_sample")
      expect(sample.id).toBeTruthy()
      expect(await round(3)).toEqual([])
    })
  })

  describe("fabric at the maker", () => {
    const sent = async () => {
      const t = await w.setup()
      await api.put(`/admin/partners/${t.producer.id}`, { materials_on_account: true, materials_on_account_limit: 500000 }, t.admin)
      const r = await t.attach({ quantity: 3.5, maker_partner_id: t.maker.id })
      expect(r.status).toBe(201)
      return { ...t, lineId: r.data.material.id as string }
    }
    const count = (t: T, lineId: string, counted: number) =>
      w.caught(api.post(`/partners/incoming-materials/${lineId}/receive`, { counted, photos: ["https://img.example/c.jpg"] }, t.maker.headers))

    it("is told once, when the maker counts it in, with what arrived", async () => {
      const t = await sent()
      expect(await round(0)).toEqual([])
      expect((await count(t, t.lineId, 3.25)).status).toBe(200)
      const said = "3.25 m of Edge cloth has reached Edge Tailor 1 for Edge shirt."
      for (const hours of [0, 1, 30]) await round(hours / 24)
      await expectOnly(t, [said])
    })

    it("is not told for a sample asked for before the start day", async () => {
      const t = await sent()
      const { request, answer } = await priced(t)
      await w.inquiries().updateDesignInquiries({ id: request.id, created_at: new Date(Date.now() - 5 * DAY) })
      await w.bills().updatePurchaseBillMaterials({ id: t.lineId, for_sample_response_id: answer.response_id })
      await count(t, t.lineId, 3)
      expect(await round(0)).toEqual([])
      await expectOnly(t, [])
    })

    it("is not told when it is old news, when none arrived, or when it was there all along", async () => {
      const late = await sent()
      await count(late, late.lineId, 3)
      expect(await round(2.1)).toEqual([])
      await expectOnly(late, [])
      const none = await sent()
      expect((await count(none, none.lineId, 0)).status).toBe(200)
      await round(0)
      await expectOnly(none, [])
      const there = await w.setup({ held: 12 })
      await api.put(`/admin/partners/${there.producer.id}`, { materials_on_account: true, materials_on_account_limit: 500000 }, there.admin)
      const r = await there.attach({ earmark_id: there.plain.earmark, maker_partner_id: there.maker.id })
      expect(r.status).toBe(201)
      expect((await w.bills().retrievePurchaseBillMaterial(r.data.material.id)).received_at).toBeTruthy()
      await round(0)
      await expectOnly(there, [])
    })
  })

  describe("the full order's price after an approved sample", () => {
    const approved = async () => {
      const t = await w.setup()
      const s = await t.made()
      await t.check(s.jobId, { result: "passed" })
      const done = await t.act(s.request.id, "sample-decision", { decision: "approve" })
      expect(done.status).toBeLessThan(300)
      const full = done.data.full_requests[0]
      return { ...t, full, until: full.estimates[0].firm_until as string }
    }

    it("is reminded once, 2 days before it ends, and never as a price just sent", async () => {
      const t = await approved()
      for (const days of [-14, -9, -5, -2.1]) expect(await round(days, t.until)).toEqual([])
      for (const days of [-2, -1.9, -0.1]) await round(days, t.until)
      expect(await round(0.1, t.until)).toEqual([])
      await expectOnly(t, [`Your price for Edge shirt holds until ${inIndia(t.until)}. Accept it to keep it.`])
    })

    it("stops once accepted", async () => {
      const t = await approved()
      expect((await t.accept(t.full)).status).toBe(201)
      expect(await round(-1, t.until)).toEqual([])
      await expectOnly(t, [])
    })
  })

  describe("the switch and the day it starts", () => {
    it("sends nothing without a start day, or with anything that is not one", async () => {
      const t = await w.setup()
      const { answer } = await priced(t)
      for (const value of [undefined, "", "true", "1", "false", "tomorrow"]) {
        if (value === undefined) delete process.env.PRODUCER_NUDGES
        else process.env.PRODUCER_NUDGES = value
        expect(await round(3, answer.submitted_at)).toEqual([])
      }
      await expectOnly(t, [])
    })

    it("a request from before the start never gets one, also when its price comes after", async () => {
      const t = await w.setup()
      const { request: before } = await choice(t)
      await w.inquiries().updateDesignInquiries({ id: before.id, created_at: new Date(Date.now() - 5 * DAY) })
      await t.price(before.id)
      const { request: after } = await choice(t, "Edge blue")
      const sent = await round(2)
      expect(sent).toHaveLength(1)
      expect(sent[0]).toContain(after.id)
      await expectOnly(t, [PICK])
    })
  })

  it("the date is the one where the producer lives", async () => {
    const t = await w.setup()
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id: t.producer.id, country_code: "NZ" })
    const { answer } = await priced(t)
    // 20:00 on 4 March in India is already 5 March in Auckland.
    await w.inquiries().updateDesignInquiryResponses({ id: answer.response_id, firm_until: new Date("2030-03-04T14:30:00Z") })
    await round(2, answer.submitted_at)
    await expectOnly(t, ["Edge Tailor 1 has sent a price for Edge shirt. It holds until 5 March 2030."])
  })
})
