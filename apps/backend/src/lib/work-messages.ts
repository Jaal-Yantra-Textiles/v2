/**
 * Messages between a producer and a maker about work they share
 * (founder 2026-12-29: "yes send reminders").
 *
 * The producer of a job, an estimate request or a stock order writes to the
 * maker on it; the maker answers. Everything hangs off `workFor`: it finds the
 * piece of work and the two partners on it FROM THE CALLER, so nobody can name
 * a partner they have no work with. Anything else reads as missing (404).
 *
 * Goes to the maker's bell, phone app and WhatsApp: as text inside an open
 * 24-hour window, else as `jyt_partner_work_message_v1`. That template speaks to
 * a maker, so an answer reaches the producer on WhatsApp only inside the window.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { MESSAGING_MODULE } from "../modules/messaging"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { reminderPauseOf } from "../workflows/production-runs/lib/reminder-pause"
import { TEMPLATE_NAMES } from "../scripts/whatsapp-templates/partner-run-templates"
import { isTemplateUnavailable, sendPartnerText, templateVariable } from "../workflows/whatsapp/send-partner-text"
import { containerMakerOrderDeps } from "./jyt-link-maker-orders"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { producerOfRun } from "./producer-run-sends"
import { cleanWorkMessage, oneLine } from "./work-message-text"

export const WORK_MESSAGE_ABOUT = ["production_run", "design_inquiry", "maker_order"] as const
export type WorkMessageAbout = (typeof WORK_MESSAGE_ABOUT)[number]
export type WorkMessageKind = "message" | "reminder" | "reply"

/** Per piece of work and direction, in 24 hours. */
export const DAILY_LIMIT: Record<WorkMessageKind, number> = { message: 5, reminder: 1, reply: 20 }
const DAY_MS = 86_400_000
/** The same words again this soon are a double tap, not a second message. */
const SAME_WORDS_MS = 10 * 60_000
const REPLY_DAYS = 14

export type WorkMessageDelivery = {
  in_app: "sent" | "failed"
  phone: "sent" | "no_phone" | "failed"
  whatsapp: "sent" | "window_closed" | "template_not_ready" | "not_connected" | "failed"
  summary: string
}

type Work = {
  about_type: WorkMessageAbout
  about_id: string
  label: string
  producer_id: string
  maker_id: string
  /** Why nothing can be sent now, or null. */
  closed: string | null
  /** Why a reminder makes no sense now, or null. */
  no_reminder: string | null
  maker_url: string
  producer_url: string
  resource_type: string
}

const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "That work was not found on your account")
const refuse = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

const graphOne = async (container: any, entity: string, id: string | null | undefined, fields: string[]) => {
  if (!id) return null
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity, fields, filters: { id } })
  return (data?.[0] as any) ?? null
}

const partnerName = async (container: any, id: string) =>
  oneLine((await graphOne(container, "partners", id, ["id", "name"]))?.name, "A partner")

const RUN_CLOSED: Record<string, string> = {
  completed: "This job is finished.",
  cancelled: "This job was cancelled.",
  awaiting_reassignment: "No maker is on this job now.",
}
const RUN_OPEN = new Set(["sent_to_partner", "in_progress"])

async function runWork(container: any, id: string, callerId: string, makerId?: string): Promise<Work> {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  let run: any = await runs.retrieveProductionRun(id).catch(() => null)
  if (!run) throw notFound()
  let producer = await producerOfRun(container, run)

  // The producer's own run stands for the maker's run under it.
  if (producer !== callerId && run.partner_id === callerId) {
    const children: any[] = ((await runs.listProductionRuns({ parent_run_id: run.id })) as any[]).filter(
      (c) => c.partner_id && c.partner_id !== callerId && (!makerId || c.partner_id === makerId)
    )
    const open = children.filter((c) => RUN_OPEN.has(c.status))
    const pick = open.length ? open : children
    if (new Set(pick.map((c) => c.partner_id)).size > 1)
      throw refuse("More than one maker works on this job. Say which one with maker_id.")
    if (pick.length > 1 && open.length > 1)
      throw refuse("This maker has more than one part of this job. Use the id of the part you mean.")
    if (pick.length) {
      run = pick.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))[0]
      producer = callerId
    }
  }

  if (!producer || !run.partner_id || (callerId !== producer && callerId !== run.partner_id)) {
    // A run whose maker was taken off it still tells its producer so.
    if (producer !== callerId || run.partner_id) throw notFound()
  }
  if (makerId && makerId !== run.partner_id) throw notFound()
  // A producer making their own piece has nobody to write to.
  if (producer === run.partner_id) throw notFound()

  const design = await graphOne(container, "design", run.design_id, ["id", "name"])
  const parent = run.parent_run_id ? await runs.retrieveProductionRun(run.parent_run_id).catch(() => null) : null
  return {
    about_type: "production_run",
    about_id: run.id,
    label: oneLine(design?.name ?? run.snapshot?.design?.name, `Job ${String(run.id).slice(-6)}`),
    producer_id: producer as string,
    maker_id: run.partner_id ?? "",
    closed: !run.partner_id
      ? RUN_CLOSED.awaiting_reassignment
      : RUN_OPEN.has(run.status)
        ? null
        : (RUN_CLOSED[run.status] ?? "This job has not been sent to the maker yet."),
    no_reminder: reminderPauseOf(run) ? "JYT has paused reminders on this job." : null,
    maker_url: `/production-runs/${run.id}`,
    producer_url:
      parent?.partner_id === producer ? `/production-runs/${parent.id}` : run.design_id ? `/designs/${run.design_id}` : "/production-runs",
    resource_type: "production_run",
  }
}

async function inquiryWork(container: any, id: string, callerId: string, makerId?: string): Promise<Work> {
  const svc: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [inquiry]: any[] = await svc.listDesignInquiries({ id }, { take: 1 })
  // Without a producer it is JYT's own question, not one partner to another.
  const producer = inquiry?.requested_by_partner_id
  if (!producer) throw notFound()
  const asked: any[] = await svc.listDesignInquiryResponses({ inquiry_id: id }, { take: 200 })
  const wanted = callerId === producer ? makerId : callerId
  const makers = asked.filter((r) => r.partner_id !== producer && (!wanted || r.partner_id === wanted))
  if (!makers.length) throw notFound()
  if (makers.length > 1) throw refuse("More than one maker was asked. Say which one with maker_id.")
  const design = await graphOne(container, "design", inquiry.design_id, ["id", "name"])
  return {
    about_type: "design_inquiry",
    about_id: id,
    label: oneLine(design?.name ?? inquiry.title, "Estimate request"),
    producer_id: producer,
    maker_id: makers[0].partner_id,
    closed: inquiry.status === "open" ? null : "This request is closed.",
    no_reminder: makers[0].submitted_at || makers[0].verdict ? "This maker has already answered." : null,
    maker_url: `/inquiries/${id}`,
    producer_url: `/designs/${inquiry.design_id}`,
    resource_type: "design_inquiry",
  }
}

const ORDER_CLOSED: Record<string, string> = {
  awaiting_funds: "The maker has not been given this order yet. It is waiting for your balance.",
  delivered: "This order has arrived.",
  returned: "This order came back.",
  canceled: "This order was cancelled.",
}

async function stockOrderWork(container: any, id: string, callerId: string, makerId?: string): Promise<Work> {
  const [order]: any[] = await containerMakerOrderDeps(container).orders.list({ id, purpose: "stock" } as any)
  // The maker first hears of an order once it is paid for.
  const isMaker = order?.maker_partner_id === callerId && order.status !== "awaiting_funds"
  if (!order || (order.partner_id !== callerId && !isMaker)) throw notFound()
  if (makerId && makerId !== order.maker_partner_id) throw notFound()
  const line = ((order.lines as any[]) ?? [])[0]
  const number = String(order.id).slice(-6).toUpperCase()
  return {
    about_type: "maker_order",
    about_id: id,
    label: `${line?.title ? `${oneLine(line.title, "Stock", 40)} × ${line.quantity}, ` : ""}stock order ${number}`,
    producer_id: order.partner_id,
    maker_id: order.maker_partner_id,
    closed: ORDER_CLOSED[order.status] ?? null,
    no_reminder: order.status === "shipped" ? "This order is already on its way." : null,
    maker_url: `/orders/ship-for-sellers/${id}`,
    producer_url: "/products/maker-stock",
    resource_type: "maker_order",
  }
}

export type WorkRef = { about_type: WorkMessageAbout; about_id: string; maker_id?: string }

/** The work and the two partners on it, for one of those two. Else 404. */
export function workFor(container: any, ref: WorkRef, callerId: string): Promise<Work> {
  const read = { production_run: runWork, design_inquiry: inquiryWork, maker_order: stockOrderWork }[ref.about_type]
  return read(container, ref.about_id, callerId, ref.maker_id)
}

const sentToday = async (svc: any, work: Work, fromId: string, now: Date): Promise<any[]> =>
  svc.listPartnerWorkMessages(
    {
      about_type: work.about_type,
      about_id: work.about_id,
      from_partner_id: fromId,
      created_at: { $gte: new Date(now.getTime() - DAY_MS) },
    },
    { take: 100, order: { created_at: "DESC" } }
  )

const forPair = (rows: any[], toId: string) => rows.filter((r) => r.to_partner_id === toId)

const overLimit = (rows: any[], kind: WorkMessageKind): string | null => {
  if (rows.filter((r) => r.kind === kind).length < DAILY_LIMIT[kind]) return null
  return kind === "reminder"
    ? "This maker was already reminded about this today. You can remind them again tomorrow."
    : `That is ${DAILY_LIMIT[kind]} messages about this in 24 hours. Try again tomorrow.`
}

/** PURE. Which channels it went out on, in words. Sent is all we know. */
export function deliverySummary(d: Omit<WorkMessageDelivery, "summary">): string {
  const parts = [
    d.in_app === "sent" ? "Put in their JYT app." : "It could not be put in their JYT app.",
    { sent: "Sent to their phone.", no_phone: "No phone has the JYT app signed in.", failed: "The phone alert did not go out." }[d.phone],
    {
      sent: "Sent on WhatsApp.",
      window_closed: "Not sent on WhatsApp: they have not written to JYT there in the last 24 hours.",
      template_not_ready: "Not sent on WhatsApp: WhatsApp has not approved this kind of message yet.",
      not_connected: "Not sent on WhatsApp: they are not connected there.",
      failed: "Not sent on WhatsApp: it was refused.",
    }[d.whatsapp],
  ]
  return `${parts.join(" ")} We cannot tell whether they have read it.`
}

const portal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")

/** PURE. The WhatsApp words around the message. A reply there reaches JYT, so it says so. */
export function whatsappText(a: { from: string; label: string; body: string; url: string; language: string }): string {
  if (a.language === "hinglish")
    return `${a.from} ka message, ${a.label} ke baare mein:\n\n${a.body}\n\nJawab JYT app mein dijiye: ${a.url}\nYahan likha jawab JYT ko milta hai, ${a.from} ko nahi.`
  if (a.language === "devanagari")
    return `${a.from} का संदेश, ${a.label} के बारे में:\n\n${a.body}\n\nजवाब JYT ऐप में दीजिए: ${a.url}\nयहाँ लिखा जवाब JYT को मिलता है, ${a.from} को नहीं।`
  return `${a.from} wrote about ${a.label}:\n\n${a.body}\n\nAnswer in the JYT app: ${a.url}\nA reply here goes to JYT, not to ${a.from}.`
}

async function deliver(container: any, row: any, work: Work, fromName: string): Promise<WorkMessageDelivery> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const toMaker = row.to_partner_id === work.maker_id
  const url = toMaker ? work.maker_url : work.producer_url
  const key = `work_message:${row.id}`
  const title = {
    message: `${fromName} sent a message: ${work.label}`,
    reminder: `Reminder from ${fromName}: ${work.label}`,
    reply: `${fromName} answered: ${work.label}`,
  }[row.kind as WorkMessageKind]

  const stored = await createPartnerNotification(container, {
    partner_id: row.to_partner_id,
    title,
    description: row.body,
    url,
    // The producer's screen is not the maker's run, so only `url` opens it there.
    resource_type: toMaker ? work.resource_type : "work_message",
    resource_id: toMaker ? work.about_id : row.id,
    trigger_type: `work_message.${row.kind}`,
    idempotency_key: key,
    data: {
      work_message_id: row.id,
      about_type: work.about_type,
      about_id: work.about_id,
      ...(toMaker ? { reply_path: `/partners/work-messages/${row.id}/reply` } : {}),
    },
  })

  // The push provider never throws: what it reached is in the row's external id.
  let phone: WorkMessageDelivery["phone"] = "failed"
  try {
    const notifications: any = container.resolve(Modules.NOTIFICATION)
    const [push] = await notifications.listNotifications({ idempotency_key: `${key}:push` }, { take: 1 })
    const id = String(push?.external_id ?? "")
    if (id.startsWith("push-none-")) phone = "no_phone"
    else if (/^push-[1-9]\d*-/.test(id)) phone = "sent"
  } catch (e: any) {
    logger.warn(`[work-message] push result unread for ${row.id}: ${e?.message}`)
  }

  let whatsapp: WorkMessageDelivery["whatsapp"] = "failed"
  try {
    const out = await sendPartnerText(container, {
      partner_id: row.to_partner_id,
      context_type: "work_message",
      context_id: row.id,
      ...(toMaker
        ? {
            template: {
              name: TEMPLATE_NAMES.PARTNER_WORK_MESSAGE,
              parameters: ({ greet_name }: { greet_name: string }) =>
                [oneLine(greet_name, "Partner"), fromName, work.label, row.body].map(templateVariable),
              button: url.replace(/^\//, ""),
            },
          }
        : { only_in_window: true }),
      compose: ({ language }) =>
        whatsappText({ from: fromName, label: work.label, body: row.body, url: `${portal()}${url}`, language }),
    })
    whatsapp = out.sent ? "sent" : out.reason === "window_closed" ? "window_closed" : "not_connected"
  } catch (e: any) {
    if (isTemplateUnavailable(e)) whatsapp = "template_not_ready"
    logger.warn(`[work-message] whatsapp failed for ${row.id}: ${e?.message}`)
  }

  const channels = { in_app: stored ? ("sent" as const) : ("failed" as const), phone, whatsapp }
  return { ...channels, summary: deliverySummary(channels) }
}

/** A job's messages also stand on its timeline, where staff read what happened. */
async function onTimeline(container: any, row: any, work: Work, fromName: string) {
  if (work.about_type !== "production_run") return
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  await runs
    .createProductionRunActivities({
      production_run_id: work.about_id,
      // Never `reminder_sent`: the daily reminder flow counts those toward its cap.
      activity_type: "note",
      kind: { message: "producer_message", reminder: "producer_reminder", reply: "maker_reply" }[row.kind as WorkMessageKind],
      actor_type: "partner",
      actor_id: row.from_partner_id,
      partner_id: row.from_partner_id,
      channel: "in_app",
      message_id: row.id,
      template_name: null,
      recipient: row.to_partner_id,
      summary: `${fromName}: ${row.body}`,
      payload: { work_message_id: row.id, delivery: row.delivery },
      occurred_at: new Date(),
    })
    .catch((e: any) =>
      container.resolve(ContainerRegistrationKeys.LOGGER).warn(`[work-message] timeline row failed for ${row.id}: ${e?.message}`)
    )
}

async function send(
  container: any,
  work: Work,
  input: { kind: WorkMessageKind; from: string; to: string; body: string; request_key?: string; reply_to_id?: string }
) {
  const svc: any = container.resolve(MESSAGING_MODULE)
  const locking: any = container.resolve(Modules.LOCKING)
  // One at a time per sender and work, so two taps cannot both pass the checks.
  const { row, already } = await locking.execute(`work-message:${work.about_id}:${input.from}`, async () => {
    const now = new Date()
    const today = forPair(await sentToday(svc, work, input.from, now), input.to)
    const same = today.find(
      (r) =>
        (input.request_key && r.request_key === input.request_key) ||
        (r.kind === input.kind &&
          r.body === input.body &&
          (r.reply_to_id ?? null) === (input.reply_to_id ?? null) &&
          now.getTime() - new Date(r.created_at).getTime() < SAME_WORDS_MS)
    )
    if (same) return { row: same, already: true }
    const limit = overLimit(today, input.kind)
    if (limit) throw refuse(limit)
    const created = await svc.createPartnerWorkMessages({
      about_type: work.about_type,
      about_id: work.about_id,
      about_label: work.label,
      kind: input.kind,
      from_partner_id: input.from,
      to_partner_id: input.to,
      body: input.body,
      request_key: input.request_key ?? null,
      reply_to_id: input.reply_to_id ?? null,
    })
    return { row: created, already: false }
  })
  // Saved but never sent out (the server stopped in between): the retry sends
  // it. Every channel is keyed by the message, so none can go twice.
  const stuck = !row.delivery && Date.now() - new Date(row.created_at).getTime() > 60_000
  if (already && !stuck) return { row, already_sent: true }

  const fromName = await partnerName(container, input.from)
  const delivery = await deliver(container, row, work, fromName)
  await svc.updatePartnerWorkMessages({ id: row.id, delivery })
  const saved = await svc.retrievePartnerWorkMessage(row.id)
  await onTimeline(container, saved, work, fromName)
  return { row: saved, already_sent: already }
}

/** The producer writes to the maker on their work. */
export async function sendToMaker(
  container: any,
  callerId: string,
  input: WorkRef & { kind: "message" | "reminder"; text: string; request_key?: string }
) {
  const body = cleanWorkMessage(input.text)
  const work = await workFor(container, input, callerId)
  if (work.producer_id !== callerId)
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only the producer of this work can write first. Answer their message instead.")
  const blocked = work.closed ?? (input.kind === "reminder" ? work.no_reminder : null)
  if (blocked) throw refuse(blocked)
  return send(container, work, { kind: input.kind, from: callerId, to: work.maker_id, body, request_key: input.request_key })
}

/** The maker answers a message they were sent. The job may have ended since. */
export async function replyToProducer(
  container: any,
  callerId: string,
  input: { message_id: string; text: string; request_key?: string }
) {
  const svc: any = container.resolve(MESSAGING_MODULE)
  const original: any = await svc.retrievePartnerWorkMessage(input.message_id).catch(() => null)
  if (!original || original.to_partner_id !== callerId || original.kind === "reply")
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "That message was not found on your account")
  const body = cleanWorkMessage(input.text)
  if (!canStillReply(original)) throw refuse(`A message can be answered for ${REPLY_DAYS} days.`)
  // Still the maker on it: someone taken off the job has nothing more to say to its producer.
  const work = await workFor(container, original, callerId)
  if (work.maker_id !== callerId || work.producer_id !== original.from_partner_id)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "That message was not found on your account")
  return send(container, work, {
    kind: "reply",
    from: callerId,
    to: original.from_partner_id,
    body,
    request_key: input.request_key,
    reply_to_id: original.id,
  })
}

const canStillReply = (row: any) =>
  row.kind !== "reply" && Date.now() - new Date(row.created_at).getTime() < REPLY_DAYS * DAY_MS

export const messageView = (row: any, names: Map<string, string>, callerId?: string) => ({
  id: row.id as string,
  kind: row.kind as WorkMessageKind,
  text: row.body as string,
  from: { id: row.from_partner_id, name: names.get(row.from_partner_id) ?? "A partner" },
  to: { id: row.to_partner_id, name: names.get(row.to_partner_id) ?? "A partner" },
  ...(callerId ? { mine: row.from_partner_id === callerId, can_reply: row.to_partner_id === callerId && canStillReply(row) } : {}),
  reply_to_id: row.reply_to_id ?? null,
  created_at: row.created_at,
  // How it travelled is the sender's (and staff's) business.
  delivery: !callerId || row.from_partner_id === callerId ? ((row.delivery as WorkMessageDelivery) ?? null) : null,
})

export async function partnerNames(container: any, ids: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  return new Map(await Promise.all(unique.map(async (id) => [id, await partnerName(container, id)] as const)))
}

/** The messages on one piece of work between the caller and the other partner, and what may be sent now. */
export async function readWorkMessages(container: any, callerId: string, ref: WorkRef) {
  const work = await workFor(container, ref, callerId)
  const svc: any = container.resolve(MESSAGING_MODULE)
  const rows: any[] = work.maker_id
    ? (
        await svc.listPartnerWorkMessages(
          {
            about_type: work.about_type,
            about_id: work.about_id,
            from_partner_id: [work.producer_id, work.maker_id],
            to_partner_id: [work.producer_id, work.maker_id],
          },
          { take: 100, order: { created_at: "DESC" } }
        )
      ).reverse()
    : []
  const role = work.producer_id === callerId ? ("producer" as const) : ("maker" as const)
  const otherId = role === "producer" ? work.maker_id : work.producer_id
  const names = await partnerNames(container, [work.producer_id, work.maker_id])
  const today = forPair(await sentToday(svc, work, callerId, new Date()), otherId)
  const allowed = (reason: string | null) => ({ allowed: !reason, reason })
  const notProducer = role === "maker" ? "Answer a message you were sent." : null
  return {
    about: { type: work.about_type, id: work.about_id, label: work.label },
    role,
    other: { id: otherId, name: names.get(otherId) ?? "No maker" },
    can_message: allowed(notProducer ?? work.closed ?? overLimit(today, "message")),
    can_remind: allowed(notProducer ?? work.closed ?? work.no_reminder ?? overLimit(today, "reminder")),
    left_today: {
      messages: Math.max(0, DAILY_LIMIT.message - today.filter((r) => r.kind === "message").length),
      reminders: Math.max(0, DAILY_LIMIT.reminder - today.filter((r) => r.kind === "reminder").length),
    },
    messages: rows.map((r) => messageView(r, names, callerId)),
  }
}
