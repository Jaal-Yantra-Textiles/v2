/**
 * Two visual flows the founder asked for on 2027-01-01:
 *
 * 1. "Producer reminders: nightly"
 *      schedule (once a night) -> producer_reminders -> log
 *    The four reminders to producers (lib/producer-nudges.ts) in one batch a
 *    night. No job sends them any more: this flow is the only door.
 *
 * 2. "Partner order email"
 *      event inventory_order_assigned_to_partner -> partner_order_email -> log
 *    Every inventory order SENT to a partner also goes by email, with the
 *    Confirm / Cancel / Ship buttons (lib/partner-order-link.ts).
 *
 * Both are created INACTIVE: nothing is sent until someone switches the flow
 * on in the flow editor. Switching it off stops it.
 *
 * Install, with no shell: admin -> Data Plumbing -> "Install the producer
 * reminders and partner order email flows". Or:
 *   npx medusa exec ./src/scripts/seed-partner-message-flows.ts
 * Safe to run again: a flow that already exists is left as it is.
 */
import { VISUAL_FLOWS_MODULE } from "../modules/visual_flows"

/**
 * The scanner matches a cron on the server's own clock, which is UTC in
 * production: 15:30 UTC is 21:00 in India. Change it in the flow editor.
 */
export const REMINDERS_CRON = "30 15 * * *"
export const ORDER_SENT_EVENT = "inventory_order_assigned_to_partner"

const X = 500

type Node = { key: string; type: string; name: string; options: Record<string, any> }

const build = (def: {
  name: string
  description: string
  trigger_type: "schedule" | "event"
  trigger_config: Record<string, any>
  trigger_label: string
  nodes: Node[]
}) => {
  const y = (i: number) => 140 + i * 140
  const ids = ["trigger", ...def.nodes.map((n) => n.key)]
  return {
    name: def.name,
    description: def.description,
    status: "inactive" as const,
    trigger_type: def.trigger_type,
    trigger_config: def.trigger_config,
    canvas_state: {
      viewport: { x: 0, y: 0, zoom: 0.9 },
      nodes: [
        { id: "trigger", type: "trigger", position: { x: X, y: -20 }, data: { label: def.trigger_label, triggerType: def.trigger_type, triggerConfig: def.trigger_config } },
        ...def.nodes.map((n, i) => ({
          id: n.key,
          type: "operation",
          position: { x: X, y: y(i) },
          data: { label: n.name, operationKey: n.key, operationType: n.type, options: n.options },
        })),
      ],
      edges: ids.slice(1).map((id, i) => ({ id: `e-${i}`, source: ids[i], sourceHandle: "default", target: id, targetHandle: "default" })),
    },
    operations: def.nodes.map((n, i) => ({
      operation_key: n.key,
      operation_type: n.type,
      name: n.name,
      sort_order: i,
      position_x: X,
      position_y: y(i),
      options: n.options,
    })),
    connections: ids.slice(1).map((id, i) => ({ source_id: ids[i], source_handle: "default", target_id: id, connection_type: "default" as const })),
  }
}

export const PRODUCER_REMINDERS_FLOW_DEF = build({
  name: "Producer reminders: nightly",
  description:
    "Once a night, sends the reminders to producers that are due: fabric not picked for a sample, a maker's price not accepted, our fabric reached the maker, the full order's price about to end. Bell, phone and email. Set the start date on the node before switching the flow on: only requests and fabric from that day on are reminded. Running it twice sends nothing twice.",
  trigger_type: "schedule",
  trigger_config: { cron: REMINDERS_CRON },
  trigger_label: "Every night, 21:00 India",
  nodes: [
    { key: "send_reminders", type: "producer_reminders", name: "Send producer reminders", options: { start_date: "" } },
    { key: "log_reminders", type: "log", name: "Log how many went", options: { message: "Producer reminders: {{ send_reminders.sent }} sent", level: "info" } },
  ],
})

export const PARTNER_ORDER_EMAIL_FLOW_DEF = build({
  name: "Partner order email",
  description:
    "When an inventory order is sent to a partner, emails it to them: the lines, the total, where to deliver, and Confirm / Cancel / Ship buttons that open the order with no sign-in. Once per order and partner. The WhatsApp message goes as before.",
  trigger_type: "event",
  trigger_config: { event_types: [ORDER_SENT_EVENT] },
  trigger_label: "An order is sent to a partner",
  nodes: [
    {
      key: "email_order",
      type: "partner_order_email",
      name: "Email the order to the partner",
      options: { inventory_order_id: "{{ $trigger.payload.inventory_order_id }}", partner_id: "{{ $trigger.payload.partner_id }}" },
    },
    { key: "log_email", type: "log", name: "Log the outcome", options: { message: "Partner order email for {{ $trigger.payload.inventory_order_id }}: sent={{ email_order.sent }}", level: "info" } },
  ],
})

export const PARTNER_MESSAGE_FLOW_DEFS = [PRODUCER_REMINDERS_FLOW_DEF, PARTNER_ORDER_EMAIL_FLOW_DEF]

/** PURE. The reminders flow with a start date and a time of night put in. Left out: as defined (no date, 21:00 India). */
export function remindersFlowWith(set: { start_date?: string | null; cron?: string | null }) {
  const def = JSON.parse(JSON.stringify(PRODUCER_REMINDERS_FLOW_DEF)) as typeof PRODUCER_REMINDERS_FLOW_DEF
  const [triggerNode, sendNode] = def.canvas_state.nodes.map((n) => n.data as Record<string, any>)
  const start = set.start_date?.trim()
  if (start) {
    def.operations[0].options = { start_date: start }
    sendNode.options = { start_date: start }
  }
  const cron = set.cron?.trim()
  if (cron) {
    def.trigger_config = { cron }
    triggerNode.triggerConfig = { cron }
    triggerNode.label = `Every night (${cron}, server time)`
  }
  return def
}

/** Creates the flows that are not there yet. Returns one line per flow. */
export async function installPartnerMessageFlows(
  container: any,
  dryRun = false,
  reminders: { start_date?: string | null; cron?: string | null } = {}
): Promise<{ name: string; id: string | null; created: boolean }[]> {
  const service: any = container.resolve(VISUAL_FLOWS_MODULE)
  const out: { name: string; id: string | null; created: boolean }[] = []
  for (const def of [remindersFlowWith(reminders), PARTNER_ORDER_EMAIL_FLOW_DEF]) {
    const [existing] = await service.listVisualFlows({ name: def.name })
    if (existing) {
      out.push({ name: def.name, id: existing.id, created: false })
      continue
    }
    let id: string | null = null
    if (!dryRun) {
      const flow = await service.createCompleteFlow({
        flow: {
          name: def.name,
          description: def.description,
          status: def.status,
          trigger_type: def.trigger_type,
          trigger_config: def.trigger_config,
          canvas_state: def.canvas_state,
        },
        operations: def.operations,
        connections: def.connections,
      })
      id = flow?.id ?? null
    }
    out.push({ name: def.name, id, created: true })
  }
  return out
}

export default async function seedPartnerMessageFlows({ container }: { container: any }) {
  for (const row of await installPartnerMessageFlows(container)) {
    console.log(row.created ? `Created "${row.name}" (${row.id}), inactive. Switch it on in the flow editor.` : `"${row.name}" already exists (${row.id}): left as it is.`)
  }
}
