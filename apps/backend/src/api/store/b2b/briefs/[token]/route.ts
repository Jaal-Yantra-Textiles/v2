import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { BRIEF_AUTO_QUOTE_EVENT } from "../../../../../lib/quotes/auto-quote"
import { withBriefLock } from "../../../../../lib/quotes/locks"
import { PARTNER_QUOTE_MODULE } from "../../../../../modules/partner-quote"
import { BriefAnswerError, missingRequired, questionApplies, validateBriefAnswer } from "../../../../../modules/partner-quote/lib/brief-answers"
import { askedQuestions, colourProblems, readPart } from "../../../../../modules/partner-quote/lib/brief-parts"
import { buildBriefView } from "../../../../../modules/partner-quote/lib/brief-view"
import { recordBriefInCrm } from "../../../../../modules/partner-quote/lib/brief-crm"
import { assertQuoteVisibleToCaller } from "../../../../../modules/partner-quote/lib/quote-tenant-guard"
import { hashQuoteToken } from "../../../../../modules/partner-quote/lib/token"
import type { StoreSubmitQuoteBriefReqType } from "../../../../admin/quote-briefs/validators"

/**
 * The buyer's brief page (#2608 S1). The token is the only credential, as on
 * a quote: no login, multi-view, sha256 lookup, and the brief only renders
 * through the LEAD partner's own store key (the quote tenant guard).
 *
 * She can change her answers and picks while the brief is open or submitted;
 * once samples are being made (`sampling`) it is read-only, because the
 * workshops are working from what she sent.
 */
const EDITABLE = new Set(["open", "submitted"])

const loadBrief = async (req: MedusaRequest) => {
  const service: any = req.scope.resolve(PARTNER_QUOTE_MODULE)
  const token = String(req.params.token || "")
  // An empty hash would be NO FILTER and return somebody's brief.
  if (!token) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Brief not found")
  const rows = await service.listPartnerQuoteBriefs({ token_hash: hashQuoteToken(token) })
  const brief = rows?.[0]
  if (!brief) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Brief not found")
  await assertQuoteVisibleToCaller(req, brief)
  return { service, brief }
}

/** Two styles offer "the same extra" when technique and label match. An extra of one part is that part's alone. */
const extraKey = (s: { technique?: string | null; label: string; part_id?: string | null }) =>
  `${s.part_id ?? ""}|${s.technique ?? ""}|${s.label.trim().toLowerCase()}`

/** The page's /<country>/ segment decides the estimate currency. */
const countryOf = (req: MedusaRequest) =>
  typeof req.query.country === "string" ? req.query.country : null

const linkState = (brief: any, now: Date) =>
  brief.status === "closed"
    ? "closed"
    : brief.expires_at && new Date(brief.expires_at).getTime() <= now.getTime()
      ? "expired"
      : "live"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { service, brief } = await loadBrief(req)
  const now = new Date()
  // Fire-and-forget: view tracking must never break the page.
  service
    .updatePartnerQuoteBriefs({ id: brief.id, last_viewed_at: now, view_count: (brief.view_count ?? 0) + 1 })
    .catch(() => undefined)
  const view = await buildBriefView(req.scope, brief.id, { audience: "buyer", country: countryOf(req) })
  const state = linkState(brief, now)
  res.json({ brief: { ...view, link_state: state, editable: state === "live" && EDITABLE.has(brief.status) } })
}

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const { brief } = await loadBrief(req)
  // A quote being sent holds this lock, so her save never undoes "quoted".
  const saved = await withBriefLock(req.scope, brief.id, () => saveBrief(req))
  // Outside the lock, which the quote needs too. Her send is saved whatever becomes of it.
  if ((req.validatedBody as StoreSubmitQuoteBriefReqType).submit && brief.auto_quote) {
    await (req.scope.resolve(Modules.EVENT_BUS) as any)
      .emit({ name: BRIEF_AUTO_QUOTE_EVENT, data: { id: brief.id } })
      .catch((e: any) =>
        (req.scope.resolve(ContainerRegistrationKeys.LOGGER) as any).error(`[brief] automatic quote not started for ${brief.id}: ${e?.message ?? e}`)
      )
  }
  res.json({ brief: saved })
}

const saveBrief = async (req: MedusaRequest) => {
  // Read again: it may have changed while we waited.
  const { service, brief } = await loadBrief(req)
  const now = new Date()
  if (linkState(brief, now) !== "live" || !EDITABLE.has(brief.status)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      brief.status === "sampling"
        ? "Your samples are being made from these answers, so they can't be changed here. Message us instead."
        : "This brief can no longer be changed."
    )
  }
  const body = req.validatedBody as StoreSubmitQuoteBriefReqType

  const questions = await service.listPartnerQuoteBriefQuestions({ brief_id: brief.id })
  const byKey = new Map<string, any>(questions.map((q: any) => [q.key, q]))
  const answerUpdates: any[] = []
  try {
    for (const [key, raw] of Object.entries(body.answers ?? {})) {
      const q = byKey.get(key)
      if (!q) throw new BriefAnswerError(`unknown question "${key}"`)
      const answer = validateBriefAnswer(q, raw, q.answer)
      answerUpdates.push({ id: q.id, answer, answered_at: answer === null ? null : now })
      q.answer = answer
    }
  } catch (e) {
    if (e instanceof BriefAnswerError) throw new MedusaError(MedusaError.Types.INVALID_DATA, e.message)
    throw e
  }

  const options = await service.listPartnerQuoteBriefOptions({ brief_id: brief.id })
  // Staff can take a style off a live brief; a page opened before that must not
  // still pick it, or change its steps.
  const shown = options.filter((o: any) => !o.hidden)
  const optionIds = new Set<string>(shown.map((o: any) => o.id))
  if (body.selected_option_ids) {
    if (body.selected_option_ids.some((id) => options.some((o: any) => o.id === id && o.hidden))) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The style you had open is no longer offered. Reload the page to see the current one."
      )
    }
    const bad = body.selected_option_ids.filter((id) => !optionIds.has(id))
    if (bad.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unknown option(s): ${bad.join(", ")}`)
  }

  const stepUpdates: any[] = []
  if (body.step_choices && Object.keys(body.step_choices).length) {
    const stepIds = Object.keys(body.step_choices)
    const steps = await service.listPartnerQuoteBriefSteps({ id: stepIds })
    const stepById = new Map<string, any>(steps.map((s: any) => [s.id, s]))
    const choices = await service.listPartnerQuoteBriefChoices({ step_id: stepIds })
    for (const [stepId, choiceId] of Object.entries(body.step_choices)) {
      const step = stepById.get(stepId)
      // A step from another brief is "unknown" here, never "not yours".
      if (!step || !optionIds.has(step.option_id)) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unknown step ${stepId}`)
      }
      if (choiceId && !choices.some((c: any) => c.id === choiceId && c.step_id === stepId)) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `That partner is not offered for step "${step.label}"`)
      }
      stepUpdates.push({ id: stepId, selected_choice_id: choiceId ?? null })
    }
  }

  if (body.step_included && Object.keys(body.step_included).length) {
    const stepIds = Object.keys(body.step_included)
    const steps = await service.listPartnerQuoteBriefSteps({ id: stepIds })
    const stepById = new Map<string, any>(steps.map((s: any) => [s.id, s]))
    for (const [stepId, included] of Object.entries(body.step_included)) {
      const step = stepById.get(stepId)
      if (!step || !optionIds.has(step.option_id)) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unknown step ${stepId}`)
      }
      // A required step always counts; she cannot switch it off.
      if (!step.optional) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `"${step.label}" is part of this style and can't be removed`)
      }
      const existing = stepUpdates.find((u) => u.id === stepId)
      if (existing) existing.buyer_included = !!included
      else stepUpdates.push({ id: stepId, buyer_included: !!included })
    }

    // An extra is her wish, not one style's: "my own colour" ticked on one
    // style is ticked on every style that offers the same extra, so moving
    // between styles never drops it. A step she named herself wins.
    const sent = new Set(stepIds)
    const wanted = new Map<string, boolean>()
    for (const [stepId, included] of Object.entries(body.step_included)) {
      wanted.set(extraKey(stepById.get(stepId)), !!included)
    }
    const siblings = await service.listPartnerQuoteBriefSteps({ option_id: options.map((o: any) => o.id), optional: true })
    for (const s of siblings) {
      if (sent.has(s.id)) continue
      const included = wanted.get(extraKey(s))
      if (included === undefined || !!s.buyer_included === included) continue
      const existing = stepUpdates.find((u) => u.id === s.id)
      if (existing) existing.buyer_included = included
      else stepUpdates.push({ id: s.id, buyer_included: included })
    }
  }

  const partRows: any[] = options.length
    ? await service.listPartnerQuoteBriefParts({ option_id: options.map((o: any) => o.id) })
    : []
  const partUpdates: any[] = []
  for (const [partId, quantity] of Object.entries(body.part_quantities ?? {})) {
    const part = partRows.find((p) => p.id === partId && !p.hidden && optionIds.has(p.option_id))
    if (!part) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "This order has changed. Reload the page to see the current one.")
    }
    if (part.min_quantity == null) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `${part.title}: the number of pieces is fixed`)
    }
    if (quantity < part.min_quantity) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `${part.title}: ${part.min_quantity} pieces or more`)
    }
    part.buyer_quantity = quantity
    partUpdates.push({ id: part.id, buyer_quantity: quantity })
  }

  if (body.submit) {
    const selected = body.selected_option_ids ?? shown.filter((o: any) => o.buyer_selected).map((o: any) => o.id)
    const parts = partRows.map(readPart)
    // A question for another style, or in a hidden part, is off her page, so it can't block her.
    const asked = askedQuestions(questions as any[], parts, [...optionIds])
    const missing = missingRequired(asked, selected)
    if (missing.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Please answer: ${missing.join("; ")}`)
    }
    if (!selected.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Please pick at least one option you're interested in.")
    }
    const wrong = colourProblems(asked.filter((q) => questionApplies(q, selected)), parts)
    if (wrong.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Please check the colours. ${wrong.join("; ")}.`)
    }
  }

  if (answerUpdates.length) await service.updatePartnerQuoteBriefQuestions(answerUpdates)
  if (stepUpdates.length) await service.updatePartnerQuoteBriefSteps(stepUpdates)
  if (partUpdates.length) await service.updatePartnerQuoteBriefParts(partUpdates)
  if (body.selected_option_ids) {
    const chosen = new Set(body.selected_option_ids)
    await service.updatePartnerQuoteBriefOptions(
      shown.map((o: any) => ({ id: o.id, buyer_selected: chosen.has(o.id) }))
    )
  }
  if (body.submit) {
    await service.updatePartnerQuoteBriefs({
      id: brief.id,
      status: "submitted",
      submitted_at: brief.submitted_at ?? now,
      seen_price_version: body.price_version ?? null,
    })
    await service.createPartnerQuoteBriefUpdates({
      brief_id: brief.id,
      kind: "note",
      message: brief.submitted_at
        ? "You updated your brief. We'll take the changes into account."
        : "Thanks, we have your brief. We'll check with the workshops and update you here.",
      actor_type: "system",
    })
  }

  const fresh = await service.retrievePartnerQuoteBrief(brief.id)
  const view = await buildBriefView(req.scope, brief.id, { audience: "buyer", country: countryOf(req) })
  if (!view) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Brief not found")

  // Tell the team (admin feed) and file it in the CRM. Neither may fail her
  // send: the brief is already saved.
  if (body.submit) {
    try {
      const picked = view.options.filter((o: any) => o.buyer_selected).map((o: any) => o.title)
      await req.scope.resolve(Modules.NOTIFICATION).createNotifications({
        to: "",
        channel: "feed",
        template: "admin-ui",
        data: {
          title: `${brief.submitted_at ? "Brief updated" : "Brief sent"}: ${brief.title}`,
          description: `${brief.recipient_name || "The buyer"} ${brief.submitted_at ? "changed" : "sent"} their brief (${picked.join(", ") || "no style picked"}).`,
          url: `/app/quotes/briefs/${brief.id}`,
          metadata: { kind: "quote_brief_submitted", brief_id: brief.id, resubmitted: !!brief.submitted_at },
        },
      })
    } catch (e: any) {
      req.scope.resolve(ContainerRegistrationKeys.LOGGER).error(`[brief] feed notification failed for ${brief.id}: ${e?.message ?? e}`)
    }
    try {
      await recordBriefInCrm(req.scope, fresh, view)
    } catch (e: any) {
      req.scope
        .resolve(ContainerRegistrationKeys.LOGGER)
        .error(`[brief] CRM intake failed for ${brief.id}: ${e?.message ?? e}`)
    }
  }
  return { ...view, link_state: linkState(fresh, now), editable: EDITABLE.has(fresh.status) }
}
