/**
 * #2949 — the DTDC services the B2B account can book, and what DTDC says when
 * it will not take one.
 *
 * CONFIRMED LIVE 2026-12-21, one real AWB per service, each cancelled at once
 * (12 kg, non-document, two different pincodes):
 *
 *   B2B account    booked    PRIORITY, PREMIUM, GROUND EXPRESS
 *                  refused   EXPRESS, STD EXP-A      (NO_SERIES_AVAILABLE)
 *                  refused   GROUND ECONOMY, SMART EXPRESS, GROUND_EXPRESS
 *                            (SERVICE TYPE ... NOT APPLICABLE FOR THIS PINCODE PAIR)
 *                  refused   every `B2C ...` service (TAT data not found)
 *   retail account booked    B2C SMART EXPRESS, B2C GROUND ECONOMY
 *                  refused, for money only   B2C PRIORITY, B2C PREMIUM
 *                            (Insufficient Amount: the retail account is a
 *                            prepaid wallet; the service names are valid)
 *
 * So the B2B lane offers exactly three services. Ground Express is the
 * default: the cheaper surface service (founder's choice).
 *
 * 🔴 Wire names. The live host wants `GROUND EXPRESS` with a SPACE; the
 * underscore the published plugin sends is refused there, with a message that
 * blames the pincode pair. And the published plugin does not know `PREMIUM`
 * at all. The backend uses the plugin from npm, so both are fixed here: the
 * booking call is rewritten on the way out (`dtdcB2bWireFetch`). The plugin
 * source carries the same two fixes for its next release.
 */
import { AsyncLocalStorage } from "node:async_hooks"

export type DtdcB2bServiceKey = "ground_express" | "priority" | "premium"

export type DtdcB2bServiceDef = {
  key: DtdcB2bServiceKey
  /** Stable name, stored and shown: GROUND_EXPRESS, PRIORITY, PREMIUM. */
  service: string
  /** What the LIVE host takes as `service_type_id`. */
  live_wire: string
  /** What the sandbox takes (only the underscore was ever confirmed there). */
  sandbox_wire: string
  /** A service the PUBLISHED plugin knows, to carry the booking through it. */
  plugin_service: string
  /** `courier_id` of this service's row on a rate list. */
  courier_id: string
  label: string
}

/** Default first. */
export const DTDC_B2B_SERVICES: readonly DtdcB2bServiceDef[] = [
  {
    key: "ground_express",
    service: "GROUND_EXPRESS",
    live_wire: "GROUND EXPRESS",
    sandbox_wire: "GROUND_EXPRESS",
    plugin_service: "GROUND_EXPRESS",
    courier_id: "dtdc_b2b_ground_express",
    label: "DTDC B2B Ground Express",
  },
  {
    key: "priority",
    service: "PRIORITY",
    live_wire: "PRIORITY",
    sandbox_wire: "PRIORITY",
    plugin_service: "PRIORITY",
    courier_id: "dtdc_b2b_priority",
    label: "DTDC B2B Priority",
  },
  {
    key: "premium",
    service: "PREMIUM",
    live_wire: "PREMIUM",
    sandbox_wire: "PREMIUM",
    // The published plugin has no PREMIUM; it rides through as PRIORITY and
    // the wire value is set on the way out.
    plugin_service: "PRIORITY",
    courier_id: "dtdc_b2b_premium",
    label: "DTDC B2B Premium",
  },
]

/** The plain `dtdc_b2b` row id: the account's default service. */
export const DTDC_B2B_DEFAULT_COURIER_ID = "dtdc_b2b"

const canonical = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, "_")

/**
 * PURE. One of the three B2B services, from its name in any spelling
 * (`Ground Express`, `GROUND_EXPRESS`, `premium`) or its row id
 * (`dtdc_b2b_premium`). Null for anything else, including every `B2C ...`
 * service: those belong to the retail account.
 */
export function dtdcB2bServiceByName(value: unknown): DtdcB2bServiceDef | null {
  const c = canonical(value)
  if (!c) return null
  return (
    DTDC_B2B_SERVICES.find(
      (s) => canonical(s.service) === c || canonical(s.courier_id) === c
    ) ?? null
  )
}

/** PURE. The service behind a rate row's `courier_id`, or null (plain `dtdc_b2b` included). */
export function dtdcB2bServiceForCourierId(id: unknown): DtdcB2bServiceDef | null {
  const c = canonical(id)
  return DTDC_B2B_SERVICES.find((s) => canonical(s.courier_id) === c) ?? null
}

/** PURE. The `service_type_id` to put on the wire for a host. */
export const dtdcB2bWire = (def: DtdcB2bServiceDef, sandbox?: boolean): string =>
  sandbox ? def.sandbox_wire : def.live_wire

// ─── the wire value, set on the way out ───────────────────────────────────────

type FetchLike = (input: string, init?: Record<string, any>) => Promise<any>

/**
 * The wire value for the booking being made right now. Carried per call (not
 * on the client), so two bookings at once cannot swap services.
 */
const wireForThisBooking = new AsyncLocalStorage<string>()

/** Run a booking with this `service_type_id` on the wire. */
export const withDtdcB2bWire = <T>(wire: string, book: () => Promise<T>): Promise<T> =>
  wireForThisBooking.run(wire, book)

/** PURE. A booking body with every consignment on the given service. */
export function withServiceOnWire(body: any, wire: string): any {
  if (!body || !Array.isArray(body.consignments)) return body
  return {
    ...body,
    consignments: body.consignments.map((c: any) =>
      c && typeof c === "object" ? { ...c, service_type_id: wire } : c
    ),
  }
}

/**
 * Wrap a transport so the booking call (`/consignment/softdata`) carries the
 * service chosen for this booking. Every other call, a booking made outside
 * `withDtdcB2bWire`, and any body it cannot read pass through untouched.
 */
export function dtdcB2bWireFetch(inner?: FetchLike): FetchLike {
  const send: FetchLike = inner ?? ((input, init) => fetch(input, init as any))
  return async (input, init) => {
    const wire = wireForThisBooking.getStore()
    if (!wire || !String(input).includes("/consignment/softdata") || typeof init?.body !== "string") {
      return send(input, init)
    }
    try {
      const body = withServiceOnWire(JSON.parse(init.body), wire)
      return send(input, { ...init, body: JSON.stringify(body) })
    } catch {
      return send(input, init)
    }
  }
}

// ─── DTDC's refusals, in plain words ──────────────────────────────────────────

export type DtdcRefusalContext = {
  /** Which DTDC account the booking went on. Names the variables to check. */
  account?: "b2b" | "retail"
  service?: string | null
  from_pincode?: string | null
  to_pincode?: string | null
}

const pretty = (service?: string | null) =>
  String(service ?? "")
    .trim()
    .replace(/_/g, " ") || "this"

/** Everything DTDC said about a failed booking: the thrown text plus the reply's own fields. */
export function dtdcRefusalText(error: any): string {
  const entry = Array.isArray(error?.raw?.data) ? error.raw.data.find((e: any) => e?.success === false) : null
  return [error?.message, entry?.reason, entry?.message]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean)
    .join(" | ")
}

/**
 * PURE. A DTDC booking refusal in plain words, or undefined when it is not one
 * of the five seen live (the message is then passed on unchanged).
 *
 * In every case nothing was booked, and the parcel is NOT moved to another
 * service behind the user's back: that would be a different price.
 */
export function dtdcRefusalMessage(
  text: string | null | undefined,
  ctx: DtdcRefusalContext = {}
): string | undefined {
  const said = String(text ?? "")
  if (!said) return undefined
  const quote = ` (DTDC said: ${said.replace(/^DTDC booking failed:\s*/i, "")})`
  const pins =
    ctx.from_pincode && ctx.to_pincode
      ? ` between ${ctx.from_pincode} and ${ctx.to_pincode}`
      : " between these two pincodes"
  const again = " Pick another DTDC service or another courier and book again."

  // The prepaid wallet is short. Seen on the retail account; said on both.
  if (/insufficient amount/i.test(said)) {
    const short = /amount to be added[^0-9]*([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(said)?.[1]
    return (
      (short
        ? `The DTDC wallet is short by ₹${short} for this booking, so nothing was booked.`
        : "The DTDC wallet does not have enough money for this booking, so nothing was booked.") +
      " Add money to the DTDC wallet, then book again." +
      quote
    )
  }

  // #3027, CONFIRMED LIVE 2026-12-23: `WRONG_INPUT / UNAUTHORIZED` on an HTTP
  // 200, when the customer code did not belong to the API key. Label, track
  // and cancel kept working with the same pair, so it reads like a bad parcel.
  if (/\bUNAUTHORI[SZ]ED\b/i.test(said)) {
    const check =
      ctx.account === "b2b"
        ? "Check that DTDC_B2B_CUSTOMER_CODE is the customer code DTDC issued with the B2B key (DTDC_B2B_API_KEY). It is not the retail DTDC_CUSTOMER_CODE."
        : ctx.account === "retail"
          ? "Check that DTDC_CUSTOMER_CODE is the customer code DTDC issued with DTDC_API_KEY."
          : "Check that the customer code is the one DTDC issued with this API key."
    return (
      "DTDC refused this booking as not authorised, so nothing was booked. " +
      "The most likely cause: the customer code does not belong to the API key it was sent with. " +
      check +
      " The parcel and the address are not the problem." +
      quote
    )
  }

  if (/NO_SERIES_AVAILABLE/i.test(said)) {
    return (
      `This DTDC account has no AWB numbers for its ${pretty(ctx.service)} service, so nothing was booked. ` +
      `It was not moved to another service.${again} DTDC can switch the service on for the account.` +
      quote
    )
  }

  const notApplicable = /SERVICE TYPE\s+'?([A-Z0-9_ -]+?)'?\s+NOT APPLICABLE FOR THIS PINCODE PAIR/i.exec(said)
  if (notApplicable) {
    return (
      `DTDC refused its ${pretty(notApplicable[1] || ctx.service)} service${pins}, so nothing was booked. ` +
      `It was not moved to another service.${again}` +
      quote
    )
  }

  if (/TAT data not found/i.test(said)) {
    return (
      `This DTDC account has no ${pretty(ctx.service)} service${pins} (DTDC has no transit time for it), so nothing was booked. ` +
      `It was not moved to another service.${again}` +
      quote
    )
  }
  return undefined
}
