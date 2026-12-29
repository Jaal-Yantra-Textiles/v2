import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_PHOTO_FIELDS, firstDesignPhoto, usableWhatsAppPhoto } from "../../lib/design-photo"
import { MESSAGING_MODULE } from "../../modules/messaging"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import type { WhatsAppInteractiveButton, WhatsAppInteractiveMessage } from "../../modules/social-provider/whatsapp-service"
import { partnerRunsOnWorkOrder, runReference } from "../production-runs/lib/run-bundle"

/**
 * "Kaunsa?" — a partner asks which job one of our messages is about (#1232).
 *
 * Answered from our own records, with no model, so it works whether or not the
 * AI chat is on. It only ever shows jobs that are this partner's right now.
 */

const QUESTION = new Set(
  (
    "which what kya kaunsa kaunsi kaunse konsa konsi konse kounsa kounsi kis kiska kiski kiske " +
    "क्या कौनसा कौनसी कौनसे किस किसका किसकी किसके"
  ).split(" ")
)
/** "kaun sa", "कौन सा" — two words, one question. */
const SPLIT_QUESTION = /(?:^|\s)(?:(?:kaun|kon|koun)\s+s[aei]|कौन\s+स[ाीे])(?=\s|$)/gu
/** Words that may stand beside the question without changing what is asked. */
const FILLER = new Set(
  (
    "one job work design order run piece product is it this that the of for about you mean sir madam ji bhai bhaiya please " +
    "kaam kam wala wali wale ka ki ke ko h hai hain he ye yeh yah vo wo woh aap bol rahe ho matlab ji sahab " +
    "काम डिज़ाइन डिजाइन ऑर्डर वाला वाली वाले का की के को है हैं ये यह वो वह आप बोल रहे हो मतलब जी"
  ).split(" ")
)

/**
 * PURE. Is the WHOLE message just "which one?" / "kaunsa kaam?" / "kya?"
 *
 * Every word has to be a question word or filler, so "kya kaam pending hai",
 * "what is my payment" or "complete prod_run_1 4" stay with the commands.
 */
export function asksWhichJob(text: string | null | undefined): boolean {
  const cleaned = String(text ?? "")
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}_\s]/gu, " ")
    .replace(SPLIT_QUESTION, " which ")
    .trim()
  const words = cleaned.split(/\s+/).filter(Boolean)
  if (!words.length || words.length > 8) return false
  const known = (w: string) => QUESTION.has(w) || FILLER.has(w)
  return words.every(known) && words.some((w) => QUESTION.has(w))
}

type Row = {
  direction?: string | null
  status?: string | null
  sender_name?: string | null
  content?: string | null
  context_type?: string | null
  context_id?: string | null
  conversation_id?: string | null
  created_at?: any
}

/** Names the system signs its own messages with; anyone else is a person. */
const BOT_SENDERS = new Set(["JYT Bot", "Visual Flow", "System"])

/** PURE. What job or order an outbound row is about. */
export function jobRefOfMessage(row: Row): { run_ids: string[] } | { work_order_id: string; kind: string } | null {
  const id = String(row.context_id ?? "")
  if (row.context_type === "production_run") {
    const runId = id.split(":")[0]
    return runId.startsWith("prod_run_") ? { run_ids: [runId] } : null
  }
  if (row.context_type === "work_order") {
    const [workOrderId, what, kind] = id.split(":")
    if (!workOrderId) return null
    return { work_order_id: workOrderId, kind: what === "reminder" ? kind ?? "" : what === "final_start" ? "not_started" : "" }
  }
  if (row.context_type) return null
  // The bot's own replies carry the run id in their words, not in a column.
  const ids = [...new Set(String(row.content ?? "").match(/prod_run_[0-9A-Za-z]+/g) ?? [])]
  return ids.length ? { run_ids: ids } : null
}

const LIVE = ["sent_to_partner", "in_progress"]
export type RunStage = "to_accept" | "to_start" | "started" | "to_count" | "completed" | "closed"

/** PURE. Where a run stands, for the person making it. */
export function stageOf(run: any): RunStage {
  if (run.status === "completed") return "completed"
  if (run.status === "sent_to_partner") return "to_accept"
  if (run.status !== "in_progress") return "closed"
  if (run.finished_at) return "to_count"
  return run.started_at ? "started" : "to_start"
}

const STAGE_FOR_KIND: Record<string, RunStage> = {
  assignment_pending: "to_accept",
  not_started: "to_start",
  idle: "started",
}

async function runsBehind(scope: any, row: Row, partnerId: string): Promise<any[] | null> {
  const ref = jobRefOfMessage(row)
  if (!ref) return null
  if ("run_ids" in ref) {
    return (scope.resolve(PRODUCTION_RUNS_MODULE) as any).listProductionRuns({ id: ref.run_ids })
  }
  const runs = await partnerRunsOnWorkOrder(scope, ref.work_order_id, partnerId)
  // A bundle's reminder is about the designs in one state; if they have all
  // moved on since, the whole bundle is what they may mean.
  const meant = runs.filter((r) => stageOf(r) === STAGE_FOR_KIND[ref.kind])
  return meant.length ? meant : runs
}

const WEEK_MS = 7 * 86_400_000
/** Reminders sent this close together arrived as one morning's batch. */
const SAME_BATCH_MS = 12 * 3_600_000

/**
 * The jobs the question may be about: the quoted message's, else our latest
 * run message in this chat. Null when it is not about a job — a person's
 * message or another kind of notice came last, or was the one quoted — and the
 * text then goes on to whatever read it before. An empty list means the job
 * was this partner's and no longer is.
 */
export async function jobsAskedAbout(
  scope: any,
  input: { partner_id: string; conversation_id: string | null; quoted_wa_message_id?: string }
): Promise<any[] | null> {
  if (!input.conversation_id) return null
  const messaging: any = scope.resolve(MESSAGING_MODULE)
  const mine = (runs: any[]) => runs.filter((r) => r.partner_id === input.partner_id)

  if (input.quoted_wa_message_id) {
    const [row] = await messaging.listMessagingMessages({ wa_message_id: input.quoted_wa_message_id }, { take: 1 })
    if (!row || row.direction !== "outbound" || row.conversation_id !== input.conversation_id) return null
    const runs = await runsBehind(scope, row, input.partner_id)
    return runs && mine(runs)
  }

  const rows: Row[] = await messaging.listMessagingMessages(
    { conversation_id: input.conversation_id, direction: "outbound" },
    { take: 40, order: { created_at: "DESC" } }
  )
  const found = new Map<string, any>()
  let newest: number | null = null
  for (const row of rows) {
    const at = new Date(row.created_at).getTime()
    if (Date.now() - at > WEEK_MS || (newest !== null && newest - at > SAME_BATCH_MS)) break
    if (row.status === "failed") continue
    const runs = await runsBehind(scope, row, input.partner_id)
    if (!runs) {
      // Another notice, or a person writing: the question is about that.
      if (row.context_type || !BOT_SENDERS.has(String(row.sender_name ?? ""))) break
      continue
    }
    newest ??= at
    for (const r of mine(runs)) if (LIVE.includes(r.status)) found.set(r.id, r)
  }
  return found.size ? [...found.values()] : null
}

type Words = {
  heading: string
  pieces: string
  due: string
  stage: Record<RunStage, string>
  gone: string
  moved: string
  pick: string
  pick_button: string
  more: (n: number) => string
}
const WORDS: Record<"english" | "hinglish" | "devanagari", Words> = {
  english: {
    heading: "This is the job:",
    pieces: "Pieces",
    due: "Due",
    stage: {
      to_accept: "Waiting for you to accept.",
      to_start: "Accepted, not started yet.",
      started: "Work is going on.",
      to_count: "Finished. We still need the number of pieces made.",
      completed: "This job is complete.",
      closed: "Nothing is left to do on this job.",
    },
    gone: "That job is no longer with you, so there is nothing left for you to do on it.",
    moved: "That is already done for this job, so nothing was changed.",
    pick: "Which job do you mean? Please pick it from the list.",
    pick_button: "See jobs",
    more: (n) => `${n} more are in the JYT app.`,
  },
  hinglish: {
    heading: "Yeh kaam hai:",
    pieces: "Pieces",
    due: "Kab tak",
    stage: {
      to_accept: "Aapke accept karne ka intezaar hai.",
      to_start: "Accept ho gaya hai, shuru karna baaki hai.",
      started: "Kaam chal raha hai.",
      to_count: "Kaam poora ho gaya hai. Kitne piece bane, yeh batana baaki hai.",
      completed: "Yeh kaam poora ho chuka hai.",
      closed: "Is kaam mein ab kuch baaki nahi hai.",
    },
    gone: "Yeh kaam ab aapke paas nahi hai, isliye isme aapko kuch nahi karna hai.",
    moved: "Is kaam mein yeh pehle hi ho chuka hai, isliye kuch badla nahi gaya.",
    pick: "Aap kis kaam ke baare mein pooch rahe hain? Kripya list se chun lijiye.",
    pick_button: "Kaam dekhiye",
    more: (n) => `${n} aur kaam JYT app mein hain.`,
  },
  devanagari: {
    heading: "यह काम है:",
    pieces: "पीस",
    due: "कब तक",
    stage: {
      to_accept: "आपके स्वीकार करने का इंतज़ार है।",
      to_start: "स्वीकार हो गया है, शुरू करना बाकी है।",
      started: "काम चल रहा है।",
      to_count: "काम पूरा हो गया है। कितने पीस बने, यह बताना बाकी है।",
      completed: "यह काम पूरा हो चुका है।",
      closed: "इस काम में अब कुछ बाकी नहीं है।",
    },
    gone: "यह काम अब आपके पास नहीं है, इसलिए इसमें आपको कुछ नहीं करना है।",
    moved: "इस काम में यह पहले ही हो चुका है, इसलिए कुछ बदला नहीं गया।",
    pick: "आप किस काम के बारे में पूछ रहे हैं? कृपया सूची से चुन लीजिए।",
    pick_button: "काम देखिए",
    more: (n) => `${n} और काम JYT ऐप में हैं।`,
  },
}
const wordsFor = (language: string): Words => WORDS[language as keyof typeof WORDS] ?? WORDS.english

/** PURE. Only what can really be done now. The ids are the ones the chat already acts on. */
export function buttonsFor(run: any): WhatsAppInteractiveButton[] {
  const b = (action: string, title: string): WhatsAppInteractiveButton => ({
    type: "reply",
    reply: { id: `${action}_${run.id}`, title },
  })
  switch (stageOf(run)) {
    case "to_accept":
      return [b("accept", "✅ Accept"), b("decline", "✖️ Decline")]
    case "to_start":
      return [b("start", "▶️ Start"), b("view", "📄 See details")]
    case "started":
      return [b("finish", "🏁 Finish"), b("media", "📸 Add Media"), b("view", "📄 See details")]
    case "to_count":
      return [b("complete", "✔️ Complete"), b("view", "📄 See details")]
    default:
      return []
  }
}

/**
 * PURE. Has the job moved past what this button does? Unsure means no: the
 * real action has its own checks and stays the judge of everything else.
 */
export function tapIsStale(action: string, run: any): boolean {
  if (["completed", "cancelled"].includes(String(run.status))) return true
  if (action === "accept") return !!run.accepted_at
  if (action === "start" || action === "decline") return !!run.started_at
  if (action === "finish") return !!run.finished_at
  return false
}

export type ChatPort = {
  scope: any
  /** The bare sender: what goes out here is recorded with the job it is about. */
  whatsapp: any
  audit: any
  record: (content: string, waMessageId: string | undefined, runId: string | null) => Promise<void>
  phone: string
  language: string
}

async function describe(scope: any, run: any): Promise<{ name: string; reference: string; design: any }> {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = run.design_id
    ? await query.graph({
        entity: "design",
        fields: ["id", "name", "target_completion_date", ...DESIGN_PHOTO_FIELDS],
        filters: { id: run.design_id },
      })
    : { data: [] }
  const design = data?.[0] ?? null
  return {
    name: String(design?.name || run.snapshot?.design?.name || "Design").trim(),
    reference: await runReference(scope, run.id),
    design,
  }
}

/** The one job: its photo, name, reference, pieces, due date, state and buttons. */
export async function sendJobCard(port: ChatPort, run: any, opts: { moved?: boolean } = {}): Promise<void> {
  const w = wordsFor(port.language)
  const { name, reference, design } = await describe(port.scope, run)
  const due = design?.target_completion_date ? new Date(design.target_completion_date) : null
  const lines = [
    ...(opts.moved ? [w.moved, ""] : []),
    w.heading,
    `*${name}* (${reference})`,
    ...(Number(run.quantity) > 0 ? [`${w.pieces}: ${Number(run.quantity)}`] : []),
    ...(due && Number.isFinite(due.getTime())
      ? [`${w.due}: ${due.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}`]
      : []),
    "",
    w.stage[stageOf(run)],
  ]
  const text = lines.join("\n")
  const buttons = buttonsFor(run)
  const photo = await usableWhatsAppPhoto(firstDesignPhoto(design))

  const send = (withPhoto: boolean): Promise<any> => {
    if (!buttons.length) {
      return withPhoto
        ? port.whatsapp.sendImageMessage(port.phone, photo, text, port.audit)
        : port.whatsapp.sendTextMessage(port.phone, text, undefined, port.audit)
    }
    const message: WhatsAppInteractiveMessage = {
      type: "button",
      ...(withPhoto ? { header: { type: "image", image: { link: photo! } } } : {}),
      body: { text },
      action: { buttons },
    }
    return port.whatsapp.sendInteractiveMessage(port.phone, message, port.audit)
  }
  const sent = photo ? await send(true).catch(() => send(false)) : await send(false)
  await port.record(text, sent?.messages?.[0]?.id, run.id)
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** Several jobs fit: ask, never guess. WhatsApp shows ten rows at most. */
export async function sendJobPicker(port: ChatPort, runs: any[]): Promise<void> {
  const w = wordsFor(port.language)
  const shown = runs.slice(0, 10)
  const rows: Array<{ id: string; title: string; description: string }> = []
  for (const run of shown) {
    const { name, reference } = await describe(port.scope, run)
    const pieces = Number(run.quantity) > 0 ? ` · ${w.pieces}: ${Number(run.quantity)}` : ""
    rows.push({ id: `which_${run.id}`, title: clip(name, 24), description: clip(`${reference}${pieces}`, 72) })
  }
  const text = runs.length > shown.length ? `${w.pick}\n${w.more(runs.length - shown.length)}` : w.pick
  const sent = await port.whatsapp.sendInteractiveMessage(
    port.phone,
    { type: "list", body: { text }, action: { button: w.pick_button, sections: [{ title: w.pick_button, rows }] } },
    port.audit
  )
  await port.record(text, sent?.messages?.[0]?.id, null)
}

export async function sendJobGone(port: ChatPort): Promise<void> {
  const text = wordsFor(port.language).gone
  const sent = await port.whatsapp.sendTextMessage(port.phone, text, undefined, port.audit)
  await port.record(text, sent?.messages?.[0]?.id, null)
}

/** A run by id, only if it is this partner's right now. */
export async function runOfPartner(scope: any, runId: string, partnerId: string): Promise<any | null> {
  const run = await (scope.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveProductionRun(runId).catch(() => null)
  return run && run.partner_id === partnerId ? run : null
}
