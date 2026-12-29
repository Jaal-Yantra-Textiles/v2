import type { TrackingResult } from "../provider-interface"
import { normalizeTracking, type TrackingEvent } from "./client"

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
