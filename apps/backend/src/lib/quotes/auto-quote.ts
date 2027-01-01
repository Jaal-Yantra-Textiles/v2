import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { autoQuoteProblems } from "../../modules/partner-quote/lib/auto-quote-rules"
import { dropDraft, makeBriefQuoteDraft } from "./brief-quote"
import { withAutoQuoteLock } from "./locks"
import { mintQuoteDraft } from "./mint-draft"
import { quotesEndedBy } from "./quote-cart"

/** Emitted when the buyer sends a brief that has the switch on: `{ id }`. */
export const BRIEF_AUTO_QUOTE_EVENT = "quote_brief.send_quote"

/**
 * 🔴 Off unless the server says otherwise: until the wording of the email is
 * approved, no buyer gets one that nobody at JYT looked at. Read on every
 * brief, so it can be switched off again without touching a brief.
 */
export const mayEmailBuyersByItself = (): boolean => process.env.QUOTE_BRIEF_AUTO_SEND === "true"

class Held extends Error {
  constructor(readonly reasons: string[]) {
    super(reasons.join(" "))
  }
}

type Outcome = { quote_id: string | null; reasons: string[] }

/**
 * #2608: send the quote of a brief the buyer just sent, or say why it waits.
 *
 * 🔴 Nobody looks at this quote before the buyer does. It goes only when every
 * rule holds, on the same reading of the brief that fills its draft; the mint
 * then refuses it when the buyer changed anything since. Whatever goes wrong,
 * the brief stays "submitted" and staff are told.
 *
 * Safe to run twice: a brief that is quoted is no longer "submitted".
 */
export const autoQuoteBrief = (container: MedusaContainer, briefId: string): Promise<Outcome | null> =>
  withAutoQuoteLock(container, briefId, async () => {
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const read = async () => (await service.listPartnerQuoteBriefs({ id: briefId }, { take: 1 }))[0]
    const brief = briefId ? await read() : null
    if (!brief?.auto_quote || brief.status !== "submitted") return null

    let draftId: string | null = null
    let outcome: Outcome
    try {
      const draft = await makeBriefQuoteDraft(container, {
        brief_id: briefId,
        actor: null,
        only_if: async ({ view, quote }) => {
          const now = await read()
          const before = await service.listPartnerQuotes({ brief_id: briefId }, { take: 1, select: ["id"] })
          const reasons = [
            ...(mayEmailBuyersByItself() ? [] : ["Sending by itself is not switched on for JYT yet. Send this quote yourself."]),
            ...(now.auto_quote && now.status === "submitted" ? [] : ["Sending by itself was switched off."]),
            // Also one that was taken back: a second quote is for staff to send.
            ...(before.length || now.quote_id ? ["This brief already had a quote."] : []),
            // A shop has one open quote per buyer, so sending one ends the other: staff decide that.
            ...((await quotesEndedBy(container, { ...now, email_sent_to: now.buyer_email })).length ? ["This buyer has another open quote, and a new one would take its place."] : []),
            ...autoQuoteProblems(view, quote, now),
          ]
          if (reasons.length) throw new Held(reasons)
        },
      })
      if (!draft.created) throw new Held(["A draft quote is already open for this brief."])
      draftId = draft.draft_id
      const out = await mintQuoteDraft(container, draftId, { actor_id: null, automatic: true })
      outcome = {
        quote_id: out.quote.id,
        reasons: out.email.sent ? [] : [`The quote was made, but its email did not go out: ${out.email.reason ?? "no reason given"}. Send the buyer a new quote.`],
      }
    } catch (e: any) {
      outcome = { quote_id: null, reasons: e instanceof Held ? e.reasons : [`The quote could not be made: ${e?.message ?? e}`] }
      if (draftId) {
        // It may have failed after the quote was saved. Then the draft is used, and staff must know.
        const [sent] = await service.listPartnerQuotes({ made_from_draft_id: draftId }, { take: 1, select: ["id"] })
        if (sent) outcome = { quote_id: sent.id, reasons: [`The quote was made, but a step after it failed: ${e?.message ?? e}`] }
        await dropDraft(container, draftId).catch(() => undefined)
      }
    }
    await tellStaff(container, brief, outcome)
    return outcome
  })

const tellStaff = async (container: MedusaContainer, brief: any, outcome: Outcome) => {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const service: any = container.resolve(PARTNER_QUOTE_MODULE)
  const fail = (what: string) => (e: any) => logger.error(`[brief] ${what} failed for ${brief.id}: ${e?.message ?? e}`)
  await service
    .updatePartnerQuoteBriefs({ id: brief.id, auto_quote_result: { at: new Date().toISOString(), ...outcome } })
    .catch(fail("noting the automatic quote"))
  await (container.resolve(Modules.NOTIFICATION) as any)
    .createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      data: {
        title: `${outcome.quote_id ? "Quote sent by itself" : "Quote waits for you"}: ${brief.title}`,
        description: outcome.reasons.join(" ") || `${brief.recipient_name || "The buyer"} has the quote by email.`,
        url: outcome.quote_id ? `/app/quotes/${outcome.quote_id}` : `/app/quotes/briefs/${brief.id}`,
        metadata: { kind: outcome.quote_id ? "auto_quote_sent" : "auto_quote_held", brief_id: brief.id, quote_id: outcome.quote_id },
      },
    })
    .catch(fail("feed notification of the automatic quote"))
}
