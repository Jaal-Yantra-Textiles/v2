import {
  IndiaPostApiError,
  istLabelDateTime,
  pickupScheduleDate,
  PICKUP_SLOTS,
  validateArticle,
  type ArticleInput,
  type ArticleParty,
  type FetchLike,
} from "../../modules/shipping-providers/india-post/client"
import type { ShipmentAddress } from "../../modules/shipping-providers/provider-interface"
import { indiaPostAddressProblem } from "../../workflows/inventory_orders/lib/india-post-proxy"
import { stateCodeOf, stateName } from "../invoices/gst-state"
import { indiaPostClient, quoteIndiaPost } from "../india-post/quote"
import type { IndiaPostSettings } from "../india-post/settings"
import type { BookingRequest, BookingResult, IndiaPostBooker } from "./booker"

/**
 * India Post's own API. It has no cart: a booking is final the moment they
 * accept it, it spends JYT's contract, and they offer no way to cancel it. So
 * a person approves each one first (`needsApproval`).
 */

const SLOT = PICKUP_SLOTS[0]

const party = (a: ShipmentAddress): ArticleParty => ({
  name: a.name,
  line1: a.address_1,
  line2: a.address_2 && a.address_2.trim().length >= 3 ? a.address_2 : undefined,
  city: a.city,
  // Many addresses hold only "HP", which India Post refuses as too short.
  state: stateName(stateCodeOf(a.state)) ?? a.state,
  pincode: a.pincode,
  mobile: a.phone.replace(/\D/g, "").slice(-10),
})

/**
 * What an error on the booking call proves. Only two things prove that nothing
 * was booked: our relay never sent it, or India Post refused the request
 * itself. Everything else, a cut answer above all, may be a real booking.
 */
const afterBooking = (e: any): Exclude<BookingResult, { state: "working" }> => {
  const error = String(e?.message || e).slice(0, 500)
  const refused =
    e instanceof IndiaPostApiError &&
    (e.notSent || ([400, 401, 403, 422].includes(e.status ?? 0) && (e.raw as any)?.relay !== true))
  return { state: refused ? "not_booked" : "unclear", error }
}

export function indiaPostApi(settings: IndiaPostSettings, opts: { fetchImpl?: FetchLike } = {}): IndiaPostBooker {
  const { customerId, contracts } = settings.booking!
  const client = indiaPostClient(settings, opts)

  async function prepare(
    r: BookingRequest
  ): Promise<{ article: ArticleInput; pricePaise: number } | { error: string }> {
    const quote = await quoteIndiaPost(
      { fromPincode: r.from.pincode, toPincode: r.to.pincode, weightGrams: r.weightGrams, box: r.box, use: "b2b" },
      { settings, fetchImpl: opts.fetchImpl }
    )
    if (quote.state !== "priced") return { error: quote.reason }
    if (quote.pricePaise > r.maxTotalPaise) {
      return { error: `It costs ₹${quote.pricePaise / 100} now, more than the ₹${r.maxTotalPaise / 100} allowed` }
    }
    const contract = contracts[quote.articleType]
    if (!contract) return { error: `JYT has no India Post contract for ${quote.articleType}` }
    const sender = party(r.from)
    const draft = {
      bulk_customer_id: customerId,
      contract_id: contract,
      article_type: quote.articleType,
      mode: "PICKUP" as const,
      office_id: quote.officeId,
      weight_grams: Math.ceil(r.weightGrams),
      length_cm: Math.ceil(r.box.length),
      breadth_cm: Math.ceil(r.box.breadth),
      height_cm: Math.ceil(r.box.height),
      sender,
      receiver: party(r.to),
      pickup: { ...sender, schedule_date: pickupScheduleDate(r.pickupDate, SLOT), schedule_slot: SLOT },
      reference: r.reference,
    }
    // Checked with a stand-in number, so a parcel they would refuse does not use one up.
    const problems = validateArticle({ ...draft, barcode: "XX000000000IN" })
    if (problems.length) return { error: problems.join("; ") }
    return { article: { ...draft, barcode: await r.takeNumber() }, pricePaise: quote.pricePaise }
  }

  return {
    id: "api",
    needsApproval: true,
    pickup: { today_before: "09:00", windows: [SLOT] },
    giveUpMs: 0,
    addressProblem: indiaPostAddressProblem,
    async start(r) {
      let ready: Awaited<ReturnType<typeof prepare>>
      try {
        ready = await prepare(r)
      } catch (e: any) {
        return { state: "not_booked", error: String(e?.message || e).slice(0, 500) }
      }
      if ("error" in ready) return { state: "not_booked", error: ready.error }
      const { article, pricePaise } = ready
      try {
        const { outcomes } = await client.bookArticles(customerId, [article])
        const ours = outcomes.filter((o) => o.barcode === article.barcode)
        if (ours.length !== 1) {
          return { state: "unclear", error: "India Post answered, but not about this parcel" }
        }
        if (!ours[0].ok) {
          return { state: "not_booked", error: ours[0].errors.join("; ") || "India Post refused this parcel" }
        }
        const charged = ours[0].tariff === null ? null : Math.round(ours[0].tariff * 100)
        return {
          state: "booked",
          articleNumber: article.barcode,
          pricePaise,
          // A different price is for a person to look at, not to pass on.
          note:
            charged !== null && charged > pricePaise
              ? `India Post charged ₹${charged / 100}, more than the ₹${pricePaise / 100} it quoted.`
              : null,
        }
      } catch (e) {
        return afterBooking(e)
      }
    },
    async check() {
      return { state: "unclear", error: "India Post was asked but its answer was lost" }
    },
    async label(r, articleNumber, pricePaise) {
      const [from, to] = [party(r.from), party(r.to)]
      return client.createDomesticLabel({
        customer_id: Number(customerId),
        user_id: Number(customerId),
        channel_type: "E",
        user_type: "R",
        identifier: "Domestic",
        service_type: settings.product === "BP" ? "Business Parcel" : "Speed Post",
        booking_type: "COMMERCIAL",
        payment_mode: "CO",
        payment_status: "PC",
        transmission_mode: "S",
        size: "A6",
        barcode_no: articleNumber,
        booking_datetime: istLabelDateTime(new Date()),
        booking_office_name: from.city,
        booking_office_pin: from.pincode,
        physical_weight: Math.ceil(r.weightGrams),
        charged_weight: Math.ceil(r.weightGrams),
        article_length: String(Math.ceil(r.box.length)),
        article_breadth: String(Math.ceil(r.box.breadth)),
        article_height: String(Math.ceil(r.box.height)),
        total_amount: pricePaise / 100,
        destination_pin: to.pincode,
        recipient_name: to.name,
        recipient_mobile: to.mobile,
        recipient_addressl1: to.line1,
        recipient_addressl2: to.line2 ?? "",
        recipient_city: to.city,
        recipient_pin: to.pincode,
        recipient_state: to.state,
        sender_name: from.name,
        sender_mobile: from.mobile,
        sender_addressl1: from.line1,
        sender_addressl2: from.line2 ?? "",
        sender_city: from.city,
        sender_pin: from.pincode,
        sender_state: from.state,
      })
    },
  }
}
