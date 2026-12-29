import http from "http"

/**
 * A stand-in for our India Post relay, on 127.0.0.1. Tests must never reach
 * the real one: a booking there spends JYT's contract and can't be cancelled.
 */
export async function startFakeIndiaPostRelay() {
  const relay = {
    url: "",
    key: "relay-test-key",
    /** Every call, in order. */
    calls: [] as { path: string; query: Record<string, string>; body: any }[],
    /** Rupees, tax included. */
    price: 178,
    /** Pincodes nobody collects from. */
    noPickup: new Set<string>(),
    /** How pricing answers. "hang" never does. */
    tariff: "ok" as "ok" | "refused" | "down" | "hang" | "zero",
    book: "ok" as "ok" | "refused" | "cut" | "not_sent" | "gateway" | "silent" | "not_enabled",
    /** What the booking answer says it cost; null = the price quoted. */
    charged: null as number | null,
    label: true,
    tracking: null as null | Record<string, { event: string; at: string; rts?: boolean }[]>,
    booked: [] as any[],
    count: (part: string) => relay.calls.filter((c) => c.path.includes(part)).length,
    reset() {
      Object.assign(relay, { calls: [], price: 178, noPickup: new Set(), tariff: "ok", book: "ok" })
      Object.assign(relay, { charged: null, label: true, tracking: null, booked: [] })
    },
    stop: () =>
      new Promise((r) => {
        server.close(r)
        server.closeAllConnections()
      }),
  }
  const server = http.createServer((req, res) => {
    const send = (status: number, body: any) => {
      res.writeHead(status, { "content-type": "application/json" })
      res.end(JSON.stringify(body))
    }
    const refuse = (status: number, sent: boolean) => send(status, { success: false, relay: true, sent, message: "relay" })
    let raw = ""
    req.on("data", (c) => (raw += c))
    req.on("end", () => {
      if (req.headers["x-api-key"] !== relay.key) return refuse(401, false)
      const url = new URL(req.url!, "http://x")
      const query = Object.fromEntries(url.searchParams)
      const body = raw ? JSON.parse(raw) : null
      relay.calls.push({ path: url.pathname, query, body })
      if (url.pathname === "/api/v1/pincode-search") {
        return send(200, {
          success: true,
          data: [
            { office_name: "Head Office", office_id: "10000001", office_type_code: "HPO", delivery_office_flag: false },
            {
              office_name: "Delivery Office",
              office_id: "10000002",
              office_type_code: relay.noPickup.has(query.pincode) ? "BPO" : "SPO",
              delivery_office_flag: true,
            },
          ],
        })
      }
      if (url.pathname.includes("tariff")) {
        if (relay.tariff === "hang") return
        if (relay.tariff === "down") return refuse(503, false)
        if (relay.tariff === "refused") return send(422, { success: false, error: "No service on this route" })
        return send(200, {
          success: true,
          product_code: "SP_INLAND_PARCEL",
          chargeable_weight: 1200,
          final_amount: relay.tariff === "zero" ? 0 : relay.price,
          currency: "INR",
        })
      }
      if (url.pathname.startsWith("/api/process-articles/")) {
        const article = body.articles[0]
        if (relay.book === "not_sent") return refuse(503, false)
        if (relay.book === "gateway") return refuse(504, true)
        if (relay.book === "not_enabled") return send(403, { message: "You are not authorized to access this API" })
        if (relay.book === "refused") {
          return send(200, {
            success: true,
            valid_articles: [],
            error_articles: [{ barcode_no: article.barcode_no, errors: ["Receiver pincode is not served"] }],
          })
        }
        relay.booked.push(article)
        if (relay.book === "cut") return req.socket.destroy()
        if (relay.book === "silent") return send(200, { success: true, valid_articles: [], error_articles: [] })
        return send(200, {
          success: true,
          valid_articles: [{ barcode_no: article.barcode_no, calculated_tariff: relay.charged ?? relay.price }],
          error_articles: [],
        })
      }
      if (url.pathname === "/api/v1/label/create/domestic") {
        if (!relay.label) return send(400, { success: false, message: "no label" })
        res.writeHead(200, { "content-type": "application/pdf" })
        return res.end("%PDF-1.4 test")
      }
      if (url.pathname === "/api/v1/tracking/bulk") {
        if (!relay.tracking) return send(403, { message: "You are not authorized to access this API" })
        return send(200, {
          success: true,
          data: body.bulk.filter((n: string) => relay.tracking![n]).map((n: string) => ({
            booking_details: { article_number: n },
            tracking_details: relay.tracking![n].map((e) => ({
              date: e.at,
              time: e.at.slice(11, 19),
              event: e.event,
              office: "Test S.O",
              rts: e.rts ?? false,
            })),
            del_status: { del_status: "not delivered" },
          })),
        })
      }
      return refuse(404, false)
    })
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
  relay.url = `http://127.0.0.1:${(server.address() as any).port}`
  return relay
}
