import { Modules } from "@medusajs/framework/utils"

import { DESIGN_MODULE } from "../../src/modules/designs"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { SOCIAL_PROVIDER_MODULE } from "../../src/modules/social-provider"
import { produceDesignsAsWorkOrder } from "../../src/workflows/designs/produce-designs-as-work-order"
import { emitProductionRunReminderWorkflow } from "../../src/workflows/production-runs/emit-production-run-reminder"
import { sendFinalStartReminder } from "../../src/workflows/production-runs/lib/final-start-reminder"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

/** #1232 — accepted and never started: two reminders, ONE final one, then nothing. */
const DAY = 86_400_000
const ref = (run: any) => run.id.slice(-6).toUpperCase()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const FINAL = /record/
const TEMPLATE = "jyt_production_run_final_start_reminder_v1"
const PHOTO_TEMPLATE = "jyt_production_run_final_start_reminder_photo_v1"
const PHOTO = "https://automatic.jaalyantra.com/kurta.png"
const RESIZED = "https://automatic.jaalyantra.com/cdn-cgi/image/width=1600,fit=scale-down,quality=80,format=jpeg/kurta.png"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let admin: any
  let sent: Array<{ via: string; to: string; args: any[] }> = []
  let restore = () => {}
  let templateFails = false
  let photoBytes: number[] = []

  const runs = () => getContainer().resolve(PRODUCTION_RUNS_MODULE) as any

  beforeEach(async () => {
    const container = getContainer()
    await createAdminUser(container)
    await ensureHouseStoreRegion(container)
    admin = await getAuthHeaders(api)
    const wa = (container.resolve(SOCIAL_PROVIDER_MODULE) as any).getWhatsApp(container)
    const keep = { sendTextMessage: wa.sendTextMessage, sendTemplateMessage: wa.sendTemplateMessage, sendImageMessage: wa.sendImageMessage }
    sent = []
    templateFails = false
    wa.sendTextMessage = async (to: string, ...args: any[]) => {
      sent.push({ via: "text", to, args })
      return { messages: [{ id: `wamid.${Date.now()}_${sent.length}` }] }
    }
    wa.sendTemplateMessage = async (to: string, ...args: any[]) => {
      if (templateFails) throw new Error("(#132001) Template name does not exist in the translation")
      sent.push({ via: "template", to, args })
      return { messages: [{ id: `wamid.${Date.now()}_${sent.length}` }] }
    }
    wa.sendImageMessage = async (to: string, ...args: any[]) => {
      sent.push({ via: "image", to, args })
      return { messages: [{ id: `wamid.${Date.now()}_${sent.length}` }] }
    }
    const realFetch = global.fetch
    photoBytes = [0xff, 0xd8, 0xff]
    global.fetch = (async (url: any, init: any) =>
      String(url).startsWith("https://automatic.jaalyantra.com/")
        ? { ok: true, arrayBuffer: async () => new Uint8Array(photoBytes).buffer }
        : realFetch(url, init)) as any
    restore = () => {
      Object.assign(wa, keep)
      global.fetch = realFetch
    }
  })
  afterEach(() => restore())

  let seq = 0
  const partner = async (opts: { window?: boolean; language?: string } = {}) => {
    const container = getContainer()
    const unique = `${Date.now()}${++seq}`
    const phone = `9180000${String(10_000 + seq)}`
    const partners: any = container.resolve(PARTNER_MODULE)
    const p = await partners.createPartners({ name: `Final ${unique}`, handle: `final-${unique}`, status: "active", whatsapp_number: phone })
    await partners.createPartnerAdmins({ partner_id: p.id, email: `final-${unique}@jyt.test`, first_name: "Rajesh", last_name: "K", phone, is_active: true })
    const messaging: any = container.resolve(MESSAGING_MODULE)
    const conv = await messaging.createMessagingConversations({
      partner_id: p.id,
      phone_number: phone,
      title: "Final",
      status: "active",
      metadata: { consent_given: true, language: opts.language ?? "hi", onboarded: true },
    })
    if (opts.window !== false) {
      await messaging.createMessagingMessages({ conversation_id: conv.id, direction: "inbound", content: "ok", message_type: "text", status: "read" })
    }
    return { id: p.id as string, phone }
  }

  const acceptedRun = async (partnerId: string, over: Record<string, any> = {}, photo?: string) => {
    const design = await (getContainer().resolve(DESIGN_MODULE) as any).createDesigns({ name: "Kurta", description: "x", status: "In_Development", thumbnail_url: photo ?? null })
    return runs().createProductionRuns({
      design_id: design.id,
      partner_id: partnerId,
      status: "in_progress",
      quantity: 2,
      accepted_at: new Date(Date.now() - 6 * DAY),
      snapshot: {},
      captured_at: new Date(),
      ...over,
    })
  }

  const remind = async (runId: string, partnerId: string) =>
    (
      await emitProductionRunReminderWorkflow(getContainer()).run({
        input: { production_run_id: runId, partner_id: partnerId, reminder_kind: "not_started" },
      })
    ).result as any

  const finals = (phone: string) =>
    sent.filter((m) => m.to === phone && (m.args[0] === TEMPLATE || (m.via === "text" && FINAL.test(String(m.args[0])))))
  const bells = async (partnerId: string) =>
    (
      await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
        { receiver_id: partnerId, trigger_type: "production_run.reminder_final", channel: "feed" },
        { take: 20 }
      )
    ).length
  const rows = async (runId: string, kind: string) => runs().listProductionRunActivities({ production_run_id: runId, kind })
  const settle = () => sleep(1500)

  it("two reminders, one final one in the partner's words, staff told once, then silence", async () => {
    const p = await partner()
    const run = await acceptedRun(p.id)
    expect((await remind(run.id, p.id)).action).toBe("reminded")
    expect((await remind(run.id, p.id)).action).toBe("reminded")
    await settle()
    expect(finals(p.phone)).toHaveLength(0)

    expect((await remind(run.id, p.id)).action).toBe("escalated")
    await settle()
    expect(finals(p.phone).map((m) => m.args[0])).toEqual([
      `Namaste Rajesh ji, aapne Kurta (ref ${ref(run)}) ka kaam accept kiya tha. Kripya isko shuru kar lijiye, taaki accept kiye kaam ka record sahi rahe.`,
    ])
    expect(await bells(p.id)).toBe(1)

    for (let i = 0; i < 3; i++) expect(await remind(run.id, p.id)).toMatchObject({ action: "skipped", reason: "already_escalated" })
    await settle()
    expect(finals(p.phone)).toHaveLength(1)
    expect(await rows(run.id, "not_started_final")).toHaveLength(1)
    expect(await rows(run.id, "reminder_escalated")).toHaveLength(1)
  })

  it("a retried flow and replayed events still send one", async () => {
    const p = await partner()
    const run = await acceptedRun(p.id, { reminder_kind: "not_started", reminder_count: 2, reminder_status: "active" })
    // The unique (run, rule) row may refuse one of the two; either way, one message.
    await Promise.allSettled([remind(run.id, p.id), remind(run.id, p.id)])
    await Promise.all(
      [1, 2, 3].map(() => sendFinalStartReminder(getContainer(), { production_run_id: run.id, partner_id: p.id }))
    )
    await settle()
    expect(finals(p.phone)).toHaveLength(1)
    expect(await bells(p.id)).toBe(1)
  })

  it("outside the 24-hour window it uses its own template, and never the general one when that fails", async () => {
    const p = await partner({ window: false })
    const run = await acceptedRun(p.id, { reminder_kind: "not_started", reminder_count: 2, reminder_status: "active" })
    await remind(run.id, p.id)
    await settle()
    expect(sent.filter((m) => m.to === p.phone)).toHaveLength(1)
    expect(finals(p.phone)[0].args).toEqual([
      TEMPLATE,
      "hi",
      [{ type: "body", parameters: [{ type: "text", text: "Rajesh" }, { type: "text", text: `Kurta (ref ${ref(run)})` }] }],
    ])

    templateFails = true
    const q = await partner({ window: false, language: "en" })
    const other = await acceptedRun(q.id, { reminder_kind: "not_started", reminder_count: 2, reminder_status: "active" })
    await remind(other.id, q.id)
    await settle()
    expect(sent.filter((m) => m.to === q.phone)).toHaveLength(0)
    expect((await rows(other.id, "not_started_final"))[0].summary).toContain("could not go out")
    expect(await bells(q.id)).toBe(1)
  })

  it("shows the design's photo, resized, and drops to words when there is no usable one", async () => {
    const cap = { reminder_kind: "not_started", reminder_count: 2, reminder_status: "active" }
    const near = await partner()
    const a = await acceptedRun(near.id, cap, PHOTO)
    await remind(a.id, near.id)
    const far = await partner({ window: false })
    const b = await acceptedRun(far.id, cap, PHOTO)
    await remind(b.id, far.id)
    await settle()
    const to = (p: any) => sent.filter((m) => m.to === p.phone)
    expect(to(near)).toHaveLength(1)
    expect(to(near)[0]).toMatchObject({ via: "image", args: [RESIZED, expect.stringContaining(`Kurta (ref ${ref(a)})`)] })
    expect(to(far)).toHaveLength(1)
    expect(to(far)[0].args[0]).toBe(PHOTO_TEMPLATE)
    expect(to(far)[0].args[2][0]).toEqual({ type: "header", parameters: [{ type: "image", image: { link: RESIZED } }] })

    photoBytes = [0x89, 0x50]
    const none = await partner({ window: false })
    const c = await acceptedRun(none.id, cap, PHOTO)
    await remind(c.id, none.id)
    await settle()
    expect(to(none).map((m) => m.args[0])).toEqual([TEMPLATE])
  })

  it("a run already escalated before this shipped hears nothing", async () => {
    const p = await partner()
    const run = await acceptedRun(p.id, { reminder_kind: "not_started", reminder_count: 2, reminder_status: "escalated" })
    expect(await remind(run.id, p.id)).toMatchObject({ action: "skipped", reason: "already_escalated" })
    await settle()
    expect(finals(p.phone)).toHaveLength(0)
    expect(await bells(p.id)).toBe(0)
  })

  it("started, cancelled, declined or handed over since: no final reminder", async () => {
    const p = await partner()
    const cap = { reminder_kind: "not_started", reminder_count: 2, reminder_status: "active" }
    const cases = [
      { started_at: new Date() },
      { status: "cancelled" },
      { status: "awaiting_reassignment", partner_id: null },
      { partner_id: "partner_someone_else" },
    ]
    for (const change of cases) {
      const run = await acceptedRun(p.id, cap)
      await runs().updateProductionRuns({ id: run.id, ...change })
      // The flow's list is stale by the time it reaches this run…
      expect(await remind(run.id, p.id)).toMatchObject({ action: "skipped", reason: "not_waiting_to_start" })
      // …and so can the event be.
      expect(await sendFinalStartReminder(getContainer(), { production_run_id: run.id, partner_id: p.id })).toMatchObject({
        sent: false,
        reason: "not_waiting_to_start",
      })
    }
    await settle()
    expect(finals(p.phone)).toHaveLength(0)
    expect(await bells(p.id)).toBe(0)
  })

  it("a new maker gets a cycle of their own, and one final reminder of their own", async () => {
    const a = await partner()
    const b = await partner()
    const run = await acceptedRun(a.id, { reminder_kind: "not_started", reminder_count: 2, reminder_status: "active" })
    await remind(run.id, a.id)
    await settle()
    // What reassignment leaves behind: a new maker, who accepts, and no counters.
    const old = await runs().listProductionRunReminders({ production_run_id: run.id })
    await runs().deleteProductionRunReminders(old.map((r: any) => r.id))
    await runs().updateProductionRuns({ id: run.id, partner_id: b.id, reminder_kind: null, reminder_count: 0, reminder_status: null })
    expect((await remind(run.id, b.id)).action).toBe("reminded")
    expect((await remind(run.id, b.id)).action).toBe("reminded")
    expect((await remind(run.id, b.id)).action).toBe("escalated")
    await settle()
    expect([finals(a.phone).length, finals(b.phone).length]).toEqual([1, 1])
  })

  it("a bundle gets one message naming every design waiting, whichever day each reaches the end", async () => {
    const p = await partner({ language: "en" })
    const mk = async (name: string) =>
      (
        await api.post(
          "/admin/designs",
          { name, description: "b", design_type: "Original", status: "Approved", priority: "Medium", size_sets: [{ size_label: "M", measurements: { chest: 40 } }] },
          admin
        )
      ).data.design.id as string
    const bundle = await produceDesignsAsWorkOrder(getContainer(), [await mk("Top"), await mk("Skirt"), await mk("Scarf")], p.id)
    expect(bundle.run_ids).toHaveLength(3)
    const names = new Map<string, string>()
    for (const id of bundle.run_ids) {
      const r = await runs().retrieveProductionRun(id)
      names.set(id, (await (getContainer().resolve(DESIGN_MODULE) as any).retrieveDesign(r.design_id)).name)
    }
    const [one, two, started] = bundle.run_ids
    const accepted_at = new Date(Date.now() - 6 * DAY)
    await runs().updateProductionRuns([
      { id: one, status: "in_progress", accepted_at, reminder_kind: "not_started", reminder_count: 2, reminder_status: "active" },
      { id: two, status: "in_progress", accepted_at, reminder_kind: "not_started", reminder_count: 1, reminder_status: "active" },
      { id: started, status: "in_progress", accepted_at, started_at: new Date() },
    ])
    expect((await remind(one, p.id)).action).toBe("escalated")
    await settle()
    expect((await remind(two, p.id)).action).toBe("reminded")
    expect((await remind(two, p.id)).action).toBe("escalated")
    await settle()
    const mine = finals(p.phone)
    expect(mine).toHaveLength(1)
    expect(mine[0].args[0]).toContain(names.get(one))
    expect(mine[0].args[0]).toContain(names.get(two))
    expect(mine[0].args[0]).not.toContain(names.get(started))
    expect(await bells(p.id)).toBe(1)
  })
})
