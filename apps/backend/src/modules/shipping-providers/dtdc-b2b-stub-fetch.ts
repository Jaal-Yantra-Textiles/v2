/**
 * Deterministic DTDC transport for the B2B account (`DTDC_B2B_STUB=1`).
 *
 * DTDC B2B is the same API as B2C with another customer code and key, and a
 * booking on it is a real consignment. Tests and local runs use this instead.
 * It records what was sent (customer code, service, key) so a test can prove
 * a B2B parcel went out on the B2B account and nothing else.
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
} = { consignments: [], apiKeys: [], cancelled: [], next: 1 }

export const resetDtdcB2bStub = () => {
  dtdcB2bStubState.consignments = []
  dtdcB2bStubState.apiKeys = []
  dtdcB2bStubState.cancelled = []
  dtdcB2bStubState.next = 1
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
      return json({
        status: "OK",
        data: [{ success: true, reference_number: `B2BSTUB${String(s.next++).padStart(6, "0")}` }],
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
      s.cancelled.push(...(body?.AWBNo || []))
      return json({ success: true, status: "OK" })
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
