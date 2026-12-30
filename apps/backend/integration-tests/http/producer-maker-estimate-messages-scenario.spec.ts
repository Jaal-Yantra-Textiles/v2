/**
 * Who hears what, and how many times, as a producer's estimate job moves from
 * the ask to the money — through the real routes, every message read back as
 * a row:
 *
 *   1. Asked → priced → accepted → paid → made → checked: each side hears its
 *      own step once (bell + its push twin + one WhatsApp), the other side and
 *      an outsider hear nothing; the maker NOT chosen hears that once (#3096).
 *   2. The check fails: the maker hears each rework, the producer each re-check;
 *      the third failure tells the producer their money is coming back, the
 *      maker the job is closed unpaid, and JYT staff a refund is due — once each.
 *   3. The maker turns down a paid job: the producer hears it, with the refund.
 *
 * The money paths themselves are proven in partner-estimate-requests.spec; this
 * file proves the messages (none of which any spec read before).
 *
 * Stand-ins: WhatsApp (the service's send methods record instead of sending);
 * PayU (verification injected into the link webhook). Push has no APNs/FCM
 * credentials in tests, so a push is its row.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-maker-estimate-messages-scenario.spec.ts
 */
import { Modules } from "@medusajs/framework/utils"

import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PARTNER_ONBOARDING_PROFILE_MODULE } from "../../src/modules/partner-onboarding-profile"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { SOCIAL_PROVIDER_MODULE } from "../../src/modules/social-provider"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"

jest.setTimeout(180 * 1000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("producer ↔ maker estimate job: who hears what", () => {
    let wa: Array<{ type: string; to: string }> = []
    let restoreWa: () => void = () => undefined
    let phoneSeq = 0

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    /** Subscribers run after the response: give them time, then count. */
    const quiet = () => sleep(1500)

    const until = async <T,>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 20000) => {
      const end = Date.now() + ms
      let v = await read()
      while (!ok(v) && Date.now() < end) {
        await sleep(300)
        v = await read()
      }
      return v
    }

    /** A partner with a login and a WhatsApp thread on its own number. */
    const partner = async (tag: string) => {
      const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const email = `estmsg-${unique}@jyt.test`
      const phone = `9190000${String(++phoneSeq).padStart(5, "0")}`
      await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      const res = await api.post(
        "/partners",
        { name: `Partner ${unique}`, handle: `estmsg-${unique}`, admin: { email, first_name: "Meera", last_name: tag } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const id = res.data.partner.id as string
      await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({
        id,
        status: "active",
        whatsapp_number: phone,
        whatsapp_verified: true,
      })
      await (getContainer().resolve(MESSAGING_MODULE) as any).createMessagingConversations({
        partner_id: id,
        phone_number: phone,
        title: `Partner ${tag}`,
        status: "active",
      })
      const l2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      return { id, email, phone, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    const makeProducer = async (partnerId: string) => {
      const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
      const plan = await plans.createPartnerPlans({
        name: `Producer plan ${partnerId}`,
        slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
        price: 2000,
        currency_code: "inr",
        features: { producer: true },
      })
      await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
    }

    const rate = (partnerId: string, extra: Record<string, unknown> = {}) =>
      createCapabilityRateWorkflow(getContainer()).run({
        input: {
          partner_id: partnerId,
          technique: "hand_embroidery",
          unit: "piece",
          price_low: 800,
          price_high: 1500,
          setup_fee: 0,
          lead_days: 20,
          source: "partner_quoted",
          status: "confirmed",
          ...extra,
        } as any,
      })

    const FACETS = { technique: "hand_embroidery", material: "Merino wool", size: "200 × 70 cm", quantity: 12, complexity: "moderate" }

    // PayU stand-ins: the settle path re-verifies with PayU, injected here.
    // PayU's own record of a genuine txn carries the udf1 it was paid against.
    const payuPaid = async (_txnid?: string, _min?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })
    const payOpenLink = async (billId: string) => {
      const [row] = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({ bill_id: billId, status: "pending" })
      expect(row).toBeTruthy()
      return processPayuLinkWebhook(
        getContainer(),
        { status: "success", udf1: `pbill:${row.id}`, txnid: `T-${row.id}` },
        { verifyTransaction: payuPaid }
      )
    }

    /** Every app message one partner got: [channel, trigger, title], oldest first. */
    const heard = async (partnerId: string) => {
      const n: any = getContainer().resolve(Modules.NOTIFICATION)
      const rows = (await n.listNotifications({ receiver_id: partnerId }, { take: 500, order: { created_at: "ASC" } })) as any[]
      const out = rows.map((r) => [r.channel, r.trigger_type, r.data?.title])
      // One notice is written as a feed row and a push row at the same moment, in
      // either order; lay each run of the same notice out as feed/push pairs so the
      // test reads what was sent, not which insert won the race.
      for (let i = 0; i < out.length; ) {
        let j = i + 1
        while (j < out.length && out[j][1] === out[i][1] && out[j][2] === out[i][2]) j++
        // Lay the run out as notice pairs (feed, push, feed, push…), whatever order the inserts landed in.
        const run = out.slice(i, j)
        const channels = [...new Set(run.map((r) => String(r[0])))].sort()
        const byChannel = channels.map((c) => run.filter((r) => String(r[0]) === c))
        const paired: any[] = []
        for (let k = 0; paired.length < run.length; k++) for (const list of byChannel) if (list[k]) paired.push(list[k])
        out.splice(i, j - i, ...paired)
        i = j
      }
      return out
    }
    /** The rows of one trigger for one partner (feed + push). */
    const rowsOf = async (partnerId: string, trigger: string) => {
      const n: any = getContainer().resolve(Modules.NOTIFICATION)
      return (await n.listNotifications({ receiver_id: partnerId, trigger_type: trigger }, { take: 50 })) as any[]
    }
    /** A bell is a feed row and its push twin, same title. */
    const bell = (trigger: string, title: string) => [
      ["feed", trigger, title],
      ["push", trigger, title],
    ]
    const adminFeed = async (title: string) => {
      const n: any = getContainer().resolve(Modules.NOTIFICATION)
      const rows = (await n.listNotifications({ channel: "feed", template: "admin-ui" }, { take: 500 })) as any[]
      return rows.filter((r) => r.data?.title === title)
    }
    /** WhatsApp the code recorded as sent: [context_type, context_id, text]. */
    const whatsappTo = async (partnerId: string) => {
      const messaging: any = getContainer().resolve(MESSAGING_MODULE)
      const [convs] = await messaging.listAndCountMessagingConversations({ partner_id: partnerId })
      if (!convs.length) return []
      const msgs = (await messaging.listMessagingMessages(
        { conversation_id: convs.map((c: any) => c.id), direction: "outbound" },
        { take: 100, order: { created_at: "ASC" } }
      )) as any[]
      return msgs.map((m) => [m.context_type, m.context_id, String(m.content ?? "")])
    }

    beforeEach(() => {
      // WhatsApp records instead of sending, whichever way the code finds its sender.
      const sp: any = getContainer().resolve(SOCIAL_PROVIDER_MODULE)
      const whatsapp = sp.getWhatsApp(getContainer())
      const originals = {
        sendTextMessage: whatsapp.sendTextMessage.bind(whatsapp),
        sendInteractiveMessage: whatsapp.sendInteractiveMessage.bind(whatsapp),
        sendTemplateMessage: whatsapp.sendTemplateMessage.bind(whatsapp),
      }
      const record = (type: string) => async (to: string) => {
        wa.push({ type, to })
        return { messages: [{ id: `wamid.mock_${Date.now()}_${wa.length}` }] }
      }
      whatsapp.sendTextMessage = record("text")
      whatsapp.sendInteractiveMessage = record("interactive")
      whatsapp.sendTemplateMessage = record("template")
      const getters = { r: sp.getWhatsAppForRecipient, p: sp.getWhatsAppForPlatform }
      sp.getWhatsAppForRecipient = async () => whatsapp
      sp.getWhatsAppForPlatform = async () => whatsapp
      restoreWa = () => {
        Object.assign(whatsapp, originals)
        sp.getWhatsAppForRecipient = getters.r
        sp.getWhatsAppForPlatform = getters.p
      }
      wa = []
    })
    afterEach(() => restoreWa())

    /** Producer + one maker, the estimate accepted and its deposit paid. */
    const paidJob = async (tag: string) => {
      await ensureHouseStoreRegion(getContainer())
      const producer = await partner(`producer-${tag}`)
      await makeProducer(producer.id)
      const maker = await partner(`maker-${tag}`)
      await rate(maker.id)
      const d = await api.post(
        "/partners/designs",
        { name: `Shawl ${tag}`, description: "for estimate", design_type: "Original", priority: "High" },
        producer.headers
      )
      const designId = d.data.design.id as string
      const created = await api.post(`/partners/designs/${designId}/estimate-requests`, { maker_ids: [maker.id], facets: FACETS }, producer.headers)
      const request = created.data.estimate_request
      await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
      const took = await api.post(
        `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
        { response_id: request.estimates[0].response_id, ...(tag === "decline" ? { payment_mode: "full" } : {}) },
        producer.headers
      )
      expect(took.status).toBe(201)
      const billId = took.data.bill.id as string
      expect((await payOpenLink(billId)).completed).toBe(true)
      const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
      return { producer, maker, designId, billId, job, runId: job.production_run_id as string, bills }
    }

    const makeIt = async (maker: { headers: any }, runId: string) => {
      for (const step of ["accept", "start", "finish"]) {
        const r = await api.post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers)
        expect(r.status).toBe(200)
      }
      const done = await api.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 12 }, maker.headers)
      expect(done.status).toBe(200)
    }

    it("asked, priced, accepted, paid, made, checked: each side hears its own step once, nobody else hears it; the maker not chosen is told once", async () => {
      await ensureHouseStoreRegion(getContainer())
      const producer = await partner("producer")
      await makeProducer(producer.id)
      const makerA = await partner("maker-a")
      const makerB = await partner("maker-b")
      const outsider = await partner("outsider")
      await rate(makerA.id, { price_low: 950, setup_fee: 400 })
      await rate(makerB.id)
      const d = await api.post(
        "/partners/designs",
        { name: "Kantha shawl", description: "for estimate", design_type: "Original", priority: "High" },
        producer.headers
      )
      const designId = d.data.design.id as string

      // ── The ask: each maker, one bell + push + one WhatsApp.
      const created = await api.post(
        `/partners/designs/${designId}/estimate-requests`,
        { maker_ids: [makerA.id, makerB.id], facets: FACETS },
        producer.headers
      )
      expect(created.status).toBe(201)
      const request = created.data.estimate_request
      const responseOf = (makerId: string) => request.estimates.find((e: any) => e.maker.id === makerId).response_id as string
      await quiet()
      const asked = bell("estimate_request", "New estimate request")
      expect(await heard(makerA.id)).toEqual(asked)
      expect(await heard(makerB.id)).toEqual(asked)
      expect((await rowsOf(makerA.id, "estimate_request"))[0]).toMatchObject({ resource_type: "design_inquiry", resource_id: request.id })
      const waA = await whatsappTo(makerA.id)
      expect(waA.map(([t, c]) => [t, c])).toEqual([["estimate_request", responseOf(makerA.id)]])
      expect(waA[0][2]).toContain("12 × hand embroidery")
      expect((await whatsappTo(makerB.id)).map(([t, c]) => [t, c])).toEqual([["estimate_request", responseOf(makerB.id)]])
      expect(wa.map((m) => m.to).sort()).toEqual([makerA.phone, makerB.phone].sort())
      expect(await heard(producer.id)).toEqual([])
      expect(await heard(outsider.id)).toEqual([])

      // ── The makers price it: the producer gets one app bell per estimate,
      // with its total (A: ₹950 × 12 + ₹400 = ₹11,800; B: ₹800 × 12 = ₹9,600).
      // App only — no WhatsApp per estimate.
      await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 950, setup_fee: 400 }, makerA.headers)
      await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800 }, makerB.headers)
      await quiet()
      const received = [...bell("estimate_received", "New estimate"), ...bell("estimate_received", "New estimate")]
      expect(await heard(producer.id)).toEqual(received)
      const receivedFeed = (await rowsOf(producer.id, "estimate_received")).filter((r) => r.channel === "feed")
      expect(receivedFeed.map((r) => r.data.description.match(/₹([\d,]+) for 12/)?.[1].replace(",", "")).sort()).toEqual(["11800", "9600"])
      expect(receivedFeed.every((r) => r.resource_id === request.id)).toBe(true)
      expect(await whatsappTo(producer.id)).toEqual([])
      // The makers do not hear each other's prices.
      expect(await heard(makerA.id)).toEqual(asked)

      // ── The producer accepts B (₹800 × 12 = ₹9,600). Until money is in, the
      // maker is not told: nothing to start yet.
      const took = await api.post(
        `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
        { response_id: responseOf(makerB.id) },
        producer.headers
      )
      expect(took.status).toBe(201)
      expect(took.data.bill).toMatchObject({ total: 9600, due_now: { kind: "deposit", amount: 4800 } })
      await quiet()
      expect(await heard(makerB.id)).toEqual(asked)
      expect(wa).toHaveLength(2)

      // ── The deposit is confirmed → maker B: one bell + one WhatsApp, with
      // what THEY receive (₹9,600 less JYT's 15% = ₹8,160).
      const billId = took.data.bill.id as string
      expect((await payOpenLink(billId)).completed).toBe(true)
      const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
      const runId = job.production_run_id as string
      expect(runId).toBeTruthy()
      await quiet()
      const acceptedBell = bell("estimate_accepted", "Your estimate was accepted")
      const bHeard = await heard(makerB.id)
      expect(bHeard.filter(([, t]) => String(t).startsWith("estimate"))).toEqual([...asked, ...acceptedBell])
      const [acceptedRow] = (await rowsOf(makerB.id, "estimate_accepted")).filter((r) => r.channel === "feed")
      expect(acceptedRow).toMatchObject({ resource_type: "production_run", resource_id: runId })
      expect(acceptedRow.data.description).toContain("₹9,600")
      expect(acceptedRow.data.description).toContain("₹8,160")
      const waB = (await whatsappTo(makerB.id)).filter(([t]) => t === "estimate_accepted")
      expect(waB).toHaveLength(1)
      expect(waB[0][1]).toBe(responseOf(makerB.id))
      expect(waB[0][2]).toContain("₹8,160")

      // PayU's duplicate webhook tells nobody again.
      await processPayuLinkWebhook(
        getContainer(),
        { status: "success", udf1: `pbill:${(await bills.listPurchaseBillPayments({ bill_id: billId }))[0].id}`, txnid: "T-dup" },
        { verifyTransaction: payuPaid }
      )
      await quiet()
      expect((await rowsOf(makerB.id, "estimate_accepted"))).toHaveLength(2)
      expect((await whatsappTo(makerB.id)).filter(([t]) => t === "estimate_accepted")).toHaveLength(1)

      // #3096 — the maker who was NOT chosen hears it once (bell + push, no
      // WhatsApp), naming neither the winner nor a price; the winner is not
      // told that; the outsider hears nothing. The duplicate PayU webhook
      // above did not repeat it.
      const notChosen = bell("estimate_not_chosen", "The producer chose another maker")
      expect(await heard(makerA.id)).toEqual([...asked, ...notChosen])
      const [ncRow] = (await rowsOf(makerA.id, "estimate_not_chosen")).filter((r) => r.channel === "feed")
      expect(ncRow).toMatchObject({ resource_type: "design_inquiry", resource_id: request.id })
      expect(ncRow.data.description).not.toMatch(/₹|Partner maker-b/)
      expect((await whatsappTo(makerA.id)).filter(([t]) => t === "estimate_not_chosen")).toHaveLength(0)
      expect(await rowsOf(makerB.id, "estimate_not_chosen")).toHaveLength(0)
      expect(await heard(outsider.id)).toEqual([])

      // ── The maker makes it → the producer: one "check the work" bell + WhatsApp.
      await makeIt(makerB, runId)
      const opened = await until(
        async () => (await bills.listPurchaseBillJobs({ id: job.id }))[0],
        (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
      )
      const taskId = opened.quality_check_task_id as string
      await quiet()
      const checkBell = bell("estimate_job_quality_check", "The maker has finished — check the work")
      const pHeard = await heard(producer.id)
      expect(pHeard.filter(([, t]) => String(t).startsWith("estimate"))).toEqual([...received, ...checkBell])
      expect((await rowsOf(producer.id, "estimate_job_quality_check"))[0]).toMatchObject({ resource_type: "task", resource_id: taskId })
      const waP = (await whatsappTo(producer.id)).filter(([t]) => t === "estimate_job_quality_check")
      expect(waP.map(([, c]) => c)).toEqual([`estimate_job_quality_check:${job.id}:1`])
      expect(waP[0][2]).toContain(`/tasks/${taskId}`)

      // ── The producer passes the check. The maker is not told about a pass
      // (their payout says it) — counted, so a change is seen.
      const passed = await api.post(`/partners/estimate-jobs/${job.id}/quality-check`, { result: "passed" }, producer.headers).catch((e) => e.response)
      expect(passed.status).toBe(201)
      await quiet()
      const bAfter = (await heard(makerB.id)).filter(([, t]) => String(t).startsWith("estimate"))
      expect(bAfter).toEqual([...asked, ...acceptedBell])
      // Nobody heard anything twice; the outsider never heard anything.
      expect(await heard(outsider.id)).toEqual([])
      expect(wa.filter((m) => m.to === outsider.phone)).toHaveLength(0)
      const bill = (await api.get(`/partners/purchase-bills/${billId}`, producer.headers)).data.bill
      expect(bill).toMatchObject({ paid: 4800, balance_on_hold: false, due_now: { kind: "balance", amount: 4800 } })
    })

    it("emails: each maker is asked once in words that fit their rate; the producer gets each new answer, not a repeat; the bell shows no email rows", async () => {
      const producer = await partner("producer-mail")
      await makeProducer(producer.id)
      const withRate = await partner("maker-rate")
      const noRate = await partner("maker-norate")
      await rate(withRate.id, { price_low: 950, setup_fee: 400 })
      // Open for work, but no saved price for hand embroidery.
      await rate(noRate.id, { technique: "stitching" })
      const n: any = getContainer().resolve(Modules.NOTIFICATION)
      const mails = async (to: string, template: string) =>
        ((await n.listNotifications({ to }, { take: 100, order: { created_at: "ASC" } })) as any[]).filter((x) => x.template === template)
      const d = await api.post(
        "/partners/designs",
        { name: "Kantha <b>shawl</b>", description: "for estimate", design_type: "Original", priority: "High" },
        producer.headers
      )
      const designId = d.data.design.id as string
      // One maker agreed their own rate with JYT; the other is on the usual one.
      const profiles: any = getContainer().resolve(PARTNER_ONBOARDING_PROFILE_MODULE)
      const profile = await profiles.findByPartner(withRate.id)
      if (profile) await profiles.updatePartnerOnboardingProfiles({ id: profile.id, commission_bps: 1250 })
      else await profiles.createPartnerOnboardingProfiles({ partner_id: withRate.id, commission_bps: 1250 })
      const created = await api.post(
        `/partners/designs/${designId}/estimate-requests`,
        { maker_ids: [withRate.id, noRate.id], facets: FACETS, note: "Needed before spring" },
        producer.headers
      )
      expect(created.status).toBe(201)
      expect(created.data.notifications).toMatchObject({ bell: 2, whatsapp: 2, email: 2, failed: [] })
      const inquiryId = created.data.estimate_request.id as string

      const [a, ...moreA] = await mails(withRate.email, "partner-estimate-request")
      const [b, ...moreB] = await mails(noRate.email, "partner-estimate-request")
      expect([moreA.length, moreB.length]).toEqual([0, 0])
      expect(a.data._template_html_content).toContain("from your saved rate")
      expect(b.data._template_html_content).toContain("Please enter your price per piece")
      expect(b.data._template_html_content).not.toContain("saved rate")
      const keeps = (pct: string) => `JYT keeps ${pct}% of your price. You will see exactly what you receive before you send it.`
      expect(a.data._template_html_content).toContain(keeps("12.5"))
      expect(b.data._template_html_content).toContain(keeps("15"))
      for (const m of [a, b]) {
        expect(m.data._template_html_content).toContain(`/inquiries/${inquiryId}`)
        expect(m.data._template_html_content).toContain("Needed before spring")
        expect(m.data._template_html_content).not.toContain("<b>shawl")
        // The maker is not told who is asking.
        expect(JSON.stringify(m.data)).not.toContain("producer-mail")
      }
      // WhatsApp and the bell say the same thing the email says.
      expect((await whatsappTo(withRate.id))[0][2]).toContain("Your rate card has pre-filled a price")
      expect((await whatsappTo(noRate.id))[0][2]).toContain("Please enter your price")
      expect((await whatsappTo(noRate.id))[0][2]).not.toContain("rate card")
      expect((await rowsOf(noRate.id, "estimate_request"))[0].data.description).toContain("Enter your price and send it.")

      const submit = (who: any, body: any) => api.post(`/partners/inquiries/${inquiryId}/submit`, body, who.headers)
      const answers = () => mails(producer.email, "partner-estimate-answered")
      const price = { verdict: "can_make", unit_price: 1500, lead_time_days: 14 }
      expect((await submit(noRate, price)).status).toBe(200)
      expect((await answers()).map((m) => m.data.total)).toEqual(["₹18,000"])
      // The same price sent again is not a second email; a new price is.
      await submit(noRate, price)
      expect(await answers()).toHaveLength(1)
      await submit(noRate, { ...price, unit_price: 500 })
      const two = await answers()
      expect(two.map((m) => [m.data.total, m.data.changed])).toEqual([["₹18,000", false], ["₹6,000", true]])
      expect(two[1].data._template_subject).toContain("changed their price")
      expect(two[1].data._template_html_content).toContain(`/designs/${designId}`)
      await submit(withRate, { verdict: "cannot_make", notes: "No looms free" })
      const last = (await answers())[2]
      expect(last.data._template_subject).toContain("can't make")
      expect(last.data._template_html_content).toContain("No looms free")
      // The producer is never told what JYT keeps; WhatsApp and the bell do not say it either.
      expect(JSON.stringify((await answers()).map((m) => m.data))).not.toMatch(/commission|JYT keeps/i)
      expect(JSON.stringify([await whatsappTo(withRate.id), await rowsOf(withRate.id, "estimate_request").then((r: any[]) => r.filter((x) => x.channel === "feed"))])).not.toMatch(/commission|JYT keeps/i)

      // The bell list: every entry has a title, and none is an email.
      for (const who of [producer, withRate, noRate]) {
        const feed = (await api.get("/partners/notifications?limit=100", who.headers)).data.notifications as any[]
        expect(feed.length).toBeGreaterThan(0)
        expect(feed.every((x) => x.channel === "feed" && x.data?.title)).toBe(true)
      }
    })

    it("the check fails: the maker hears each rework, the producer each re-check; the last failure tells all three, once", async () => {
      const t = await paidJob("fail")
      await makeIt(t.maker, t.runId)
      const readJob = async () => (await t.bills.listPurchaseBillJobs({ id: t.job.id }))[0]
      await until(readJob, (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming")
      const fail = (notes: string) =>
        api.post(`/partners/estimate-jobs/${t.job.id}/quality-check`, { result: "failed", notes }, t.producer.headers).catch((e) => e.response)
      const estimateOnly = async (id: string) => (await heard(id)).filter(([, tr]) => String(tr).startsWith("estimate"))
      const feedOnly = async (id: string, trigger: string) => (await rowsOf(id, trigger)).filter((r) => r.channel === "feed")

      for (let round = 1; round <= 2; round++) {
        const r = await fail(`round ${round}: hems uneven`)
        expect(r.status).toBe(201)
        await quiet()
        // The maker: one rework bell + one WhatsApp per round, with what was found.
        const reworks = await feedOnly(t.maker.id, "estimate_job_rework")
        expect(reworks).toHaveLength(round)
        expect(reworks.map((x) => x.data.description).join("|")).toContain(`round ${round}: hems uneven`)
        const waRework = (await whatsappTo(t.maker.id)).filter(([ty]) => ty === "estimate_job_rework")
        expect(waRework.map(([, c]) => c)).toEqual(Array.from({ length: round }, (_, i) => `estimate_job_rework:${t.job.id}:${i + 1}`))
        expect(waRework[round - 1][2]).toContain(`(${round} of 2)`)

        // The maker finishes the rework → the producer: one re-check bell.
        const job = await readJob()
        expect((await api.post(`/partners/assigned-tasks/${job.rework_task_id}/finish`, {}, t.maker.headers)).status).toBe(200)
        await until(readJob, (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming")
        await quiet()
        const checks = await feedOnly(t.producer.id, "estimate_job_quality_check")
        expect(checks.map((x) => x.data.title)).toEqual([
          "The maker has finished — check the work",
          ...Array.from({ length: round }, () => "The maker has reworked your job — check it again"),
        ])
      }
      // The producer never got a rework message; the maker never a check.
      expect(await feedOnly(t.producer.id, "estimate_job_rework")).toHaveLength(0)
      expect(await feedOnly(t.maker.id, "estimate_job_quality_check")).toHaveLength(0)

      // ── Third failure: money back (the whole ₹9,600 job comes off the bill).
      const last = await fail("still uneven")
      expect(last.status).toBe(201)
      // The job comes off the bill whole, but what comes BACK is what was paid: the ₹4,800 deposit.
      expect(last.data.check).toMatchObject({ outcome: "money_back", credit_amount: 9600, refund_due: 4800 })
      await quiet()
      const money = await feedOnly(t.producer.id, "estimate_job_money_back")
      expect(money.map((x) => x.data.title)).toEqual(["Your money is coming back"])
      expect(money[0].data.description).toContain("₹4,800")
      expect(money[0].data.description).not.toContain("₹9,600")
      const closed = await feedOnly(t.maker.id, "estimate_job_closed_unpaid")
      expect(closed.map((x) => x.data.title)).toEqual(["Job closed — not paid"])
      expect(closed[0]).toMatchObject({ resource_type: "production_run", resource_id: t.runId })
      expect((await whatsappTo(t.producer.id)).filter(([ty]) => ty === "estimate_job_money_back")).toHaveLength(1)
      const waClosed = (await whatsappTo(t.maker.id)).filter(([ty]) => ty === "estimate_job_closed_unpaid")
      expect(waClosed).toHaveLength(1)
      expect(waClosed[0][2]).toContain("do not sell them")
      const staff = await adminFeed("Maker job failed its last check — refund due")
      expect(staff).toHaveLength(1)
      expect(staff[0].data.description).toContain("₹9,600 came off")
      expect(staff[0].data.description).toContain("₹4,800 of what they paid is due back")
      // Neither side hears the other's closing message.
      expect(await feedOnly(t.maker.id, "estimate_job_money_back")).toHaveLength(0)
      expect(await feedOnly(t.producer.id, "estimate_job_closed_unpaid")).toHaveLength(0)

      // The refund owed is what was paid: the ₹4,800 deposit.
      const bill = (await api.get(`/partners/purchase-bills/${t.billId}`, t.producer.headers)).data.bill
      expect(bill).toMatchObject({ paid: 4800, credits: 9600, refund_due: 4800, due_now: null })

      // A decision on a closed job is refused, and tells nobody.
      const before = [(await estimateOnly(t.producer.id)).length, (await estimateOnly(t.maker.id)).length, wa.length]
      expect((await fail("again")).status).toBe(400)
      await quiet()
      expect([(await estimateOnly(t.producer.id)).length, (await estimateOnly(t.maker.id)).length, wa.length]).toEqual(before)
    })

    it("the maker turns down a paid job: the producer hears it once, with the ₹9,600 refund; the maker hears nothing more", async () => {
      const t = await paidJob("decline")
      await quiet()
      const makerBefore = (await heard(t.maker.id)).length
      const waBefore = wa.length

      const r = await api.post(`/partners/production-runs/${t.runId}/decline`, { reason: "capacity" }, t.maker.headers)
      expect(r.status).toBe(200)
      const declined = await until(
        async () => (await rowsOf(t.producer.id, "estimate_run_declined")).filter((x) => x.channel === "feed"),
        (rows) => rows.length > 0
      )
      await quiet()
      expect(declined.map((x) => x.data.title)).toEqual(["A maker declined the job"])
      expect(declined[0].data.description).toContain("₹9,600")
      expect((await rowsOf(t.producer.id, "estimate_run_declined")).map((x) => x.channel).sort()).toEqual(["feed", "push"])

      // The bill shows the full ₹9,600 owed back.
      const bill = (await api.get(`/partners/purchase-bills/${t.billId}`, t.producer.headers)).data.bill
      expect(bill).toMatchObject({ paid: 9600, credits: 9600, refund_due: 9600, due_now: null })

      // The maker who declined is not messaged about their own decline.
      const makerEstimate = (await heard(t.maker.id)).slice(makerBefore).filter(([, tr]) => String(tr).startsWith("estimate"))
      expect(makerEstimate).toEqual([])
      // The decline sends the producer an app bell, not a WhatsApp.
      expect(wa.slice(waBefore).filter((m) => m.to === t.producer.phone)).toHaveLength(0)
    })
  })
})
