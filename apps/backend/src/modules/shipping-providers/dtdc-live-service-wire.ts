/**
 * #2949 — the spelling DTDC's LIVE host wants for Ground Express.
 *
 * CONFIRMED LIVE 2026-12-21 on the B2B key: a booking with
 * `service_type_id: "GROUND EXPRESS"` (a SPACE) is accepted. The underscore
 * form `GROUND_EXPRESS`, which is what the published plugin puts on the wire
 * (it was only ever confirmed on the sandbox), is refused with
 * "SERVICE TYPE 'GROUND_EXPRESS' NOT APPLICABLE FOR THIS PINCODE PAIR". That
 * message blames the route; the cause was the spelling.
 *
 * The backend uses the plugin from npm, so the fix for the B2B account sits
 * here: a thin wrapper around the transport that rewrites that one field on
 * the booking call. The plugin source carries the same fix for its next
 * release; once the backend is on that release this wrapper changes nothing.
 *
 * Only the live host is touched. The sandbox keeps the underscore, which is
 * the only spelling ever confirmed there.
 */
export const DTDC_GROUND_EXPRESS_LIVE_WIRE = "GROUND EXPRESS"

type FetchLike = (input: string, init?: Record<string, any>) => Promise<any>

/** PURE. The live spelling of a service, or the value unchanged. */
export function dtdcLiveServiceWire(service: unknown): unknown {
  return typeof service === "string" &&
    service.trim().toUpperCase().replace(/[\s_-]+/g, "_") === "GROUND_EXPRESS"
    ? DTDC_GROUND_EXPRESS_LIVE_WIRE
    : service
}

/** PURE. A booking body with every consignment's service in its live spelling. */
export function withLiveServiceWire(body: any): any {
  if (!body || !Array.isArray(body.consignments)) return body
  return {
    ...body,
    consignments: body.consignments.map((c: any) =>
      c && typeof c === "object" ? { ...c, service_type_id: dtdcLiveServiceWire(c.service_type_id) } : c
    ),
  }
}

/**
 * Wrap a transport so the booking call (`/consignment/softdata`) carries the
 * live spelling. Every other call, and any body it cannot read, passes through
 * untouched.
 */
export function dtdcLiveWireFetch(inner?: FetchLike): FetchLike {
  const send: FetchLike = inner ?? ((input, init) => fetch(input, init as any))
  return async (input, init) => {
    if (!String(input).includes("/consignment/softdata") || typeof init?.body !== "string") {
      return send(input, init)
    }
    try {
      const body = withLiveServiceWire(JSON.parse(init.body))
      return send(input, { ...init, body: JSON.stringify(body) })
    } catch {
      return send(input, init)
    }
  }
}
