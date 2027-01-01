import http from "http"

/**
 * A stand-in for the India Post relay that can only give a price. It listens on
 * a port the backend is told about before it starts (INDIA_POST_API_URL), so
 * the real relay is never reached. Anything but a price is refused: nothing can
 * be booked through it.
 */
export const FAKE_INDIA_POST_KEY = "e2e-relay-key"

export async function startFakeIndiaPostPrice(port: number, priceRupees: number) {
  const calls: string[] = []
  const server = http.createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" })
      res.end(JSON.stringify(body))
    }
    req.resume()
    req.on("end", () => {
      if (req.headers["x-api-key"] !== FAKE_INDIA_POST_KEY) return send(401, { success: false, message: "no key" })
      const url = new URL(req.url!, "http://x")
      calls.push(url.pathname)
      if (url.pathname === "/api/v1/pincode-search") {
        return send(200, {
          success: true,
          data: [{ office_name: "Delivery Office", office_id: "10000002", office_type_code: "SPO", delivery_office_flag: true }],
        })
      }
      if (url.pathname.includes("tariff")) {
        return send(200, { success: true, product_code: "SP_INLAND_PARCEL", chargeable_weight: 1500, final_amount: priceRupees, currency: "INR" })
      }
      return send(404, { success: false, message: "The e2e stand-in only gives prices." })
    })
  })
  await new Promise<void>((done, fail) => {
    server.once("error", fail)
    server.listen(port, "127.0.0.1", () => done())
  })
  return {
    calls,
    stop: () =>
      new Promise<void>((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}
