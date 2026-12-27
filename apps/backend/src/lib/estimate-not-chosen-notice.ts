/**
 * The makers a producer did NOT choose hear so, once (gap 2 of #3096). Before
 * this an estimate request just went quiet for them — some kept a slot free.
 *
 * Sent when the chosen maker's job actually starts (the producer has PAID),
 * not at the accept click: an unpaid accept can be withdrawn and the request
 * reopened, and "they chose someone else" would then be untrue.
 *
 * Bell + push only (no WhatsApp: a "no" does not need to ring a phone twice).
 * Never names the maker who was chosen, nor any price.
 */
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"

/** PURE — the bell text. */
export function notChosenBellText(designName: string) {
  return {
    title: "The producer chose another maker",
    description: `${designName}: thank you for your estimate. The producer went with another maker this time.`,
  }
}

/** Tell every other maker invited to this request. Returns the partner ids told. */
export async function notifyMakersNotChosen(
  container: any,
  input: { inquiry_id: string; chosen_response_id: string; chosen_maker_id: string; design_name: string }
): Promise<string[]> {
  const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const responses: any[] = await inquiries.listDesignInquiryResponses({ inquiry_id: input.inquiry_id }, { take: 200 })
  const text = notChosenBellText(input.design_name)
  const told: string[] = []
  for (const r of responses || []) {
    if (r.id === input.chosen_response_id || r.partner_id === input.chosen_maker_id) continue
    const ok = await createPartnerNotification(container, {
      partner_id: r.partner_id,
      title: text.title,
      description: text.description,
      url: `/inquiries/${input.inquiry_id}`,
      resource_type: "design_inquiry",
      resource_id: input.inquiry_id,
      trigger_type: "estimate_not_chosen",
      idempotency_key: `estimate_not_chosen:${r.id}`,
    })
    if (ok) told.push(String(r.partner_id))
  }
  return told
}
