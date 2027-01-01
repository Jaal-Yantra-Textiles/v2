import Handlebars from "handlebars"

import { PartnerOrderLinkCancelSchema, PartnerOrderLinkShipSchema } from "../../api/partners/order-links/validators"
import { bookInventoryOrderShipmentAsPartner } from "../inventory-order-partner-shipment"
import {
  linkShipLimiter,
  partnerOrderLinkShipClosed,
  partnerOrderLinkShipRateLimit,
  shipOrderViaLink,
  PARTNER_ORDER_EMAIL_TEMPLATE,
  hashPartnerOrderToken,
  mintPartnerOrderToken,
  partnerOrderLinkCan,
  partnerOrderLinkState,
  partnerOrderLinkUrl,
  partnerOrderRef,
} from "../partner-order-link"

jest.mock("../inventory-order-partner-shipment", () => ({
  ...jest.requireActual("../inventory-order-partner-shipment"),
  bookInventoryOrderShipmentAsPartner: jest.fn(),
}))
jest.mock("../../workflows/inventory_orders/lib/record-inventory-order-activity", () => ({
  recordInventoryOrderActivity: jest.fn(async () => undefined),
}))
const book = bookInventoryOrderShipmentAsPartner as jest.Mock

/** The email as a reader sees it: tags out, entities back, one space between things. */
const text = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()

const data = {
  partner_name: "Test Weavers",
  order_ref: "AB12CD",
  lines: [
    { title: "Test cotton", amount: "10 m @ ₹300/m" },
    { title: "Test silk", amount: "4 m @ ₹900/m" },
  ],
  total: "₹6,600",
  place: "Test Warehouse, 1 Example Road, Testpur 000000",
  order_url: "https://portal.example/order-link/tok",
  confirm_url: "https://portal.example/order-link/tok?action=confirm",
  cancel_url: "https://portal.example/order-link/tok?action=cancel",
  ship_url: "https://portal.example/order-link/tok?action=ship",
  current_year: "2027",
}

describe("the order email to a partner", () => {
  it("says exactly the approved words", () => {
    expect(Handlebars.compile(PARTNER_ORDER_EMAIL_TEMPLATE.subject)(data)).toBe("New order from Jaal Yantra Textiles: AB12CD")
    expect(text(Handlebars.compile(PARTNER_ORDER_EMAIL_TEMPLATE.html_content)(data))).toBe(
      "Hello Test Weavers, " +
        "We would like to order these from you: " +
        "Test cotton 10 m @ ₹300/m Test silk 4 m @ ₹900/m " +
        "Total: ₹6,600. " +
        "Deliver to: Test Warehouse, 1 Example Road, Testpur 000000. " +
        "Open this order Confirm Cancel Ship " +
        // "and send us your bill" is out (founder, 2027-01-01). "and book the courier" is
        // PROPOSED, not approved: it replaces "add the courier and tracking number".
        "On that page you can confirm the order, tell us what you cannot supply, and book the courier. You do not need to sign in. " +
        "You can also just reply to this email. Your reply reaches us and is saved with this order. " +
        "You can use the Jaal Yantra app or the partner website for the same things, but it is fine to coordinate here. " +
        "Jaal Yantra Textiles · 2027"
    )
  })

  it("has four links, each to the order's own page, and none of them an action by itself", () => {
    const html = Handlebars.compile(PARTNER_ORDER_EMAIL_TEMPLATE.html_content)(data)
    const hrefs = Array.from(html.matchAll(/href="([^"]+)"/g)).map((m) => m[1].replace(/&#x3D;/g, "="))
    expect(hrefs).toEqual([data.order_url, data.confirm_url, data.cancel_url, data.ship_url])
    // A link in an email is a GET. The API under it has no GET that acts: the
    // pages are portal pages, never /partners/order-links/…/confirm.
    for (const h of hrefs) expect(h).not.toMatch(/\/partners\/order-links\//)
    expect(html).not.toMatch(/<form/i)
  })

  it("leaves the total and the place out when there is none (a sample has no price)", () => {
    const t = text(Handlebars.compile(PARTNER_ORDER_EMAIL_TEMPLATE.html_content)({ ...data, total: "", place: "" }))
    expect(t).not.toContain("Total:")
    expect(t).not.toContain("Deliver to:")
  })
})

describe("the private link", () => {
  it("is 32 random bytes, stored only as its hash", () => {
    const a = mintPartnerOrderToken()
    const b = mintPartnerOrderToken()
    expect(Buffer.from(a.raw, "base64url")).toHaveLength(32)
    expect(a.raw).not.toBe(b.raw)
    expect(a.hash).toBe(hashPartnerOrderToken(a.raw))
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(a.hash).not.toContain(a.raw)
  })

  it("opens the portal page; the action only says what to show", () => {
    const before = process.env.PARTNER_PORTAL_URL
    process.env.PARTNER_PORTAL_URL = "https://portal.example/"
    try {
      expect(partnerOrderLinkUrl("abc")).toBe("https://portal.example/order-link/abc")
      expect(partnerOrderLinkUrl("abc", "ship")).toBe("https://portal.example/order-link/abc?action=ship")
    } finally {
      if (before === undefined) delete process.env.PARTNER_PORTAL_URL
      else process.env.PARTNER_PORTAL_URL = before
    }
  })

  it("is dead once revoked, at its last moment, and without an end date", () => {
    const now = new Date("2027-01-10T00:00:00Z")
    expect(partnerOrderLinkState({ expires_at: "2027-01-10T00:00:01Z" }, now)).toBe("live")
    expect(partnerOrderLinkState({ expires_at: "2027-01-10T00:00:00Z" }, now)).toBe("expired")
    expect(partnerOrderLinkState({ expires_at: "2026-12-01T00:00:00Z" }, now)).toBe("expired")
    expect(partnerOrderLinkState({ expires_at: null }, now)).toBe("expired")
    expect(partnerOrderLinkState({ expires_at: "2027-02-01T00:00:00Z", revoked_at: "2027-01-01T00:00:00Z" }, now)).toBe("revoked")
  })

  it("allows confirm and cancel only before the order is confirmed, ship only after", () => {
    expect(partnerOrderLinkCan("Pending")).toEqual({ confirm: true, cancel: true, ship: false })
    expect(partnerOrderLinkCan("Processing")).toEqual({ confirm: false, cancel: false, ship: true })
    expect(partnerOrderLinkCan("Shipped")).toEqual({ confirm: false, cancel: false, ship: true })
    for (const s of ["Delivered", "Cancelled", "", "anything"]) expect(partnerOrderLinkCan(s)).toEqual({ confirm: false, cancel: false, ship: false })
  })

  it("closes Ship before Confirm, once the link has booked, and once the order has any booking", () => {
    expect(partnerOrderLinkShipClosed("Pending", {}, 0)).toBe("confirm_first")
    expect(partnerOrderLinkShipClosed("Processing", {}, 0)).toBeNull()
    expect(partnerOrderLinkShipClosed("Processing", { ship_claimed_at: new Date() }, 0)).toBe("booked")
    expect(partnerOrderLinkShipClosed("Processing", {}, 1)).toBe("booked")
    expect(partnerOrderLinkShipClosed("Delivered", {}, 0)).toBe("not_now")
    expect(partnerOrderLinkCan("Processing", { ship_claimed_at: "2027-01-02T00:00:00Z" }, 0).ship).toBe(false)
    expect(partnerOrderLinkCan("Shipped", {}, 2).ship).toBe(false)
  })

  it("carries the same order number as the WhatsApp message", () => {
    expect(partnerOrderRef("inv_order_01FAKE0000000000000ab12cd")).toBe("AB12CD")
  })
})

describe("Ship from the link: a courier on JYT's account", () => {
  const SHIP = { carrier: "india_post", weight_grams: 800, confirmed: true as const }

  it("takes the form's fields only, and only with the summary confirmed", () => {
    const yes = (b: unknown) => PartnerOrderLinkShipSchema.safeParse(b).success
    expect(yes(SHIP)).toBe(true)
    expect(yes({ ...SHIP, dimensions_cm: { length: 30, breadth: 20, height: 10 }, pickup_date: "2027-01-05", pickup_time: "14:00", declared_value: 4000, eway_bill: "123456789012", preferred_courier_id: 7, notes: "fragile" })).toBe(true)
    expect(yes({ carrier: "india_post", weight_grams: 800 })).toBe(false)
    expect(yes({ ...SHIP, confirmed: false })).toBe(false)
    expect(yes({ ...SHIP, confirmed: "true" })).toBe(false)
    expect(yes({ ...SHIP, carrier: " " })).toBe(false)
    expect(yes({ confirmed: true })).toBe(false)
    // The portal's own checks still apply to each field…
    expect(yes({ ...SHIP, weight_grams: 0 })).toBe(false)
    expect(yes({ ...SHIP, pickup_date: "tomorrow" })).toBe(false)
    expect(yes({ ...SHIP, declared_value: -1 })).toBe(false)
    // A link is open to whoever holds it: the numbers stay within what a parcel can be.
    expect(yes({ ...SHIP, weight_grams: 1_000_000 })).toBe(true)
    expect(yes({ ...SHIP, weight_grams: 1_000_001 })).toBe(false)
    expect(yes({ ...SHIP, dimensions_cm: { length: 500, breadth: 500, height: 500 } })).toBe(true)
    expect(yes({ ...SHIP, dimensions_cm: { length: 501 } })).toBe(false)
    expect(yes({ ...SHIP, dimensions_cm: { length: 30, width: 20 } })).toBe(false)
    expect(yes({ ...SHIP, declared_value: 10_000_001 })).toBe(false)
    expect(yes({ ...SHIP, preferred_courier_id: "x".repeat(41) })).toBe(false)
    expect(yes({ ...SHIP, preferred_courier_id: "dtdc-b2b" })).toBe(true)
    // Text the database cannot hold is refused before anything is taken or booked.
    for (const field of ["carrier", "notes", "eway_bill", "preferred_courier_id"]) expect(yes({ ...SHIP, [field]: "a\u0000b" })).toBe(false)
    expect(PartnerOrderLinkCancelSchema.safeParse({ reason: "no\u0000cotton" }).success).toBe(false)
    expect(PartnerOrderLinkCancelSchema.safeParse({ reason: " No cotton\nthis month " }).data).toEqual({ reason: "No cotton\nthis month" })
    // …and what the form does not have is refused, not ignored.
    for (const extra of [{ pickup_stock_location_id: "sloc_01FAKE" }, { delivered_quantities: {} }, { cod_amount: 100 }, { freight_mode: "fod" }, { billing_address: {} }, { insurance: true }, { anything: 1 }]) {
      expect(yes({ ...SHIP, ...extra })).toBe(false)
    }
  })

  /** One confirmed order of partner_01FAKE with one link, in memory. */
  const world = (over: { status?: string; shipments?: any[]; link?: Record<string, any> } = {}) => {
    const row: Record<string, any> = {
      id: "iolink_01FAKE",
      inventory_order_id: "inv_order_01FAKE",
      partner_id: "partner_01FAKE",
      expires_at: new Date("2027-02-01T00:00:00Z"),
      revoked_at: null,
      deleted_at: null,
      ship_claimed_at: null,
      shipment_id: null,
      ...over.link,
    }
    const shipments = over.shipments ?? []
    const pg = () => {
      const conds: ((r: any) => boolean)[] = []
      const b: any = {
        where: (o: Record<string, any>) => (conds.push((r) => Object.entries(o).every(([k, v]) => r[k] === v)), b),
        whereNull: (k: string) => (conds.push((r) => r[k] == null), b),
        update: async (patch: Record<string, any>) => (conds.every((c) => c(row)) ? (Object.assign(row, patch), 1) : 0),
      }
      return b
    }
    const query = {
      graph: async ({ entity }: any) =>
        entity === "inventory_orders"
          ? { data: [{ id: row.inventory_order_id, status: over.status ?? "Processing", partner: { id: "partner_01FAKE" }, orderlines: [{ quantity: 10, price: 300, material_name: "Test cotton" }], inventory_shipments: shipments }] }
          : entity === "partners"
            ? { data: [{ id: "partner_01FAKE", admins: [{ email: "asha@example.com" }] }] }
            : { data: [] },
    }
    const container = { resolve: (key: string) => (key === "query" ? query : key === "__pg_connection__" ? pg : {}) }
    return { row, container, shipments }
  }
  const now = new Date("2027-01-10T00:00:00Z")

  beforeEach(() => book.mockReset())

  it("takes the link's one Ship BEFORE the courier is asked, and books through the portal's function", async () => {
    const w = world()
    book.mockImplementation(async () => {
      // At the moment of booking the Ship is already taken: a second press finds it so.
      expect(w.row.ship_claimed_at).toEqual(now)
      return { status: 200, body: { shipment: { id: "ship_01FAKE", carrier: "india_post" } } }
    })
    const out = await shipOrderViaLink(w.container, w.row, { ...SHIP, notes: "fragile" }, now)
    expect(out.shipment.id).toBe("ship_01FAKE")
    expect(book).toHaveBeenCalledTimes(1)
    expect(book.mock.calls[0][1]).toEqual({
      orderId: "inv_order_01FAKE",
      partnerId: "partner_01FAKE",
      actingEmail: "asha@example.com",
      // `confirmed` is the page's, not the courier's; nothing else is added.
      body: { carrier: "india_post", weight_grams: 800, notes: "fragile" },
    })
    expect(w.row.shipment_id).toBe("ship_01FAKE")
  })

  it("books nothing a second time: two presses at once, a reload, a replay", async () => {
    const w = world()
    book.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20))
      return { status: 200, body: { shipment: { id: "ship_01FAKE", carrier: "india_post" } } }
    })
    // Both presses read the same fresh link row, as two requests at once do.
    const settled = await Promise.allSettled([shipOrderViaLink(w.container, { ...w.row }, SHIP, now), shipOrderViaLink(w.container, { ...w.row }, SHIP, now)])
    expect(settled.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"])
    expect((settled.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message).toBe("A courier is already booked for this order.")
    await expect(shipOrderViaLink(w.container, { ...w.row }, SHIP, now)).rejects.toThrow("A courier is already booked for this order.")
    expect(book).toHaveBeenCalledTimes(1)
  })

  it("books nothing before Confirm, with a booking already on the order, without the summary, or on a dead link", async () => {
    const tries: [ReturnType<typeof world>, any, string][] = [
      [world({ status: "Pending" }), SHIP, "Please confirm the order first."],
      [world({ status: "Delivered" }), SHIP, "This order can no longer be shipped here."],
      [world({ shipments: [{ id: "ship_01OLD", carrier: "delhivery", awb: "TEST0001", status: "in_transit" }] }), SHIP, "A courier is already booked for this order."],
      [world(), { carrier: "india_post", weight_grams: 800 }, "Please check the summary and confirm the booking."],
      [world({ link: { expires_at: new Date("2027-01-09T00:00:00Z") } }), SHIP, "This link has expired."],
      [world({ link: { revoked_at: new Date("2027-01-02T00:00:00Z") } }), SHIP, "This link no longer works."],
      [world({ link: { partner_id: "partner_01OTHER" } }), SHIP, "This link no longer works."],
    ]
    for (const [w, body, words] of tries) {
      await expect(shipOrderViaLink(w.container, w.row, body, now)).rejects.toThrow(words)
      expect(w.row.ship_claimed_at).toBeNull()
    }
    expect(book).not.toHaveBeenCalled()
  })

  it("gives the Ship back after a clean refusal, and keeps it after a crash (the courier may have booked)", async () => {
    const refused = world()
    book.mockResolvedValueOnce({ status: 400, body: { message: "The pincode is not served." } })
    await expect(shipOrderViaLink(refused.container, refused.row, SHIP, now)).rejects.toThrow("The pincode is not served.")
    expect(refused.row.ship_claimed_at).toBeNull()

    const crashed = world()
    book.mockRejectedValueOnce(new Error("socket hang up"))
    await expect(shipOrderViaLink(crashed.container, crashed.row, SHIP, now)).rejects.toThrow("socket hang up")
    expect(crashed.row.ship_claimed_at).toEqual(now)
    book.mockResolvedValue({ status: 200, body: { shipment: { id: "ship_01FAKE" } } })
    await expect(shipOrderViaLink(crashed.container, { ...crashed.row }, SHIP, now)).rejects.toThrow("A courier is already booked for this order.")
    expect(book).toHaveBeenCalledTimes(2)
  })

  it("lets one link try five times in ten minutes, whatever it sends", () => {
    linkShipLimiter.reset()
    const hit = (token: string) => {
      const res: any = { code: 200, headers: {} as Record<string, string>, setHeader: (k: string, v: string) => (res.headers[k] = v), status: (c: number) => ((res.code = c), res), json: () => res }
      let passed = false
      partnerOrderLinkShipRateLimit({ params: { token }, headers: { "x-forwarded-for": `198.51.100.${token.length}` } }, res, () => (passed = true))
      return { passed, code: res.code, retry: res.headers["Retry-After"] }
    }
    for (let i = 0; i < 5; i++) expect(hit("token-one").passed).toBe(true)
    const sixth = hit("token-one")
    expect([sixth.passed, sixth.code]).toEqual([false, 429])
    expect(Number(sixth.retry)).toBeGreaterThan(0)
    // Another link is not slowed by this one.
    expect(hit("token-two-x").passed).toBe(true)
    linkShipLimiter.reset()
  })
})
