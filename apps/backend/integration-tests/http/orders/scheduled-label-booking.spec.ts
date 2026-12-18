import { Modules } from "@medusajs/framework/utils"
import type { IRegionModuleService } from "@medusajs/types"
import { createOrderWorkflow } from "@medusajs/medusa/core-flows"

import { setupSharedTestSuite, getSharedTestEnv } from "../shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../../helpers/create-admin-user"
import runScheduledVisualFlows from "../../../src/jobs/run-scheduled-visual-flows"
import { createVisualFlowWorkflow } from "../../../src/workflows/visual-flows/create-visual-flow"
import { VISUAL_FLOWS_MODULE } from "../../../src/modules/visual_flows"

jest.setTimeout(120 * 1000)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * #2900 — book the courier on a set date/time, as a one-shot visual flow.
 *
 * No carrier is called in this spec: the booking itself is the existing label
 * code (covered elsewhere). What is proven here is the scheduling around it:
 *  - a `run_at` schedule flow fires ONCE and switches itself off;
 *  - `book-order-shipping-label` is registered under the name the flow calls;
 *  - the order routes schedule / refuse a duplicate / list / cancel.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("scheduled courier booking (#2900)", () => {
    let adminHeaders: { headers: Record<string, string> }
    let orderId: string

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)

      const regionService = container.resolve(Modules.REGION) as IRegionModuleService
      const region = await regionService.createRegions({
        name: "Scheduled Label Region",
        currency_code: "inr",
        countries: [],
      })

      const { result: order }: any = await createOrderWorkflow(container).run({
        input: {
          status: "pending",
          email: `sched-label-${Date.now()}@jyt.test`,
          region_id: region.id,
          currency_code: "inr",
          items: [{ title: "Quilt", quantity: 1, unit_price: 5000 }] as any,
        } as any,
      })
      orderId = order.id
    })

    it("a run_at flow fires once, then switches itself off", async () => {
      const container = getContainer()
      const service: any = container.resolve(VISUAL_FLOWS_MODULE)
      const { result: flow }: any = await createVisualFlowWorkflow(container).run({
        input: {
          name: "one-shot spec flow",
          status: "active",
          trigger_type: "schedule",
          trigger_config: { run_at: new Date(Date.now() - 60_000).toISOString() } as any,
          canvas_state: {
            nodes: [
              {
                id: "op_a",
                type: "operation",
                position: { x: 0, y: 0 },
                data: { operationType: "log", operationKey: "log_a", options: {} },
              },
            ],
            edges: [{ id: "t->a", source: "trigger", target: "op_a", sourceHandle: "default" }],
          },
          operations: [
            { operation_key: "log_a", operation_type: "log", name: "log a", options: {}, position_x: 0, position_y: 0, sort_order: 0 },
          ],
        },
      })

      await runScheduledVisualFlows(container)
      const after1: any = await service.retrieveVisualFlow(flow.id)
      expect(after1.metadata.schedule.fired_at).toBeTruthy()

      // Let the fire-and-forget run finish and switch the flow off.
      let final: any = after1
      for (let i = 0; i < 40 && final.status === "active"; i++) {
        await sleep(250)
        final = await service.retrieveVisualFlow(flow.id)
      }
      expect(final.status).toBe("inactive")
      expect(final.metadata.schedule.last_status).toBe("completed")

      // A second tick (even with the flow switched back on) never re-fires it.
      await service.updateVisualFlows({ id: flow.id, status: "active" })
      await runScheduledVisualFlows(container)
      const after2: any = await service.retrieveVisualFlow(flow.id)
      expect(after2.metadata.schedule.fired_at).toBe(after1.metadata.schedule.fired_at)
      const executions = await service.listVisualFlowExecutions({ flow_id: flow.id })
      expect(executions).toHaveLength(1)
    })

    it("book-order-shipping-label is registered under the name the flow calls", async () => {
      const engine: any = getContainer().resolve(Modules.WORKFLOW_ENGINE)
      const { errors } = await engine.run("book-order-shipping-label", {
        input: { order_id: "order_does_not_exist", carrier: "dtdc", weight_grams: 500 },
        throwOnError: false,
      })
      expect(errors?.length).toBeGreaterThan(0)
      expect(JSON.stringify(errors)).toMatch(/not found/i)
    })

    it("refuses a book_at without a time zone, or in the past", async () => {
      const noZone = await api
        .post(
          `/admin/orders/${orderId}/scheduled-label-bookings`,
          { book_at: "2030-01-01T10:00:00", carrier: "dtdc", weight_grams: 800 },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(noZone.status).toBe(400)
      expect(noZone.data.message).toMatch(/time zone/)

      const past = await api
        .post(
          `/admin/orders/${orderId}/scheduled-label-bookings`,
          { book_at: "2020-01-01T10:00:00+05:30", carrier: "dtdc", weight_grams: 800 },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(past.status).toBe(400)
      expect(past.data.message).toMatch(/past/)

      const noWeight = await api
        .post(
          `/admin/orders/${orderId}/scheduled-label-bookings`,
          { book_at: new Date(Date.now() + 86_400_000).toISOString(), carrier: "dtdc" },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(noWeight.status).toBe(400)
    })

    it("schedules, refuses a second, lists, cancels, and can then schedule again", async () => {
      const bookAt = new Date(Date.now() + 2 * 86_400_000).toISOString()
      const created = await api.post(
        `/admin/orders/${orderId}/scheduled-label-bookings`,
        {
          book_at: bookAt,
          carrier: "dtdc",
          weight_grams: 1500,
          dimensions_cm: { length: 40, width: 30, height: 10 },
          note: "after the maker packs",
        },
        adminHeaders
      )
      expect(created.status).toBe(201)
      const booking = created.data.scheduled_label_booking
      expect(booking).toMatchObject({ state: "scheduled", order_id: orderId, carrier: "dtdc", weight_grams: 1500 })
      expect(booking.book_at).toBe(bookAt)

      // The flow carries the parcel to the booking workflow.
      const service: any = getContainer().resolve(VISUAL_FLOWS_MODULE)
      const flow: any = await service.retrieveVisualFlow(booking.id, { relations: ["operations"] })
      expect(flow.trigger_config).toEqual({ run_at: bookAt })
      expect(flow.operations[0].options).toMatchObject({
        workflow_name: "book-order-shipping-label",
        input: { order_id: orderId, carrier: "dtdc", weight_grams: 1500 },
      })

      // Not due yet: a tick does nothing.
      await runScheduledVisualFlows(getContainer())
      expect((await service.retrieveVisualFlow(booking.id)).metadata.schedule?.fired_at).toBeFalsy()

      const dup = await api
        .post(
          `/admin/orders/${orderId}/scheduled-label-bookings`,
          { book_at: bookAt, carrier: "delhivery", weight_grams: 1500 },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(dup.status).toBe(400)
      expect(dup.data.message).toMatch(/already has a courier booking scheduled/)

      const list = await api.get(`/admin/orders/${orderId}/scheduled-label-bookings`, adminHeaders)
      expect(list.status).toBe(200)
      expect(list.data.live_waybill).toBeNull()
      expect(list.data.scheduled_label_bookings.map((b: any) => b.id)).toEqual([booking.id])

      const cancelled = await api.post(
        `/admin/orders/${orderId}/scheduled-label-bookings/${booking.id}/cancel`,
        { reason: "maker not ready" },
        adminHeaders
      )
      expect(cancelled.status).toBe(200)
      expect(cancelled.data.scheduled_label_booking.state).toBe("cancelled")
      expect((await service.retrieveVisualFlow(booking.id)).status).toBe("inactive")

      const again = await api.post(
        `/admin/orders/${orderId}/scheduled-label-bookings`,
        { book_at: bookAt, carrier: "delhivery", weight_grams: 1500 },
        adminHeaders
      )
      expect(again.status).toBe(201)
    })
  })
})
