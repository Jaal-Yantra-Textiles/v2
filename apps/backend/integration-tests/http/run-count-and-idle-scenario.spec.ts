import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { DESIGN_MODULE } from "../../src/modules/designs"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { SOCIAL_PROVIDER_MODULE } from "../../src/modules/social-provider"
import { TASKS_MODULE } from "../../src/modules/tasks"
import { emitProductionRunReminderWorkflow } from "../../src/workflows/production-runs/emit-production-run-reminder"
import { finishRunWhenStepsDone } from "../../src/workflows/production-runs/lib/finish-run-when-steps-done"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

/**
 * #2274 — ticking the last step finishes a run; only a count completes it.
 * #1232 — an idle run is reminded every 3 days until it moves.
 */
const DAY = 86_400_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let admin: any

  const runs = () => getContainer().resolve(PRODUCTION_RUNS_MODULE) as any
  const tasks = () => getContainer().resolve(TASKS_MODULE) as any
  const read = (id: string) => runs().retrieveProductionRun(id)

  const until = async (fn: () => Promise<any>, ms = 15_000) => {
    const end = Date.now() + ms
    for (;;) {
      const v = await fn()
      if (v || Date.now() > end) return v
      await sleep(200)
    }
  }

  /** Events of one name about one run, recorded as they are emitted. */
  const recordEvents = () => {
    const bus: any = getContainer().resolve(Modules.EVENT_BUS)
    const seen: Array<{ name: string; data: any }> = []
    const original = bus.emit
    bus.emit = function (events: any, ...rest: any[]) {
      for (const e of Array.isArray(events) ? events : [events]) seen.push({ name: e.name, data: e.data })
      return original.call(this, events, ...rest)
    }
    return {
      of: (name: string, runId: string) =>
        seen.filter((e) => e.name === name && (e.data?.production_run_id ?? e.data?.id) === runId),
      stop: () => {
        bus.emit = original
      },
    }
  }

  let phoneSeq = 0
  const registerPartner = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `count-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Partner ${unique}`, handle: `count-${unique}`, admin: { email, first_name: "C", last_name: tag } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  const connectWhatsApp = async (partnerId: string) => {
    const phone = `9190000${String(10_000 + ++phoneSeq)}`
    const partners: any = getContainer().resolve(PARTNER_MODULE)
    await partners.updatePartners({ id: partnerId, whatsapp_number: phone, whatsapp_verified: true })
    await (getContainer().resolve(MESSAGING_MODULE) as any).createMessagingConversations({
      partner_id: partnerId,
      phone_number: phone,
      title: "Count",
      status: "active",
      metadata: { consent_given: true, language: "en", onboarded: true },
    })
    return phone
  }

  const seedRun = async (partnerId: string | null, over: Record<string, any> = {}) => {
    const design = await (getContainer().resolve(DESIGN_MODULE) as any).createDesigns({
      name: `Count design ${Math.random().toString(36).slice(2, 7)}`,
      description: "count",
      status: "In_Development",
    })
    const now = new Date()
    return runs().createProductionRuns({
      design_id: design.id,
      partner_id: partnerId,
      status: "in_progress",
      run_type: "production",
      quantity: 4,
      accepted_at: now,
      started_at: now,
      snapshot: {},
      captured_at: now,
      ...over,
    })
  }

  const addSteps = async (runId: string, steps: Array<{ title: string; done_by?: string }>) => {
    const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    const ids: string[] = []
    for (const s of steps) {
      const t = await tasks().createTasks({
        title: s.title,
        status: "in_progress",
        start_date: new Date(),
        ...(s.done_by ? { done_by: s.done_by } : {}),
        metadata: { production_run_id: runId },
      })
      await link.create({ [PRODUCTION_RUNS_MODULE]: { production_runs_id: runId }, [TASKS_MODULE]: { task_id: t.id } })
      ids.push(t.id)
    }
    return ids
  }

  const tick = (id: string) => tasks().updateTasks({ id, status: "completed", completed_at: new Date() })

  const complete = (runId: string, who: any, body: any = { produced_quantity: 4 }) =>
    api.post(`/partners/production-runs/${runId}/complete`, body, who.headers).catch((e: any) => e.response)

  beforeEach(async () => {
    await createAdminUser(getContainer())
    admin = await getAuthHeaders(api)
  })

  describe("#2274 the last step", () => {
    it("ticking it finishes the run, says nothing is complete, and asks the partner for a count", async () => {
      const me = await registerPartner("last")
      const parent = await seedRun(null, { started_at: null })
      const run = await seedRun(me.id, { parent_run_id: parent.id })
      const next = await seedRun(me.id, { status: "approved", accepted_at: null, started_at: null, depends_on_run_ids: [run.id] })
      const [a, b, qc] = await addSteps(run.id, [
        { title: "Cutting" },
        { title: "Stitching" },
        { title: "JYT Quality Check", done_by: "jyt" },
      ])
      const events = recordEvents()
      try {
        await tick(a)
        await sleep(1500)
        expect((await read(run.id)).finished_at).toBeNull()

        await tick(b)
        await until(async () => (await read(run.id)).finished_at)
        await sleep(1500)
        const after = await read(run.id)
        expect(after.finished_at).toBeTruthy()
        expect(after.status).toBe("in_progress")
        expect(after.completed_at).toBeNull()
        expect((await read(parent.id)).status).toBe("in_progress")
        expect((await read(next.id)).status).toBe("approved")
        expect(events.of("production_run.completed", run.id)).toHaveLength(0)
        expect(events.of("production_run.finished", run.id)).toHaveLength(1)
        // JYT's step is still JYT's.
        expect((await tasks().retrieveTask(qc)).status).toBe("in_progress")

        const asks = (await api.get("/partners/asks?kinds=run_to_count", me.headers)).data.asks
        expect(asks).toEqual([
          expect.objectContaining({ resource_id: run.id, line: "4 pieces ordered", web_path: `/production-runs/${run.id}` }),
        ])

        // The count completes it: parent rolls up, one completed event.
        const done = await complete(run.id, me)
        expect(done.status).toBe(200)
        await until(async () => (await read(parent.id)).status === "completed")
        expect((await read(run.id)).produced_quantity).toBe(4)
        expect((await read(parent.id)).status).toBe("completed")
        await sleep(1000)
        expect(events.of("production_run.completed", run.id)).toHaveLength(1)
        expect((await tasks().retrieveTask(qc)).status).toBe("in_progress")
        expect((await api.get("/partners/asks?kinds=run_to_count", me.headers)).data.asks).toEqual([])

        // JYT ticks its check later: nothing reopens or repeats.
        await tick(qc)
        await sleep(1500)
        expect((await read(run.id)).status).toBe("completed")
        expect(events.of("production_run.completed", run.id)).toHaveLength(1)
        expect(events.of("production_run.finished", run.id)).toHaveLength(1)
      } finally {
        events.stop()
      }
    })

    it("a run the partner never accepted or started is brought to finished", async () => {
      const me = await registerPartner("skip")
      const run = await seedRun(me.id, { status: "sent_to_partner", accepted_at: null, started_at: null })
      const [a] = await addSteps(run.id, [{ title: "Stitching" }])
      await tick(a)
      await until(async () => (await read(run.id)).finished_at)
      const after = await read(run.id)
      expect(after.status).toBe("in_progress")
      expect(after.accepted_at && after.started_at && after.finished_at).toBeTruthy()
    })

    it("two last steps ticked together finish it once", async () => {
      const me = await registerPartner("race")
      const run = await seedRun(me.id)
      const ids = await addSteps(run.id, [{ title: "Cutting" }, { title: "Stitching" }])
      const events = recordEvents()
      try {
        await Promise.all(ids.map(tick))
        const outcomes = await Promise.all([1, 2, 3].map(() => finishRunWhenStepsDone(getContainer(), run.id)))
        await until(async () => (await read(run.id)).finished_at)
        await sleep(1500)
        expect(outcomes.filter((o) => o.result === "finished").length).toBeLessThanOrEqual(1)
        expect(events.of("production_run.finished", run.id)).toHaveLength(1)
        expect((await read(run.id)).status).toBe("in_progress")
      } finally {
        events.stop()
      }
    })

    it("cancelled, unassigned, not-yet-sent and step-less runs are left alone", async () => {
      const me = await registerPartner("alone")
      const cancelled = await seedRun(me.id, { status: "cancelled" })
      const unassigned = await seedRun(null)
      const approved = await seedRun(me.id, { status: "approved", accepted_at: null, started_at: null })
      const bare = await seedRun(me.id)
      for (const r of [cancelled, unassigned, approved]) {
        const [t] = await addSteps(r.id, [{ title: "Stitching" }])
        await tick(t)
      }
      await sleep(2500)
      expect(await finishRunWhenStepsDone(getContainer(), bare.id)).toMatchObject({ result: "ignored", reason: "steps_open" })
      for (const [r, status] of [
        [cancelled, "cancelled"],
        [unassigned, "in_progress"],
        [approved, "approved"],
        [bare, "in_progress"],
      ] as const) {
        const after = await read(r.id)
        expect([after.status, after.finished_at]).toEqual([status, null])
      }
    })

    it("asks once on WhatsApp, and the reply's count completes the run", async () => {
      const me = await registerPartner("wa")
      const phone = await connectWhatsApp(me.id)
      const whatsapp = (getContainer().resolve(SOCIAL_PROVIDER_MODULE) as any).getWhatsApp(getContainer())
      const keep = { t: whatsapp.sendTextMessage, i: whatsapp.sendInteractiveMessage, m: whatsapp.sendTemplateMessage, r: whatsapp.markAsRead }
      const sent: any[] = []
      const record = async (to: string, ...rest: any[]) => {
        sent.push({ to, body: JSON.stringify(rest) })
        return { messages: [{ id: `wamid.${Date.now()}_${sent.length}` }] }
      }
      whatsapp.sendTextMessage = record
      whatsapp.sendInteractiveMessage = record
      whatsapp.sendTemplateMessage = record
      whatsapp.markAsRead = async () => ({ success: true })
      try {
        const run = await seedRun(me.id)
        const [a] = await addSteps(run.id, [{ title: "Stitching" }])
        await tick(a)
        const asked = () => sent.filter((m) => m.to === phone && /number of \*good\* pieces/.test(m.body) && m.body.includes(run.id))
        await until(async () => asked().length)
        await finishRunWhenStepsDone(getContainer(), run.id)
        await sleep(800)
        expect(asked()).toHaveLength(1)

        const { handleIncomingMessage } = await import("../../src/workflows/whatsapp/whatsapp-message-handler")
        const result: any = await handleIncomingMessage(getContainer(), {
          messageId: `wamid.in_${Date.now()}`,
          from: phone,
          timestamp: Math.floor(Date.now() / 1000),
          type: "text",
          text: `complete ${run.id} 4`,
        } as any)
        expect(result.error).toBeUndefined()
        const after = await read(run.id)
        expect([after.status, after.produced_quantity]).toEqual(["completed", 4])
      } finally {
        Object.assign(whatsapp, { sendTextMessage: keep.t, sendInteractiveMessage: keep.i, sendTemplateMessage: keep.m, markAsRead: keep.r })
      }
    })
  })

  describe("completing", () => {
    it("two completions at the same moment: one wins, one event", async () => {
      const me = await registerPartner("double")
      const run = await seedRun(me.id, { finished_at: new Date() })
      const events = recordEvents()
      try {
        const res = await Promise.all([complete(run.id, me), complete(run.id, me), complete(run.id, me)])
        expect(res.map((r) => r.status).filter((s) => s === 200)).toHaveLength(1)
        await sleep(1500)
        expect((await read(run.id)).status).toBe("completed")
        expect(events.of("production_run.completed", run.id)).toHaveLength(1)
      } finally {
        events.stop()
      }
    })

    it("admin and partner at the same moment: the run stays completed", async () => {
      const me = await registerPartner("both")
      const run = await seedRun(me.id, { started_at: new Date() })
      const events = recordEvents()
      try {
        await Promise.all([
          api.post(`/admin/production-runs/${run.id}/complete`, { produced_quantity: 4 }, admin).catch((e: any) => e.response),
          api.post(`/admin/production-runs/${run.id}/complete`, { produced_quantity: 4 }, admin).catch((e: any) => e.response),
          complete(run.id, me),
        ])
        await sleep(1500)
        const after = await read(run.id)
        expect(after.status).toBe("completed")
        expect(after.finished_at).toBeTruthy()
        expect(events.of("production_run.completed", run.id)).toHaveLength(1)
      } finally {
        events.stop()
      }
    })

    it("an admin completion that loses to another one writes nothing over it", async () => {
      const me = await registerPartner("loses")
      const run = await seedRun(me.id, { started_at: null })
      const locking: any = getContainer().resolve(Modules.LOCKING)
      const won = { started_at: new Date(Date.now() - 60_000), finished_at: new Date(Date.now() - 30_000), completed_at: new Date() }
      let losing: Promise<any> = Promise.resolve()
      // The other completion holds the lock: the admin must wait for it before
      // touching the run, then find it completed and be refused.
      await locking.execute(`production-run-complete:${run.id}`, async () => {
        losing = api
          .post(`/admin/production-runs/${run.id}/complete`, { produced_quantity: 4 }, admin)
          .catch((e: any) => e.response)
        await sleep(1500)
        const waiting = await read(run.id)
        expect([waiting.status, waiting.started_at, waiting.finished_at]).toEqual([run.status, null, null])
        await runs().updateProductionRuns({ id: run.id, status: "completed", produced_quantity: 3, ...won })
      })
      expect((await losing).status).not.toBe(200)
      const after = await read(run.id)
      expect([after.status, after.produced_quantity]).toEqual(["completed", 3])
      for (const k of ["started_at", "finished_at", "completed_at"] as const) {
        expect(new Date(after[k]).getTime()).toBe(won[k].getTime())
      }
    })

    it("the admin completing a run with open steps completes it once", async () => {
      const me = await registerPartner("adm")
      const run = await seedRun(me.id)
      await addSteps(run.id, [{ title: "Cutting" }, { title: "Stitching" }])
      const events = recordEvents()
      try {
        const res = await api.post(`/admin/production-runs/${run.id}/complete`, { produced_quantity: 4 }, admin)
        expect(res.status).toBe(200)
        await sleep(2000)
        const after = await read(run.id)
        expect([after.status, after.produced_quantity]).toEqual(["completed", 4])
        expect(events.of("production_run.completed", run.id)).toHaveLength(1)
      } finally {
        events.stop()
      }
    })

    it("a completion with no count is refused and the run keeps waiting", async () => {
      const me = await registerPartner("nocount")
      const run = await seedRun(me.id, { finished_at: new Date() })
      const res = await complete(run.id, me, {})
      expect(res.status).toBe(400)
      expect((await read(run.id)).status).toBe("in_progress")
    })
  })

  describe("#1232 idle reminders", () => {
    const old = () => new Date(Date.now() - 30 * DAY)
    const remind = async (run: any) =>
      (
        await emitProductionRunReminderWorkflow(getContainer()).run({
          input: { production_run_id: run.id, partner_id: run.partner_id, design_id: run.design_id, reminder_kind: "idle" },
        })
      ).result as any
    const row = async (runId: string) =>
      (await runs().listProductionRunReminders({ production_run_id: runId, rule_key: "idle" }))[0]
    /** Move the last reminder back in time, as if days had passed. */
    const age = async (runId: string, days: number) =>
      runs().updateProductionRunReminders({ id: (await row(runId)).id, last_reminded_at: new Date(Date.now() - days * DAY) })

    it("goes on past the cap every 3 days, telling staff once", async () => {
      const me = await registerPartner("idle")
      const run = await seedRun(me.id, { accepted_at: old(), started_at: old() })
      const events = recordEvents()
      try {
        for (let i = 1; i <= 5; i++) {
          expect((await remind(run)).action).toBe("reminded")
          expect(await remind(run)).toMatchObject({ action: "skipped", reason: "reminded_recently" })
          await age(run.id, 2)
          expect((await remind(run)).action).toBe("skipped")
          await age(run.id, 3)
        }
        expect(events.of("production_run.reminder_idle", run.id)).toHaveLength(5)
        expect(events.of("production_run.reminder_escalated", run.id)).toHaveLength(1)
        expect((await row(run.id)).reminder_count).toBe(5)
      } finally {
        events.stop()
      }
    })

    it("a run already escalated before this change starts being reminded again, without telling staff twice", async () => {
      const me = await registerPartner("esc")
      const run = await seedRun(me.id, {
        accepted_at: old(),
        started_at: old(),
        reminder_count: 2,
        reminder_kind: "idle",
        reminder_status: "escalated",
        last_reminded_at: new Date(Date.now() - 20 * DAY),
      })
      const events = recordEvents()
      try {
        expect((await remind(run)).action).toBe("reminded")
        expect(events.of("production_run.reminder_escalated", run.id)).toHaveLength(0)
      } finally {
        events.stop()
      }
    })

    it("stops when it moves: a step ticked, completed, or handed to someone else", async () => {
      const me = await registerPartner("moves")
      const run = await seedRun(me.id, { accepted_at: old(), started_at: old() })
      const [a] = await addSteps(run.id, [{ title: "Cutting" }, { title: "Stitching" }])
      await tick(a)
      expect(await remind(run)).toMatchObject({ action: "skipped", reason: "moved_recently" })

      const closed = await seedRun(me.id, { accepted_at: old(), started_at: old(), status: "completed" })
      expect(await remind(closed)).toMatchObject({ action: "skipped", reason: "not_idle" })
      const moved = await seedRun(me.id, { accepted_at: old(), started_at: old() })
      expect(await remind({ ...moved, partner_id: "partner_before" })).toMatchObject({ action: "skipped" })
    })

    it("a paused run stays quiet", async () => {
      const me = await registerPartner("paused")
      const run = await seedRun(me.id, { accepted_at: old(), started_at: old() })
      await api.post(`/admin/production-runs/${run.id}/reminders`, { paused: true, reason: "hold" }, admin)
      expect(await remind(run)).toMatchObject({ action: "skipped", reason: "reminders_paused" })
    })

    it("a finished run nobody counted is reminded too", async () => {
      const me = await registerPartner("uncounted")
      const run = await seedRun(me.id, { accepted_at: old(), started_at: old(), finished_at: new Date(Date.now() - 4 * DAY) })
      expect((await remind(run)).action).toBe("reminded")
    })
  })
})
