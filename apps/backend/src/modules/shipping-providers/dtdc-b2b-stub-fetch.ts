/**
 * Deterministic DTDC transport for the B2B account (`DTDC_B2B_STUB=1`).
 *
 * DTDC B2B is the same API as B2C with another customer code and key, and a
 * booking on it is a real consignment. Tests and local runs use this instead.
 * It records what was sent (customer code, service, key) so a test can prove
 * a B2B parcel went out on the B2B account and nothing else.
 *
 * Reply shapes are the ones seen live on 2026-12-21 (one booking on the B2B
 * key on PRIORITY and on Ground Express, each cancelled at once): the
 * booking's `data[0]` keys, the cancel reply, and the refusal of the
 * underscore spelling `GROUND_EXPRESS` on the live host (it wants
 * `GROUND EXPRESS`, with a space). Every value here is made up. Tracking on
 * the B2B account is still unconfirmed.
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
  /** Refuse this service on the wire, the way DTDC refuses one it will not take. */
  refuseService?: string
} = { consignments: [], apiKeys: [], cancelled: [], next: 1 }

/** DTDC's own words when it will not take a service (seen live). */
export const stubDtdcServiceRefusal = (service: string) =>
  `SERVICE TYPE '${service}' NOT APPLICABLE FOR THIS PINCODE PAIR`

export const resetDtdcB2bStub = () => {
  dtdcB2bStubState.consignments = []
  dtdcB2bStubState.apiKeys = []
  dtdcB2bStubState.cancelled = []
  dtdcB2bStubState.next = 1
  dtdcB2bStubState.refuseService = undefined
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

    if (url.includes("/consignment/softdata")) {
      const consignment = body?.consignments?.[0]
      s.consignments.push(consignment)
      s.apiKeys.push(String(init?.headers?.["api-key"] || ""))
      const service = String(consignment?.service_type_id || "")
      // Seen live: the LIVE host refuses the underscore spelling and blames the
      // pincode pair. The sandbox host is the one that takes the underscore.
      const sandboxHost = url.includes("alphademo")
      if ((service === "GROUND_EXPRESS" && !sandboxHost) || service === s.refuseService) {
        return json({
          status: "OK",
          data: [
            {
              success: false,
              reason: "INVALID_SERVICE_TYPE",
              message: stubDtdcServiceRefusal(service),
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
