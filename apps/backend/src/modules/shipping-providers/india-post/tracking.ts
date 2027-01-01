import type { TrackingResult } from "../provider-interface"
import { normalizeTracking, normalizeWebhookEvent, type TrackingEvent } from "./client"

/**
 * India Post's own words → the ones our order and shipment syncs already know.
 * "Item Booked" is the counter accepting the parcel, so it has left the sender;
 * before that there is only "Pickup Request Raised". Null = says nothing new.
 */
export function indiaPostStatus(e: Pick<TrackingEvent, "event" | "returning">): string | null {
  const text = e.event.toLowerCase()
  if (e.returning || /return/.test(text)) return "RTO"
  if (/pick-?up request|pick-?up scheduled/.test(text)) return "Pickup scheduled"
  if (/not delivered|undelivered|not picked/.test(text)) return null
  if (/item deliver(ed|y confirmed)|^delivered/.test(text)) return "Delivered"
  if (/out for delivery/.test(text)) return "Out for delivery"
  if (/item booked|picked up/.test(text)) return "Picked up"
  if (/dispatch|received|bag|hold/.test(text)) return "In transit"
  return null
}

/** Each tracked article's latest state. Articles India Post said nothing about are left out. */
export function indiaPostTracking(answers: any[]): TrackingResult[] {
  return answers.flatMap(normalizeTracking).flatMap((row) => {
    const events = row.events.filter((e) => e.occurred_at).sort((a, b) => b.occurred_at!.localeCompare(a.occurred_at!))
    const status = events.map(indiaPostStatus).find(Boolean)
    if (!row.barcode || !status) return []
    return [
      {
        carrier: "india_post",
        awb: row.barcode,
        current_status: status,
        events: events.map((e) => ({
          timestamp: e.occurred_at!,
          status: e.event,
          location: e.office ?? "",
          scan_type: indiaPostStatus(e) ?? "",
        })),
      },
    ]
  })
}

/**
 * What a pushed "delivered" is called until India Post's tracking agrees. The
 * word "delivered" must stay out of it: every reader of a status matches on
 * that word, and this line moves nothing.
 */
export const REPORTED_NOT_CONFIRMED = "Reported by India Post, not yet confirmed"

/** What we keep of a push. The rest names the receiver and the price, and stays out. */
const KEPT = [
  "article_number", "event_date", "event_time", "event_code", "event_description",
  "event_office_name", "non_delivery_reason", "booking_ref_id", "reference",
] as const

/**
 * One pushed event → what the shipment and order syncs read, or null when it
 * is not about an India Post article.
 *
 * `confirm`: the push says Delivered. India Post does not sign its pushes, and
 * a push does not say whether the parcel came back to its sender, so this one
 * is only a reason to ask their tracking now. It is never applied by itself:
 * a delivery closes orders and can count stock in. It is written on the
 * parcel's history as reported, so it is not lost while their tracking is shut.
 */
export function indiaPostPush(payload: any): { tracking: TrackingResult; confirm: boolean } | null {
  const awb = String(payload?.article_number ?? "").trim().toUpperCase()
  if (!/^[A-Z]{2}\d{9}IN$/.test(awb)) return null
  const e = normalizeWebhookEvent(payload)
  const words = [e.event, String(e.event_code ?? "").replace(/_/g, " ")]
  const status = e.non_delivery_reason
    ? null
    : words.map((event) => indiaPostStatus({ event })).find(Boolean) ?? null
  // Words we don't know must not reach the shared label matching, which would
  // read "To be delivered" as delivered. Recorded, and nothing moves.
  const confirm = status === "Delivered"
  const current_status = confirm
    ? REPORTED_NOT_CONFIRMED
    : status ?? (e.non_delivery_reason ? "Not delivered" : "Update received")
  return {
    confirm,
    tracking: {
      carrier: "india_post",
      awb,
      current_status,
      // India Post's own word, office and time for this scan, kept on the history.
      events: [
        {
          timestamp: e.occurred_at ?? "",
          status: [e.event, e.non_delivery_reason].filter(Boolean).join(": "),
          location: e.office ?? "",
          scan_type: current_status,
        },
      ],
      raw: Object.fromEntries(KEPT.filter((k) => payload[k] != null && payload[k] !== "").map((k) => [k, payload[k]])),
    } as TrackingResult,
  }
}
