/**
 * Who pays the courier, and what the producer is told before they agree.
 *
 * Founder 2026-12-31: the producer pays the actual courier cost, with no JYT
 * fee, on new orders only. One switch, off by default; the words and the bill
 * both come from here, so they cannot disagree.
 *
 * The estimate is India Post's contract price for the packed parcel the maker
 * weighed and measured. No parcel, no address or no answer in time: not known.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { JYT_FREIGHT_PRODUCER_SHARE } from "../modules/inventory_orders/lib/jyt-material"
import { transferParcelEnds } from "./courier-booking/book"
import { priceParcel } from "./courier-booking/price"
import type { IndiaPostQuote } from "./india-post/quote"
import { inspectionLocationId } from "./jyt-inspection"
import { onlyWarehouse } from "./producer-parcels"
import { partnerOwnLocationIds } from "./producer-run-access"

export const producerPaysCourier = (): boolean => process.env.PRODUCER_PAYS_COURIER === "true"

/** Rupees, rounded up, and days when the courier gives them (India Post's price does not). */
export type CourierEstimate = { amount: number; days: number | null }

export type CourierTerms = {
  who_pays: "producer" | "not_charged"
  /** Null = not known yet. */
  amount: number | null
  currency_code: "inr"
  days: number | null
  text: string
  own_courier_text: string | null
}

/** Pieces JYT inspects go there first: an order comes on to the producer after, a sample only when they ask for it. */
export type InspectionTrip = "sample" | "order" | null
export const inspectionTrip = (request: { jyt_inspection?: boolean | null; purpose?: string | null } | null | undefined): InspectionTrip =>
  !request?.jyt_inspection ? null : request.purpose === "sample" ? "sample" : "order"

const TRIP_WORDS = { order: ", to JYT for the inspection and then to you", sample: ", to JYT for the inspection" }

/** PURE: what the producer reads before accepting. */
export function courierTerms(on: boolean, estimate: CourierEstimate | null, trip: InspectionTrip = null): CourierTerms {
  if (!on) {
    return { who_pays: "not_charged", amount: null, currency_code: "inr", days: null, text: "JYT does not bill you for the courier.", own_courier_text: null }
  }
  return {
    who_pays: "producer",
    amount: estimate?.amount ?? null,
    currency_code: "inr",
    days: estimate?.days ?? null,
    text: estimate
      ? `Courier about ₹${estimate.amount}${trip ? TRIP_WORDS[trip] : ""}. You pay what it really costs, with no JYT fee.`
      : "The courier cost is added at actual cost. It is not known yet.",
    own_courier_text: "If the maker uses their own courier, you settle that cost between you. JYT bills nothing for it.",
  }
}

/** PURE: the same for JYT's fabric on its way to the maker. */
export const fabricFreightTerms = (on: boolean) => ({
  producer_share: on ? 1 : JYT_FREIGHT_PRODUCER_SHARE,
  text: on
    ? "You pay what the courier to the maker really costs, with no JYT fee. It is added once it is known."
    : "You pay half of what the courier to the maker costs. JYT pays the rest. It is added once it is known.",
})

const TIMEOUT_MS = 2500

/** A quote as an estimate. Slow, failed or refused = not known. */
export async function estimateFrom(quote: Promise<IndiaPostQuote>, timeoutMs = TIMEOUT_MS): Promise<CourierEstimate | null> {
  let timer: any
  const answer = await Promise.race([
    quote.catch(() => null),
    new Promise<null>((done) => {
      timer = setTimeout(() => done(null), timeoutMs)
    }),
  ])
  clearTimeout(timer)
  return answer?.state === "priced" ? { amount: Math.ceil(answer.pricePaise / 100), days: null } : null
}

/**
 * What sending this maker's pieces on would cost: to the next maker when there
 * is a later stage, else to the producer; by way of JYT when we inspect them.
 * One leg not known = the whole is not known.
 */
export async function estimateCourier(
  container: any,
  input: { producer_partner_id: string; inquiry_id: string; response_id: string }
): Promise<CourierEstimate | null> {
  try {
    const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
    const [[inquiry], later] = await Promise.all([
      inquiries.listDesignInquiries({ id: input.inquiry_id }, { relations: ["responses"], take: 1 }),
      inquiries.listDesignInquiries(
        { after_inquiry_id: input.inquiry_id, requested_by_partner_id: input.producer_partner_id, cancelled_at: null },
        { relations: ["responses"], take: 2 }
      ),
    ])
    const response = (inquiry?.responses ?? []).find((r: any) => r.id === input.response_id)
    const p = response?.parcel
    if (!p) return null
    let toPartner: string | null = input.producer_partner_id
    if (later.length) {
      // The next maker, once it can only be one.
      const answers: any[] = later.length === 1 ? later[0].responses ?? [] : []
      toPartner = (answers.find((r) => r.accepted_at) ?? (answers.length === 1 ? answers[0] : null))?.partner_id ?? null
    }
    if (!toPartner) return null
    const places = await Promise.all([response.partner_id, toPartner].map((id) => partnerOwnLocationIds(container, id)))
    const [from, to] = places.map(onlyWarehouse)
    const trip = inspectionTrip(inquiry)
    const stops = trip ? [from, await inspectionLocationId(container), ...(trip === "order" ? [to] : [])] : [from, to]
    if (stops.some((s) => !s)) return null
    const legs = await Promise.all(
      stops.slice(1).map((toLocationId, i) =>
        estimateFrom(
          priceParcel(transferParcelEnds(container, { fromLocationId: stops[i], toLocationId }), {
            weightGrams: p.weight_grams,
            box: { length: p.length, breadth: p.breadth, height: p.height },
          })
        )
      )
    )
    return legs.every((l) => l) ? { amount: legs.reduce((sum, l) => sum + l!.amount, 0), days: null } : null
  } catch (e: any) {
    container.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[courier-estimate] ${input.response_id}: ${e?.message ?? e}`)
    return null
  }
}
