import fs from "fs"
import path from "path"

import {
  ORDER_SENT_EVENT,
  PARTNER_MESSAGE_FLOW_DEFS,
  PARTNER_ORDER_EMAIL_FLOW_DEF,
  PRODUCER_REMINDERS_FLOW_DEF,
  REMINDERS_CRON,
  remindersFlowWith,
} from "../seed-partner-message-flows"

const read = (p: string) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8")

describe("the producer reminders and partner order email flows", () => {
  it("are created switched off", () => {
    for (const def of PARTNER_MESSAGE_FLOW_DEFS) expect(def.status).toBe("inactive")
  })

  it("reminders: once a night, one node that sends, then a log", () => {
    expect(PRODUCER_REMINDERS_FLOW_DEF.trigger_type).toBe("schedule")
    expect(PRODUCER_REMINDERS_FLOW_DEF.trigger_config).toEqual({ cron: REMINDERS_CRON })
    // One fixed minute of one fixed hour, every day: once a night.
    expect(REMINDERS_CRON).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/)
    expect(PRODUCER_REMINDERS_FLOW_DEF.operations.map((o) => o.operation_type)).toEqual(["producer_reminders", "log"])
    // No start date in the definition: installed and switched on by mistake, it still sends nothing.
    expect(PRODUCER_REMINDERS_FLOW_DEF.operations[0].options).toEqual({ start_date: "" })
  })

  it("reminders: staff can give the start date and the time of night at install; the definition itself is not touched", () => {
    const set = remindersFlowWith({ start_date: " 2027-01-05 ", cron: "0 16 * * *" })
    expect(set.operations[0].options).toEqual({ start_date: "2027-01-05" })
    expect((set.canvas_state.nodes[1].data as any).options).toEqual({ start_date: "2027-01-05" })
    expect(set.trigger_config).toEqual({ cron: "0 16 * * *" })
    expect((set.canvas_state.nodes[0].data as any).triggerConfig).toEqual({ cron: "0 16 * * *" })
    expect(set.status).toBe("inactive")
    expect(remindersFlowWith({})).toEqual(PRODUCER_REMINDERS_FLOW_DEF)
    expect(remindersFlowWith({ start_date: "", cron: " " })).toEqual(PRODUCER_REMINDERS_FLOW_DEF)
    expect(PRODUCER_REMINDERS_FLOW_DEF.operations[0].options).toEqual({ start_date: "" })
  })

  it("order email: fires on 'sent to a partner' only, with the ids from the event", () => {
    expect(PARTNER_ORDER_EMAIL_FLOW_DEF.trigger_type).toBe("event")
    expect(PARTNER_ORDER_EMAIL_FLOW_DEF.trigger_config).toEqual({ event_types: [ORDER_SENT_EVENT] })
    expect(PARTNER_ORDER_EMAIL_FLOW_DEF.operations.map((o) => o.operation_type)).toEqual(["partner_order_email", "log"])
    expect(PARTNER_ORDER_EMAIL_FLOW_DEF.operations[0].options).toEqual({
      inventory_order_id: "{{ $trigger.payload.inventory_order_id }}",
      partner_id: "{{ $trigger.payload.partner_id }}",
    })
  })

  it("every node is joined in one line from the trigger, on the canvas and in the rows", () => {
    for (const def of PARTNER_MESSAGE_FLOW_DEFS) {
      const keys = def.operations.map((o) => o.operation_key)
      expect(def.canvas_state.nodes.map((n) => n.id)).toEqual(["trigger", ...keys])
      expect(def.connections.map((c) => [c.source_id, c.target_id])).toEqual(keys.map((k, i) => [i ? keys[i - 1] : "trigger", k]))
      expect(def.canvas_state.edges.map((e) => [e.source, e.target])).toEqual(def.connections.map((c) => [c.source_id, c.target_id]))
    }
  })

  // Each of these, missed, fails silently in production: the database refuses
  // the node row, or the event reaches no flow.
  it("the new node types are known to the model, the database check and the registry", () => {
    const model = read("modules/visual_flows/models/visual-flow-operation.ts")
    const migration = read("modules/visual_flows/migrations/Migration20270101091000.ts")
    const registry = read("modules/visual_flows/operations/index.ts")
    for (const type of ["producer_reminders", "partner_order_email"]) {
      expect(model).toContain(`"${type}"`)
      expect(migration).toContain(`"${type}"`)
    }
    expect(registry).toContain("operationRegistry.register(producerRemindersOperation)")
    expect(registry).toContain("operationRegistry.register(partnerOrderEmailOperation)")
  })

  it("the database check only widens: every type the model lists is in it", () => {
    const model = read("modules/visual_flows/models/visual-flow-operation.ts")
    const migration = read("modules/visual_flows/migrations/Migration20270101091000.ts")
    const listed = Array.from(model.slice(model.indexOf("operation_type: model.enum(["), model.indexOf("])", model.indexOf("operation_type: model.enum(["))).matchAll(/"([a-z_]+)"/g)).map((m) => m[1])
    expect(listed.length).toBeGreaterThan(20)
    for (const type of listed) expect(migration).toContain(`"${type}"`)
  })

  it("the 'sent to a partner' event is on the list of events that reach a flow", () => {
    expect(read("subscribers/visual-flow-event-trigger.ts")).toContain(`"${ORDER_SENT_EVENT}",`)
  })

  it("no job sends the reminders: the flow is the only door", () => {
    expect(fs.existsSync(path.join(__dirname, "../../jobs/producer-nudges.ts"))).toBe(false)
  })
})
