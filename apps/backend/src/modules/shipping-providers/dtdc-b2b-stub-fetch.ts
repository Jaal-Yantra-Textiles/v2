/**
 * Deterministic DTDC transport for the B2B account (`DTDC_B2B_STUB=1`).
 *
 * DTDC B2B is the same API as B2C with another customer code and key, and a
 * booking on it is a real consignment. Tests and local runs use this instead.
 * It records what was sent (customer code, service, key) so a test can prove
 * a B2B parcel went out on the B2B account and nothing else.
 *
 * It answers per service the way the live B2B account did on 2026-12-21 (one
 * real AWB per service, cancelled at once; see dtdc-b2b-services.ts):
 *   booked    PRIORITY, PREMIUM, GROUND EXPRESS (with a space)
 *   refused   EXPRESS, STD EXP-A: NO_SERIES_AVAILABLE
 *   refused   GROUND ECONOMY, SMART EXPRESS, GROUND_EXPRESS (underscore):
 *             SERVICE TYPE ... NOT APPLICABLE FOR THIS PINCODE PAIR
 *   refused   every `B2C ...` service: TAT data not found
 * `walletShortBy` makes it refuse for money, as the retail wallet did.
 *
 * The booking's `data[0]` keys and the cancel reply are the live ones. Which
 * of `reason` / `message` carries each refusal text was not recorded, so the
 * stub puts the text in both. Every value here is made up.
 *
 * #3027: B2B tracking is the booking service's `/consignment/track` (seen
 * live 2026-12-23), answered here from `trackEvents`.
 */
const json = (body: any, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: async () => body,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  }) as any

export const dtdcB2bStubState: {
  consignments: any[]
  apiKeys: string[]
  cancelled: string[]
  next: number
  /** Refuse the next bookings for money: the wallet is short by this much. */
  walletShortBy?: number
  /**
   * #3027: refuse bookings the way the live host did when the customer code
   * was not the B2B key's own: HTTP 200, `WRONG_INPUT` / `UNAUTHORIZED`.
   */
  unauthorized?: boolean
  /** #3027: the events the track call answers with. Default: just booked. */
  trackEvents?: { type: string; event_time: number | string; [k: string]: any }[]
  /** #3027: make the track call answer "Not Authorized" (HTTP 401). */
  trackNotAuthorized?: boolean
  /** Every track call: the URL and the key it carried. */
  trackCalls: { url: string; apiKey: string }[]
} = { consignments: [], apiKeys: [], cancelled: [], next: 1, trackCalls: [] }

/** DTDC's own words for each refusal (seen live). */
export const stubDtdcServiceRefusal = (service: string) =>
  `SERVICE TYPE '${service}' NOT APPLICABLE FOR THIS PINCODE PAIR`
export const STUB_DTDC_NO_SERIES = "NO_SERIES_AVAILABLE"
export const stubDtdcNoTat = (from: string, to: string, service: string) =>
  `TAT data not found for source pincode ${from}, destination pincode ${to} and service type ${service}`
export const stubDtdcWalletShort = (shortBy: number) =>
  `Insufficient Amount!, Available Balance: 10, Amount to be added for this booking ${shortBy}`

const BOOKS_LIVE = ["PRIORITY", "PREMIUM", "GROUND EXPRESS"]
/** On the sandbox host only the underscore spelling was ever confirmed. */
const BOOKS_SANDBOX = ["PRIORITY", "PREMIUM", "GROUND_EXPRESS"]
const NO_SERIES = ["EXPRESS", "STD EXP-A"]

/** The refusal text for a service on the wire, or undefined when it books. */
const refusalFor = (service: string, sandboxHost: boolean, from: string, to: string) => {
  if ((sandboxHost ? BOOKS_SANDBOX : BOOKS_LIVE).includes(service)) return undefined
  if (NO_SERIES.includes(service)) return STUB_DTDC_NO_SERIES
  if (service.startsWith("B2C ")) return stubDtdcNoTat(from, to, service)
  return stubDtdcServiceRefusal(service)
}

export const resetDtdcB2bStub = () => {
  dtdcB2bStubState.consignments = []
  dtdcB2bStubState.apiKeys = []
  dtdcB2bStubState.cancelled = []
  dtdcB2bStubState.next = 1
  dtdcB2bStubState.walletShortBy = undefined
  dtdcB2bStubState.unauthorized = undefined
  dtdcB2bStubState.trackEvents = undefined
  dtdcB2bStubState.trackNotAuthorized = undefined
  dtdcB2bStubState.trackCalls = []
}

export function createDtdcB2bStubFetch() {
  const s = dtdcB2bStubState
  return async (input: string, init?: Record<string, any>): Promise<any> => {
    const url = String(input)
    const body = (() => {
      try {
        return init?.body ? JSON.parse(init.body) : undefined
      } catch {
        return undefined
      }
    })()

    // #3027: the booking service's own track call (seen live 2026-12-23:
    // `status`, and `events[]` with `type` and `event_time` in ms). Where the
    // block sits was not recorded; the stub puts it at the top.
    if (url.includes("/consignment/track")) {
      s.trackCalls.push({ url, apiKey: String(init?.headers?.["api-key"] || "") })
      if (s.trackNotAuthorized) return json({ message: "Not Authorized" }, 401)
      const events = s.trackEvents ?? [{ type: "softdata_upload", event_time: 1767261600000 }]
      return json({
        reference_number: new URL(url).searchParams.get("reference_number"),
        status: events.length ? events[events.length - 1].type : "",
        events,
      })
    }
    if (url.includes("/consignment/softdata")) {
      const consignment = body?.consignments?.[0]
      s.consignments.push(consignment)
      s.apiKeys.push(String(init?.headers?.["api-key"] || ""))
      if (s.unauthorized) {
        // Which of the two keys carried which word was not recorded.
        return json({
          status: "OK",
          data: [
            {
              success: false,
              reason: "WRONG_INPUT",
              message: "UNAUTHORIZED",
              reference_number: "",
              customer_reference_number: String(consignment?.customer_reference_number || ""),
            },
          ],
        })
      }
      const service = String(consignment?.service_type_id || "")
      const refusal = s.walletShortBy
        ? stubDtdcWalletShort(s.walletShortBy)
        : refusalFor(
            service,
            url.includes("alphademo"),
            String(consignment?.origin_details?.pincode || ""),
            String(consignment?.destination_details?.pincode || "")
          )
      if (refusal) {
        return json({
          status: "OK",
          data: [
            {
              success: false,
              reason: refusal,
              message: refusal,
              reference_number: "",
              customer_reference_number: String(consignment?.customer_reference_number || ""),
              event_description: "",
            },
          ],
        })
      }
      const awb = `B2BSTUB${String(s.next++).padStart(6, "0")}`
      return json({
        status: "OK",
        data: [
          {
            success: true,
            reference_number: awb,
            courier_partner: "",
            courier_account: "",
            courier_partner_reference_number: "",
            chargeable_weight: Number(consignment?.weight) || 0,
            self_pickup_enabled: false,
            customer_reference_number: String(consignment?.customer_reference_number || ""),
            pieces: [{ reference_number: `${awb}001`, product_code: "" }],
            barCodeData: "",
          },
        ],
      })
    }
    if (url.includes("/shippinglabel/stream")) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/pdf" },
        arrayBuffer: async () => new TextEncoder().encode("%PDF-stub").buffer,
        text: async () => "%PDF-stub",
      } as any
    }
    if (url.includes("/consignment/cancel")) {
      const awbs: string[] = body?.AWBNo || []
      s.cancelled.push(...awbs)
      return json({
        success: true,
        status: "OK",
        successConsignments: awbs.map((awb) => ({ success: true, reference_number: awb })),
      })
    }
    if (url.includes("/authenticate")) {
      return json("stub-tracking-token")
    }
    if (url.includes("/getTrackDetails")) {
      return json({
        trackHeader: { strShipmentNo: body?.strcnno, strStatus: "Booked" },
        trackDetails: [
          { strActionDate: "01012026", strActionTime: "1000", strAction: "Booked", strOrigin: "Stub" },
        ],
      })
    }
    if (url.includes("/PincodeApiCall")) {
      return json({ ZIPCODE_RESP: [{ SERV_COD: "Y" }], SERV_LIST: [{ b2C_SERVICEABLE: "YES" }] })
    }
    return json({ success: false, message: `stub: no handler for ${url}` }, 404)
  }
}
