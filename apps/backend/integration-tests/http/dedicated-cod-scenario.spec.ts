/**
 * Cash on delivery for a partner on their own server, from checkout to payout.
 *
 * One process plays both sides: it runs as the partner's server (profile
 * `store`), and a small proxy stands in for JYT, switching the profile off only
 * while it passes a signed link call on. Delhivery is the in-process stub, and
 * records whose account every call was made on.
 */
import http from "node:http"
import type { AddressInfo } from "node:net"

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { dedicatedWorld, resetDedicatedEnv, startNet, type Net } from "../helpers/dedicated-server-world"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { linkRequest } from "../../src/lib/jyt-link"
import { listSellerRemainders } from "../../src/lib/jyt-link-seller-payouts"
import { syncLinkCodTracking } from "../../src/lib/jyt-link-shipping"
import { JYT_LINK_MODULE } from "../../src/modules/jyt_link"
import { delhiveryStubState, resetDelhiveryStub } from "../../src/modules/shipping-providers/delhivery/stub-fetch"

jest.setTimeout(300 * 1000)

const JYT = "jyt-invented-token-0000"
const OWN = "own-invented-token-1111"
const ENV: Record<string, string> = {
  DELHIVERY_STUB: "1", DELHIVERY_API_TOKEN: JYT, PARTNER_EMAIL_VERIFICATION: "false", COD_COURIER_MAX_ORDER_TOTAL_INR: "100000",
}
const PIN = "411001"
const NO_COD_PIN = "799998"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const saved: Record<string, string | undefined> = {}
  let net: Net
  let w: Awaited<ReturnType<typeof dedicatedWorld>>
  let seed: QuoteFixture
  let jyt: { url: string; mode: "up" | "down"; paths: string[]; close: () => Promise<void> }

  const startJyt = async () => {
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (c) => chunks.push(c))
      req.on("end", async () => {
        jyt.paths.push(String(req.url))
        if (jyt.mode === "down") {
          res.statusCode = 502
          return res.end("bad gateway")
        }
        const profile = process.env.JYT_INSTANCE_PROFILE
        delete process.env.JYT_INSTANCE_PROFILE
        try {
          const out = await fetch(`${api.defaults.baseURL}${req.url}`, {
            method: req.method,
            headers: { authorization: String(req.headers.authorization), "content-type": "application/json" },
            body: chunks.length ? Buffer.concat(chunks) : undefined,
          })
          res.statusCode = out.status
          res.setHeader("content-type", "application/json")
          res.end(await out.text())
        } finally {
          if (profile !== undefined) process.env.JYT_INSTANCE_PROFILE = profile
        }
      })
    })
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
    jyt = {
      url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      mode: "up",
      paths: [],
      close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()) }),
    }
  }

  beforeEach(async () => {
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k]
      process.env[k] = v
    }
    net = await startNet()
    await startJyt()
    w = await dedicatedWorld(api, getContainer(), net)
    seed = await setupQuoteFixture(api, getContainer)
    // The shop's partner is the one JYT knows by this server's key.
    w.registry({ partner_id: seed.partnerId })
    process.env.JYT_LINK_PARTNER_ID = seed.partnerId
    process.env.JYT_LINK_URL = jyt.url
    await phone("9800000000")
    await api.post("/partners/providers", { category: "shipping", provider: "delhivery", api_key: OWN, mode: "live" }, partner())
    resetDelhiveryStub()
    process.env.JYT_INSTANCE_PROFILE = "store"
  })
  afterEach(async () => {
    for (const k of Object.keys(ENV)) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
    resetDedicatedEnv()
    await jyt.close()
    await net.close()
  })

  const partner = () => ({ headers: seed.headers })
  const store = () => ({ headers: { "x-publishable-api-key": seed.publishableKey } })
  const tried = (p: Promise<any>) => p.then((r) => r, (e: any) => { if (!e.response) throw e; return e.response })
  const phone = async (value: string | null) => {
    const { address } = await (getContainer().resolve(Modules.STOCK_LOCATION) as any).retrieveStockLocation(seed.locationId, { relations: ["address"] })
    await (getContainer().resolve(Modules.STOCK_LOCATION) as any).updateStockLocations(seed.locationId, {
      address: { address_1: address.address_1, city: address.city, province: address.province, postal_code: address.postal_code, country_code: address.country_code, phone: value },
    })
  }
  const link = () => getContainer().resolve(JYT_LINK_MODULE) as any
  const parcels = () => link().listLinkShipments({ partner_id: seed.partnerId })
  const tokens = () => [...new Set(delhiveryStubState.tokens)]
  const graph = async (entity: string, fields: string[], id: string) =>
    (await (getContainer().resolve(ContainerRegistrationKeys.QUERY) as any).graph({ entity, fields, filters: { id } })).data[0]

  /** A buyer checks out with cash. */
  const buyWithCash = async (pin = PIN) => {
    const cart = (await api.post("/store/carts", {
      region_id: seed.regionId, email: "buyer@jaalyantra.test", items: [{ variant_id: seed.variantA.id, quantity: 1 }],
      shipping_address: { first_name: "Asha", last_name: "Buyer", address_1: "2 Invented Road", city: "Pune", province: "MH", postal_code: pin, country_code: "in", phone: "+919800000001" },
    }, store())).data.cart
    await api.post(`/store/carts/${cart.id}/shipping-methods`, { option_id: seed.shippingOptionId }, store())
    const pc = (await api.post("/store/payment-collections", { cart_id: cart.id }, store())).data.payment_collection.id
    await tried(api.post(`/store/payment-collections/${pc}/payment-sessions`, { provider_id: "pp_system_default" }, store()))
    const res = await tried(api.post(`/store/carts/${cart.id}/complete`, {}, store()))
    return res.data?.type === "order" ? (res.data.order.id as string) : null
  }
  const placed = async () => {
    const id = (await buyWithCash())!
    expect(id).toBeTruthy()
    for (let i = 0; i < 50; i++) {
      if ((await graph("order", ["metadata"], id)).metadata?.payment_mode === "cod") return id
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error("the order was never marked cash on delivery")
  }
  const label = (id: string, carrier = "delhivery") => tried(api.post(`/partners/orders/${id}/shiprocket-label`, { carrier }, partner()))
  const parcelOf = async (id: string) => (await graph("order", ["fulfillments.*"], id)).fulfillments.find((f: any) => !f.canceled_at)

  describe("cash on delivery from a dedicated server", () => {
    it("checkout → JYT's Delhivery → delivered → JYT owes the partner, once", async () => {
      const id = await placed()
      const total = Number((await graph("order", ["total"], id)).total)
      resetDelhiveryStub()

      // Even when another courier is picked.
      expect((await label(id, "shiprocket")).status).toBe(200)
      expect(tokens()).toEqual([JYT])
      const f = await parcelOf(id)
      expect(f.data).toMatchObject({ waybill: "STUBWBN123", via: "jyt-link", carrier: "delhivery" })
      const [row] = await parcels()
      expect(row).toMatchObject({ partner_id: seed.partnerId, awb: "STUBWBN123", status: "booked", reference_id: f.id })
      expect(Number(row.cod_amount)).toBe(total)
      expect(f.data.jyt_link_shipment_id).toBe(row.id)

      // Asked again for the same parcel: the same parcel.
      await label(id)
      expect(await parcels()).toHaveLength(1)
      // Label and tracking go to JYT as well.
      await api.get(`/partners/orders/${id}/fulfillments/${f.id}/tracking`, partner())
      await api.get(`/partners/orders/${id}/fulfillments/${f.id}/label`, partner())
      expect(tokens()).toEqual([JYT])

      const owed = async (now?: Date) =>
        (await listSellerRemainders(getContainer(), seed.partnerId, { includeAll: true, now } as any)).payments.filter((p: any) => p.kind === "cod")
      expect(await owed()).toEqual([]) // on the way: no cash yet
      expect(await syncLinkCodTracking(getContainer())).toMatchObject({ checked: 1, delivered: 0 })

      await link().updateLinkShipments({ id: row.id, delivered_at: new Date(Date.now() - 2 * 86_400_000) })
      expect(await owed()).toEqual([expect.objectContaining({ txnid: row.id, paid: total, gateway_fee: 0, status: "hold" })])
      await link().updateLinkShipments({ id: row.id, delivered_at: new Date(Date.now() - 8 * 86_400_000) })
      expect(await owed()).toEqual([expect.objectContaining({ txnid: row.id, owed: total, status: "payable" })])

      delete process.env.JYT_INSTANCE_PROFILE // staff, on JYT
      const pay = (partnerId: string, body = {}) =>
        tried(api.post(`/admin/partners/${partnerId}/link-payments/payout`, { txnids: [row.id], reference: "INVENTED-UTR", ...body }, w.admin))
      expect((await pay(w.other.id)).status).toBeGreaterThanOrEqual(400)
      expect((await pay(seed.partnerId)).status).toBe(201)
      expect((await pay(seed.partnerId)).status).toBeGreaterThanOrEqual(400)
      expect(await owed()).toEqual([expect.objectContaining({ status: "paid", owed: 0, paid_on: total, payout_ref: "INVENTED-UTR" })])
    })

    it("a failed link books nothing anywhere; working again, one parcel", async () => {
      const id = await placed()
      resetDelhiveryStub()
      jyt.mode = "down"
      const res = await label(id)
      expect([res.status, res.data.message]).toEqual([400, expect.stringMatching(/nothing was booked on your own courier account/)])
      const key = process.env.JYT_LINK_PRIVATE_KEY
      delete process.env.JYT_LINK_PRIVATE_KEY
      expect((await label(id)).data.message).toMatch(/isn't connected to JYT/)
      expect([tokens(), await parcels()]).toEqual([[], []])

      process.env.JYT_LINK_PRIVATE_KEY = key
      jyt.mode = "up"
      expect((await label(id)).status).toBe(200)
      expect(tokens()).toEqual([JYT])
      expect(await parcels()).toHaveLength(1)

      // Cancelled at JYT, so nothing is owed for it.
      const f = await parcelOf(id)
      await api.post(`/partners/orders/${id}/fulfillments/${f.id}/cancel`, {}, partner())
      expect((await parcels())[0].status).toBe("canceled")
      expect(tokens()).toEqual([JYT])
    })

    it("no working link, no phone at the ship-from, or a PIN without cash: checkout takes no cash", async () => {
      const cod = async (pin = PIN) =>
        (await api.get(`/store/delivery-check?country_code=in&postal_code=${pin}`, store())).data
      jyt.mode = "down"
      expect((await cod()).cod_available).not.toBe(true)
      expect(await buyWithCash()).toBeNull()
      jyt.mode = "up"
      expect((await cod()).cod_available).toBe(true)
      expect(await buyWithCash(NO_COD_PIN)).toBeNull()
      await phone(null)
      expect(await buyWithCash()).toBeNull()
      await phone("9800000000")
      const audience = process.env.JYT_INSTANCE_AUDIENCE
      delete process.env.JYT_INSTANCE_AUDIENCE
      expect(await buyWithCash()).toBeNull()
      expect((await cod()).cod_available).toBe(false)
      process.env.JYT_INSTANCE_AUDIENCE = audience
      // The partner's own account was never asked about cash.
      expect(jyt.paths.some((p) => p.startsWith("/link/shipping/cod"))).toBe(true)
      expect(await buyWithCash()).toBeTruthy()
    })

    it("the Payments row says JYT, and says when JYT is silent", async () => {
      const cash = async () => {
        const { data } = await api.get("/partners/providers", partner())
        return data.categories.find((c: any) => c.category === "payment").methods.filter((m: any) => m.kind === "cash" || /cash/i.test(m.name))
      }
      expect(await cash()).toEqual([expect.objectContaining({ owner: "jyt", ready: true })])
      jyt.mode = "down"
      expect(await cash()).toEqual([expect.objectContaining({ owner: "jyt", ready: false, reason: "no_answer" })])
      delete process.env.JYT_LINK_PRIVATE_KEY
      expect(await cash()).toEqual([])
    })

    it("over the link: another partner's parcel, cash on another courier, made-up fields", async () => {
      const id = await placed()
      await label(id)
      const { awb } = (await parcels())[0]
      const book = {
        carrier: "delhivery", reference_id: "ful_invented", weight_grams: 400, payment_mode: "cod", cod_amount: 500,
        to: { name: "Asha", phone: "9800000001", address_1: "2 Invented Road", city: "Pune", state: "MH", pincode: PIN },
        items: [{ name: "Stole", quantity: 1, unit_price: 500 }],
      }
      const answer = (path: string, body?: any) => linkRequest(path, body ? { body } : {}).then(() => 200, (e: any) => e.status)
      expect(await answer("/link/shipping/book", { ...book, carrier: "shiprocket" })).toBe(400)
      expect(await answer("/link/shipping/book", { ...book, cod_amount: undefined })).toBe(400)
      expect(await answer("/link/shipping/book", { ...book, partner_id: w.other.id })).toBe(400)
      expect(await parcels()).toHaveLength(1)

      w.speakAs("other")
      process.env.JYT_LINK_URL = jyt.url
      expect(await answer(`/link/shipping/track/${awb}`)).toBe(404)
      expect(await answer("/link/shipping/cancel", { awb })).toBe(404)
      expect(await answer("/link/shipping/pickup", { awb, pickup_date: "2026-12-31", pickup_time: "14:00" })).toBe(404)
      expect((await parcels())[0].status).toBe("booked")
      expect((await tried(api.get("/link/shipping/cod"))).status).toBeGreaterThanOrEqual(401)
    })
  })
})
