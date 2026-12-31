/**
 * The reminders to producers go ONCE A NIGHT, from the visual flow "Producer
 * reminders: nightly" (founder, 2027-01-01). Here: on a real request, through
 * the real flow, as staff install it and switch it on in admin.
 *
 * What each reminder says and when it is due is `producer-nudges.spec.ts`.
 * This file is about the door: installed off, nothing without a start date,
 * nothing while switched off, once per reminder however many nights pass.
 * Invented names and figures.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-reminders-flow
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import runScheduledVisualFlows from "../../src/jobs/run-scheduled-visual-flows"
import { VISUAL_FLOWS_MODULE } from "../../src/modules/visual_flows"
import { PRODUCER_REMINDERS_FLOW_DEF } from "../../src/scripts/seed-partner-message-flows"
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

const INSTALL = "/admin/ops/maintenance-jobs/install-partner-message-flows/run"
const PICK = "Choose the fabric for your sample of Edge shirt. The maker starts when you have chosen."
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const w = sampleWorld(api as any, getContainer)
  type T = Awaited<ReturnType<typeof w.setup>>
  const ok = { validateStatus: () => true }

  const flows = () => getContainer().resolve(VISUAL_FLOWS_MODULE) as any
  const pg = () => getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const theFlow = async () => (await flows().listVisualFlows({ name: PRODUCER_REMINDERS_FLOW_DEF.name }))[0]

  beforeEach(() => {
    // The flow's own start date is what counts here, not the old setting.
    delete process.env.PRODUCER_NUDGES
  })

  /** Every reminder this producer got: sentences in the bell and on the phone, rows by email. */
  const got = async (t: T) => {
    const rows: any[] = await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
      { to: [t.producer.id, t.producer.email] },
      { take: null, order: { created_at: "ASC" } }
    )
    const mine = rows.filter((r) => String(r.trigger_type).startsWith("producer_nudge_"))
    const app = (channel: string) => mine.filter((r) => r.channel === channel).map((r) => [r.data.title, r.data.description].filter(Boolean).join(" "))
    return { bell: app("feed"), push: app("push"), email: mine.filter((r) => r.channel === "email").map((r) => r.data._template_subject) }
  }
  const once = { bell: [PICK], push: [PICK], email: ["Choose the fabric for your sample of Edge shirt."] }
  const none = { bell: [], push: [], email: [] }

  /** A sample request with two fabrics to pick from, asked `daysAgo` days ago. */
  const request = async (t: T, daysAgo: number, name = "Edge dyed") => {
    const dyed = await t.cloth(name, { cost: 700, stock: 40 })
    await api.post(`/admin/designs/${t.designId}/inventory`, { inventoryIds: [dyed.id] }, t.admin)
    const r = await t.ask({ pick_one_fabric: true, facets: { materials: [t.material(), t.material(dyed.id, name)] } })
    await age(r.id, daysAgo)
    return r.id as string
  }
  /** Only the clock is moved: the request is `daysAgo` days old now. */
  const age = (id: string, daysAgo: number) =>
    pg().raw(`update design_inquiry set created_at = now() - (? * interval '1 hour') where id = ?`, [Math.round(daysAgo * 24), id])

  /** What staff do in the flow editor: set the node's start date, the schedule, and the switch. */
  const edit = async (t: T, change: { start_date?: string; status?: "active" | "inactive"; cron?: string }) => {
    const flow = await theFlow()
    const canvas = JSON.parse(JSON.stringify(flow.canvas_state))
    if (change.start_date !== undefined) {
      canvas.nodes.find((n: any) => n.id === "send_reminders").data.options.start_date = change.start_date
    }
    const res = await api.put(
      `/admin/visual-flows/${flow.id}`,
      {
        canvas_state: canvas,
        ...(change.status ? { status: change.status } : {}),
        ...(change.cron ? { trigger_config: { cron: change.cron } } : {}),
      },
      { ...t.admin, ...ok }
    )
    expect([res.status, res.status === 200 ? null : res.data]).toEqual([200, null])
  }
  /** One night: the flow run as its schedule runs it. Answers what the send node reported. */
  const night = async (t: T) => {
    const flow = await theFlow()
    const res = await api.post(`/admin/visual-flows/${flow.id}/execute`, { trigger_data: { schedule: { cron: "x" } } }, { ...t.admin, ...ok })
    return { status: res.status, run: res.data?.status, node: res.data?.data_chain?.send_reminders, error: res.data?.error ?? res.data?.message }
  }
  const startDay = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString()

  it("is installed switched off, by staff from admin, and installing twice makes one", async () => {
    const t = await w.setup()
    for (const f of await flows().listVisualFlows({ name: PRODUCER_REMINDERS_FLOW_DEF.name })) await flows().deleteVisualFlows(f.id)

    const dry = await api.post(INSTALL, { dry_run: true }, { ...t.admin, ...ok })
    expect([dry.status, dry.data?.result?.applied]).toEqual([200, false])
    expect(await theFlow()).toBeUndefined()

    const first = await api.post(INSTALL, { dry_run: false }, { ...t.admin, ...ok })
    expect([first.status, first.data?.result?.applied]).toEqual([200, true])
    const again = await api.post(INSTALL, { dry_run: false }, { ...t.admin, ...ok })
    expect([again.status, again.data?.result?.applied]).toEqual([200, false])

    const all = await flows().listVisualFlows({ name: PRODUCER_REMINDERS_FLOW_DEF.name })
    expect(all).toHaveLength(1)
    expect([all[0].status, all[0].trigger_type, all[0].trigger_config]).toEqual(["inactive", "schedule", PRODUCER_REMINDERS_FLOW_DEF.trigger_config])
  })

  it("sends nothing while switched off, nothing without a start date, then each reminder once across the nights", async () => {
    const t = await w.setup()
    await api.post(INSTALL, { dry_run: false }, { ...t.admin, ...ok })
    const id = await request(t, 2.1)

    // 1. Switched off, with a start date and an every-minute schedule: the
    //    scheduler passes it by, and it cannot be run by hand either.
    await edit(t, { start_date: startDay(5), status: "inactive", cron: "* * * * *" })
    await runScheduledVisualFlows(getContainer())
    await sleep(1500)
    expect((await theFlow()).metadata?.schedule?.last_run_minute_key).toBeUndefined()
    expect((await night(t)).run).not.toBe("completed")
    expect(await got(t)).toEqual(none)

    // 2. Switched on, but no start date: the night runs and sends nothing.
    //    (Back on its nightly schedule, so only the nights below run it.)
    await edit(t, { start_date: "", status: "active", cron: PRODUCER_REMINDERS_FLOW_DEF.trigger_config.cron })
    const blank = await night(t)
    expect([blank.run, blank.node?.sent]).toEqual(["completed", 0])
    expect(blank.node?.off).toBe("No start date is set.")
    const wrong = (await edit(t, { start_date: "tomorrow" }), await night(t))
    expect([wrong.run, wrong.node?.sent]).toEqual(["completed", 0])
    expect(await got(t)).toEqual(none)

    // 3. A start date after the request was made: it is never reminded.
    await edit(t, { start_date: startDay(1) })
    expect((await night(t)).node?.sent).toBe(0)
    expect(await got(t)).toEqual(none)

    // 4. With the start date before it: night one sends it, once, three ways.
    await edit(t, { start_date: startDay(5) })
    const one = await night(t)
    expect([one.run, one.node?.sent]).toEqual(["completed", 1])
    expect(await got(t)).toEqual(once)

    // 5. The same night again, and the next two nights: nothing more.
    expect((await night(t)).node?.sent).toBe(0)
    for (const daysAgo of [3.1, 4.1]) {
      await age(id, daysAgo)
      await pg().raw(`update notification set created_at = created_at - interval '24 hours' where trigger_type like 'producer_nudge%'`)
      expect((await night(t)).node?.sent).toBe(0)
    }
    expect(await got(t)).toEqual(once)

    // 6. The real scheduler fires it too, and that run adds nothing.
    await edit(t, { cron: "* * * * *" })
    await runScheduledVisualFlows(getContainer())
    let schedule: any
    for (let i = 0; i < 80; i++) {
      schedule = (await theFlow()).metadata?.schedule
      if (schedule?.last_status === "completed" || schedule?.last_status === "failed") break
      await sleep(250)
    }
    expect(schedule?.last_status).toBe("completed")
    expect(await got(t)).toEqual(once)

    // 7. Switched off again: a new request that is due gets nothing.
    await edit(t, { status: "inactive" })
    const fresh = await w.setup()
    await request(fresh, 2.1, "Edge blue")
    expect((await night(t)).run).not.toBe("completed")
    await runScheduledVisualFlows(getContainer())
    await sleep(1500)
    expect(await got(fresh)).toEqual(none)
  })
})
