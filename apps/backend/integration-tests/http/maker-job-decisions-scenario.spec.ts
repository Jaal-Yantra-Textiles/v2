/**
 * Three rules between a producer and a maker (founder, 2026-12-29):
 *
 *  1. While the producer's report of failed pieces is open, the maker's final
 *     payment waits, and the maker, the producer and staff each read why. A
 *     payment already decided is not touched; the wait always has an end.
 *  2. Where JYT says the pieces go, the producer cannot change.
 *  3. A maker who turns a job down says why, on every path, and the producer
 *     reads it. An older phone app that sends nothing still works.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/maker-job-decisions-scenario.spec.ts
 */
const ENV = { WHATSAPP_APP_SECRET: "ds_test_app_secret" } as const
const savedEnv: Record<string, string | undefined> = {}
for (const [k, v] of Object.entries(ENV)) {
  savedEnv[k] = process.env[k]
  process.env[k] = v
}
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
// No model is ever asked: every sentence falls back to its fixed wording.
jest.mock("../../src/workflows/whatsapp/whatsapp-model", () => ({ resolveWhatsAppModel: jest.fn(async () => null) }))

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { dropshipScenario } from "../helpers/dropship-scenario"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

const DAY = 24 * 60 * 60 * 1000

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api as any, getContainer)
  const ds = dropshipScenario({ api: () => api, container: () => getContainer() })
  const caught = (p: Promise<any>) => p.catch((e) => e.response)
  const runs = () => getContainer().resolve("production_runs") as any
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const payments = () => getContainer().resolve("payment_submissions") as any
  const bell = async (to: string, trigger: string) =>
    (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
      { receiver_id: to, channel: "feed", trigger_type: trigger },
      { take: 20 }
    )) as any[]

  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const v = await read()
      if (ok(v)) return v
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error("never happened")
  }

  type Who = { id: string; headers: any }

  /** A fully paid job of 6 at 800 each, with the maker and not started. */
  const job = async (opts: { maker?: Who; name?: string } = {}) => {
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    await ensureHouseStoreRegion(getContainer())
    const producer = await world.login("Neel Studio")
    const maker: Who = opts.maker ?? (await world.login("Asha Tailoring"))
    await world.makeProducer(producer.id)
    await world.rate(maker.id, "stitching")
    const store = await world.warehouse(producer.id, "Studio store")
    await world.warehouse(maker.id, "Workshop")
    const t = await world.startJob(producer, maker as any, opts.name ?? "Indigo wrap top", { payment_mode: "full" })
    return { admin, producer, maker, store, ...t }
  }
  type Job = Awaited<ReturnType<typeof job>>

  // ── 1. The maker's pay waits for the report ────────────────────────────────

  /** Made, passed by the producer, the maker's payout waiting for staff. */
  const passed = async () => {
    const j = await job()
    await world.finishJob(j.maker as any, j.makerRunId)
    await until(
      async () => (await bills().listPurchaseBillJobs({ id: j.jobId }))[0],
      (x: any) => !!x.quality_check_task_id && x.quality_check_task_id !== "claiming"
    )
    expect(
      (
        await caught(
          api.post(`/partners/estimate-jobs/${j.jobId}/quality-check`, { result: "passed" }, j.producer.headers)
        )
      ).status
    ).toBe(201)
    const payoutId = await until<string>(
      async () =>
        (
          (await payments().listPaymentSubmissionItems(
            { design_id: [j.designId] },
            { relations: ["submission"] }
          )) as any[]
        ).find((i) => (i.production_run_ids ?? []).includes(j.makerRunId))?.submission?.id as string,
      Boolean
    )
    if ((await status(payoutId)) === "Draft") {
      expect(
        (await caught(api.post(`/partners/payment-submissions/${payoutId}/submit`, {}, j.maker.headers))).status
      ).toBe(200)
    }
    await api.post(
      `/admin/payments/partners/${j.maker.id}/methods`,
      {
        type: "bank_account",
        account_name: "Asha Tailoring",
        account_number: "123456",
        bank_name: "Sample Bank",
        ifsc_code: "SMPL0000001",
      },
      j.admin
    )
    return { ...j, payoutId }
  }
  const status = async (id: string) => String((await payments().listPaymentSubmissions({ id: [id] }))[0].status)
  const approve = (j: { admin: any; payoutId: string }, body: any = {}) =>
    caught(api.post(`/admin/payment-submissions/${j.payoutId}/review`, { action: "approve", ...body }, j.admin))
  const report = (j: Job, quantity = 2, reason = "Seams open") =>
    caught(
      api.post(`/partners/production-runs/${j.makerRunId}/quality-failures`, { quantity, reason }, j.producer.headers)
    )
  const quality = async (j: Job, who: Who) =>
    (await api.get(`/partners/production-runs/${j.makerRunId}/quality-failures`, who.headers)).data
  const resolve = (j: Job, failureId: string, action: string) =>
    caught(
      api.post(`/admin/production-runs/${j.makerRunId}/quality-failures/${failureId}/resolve`, { action }, j.admin)
    )

  describe("the maker's pay while a report is open", () => {
    it("cannot be approved; each side reads why; it is released when staff waive the report", async () => {
      const j = await passed()
      expect((await quality(j, j.maker)).pay_hold).toBeNull()
      const made = await report(j)
      expect(made.status).toBe(201)

      for (const body of [{}, { amount_override: 100 }]) {
        const no = await approve(j, body)
        expect(no.status).toBe(400)
        expect(no.data.message).toContain(`The maker's pay waits (run ${j.makerRunId}, 2 piece(s))`)
      }
      expect(await status(j.payoutId)).toBe("Pending")

      const maker = await quality(j, j.maker)
      expect(maker.pay_hold).toMatchObject({ reason: "failure_report_open" })
      expect(maker.pay_hold.amount).toBeGreaterThan(0)
      expect(maker.maker_pay_waits).toBe(false)
      const producer = await quality(j, j.producer)
      // The producer is told it waits, never how much.
      expect(producer).toMatchObject({ maker_pay_waits: true, pay_hold: null })
      const staff = (await api.get(`/admin/payment-submissions/${j.payoutId}`, j.admin)).data
      expect(staff.pay_hold).toContain("the producer reported failed pieces")
      expect((await api.get(`/admin/estimate-jobs/${j.jobId}`, j.admin)).data.estimate_job.payout_hold.reason).toBe(
        "failure_report_open"
      )
      expect((await bell(j.maker.id, "run_quality_failure")).map((n) => n.data.description).join()).toContain(
        "its pay waits until then"
      )

      expect((await resolve(j, made.data.quality_failure.id, "waive")).status).toBe(200)
      expect((await quality(j, j.maker)).pay_hold).toBeNull()
      expect((await quality(j, j.producer)).maker_pay_waits).toBe(false)
      expect((await api.get(`/admin/payment-submissions/${j.payoutId}`, j.admin)).data.pay_hold).toBeNull()
      const ok = await approve(j)
      expect([ok.status, ok.data.message]).toEqual([200, undefined])
    })

    it("the maker ends it by finishing the rework; a second report in the 7 days holds again", async () => {
      const j = await passed()
      const first = await report(j)
      const task = (await runs().retrieveRunQualityFailure(first.data.quality_failure.id)).rework_task_id
      for (const step of ["accept", "finish"])
        await caught(api.post(`/partners/assigned-tasks/${task}/${step}`, {}, j.maker.headers))
      await until(
        async () => (await runs().retrieveRunQualityFailure(first.data.quality_failure.id)).status,
        (s) => s === "reworked"
      )
      expect((await quality(j, j.maker)).pay_hold).toBeNull()

      expect((await report(j, 1, "Button missing")).status).toBe(201)
      expect((await approve(j)).status).toBe(400)
    })

    it("two reports: settling one is not enough; a settled one costs the maker and frees the rest", async () => {
      const j = await passed()
      const [a, b] = [await report(j, 1, "Seams open"), await report(j, 1, "Colour ran")]
      expect((await resolve(j, a.data.quality_failure.id, "rework_failed")).status).toBe(200)
      expect((await approve(j)).status).toBe(400)
      expect((await resolve(j, b.data.quality_failure.id, "waive")).status).toBe(200)
      expect((await approve(j)).status).toBe(200)
    })

    it("cannot be used to hold pay for good: no new report after 7 days, and staff may still refuse the payout", async () => {
      const j = await passed()
      await bills().updatePurchaseBillJobs({ id: j.jobId, quality_checked_at: new Date(Date.now() - 7 * DAY - 1000) })
      expect((await report(j)).status).toBe(400)
      expect((await approve(j)).status).toBe(200)

      const k = await passed()
      expect((await report(k)).status).toBe(201)
      expect(
        (
          await caught(
            api.post(
              `/admin/payment-submissions/${k.payoutId}/review`,
              { action: "reject", rejection_reason: "Raise it again" },
              k.admin
            )
          )
        ).status
      ).toBe(200)
    })

    it("a report after the payment was approved changes nothing about it", async () => {
      const j = await passed()
      expect((await approve(j)).status).toBe(200)
      const before = (await payments().listPaymentSubmissions({ id: [j.payoutId] }))[0]
      expect((await report(j)).status).toBe(201)
      expect((await quality(j, j.maker)).pay_hold).toBeNull()
      expect((await quality(j, j.producer)).maker_pay_waits).toBe(false)
      const after = (await payments().listPaymentSubmissions({ id: [j.payoutId] }))[0]
      expect([after.status, Number(after.total_amount)]).toEqual([before.status, Number(before.total_amount)])
    })

    it("a maker's own 'not my fault' note does not hold their pay", async () => {
      const j = await passed()
      const own = await caught(
        api.post(
          `/partners/production-runs/${j.makerRunId}/quality-failures`,
          { quantity: 1, reason: "Weak fabric", fault: "not_maker" },
          j.maker.headers
        )
      )
      expect(own.status).toBe(201)
      expect((await approve(j)).status).toBe(200)
    })
  })

  // ── 2. Where the pieces go ─────────────────────────────────────────────────

  describe("where the pieces go", () => {
    const LOCKED = "JYT set where these pieces go. Ask JYT to change it."
    const sendTo = (j: Job, location_id: string | null, who: Who = j.producer) =>
      caught(api.post(`/partners/production-runs/${j.makerRunId}/send-to`, { location_id }, who.headers))
    const seen = async (j: Job) =>
      (await api.get(`/partners/production-runs/${j.makerRunId}/send-to`, j.producer.headers)).data
    const staffSet = (j: Job, body: any) =>
      caught(api.post(`/admin/production-runs/${j.makerRunId}/send-to`, body, j.admin))

    it("the producer's own choice stays theirs; once JYT sets it, even to their own warehouse, only JYT changes it", async () => {
      const j = await job()
      const second = await world.warehouse(j.producer.id, "Second store")
      expect((await sendTo(j, j.store)).data).toMatchObject({ set_by: "producer", changed: true })
      expect((await sendTo(j, second)).data).toMatchObject({ set_by: "producer", send_to_location_id: second })

      // JYT confirms the very same place: now it is JYT's.
      const set = await staffSet(j, { kind: "location", location_id: second })
      expect(set.data).toMatchObject({ send_to_set_by: "jyt" })
      expect(await seen(j)).toMatchObject({ set_by: "jyt", send_to_location_id: second })
      for (const to of [j.store, second, null]) {
        const no = await sendTo(j, to)
        expect([no.status, no.data.message]).toEqual([400, LOCKED])
      }
      expect(await runs().retrieveProductionRun(j.makerRunId)).toMatchObject({
        send_to_location_id: second,
        send_to_set_by: "jyt",
      })
      // The maker reads who set it.
      expect(
        (await api.get(`/partners/production-runs/${j.makerRunId}`, j.maker.headers)).data.production_run.send_to_set_by
      ).toBe("jyt")

      // JYT clears it: the producer may choose again.
      expect((await staffSet(j, { kind: null })).status).toBe(200)
      expect((await sendTo(j, j.store)).data).toMatchObject({ set_by: "producer", send_to_location_id: j.store })
    })

    it("both at the same moment: JYT's place is never written over", async () => {
      const j = await job()
      const second = await world.warehouse(j.producer.id, "Second store")
      for (let i = 0; i < 6; i++) {
        await staffSet(j, { kind: null })
        const [staff] = await Promise.all([
          staffSet(j, { kind: "location", location_id: second }),
          sendTo(j, j.store),
          sendTo(j, null),
        ])
        expect(staff.status).toBe(200)
        expect(await runs().retrieveProductionRun(j.makerRunId)).toMatchObject({
          send_to_location_id: second,
          send_to_set_by: "jyt",
        })
      }
    })

    it("a place JYT set before this was recorded is still JYT's", async () => {
      const j = await job()
      const jyt = await world.warehouse(j.maker.id, "Not the producer's")
      await runs().updateProductionRuns({
        id: j.makerRunId,
        send_to_kind: "location",
        send_to_location_id: jyt,
        send_to_set_by: null,
      })
      expect((await seen(j)).set_by).toBe("jyt")
      expect((await sendTo(j, j.store)).data.message).toBe(LOCKED)
    })
  })

  // ── 3. Turning a job down ──────────────────────────────────────────────────

  describe("turning a job down", () => {
    const decline = (j: Job, body: any) =>
      caught(api.post(`/partners/production-runs/${j.makerRunId}/decline`, body, j.maker.headers))
    const heard = (j: Job) =>
      until(
        () => bell(j.producer.id, "estimate_run_declined"),
        (rows) => rows.length > 0
      )
    const estimate = async (j: Job) =>
      (await api.get(`/partners/designs/${j.designId}/estimate-requests`, j.producer.headers)).data.estimate_requests[0]
        .estimates[0]

    it("needs a real reason; the producer reads it on the bell and on the estimate", async () => {
      const j = await job()
      for (const body of [
        { reason: "" },
        { reason: "busy" },
        { reason: "other" },
        { reason: "other", notes: "  " },
        { reason: "capacity", notes: "Call 98765 43210" },
      ]) {
        expect((await decline(j, body)).status).toBe(400)
      }
      expect((await runs().retrieveProductionRun(j.makerRunId)).partner_id).toBe(j.maker.id)

      expect((await decline(j, { reason: "scheduling_conflict", notes: "Wedding orders till March" })).status).toBe(200)
      expect((await heard(j))[0].data.description).toContain(
        "Their reason: Can't make it by the date. Wedding orders till March."
      )
      expect(await estimate(j)).toMatchObject({
        state: "turned_down",
        turned_down_reason: "Can't make it by the date. Wedding orders till March",
      })
    })

    it("an older phone app that sends nothing still works, and is recorded as that", async () => {
      const j = await job()
      const res = await decline(j, {})
      expect(res.status).toBe(200)
      expect(res.data.production_run.cancelled_reason).toBe("Declined by partner (no reason given (older app))")
      expect((await heard(j))[0].data.description).toContain("Their reason: No reason given.")
      expect((await estimate(j)).turned_down_reason).toBe("No reason given")
    })

    it("the assistant must give one: the tool refuses without it, and passes it on", async () => {
      const j = await job()
      const call = async (args: any) =>
        JSON.stringify(
          (
            await caught(
              api.post(
                "/partners/mcp",
                {
                  jsonrpc: "2.0",
                  id: 1,
                  method: "tools/call",
                  params: { name: "decline_production_run", arguments: { id: j.makerRunId, confirm: true, ...args } },
                },
                { headers: { ...j.maker.headers.headers, accept: "application/json, text/event-stream" } }
              )
            )
          ).data
        )
      expect(await call({})).toMatch(/without required argument.*reason/)
      expect((await runs().retrieveProductionRun(j.makerRunId)).partner_id).toBe(j.maker.id)
      await call({ reason: "materials_unavailable", notes: "No indigo" })
      expect((await heard(j))[0].data.description).toContain("Can't get the material. No indigo")
    })

    describe("on WhatsApp", () => {
      beforeEach(() => ds.spyWhatsApp())
      afterEach(() => ds.restoreWhatsApp())
      const tap = (phone: string, id: string, title: string) => ds.inbound(phone, { button: { id, title } })
      const said = (msgs: any[]) => JSON.stringify(msgs.map((m) => m.payload))
      const waJob = async () => {
        const maker = await ds.makeMaker()
        const j = await job({ maker })
        await new Promise((r) => setTimeout(r, 1500))
        return { ...j, phone: maker.phone, run: j.makerRunId }
      }
      const mine = async (j: { run: string; maker: Who }) =>
        (await runs().retrieveProductionRun(j.run)).partner_id === j.maker.id

      it("a reason from the list: the producer reads the same words as from the portal", async () => {
        const j = await waJob()
        expect(said(await tap(j.phone, `decline_${j.run}`, "✖️ Decline"))).toContain("Why are you declining?")
        expect(await mine(j)).toBe(true)
        await tap(j.phone, `decline_materials_${j.run}`, "Materials unavailable")
        expect((await heard(j))[0].data.description).toContain("Their reason: Can't get the material.")
        expect(await mine(j)).toBe(false)
      })

      it("'Other': they type why, see it back, and only their yes turns the job down", async () => {
        const j = await waJob()
        expect(said(await tap(j.phone, `decline_other_${j.run}`, "Other"))).toContain("Type the reason")
        expect(said(await ds.inbound(j.phone, { text: "call me 98765 43210" }))).toContain(
          "Phone numbers are not allowed"
        )
        const back = said(await ds.inbound(j.phone, { text: "My machine broke" }))
        expect(back).toContain("Reason: My machine broke")
        expect(await mine(j)).toBe(true)

        // Yes, tapped twice.
        await Promise.all([
          tap(j.phone, `decline_note_${j.run}`, "Turn it down"),
          tap(j.phone, `decline_note_${j.run}`, "Turn it down"),
        ])
        expect(await heard(j)).toHaveLength(1)
        expect((await heard(j))[0].data.description).toContain("Their reason: My machine broke.")
      })

      it("a yes with no reason typed, or after they kept the job, turns nothing down", async () => {
        const j = await waJob()
        await tap(j.phone, `decline_note_${j.run}`, "Turn it down")
        expect(await mine(j)).toBe(true)

        // Asked why, and a yes before anything was typed.
        await tap(j.phone, `decline_other_${j.run}`, "Other")
        await tap(j.phone, `decline_note_${j.run}`, "Turn it down")
        expect(await mine(j)).toBe(true)

        await tap(j.phone, `decline_other_${j.run}`, "Other")
        await ds.inbound(j.phone, { text: "Too far" })
        expect(said(await tap(j.phone, `decline_keep_${j.run}`, "Keep the job"))).toContain("stays with you")
        await tap(j.phone, `decline_note_${j.run}`, "Turn it down")
        expect(await mine(j)).toBe(true)
      })

      it("they accept instead: what they type next is not read as a reason", async () => {
        const j = await waJob()
        await tap(j.phone, `decline_other_${j.run}`, "Other")
        await tap(j.phone, `accept_${j.run}`, "✅ Accept")
        const conv = await (getContainer().resolve("messaging") as any).listMessagingConversations({
          partner_id: j.maker.id,
        })
        expect(conv[0].metadata.pending_decline_reason ?? null).toBeNull()
        expect((await runs().retrieveProductionRun(j.run)).accepted_at).toBeTruthy()
        expect(await mine(j)).toBe(true)
      })

      it("another maker's button does nothing to the job", async () => {
        const j = await waJob()
        const other = await ds.makeMaker()
        await tap(other.phone, `decline_other_${j.run}`, "Other")
        await tap(other.phone, `decline_note_${j.run}`, "Turn it down")
        await tap(other.phone, `decline_capacity_${j.run}`, "No capacity")
        expect(await mine(j)).toBe(true)
      })
    })
  })

  it("the database keeps only 'jyt' or 'producer' as who set the place", async () => {
    const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const rows = (
      await pg.raw(
        `select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'production_runs_send_to_set_by_check'`
      )
    ).rows
    expect(rows[0].d).toMatch(/jyt.*producer/)
  })
})
