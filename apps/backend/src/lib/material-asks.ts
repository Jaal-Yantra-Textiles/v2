/**
 * "Ask JYT": a producer asks for fabric that is not on JYT's shelf or has no
 * price yet, JYT answers, either side closes it. Nothing is held or billed.
 *
 * Each side hears about the other by bell and email. A notice that fails never
 * undoes the question or the answer.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { DESIGN_MODULE } from "../modules/designs"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { emailPartnerMaterialAnswer } from "./estimate-emails"
import { UPDATES_FROM_EMAIL } from "./email-senders"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { ORDER_DESK_EMAIL } from "./order-approval/order-approval"

/** Questions one producer may have waiting at a time. */
export const MAX_OPEN_ASKS = 20
export const MATERIAL_ASK_TEMPLATE_KEY = "material-ask-to-jyt"

const svcOf = (container: any): any => container.resolve(ORDER_INVENTORY_MODULE)
const oneLine = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim()
const day = (d: unknown) => (d ? new Date(d as any).toISOString().slice(0, 10) : null)

/** What either side reads. `answered_by` is staff's own record and stays with staff. */
export const toMaterialAskView = (a: any) => ({
  id: a.id as string,
  design_id: a.design_id ?? null,
  inventory_item_id: a.inventory_item_id ?? null,
  fabric: a.fabric as string,
  quantity: Number(a.quantity),
  unit: a.unit as string,
  needed_by: day(a.needed_by),
  note: a.note ?? null,
  status: a.status as "open" | "answered" | "closed",
  answer: a.answer ?? null,
  answered_at: a.answered_at ?? null,
  closed_at: a.closed_at ?? null,
  closed_by: a.closed_by ?? null,
  created_at: a.created_at,
})

const amountOf = (a: { quantity: unknown; unit: string }) =>
  `${Number(a.quantity)} ${a.unit === "Meter" ? "m" : a.unit.toLowerCase()}`

type AskInput = {
  partner: { id: string; name?: string | null }
  design: { id: string; name?: string | null } | null
  /** Must be one of the materials JYT lists for "Ask JYT", with its name and unit. */
  material: { id: string; title: string; unit: string | null } | null
  fabric?: string | null
  quantity: number
  needed_by?: string | null
  note?: string | null
}

export async function createMaterialAsk(container: any, input: AskInput) {
  const svc = svcOf(container)
  const fabric = oneLine(input.material?.title ?? input.fabric)
  if (!fabric) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say which fabric you need.")

  // One at a time per producer: a double press must not ask, and email us, twice.
  const ask = await (container.resolve(Modules.LOCKING) as any).execute([`material-ask:${input.partner.id}`], () => save(svc, fabric, input), { timeout: 10 })
  await tellStaff(container, ask, input.partner.name ?? null, input.design?.name ?? null)
  return toMaterialAskView(ask)
}

async function save(svc: any, fabric: string, input: AskInput) {
  const open: any[] = await svc.listMaterialAsks({ partner_id: input.partner.id, status: "open" }, { take: null })
  if (open.some((a) => a.design_id === (input.design?.id ?? null) && oneLine(a.fabric).toLowerCase() === fabric.toLowerCase())) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You have already asked JYT for this fabric. We will answer you soon.")
  }
  if (open.length >= MAX_OPEN_ASKS) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `You have ${open.length} questions waiting for JYT. Close one before you ask again.`)
  }

  return svc.createMaterialAsks({
    partner_id: input.partner.id,
    design_id: input.design?.id ?? null,
    inventory_item_id: input.material?.id ?? null,
    fabric,
    quantity: input.quantity,
    unit: input.material?.unit ?? "Meter",
    needed_by: input.needed_by ? new Date(`${input.needed_by}T00:00:00.000Z`) : null,
    note: input.note?.trim() || null,
  })
}

/** Bell in the admin and an email to the order desk. */
async function tellStaff(container: any, ask: any, partnerName: string | null, designName: string | null) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const title = `${oneLine(partnerName) || "A producer"} asks for ${amountOf(ask)} of ${ask.fabric}`
  const lines = [
    designName ? `For the design: ${oneLine(designName)}` : null,
    ask.needed_by ? `Needed by: ${day(ask.needed_by)}` : null,
    ask.note ? `Note: ${ask.note}` : null,
  ].filter((l): l is string => !!l)
  const notifications: any = container.resolve(Modules.NOTIFICATION)
  try {
    await notifications.createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      data: { title, description: lines.join(" · ") || "Open JYT materials to answer.", metadata: { kind: "material_ask", material_ask_id: ask.id, action_required: true } },
    })
  } catch (e: any) {
    logger?.warn?.(`[material-ask] bell failed for ${ask.id}: ${e?.message ?? e}`)
  }
  try {
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)
    const base = (process.env.MEDUSA_ADMIN_BACKEND_URL || process.env.BACKEND_URL || "").replace(/\/+$/, "")
    await notifications.createNotifications({
      to: ORDER_DESK_EMAIL,
      channel: "email",
      template: MATERIAL_ASK_TEMPLATE_KEY,
      idempotency_key: `material-ask:${ask.id}`,
      data: {
        _template_subject: title,
        _template_html_content:
          `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:600px;color:#18181b"><p><strong>${esc(title)}</strong></p>` +
          lines.map((l) => `<p style="white-space:pre-wrap">${esc(l)}</p>`).join("") +
          (base ? `<p><a href="${esc(`${base}/app/jyt-materials?tab=asks`)}">Answer</a></p>` : "") +
          `</div>`,
        _template_from: UPDATES_FROM_EMAIL,
        _template_processed: true,
      },
    })
  } catch (e: any) {
    logger?.warn?.(`[material-ask] email failed for ${ask.id}: ${e?.message ?? e}`)
  }
}

const readAsk = async (container: any, id: string, partnerId?: string) => {
  const [ask] = await svcOf(container).listMaterialAsks({ id, ...(partnerId ? { partner_id: partnerId } : {}) }, { take: 1 })
  if (!ask) throw new MedusaError(MedusaError.Types.NOT_FOUND, "This question was not found.")
  return ask
}

/** Staff's answer. A second answer replaces the first and is told again. */
export async function answerMaterialAsk(container: any, input: { id: string; answer: string; actor_id: string | null }) {
  const svc = svcOf(container)
  const before = await readAsk(container, input.id)
  const answer = input.answer.trim()
  const at = new Date()
  // Only while it is not closed: the producer may have closed it a moment ago.
  const saved: any[] = await svc.updateMaterialAsks({
    selector: { id: before.id, status: ["open", "answered"] },
    data: { status: "answered", answer, answered_at: at, answered_by: input.actor_id },
  })
  if (!saved.length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This question is closed.")
  if (before.answer !== answer) {
    const url = before.design_id ? `/designs/${before.design_id}/add-inventory` : "/orders/purchases/create"
    await createPartnerNotification(container, {
      partner_id: before.partner_id,
      title: `JYT answered about ${before.fabric}`,
      description: answer,
      url,
      resource_type: before.design_id ? "design" : "material_ask",
      resource_id: before.design_id ?? before.id,
      trigger_type: "material_ask.answered",
      idempotency_key: `material-ask-answered:${before.id}:${at.getTime()}`,
    })
    await emailPartnerMaterialAnswer(container, before.partner_id, {
      ask_id: before.id,
      answered_at: at,
      fabric: before.fabric,
      amount: amountOf(before),
      answer,
      path: url,
    })
  }
  return toMaterialAskView(await readAsk(container, before.id))
}

export async function closeMaterialAsk(container: any, input: { id: string; by: "partner" | "staff"; partner_id?: string }) {
  const ask = await readAsk(container, input.id, input.partner_id)
  if (ask.status !== "closed") {
    await svcOf(container).updateMaterialAsks({
      selector: { id: ask.id, status: ["open", "answered"] },
      data: { status: "closed", closed_at: new Date(), closed_by: input.by },
    })
  }
  return toMaterialAskView(await readAsk(container, ask.id))
}

/** With the names staff read: who asks, and for which design. */
export async function listMaterialAsksForStaff(container: any, filters: Record<string, unknown>, page: { take: number; skip: number }) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const [rows, count] = await svcOf(container).listAndCountMaterialAsks(filters, { ...page, order: { created_at: "DESC" } })
  const ids = (key: string) => Array.from(new Set((rows as any[]).map((r) => r[key]).filter(Boolean)))
  const [{ data: partners }, designs] = await Promise.all([
    query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: ids("partner_id") } }),
    ids("design_id").length ? container.resolve(DESIGN_MODULE).listDesigns({ id: ids("design_id") }, { select: ["id", "name"], take: null }) : [],
  ])
  const nameOf = (list: any[], id: string | null) => list.find((x) => x.id === id)?.name ?? null
  return {
    count: count as number,
    asks: (rows as any[]).map((r) => ({
      ...toMaterialAskView(r),
      partner_id: r.partner_id as string,
      partner_name: nameOf(partners ?? [], r.partner_id),
      design_name: nameOf(designs, r.design_id),
      answered_by: r.answered_by ?? null,
    })),
  }
}
