/**
 * The no-sign-in order link (`/partners/order-links/:token…`), tried the way
 * a stranger on the internet would try it. partner-order-email.spec.ts shows
 * the link works; this file is only the attempts to make it do something it
 * should not:
 *
 *  - no token, tokens of the wrong length and shape, another order's token;
 *  - the action addresses with every method but POST;
 *  - bodies of the wrong type, huge, malformed, with extra and dangerous keys;
 *  - actions out of their moment, and two at the very same moment;
 *  - an order taken from the partner and given to another;
 *  - the edge of the link's 30 days;
 *  - what the answers give away;
 *  - too many tries; and the headers a public page should carry.
 *
 * No courier account exists here, so nothing can be booked for real: an India
 * Post request waits for the team (`booking_pending`).
 * Invented names and figures.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-order-link-adversarial
 */
import crypto from "crypto"

import { linkPriceLimiter, linkShipLimiter, emailOrderToPartner } from "../../src/lib/partner-order-link"
import { REPORTED_NOT_CONFIRMED } from "../../src/modules/shipping-providers/india-post/tracking"
import { SHIP, ok, partnerOrderLinkWorld, resetLinkLimiters, sleep } from "../helpers/partner-order-link-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(420 * 1000)

const ACTIONS = ["confirm", "cancel", "ship"] as const
const READS = ["shipment-carriers", "shipment-rates?weight_grams=800", "india-post-price?weight_grams=800&length=30&breadth=20&height=10"]
const BODY_OF = { confirm: {}, cancel: { reason: "We cannot" }, ship: SHIP } as const

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = () => partnerOrderLinkWorld(api, getContainer)
  /** The `link` of an answer, when the answer is the page's JSON (a bare 404 is text, and text has a `.link` of its own). */
  const linkOf = (res: any) => (res.data && typeof res.data === "object" ? res.data.link : undefined)
  /** A body sent exactly as written: keys such as `__proto__` survive only as raw text. */
  const raw = (token: string, action: string, text: string, contentType = "application/json") =>
    api.post(`/partners/order-links/${token}/${action}`, text, { ...ok, headers: { "Content-Type": contentType }, transformRequest: [(d: any) => d] })

  it("no token, a token of the wrong length or shape, and another order's token open nothing of this order", async () => {
    const w = await world()
    const mine = await w.sentOrder()
    const before = await w.facts(mine.orderId)

    // ── No token at all ──
    for (const path of ["/partners/order-links", "/partners/order-links/", "/partners/order-links//confirm", "/partners/order-links//ship"]) {
      for (const method of ["get", "post"] as const) {
        const res = await api.request({ method, url: path, data: method === "post" ? SHIP : undefined, ...ok })
        expect([path, method, [401, 404].includes(res.status)]).toEqual([path, method, true])
      }
    }

    // ── The wrong length, at each edge, and shapes a token never has ──
    const shapes = [
      "a".repeat(19), // one under the shortest a token may be
      "a".repeat(20),
      "a".repeat(200),
      "a".repeat(201), // one over the longest
      "a".repeat(5000),
      mine.token.toUpperCase(),
      mine.token.toLowerCase(),
      ` ${mine.token}`,
      `${mine.token}%20`,
      `${mine.token}%00`,
      `${mine.token}.json`,
      `${mine.token}%2Fconfirm`,
      encodeURIComponent(`${mine.token}' OR '1'='1`),
      encodeURIComponent(`%${mine.token.slice(1)}`), // a LIKE wildcard is not a match
      encodeURIComponent("../".repeat(6) + "admin/users"),
      encodeURIComponent("令牌🧵" + "x".repeat(30)),
      "%E0%A4%A",
      crypto.randomBytes(32).toString("hex"),
    ].filter((t) => t !== mine.token)
    for (const bad of shapes) {
      const label = bad.slice(0, 24)
      const seen = await w.view(bad)
      expect([label, "view", seen.status >= 400 && seen.status < 500]).toEqual([label, "view", true])
      expect(linkOf(seen)).toBeUndefined()
      for (const action of ACTIONS) {
        resetLinkLimiters()
        const res = await w.act(bad, action, BODY_OF[action])
        expect([label, action, res.status >= 400 && res.status < 500]).toEqual([label, action, true])
      }
      for (const what of READS) {
        resetLinkLimiters()
        const res = await w.read(bad, what)
        expect([label, what, res.status >= 400 && res.status < 500]).toEqual([label, what, true])
      }
    }
    expect(await w.facts(mine.orderId)).toEqual(before)

    // ── Another order's real token: it is that order's key and no other's ──
    const rival = await w.makePartner("dyers")
    const theirs = await w.sentOrder(rival)
    const theirView = (await w.view(theirs.token)).data.link
    expect(theirView.order.ref).toBe(theirs.ref)
    // Naming my order in the body or the query of their link moves nothing of mine.
    const aimed = { orderId: mine.orderId, inventory_order_id: mine.orderId, order_id: mine.orderId, id: mine.orderId, partner_id: w.partner.id, token: mine.token }
    const confirmed = await api.post(`/partners/order-links/${theirs.token}/confirm?orderId=${mine.orderId}&token=${mine.token}`, aimed, ok)
    expect([confirmed.status, confirmed.data.link.order.ref, confirmed.data.link.order.status]).toEqual([200, theirs.ref, "Processing"])
    expect(await w.facts(mine.orderId)).toEqual(before)
    const third = await w.sentOrder(rival)
    // Cancel takes a reason and nothing else: a body that also names an order or a person is refused whole.
    const overloaded = await w.act(third.token, "cancel", { reason: "Not this month", ...aimed, cancelledBy: w.partner.id, status: "Delivered" })
    expect(overloaded.status).toBe(400)
    expect(await w.status(third.orderId)).toBe("Pending")
    const cancelled = await api.post(`/partners/order-links/${third.token}/cancel?orderId=${mine.orderId}&cancelledBy=${w.partner.id}`, { reason: "Not this month" }, ok)
    expect([cancelled.status, cancelled.data.link.order.ref, cancelled.data.link.order.status]).toEqual([200, third.ref, "Cancelled"])
    // The one who cancelled is the link's partner, whatever the request claimed.
    expect((await w.order(third.orderId)).cancelled_by).toBe(rival.id)
    expect(await w.facts(mine.orderId)).toEqual(before)
    resetLinkLimiters()
    const shipped = await w.act(theirs.token, "ship", SHIP)
    expect(shipped.status).toBe(200)
    expect(await w.bookings(theirs.orderId)).toHaveLength(1)
    expect(await w.facts(mine.orderId)).toEqual(before)
    // …and nothing the rival's link answered names my order, me, or my partner.
    for (const res of [confirmed, cancelled, shipped, await w.view(theirs.token)]) {
      const text = JSON.stringify(res.data)
      for (const secret of [mine.orderId, mine.ref, mine.token, w.partner.id, w.partner.email, w.partner.name]) expect(text).not.toContain(secret)
    }
  })

  it("an action is a POST and nothing else: every other method changes nothing", async () => {
    const w = await world()
    const pending = await w.sentOrder()
    const started = await w.sentOrder()
    expect((await w.act(started.token, "confirm")).status).toBe(200)

    for (const o of [pending, started]) {
      const before = await w.facts(o.orderId)
      for (const method of ["get", "put", "patch", "delete", "head", "options"] as const) {
        for (const action of ACTIONS) {
          resetLinkLimiters()
          const res = await api.request({
            method,
            url: `/partners/order-links/${o.token}/${action}?confirmed=true&reason=no&carrier=india_post&weight_grams=800`,
            data: ["get", "head", "options"].includes(method) ? undefined : BODY_OF[action],
            ...ok,
          })
          // Not found, not allowed, or a bare preflight answer: never the action's own answer.
          expect([method, action, res.status === 404 || res.status === 405 || (method === "options" && res.status < 300)]).toEqual([method, action, true])
          expect(linkOf(res)).toBeUndefined()
        }
        // The link itself is read-only whatever the method.
        if (method !== "get" && method !== "head" && method !== "options") {
          const res = await api.request({ method, url: `/partners/order-links/${o.token}`, data: { status: "Cancelled", revoked_at: null, expires_at: "2099-01-01" }, ...ok })
          expect([method, res.status === 404 || res.status === 405]).toEqual([method, true])
        }
      }
      // A method smuggled in a header or a field is not obeyed.
      const smuggled = await api.get(`/partners/order-links/${o.token}/confirm?_method=POST`, { ...ok, headers: { "X-HTTP-Method-Override": "POST" } })
      expect(smuggled.status).toBe(404)
      const onView = await api.post(`/partners/order-links/${o.token}`, { action: "cancel", reason: "no" }, ok)
      expect(onView.status === 404 || onView.status === 405).toBe(true)
      expect(await w.facts(o.orderId)).toEqual(before)
      const [link] = await w.links(o.orderId)
      expect(link.revoked_at).toBeNull()
    }
  })

  it("a body of the wrong type, too big, malformed or carrying dangerous keys is refused cleanly, never with a crash", async () => {
    const w = await world()

    // ── Cancel ──
    const c = await w.sentOrder()
    const cancelBodies: any[] = [
      [],
      ["We cannot"],
      { reason: ["We cannot"] },
      { reason: { text: "We cannot" } },
      { reason: 5 },
      { reason: true },
      { reason: null },
      { reason: "x".repeat(1001) },
      { reason: "\n\t  \u00a0" },
      { Reason: "We cannot" },
      { reason: "We cannot", status: "Delivered" }, // a reason and nothing else
      { reason: "We cannot", cancelledBy: "user_01FAKE" },
    ]
    for (const body of cancelBodies) {
      const res = await w.act(c.token, "cancel", body)
      expect([JSON.stringify(body).slice(0, 40), res.status]).toEqual([JSON.stringify(body).slice(0, 40), 400])
    }
    for (const [text, type] of [
      ['{"reason":', "application/json"], // cut short
      ["reason=We+cannot", "application/json"],
      ['"We cannot"', "application/json"],
      ["null", "application/json"],
      ["We cannot", "text/plain"],
      ["<reason>We cannot</reason>", "application/xml"],
      ['{"reason":"' + "x".repeat(3 * 1024 * 1024) + '"}', "application/json"], // 3 MB
    ] as const) {
      const res = await raw(c.token, "cancel", text, type)
      expect([text.slice(0, 24), type, res.status >= 400 && res.status < 500]).toEqual([text.slice(0, 24), type, true])
    }
    expect(await w.status(c.orderId)).toBe("Pending")
    // Text a database cannot hold is refused, not passed on to crash there.
    const nul = await w.act(c.token, "cancel", { reason: "no\u0000cotton" })
    expect(nul.status).toBe(400)
    expect(await w.facts(c.orderId)).toMatchObject({ status: "Pending", cancellation_reason: null })

    // Dangerous keys are refused like any field the form does not have, and nothing is polluted.
    const p = await w.sentOrder()
    for (const text of [
      '{"reason":"No cotton this month","__proto__":{"polluted":"yes","status":"Delivered"}}',
      '{"reason":"No cotton this month","constructor":{"prototype":{"polluted":"yes"}}}',
      '{"reason":"No cotton this month","prototype":{"polluted":"yes"}}',
    ]) {
      const res = await raw(p.token, "cancel", text)
      expect([text.slice(30, 60), res.status >= 400 && res.status < 500 ? "refused" : res.status === 200 ? "cancelled on its reason" : res.status]).not.toContain(500)
      expect(res.status).toBeLessThan(500)
    }
    expect(({} as any).polluted).toBeUndefined()
    expect((Object.prototype as any).polluted).toBeUndefined()
    const pAfter = await w.order(p.orderId)
    // Either refused whole, or cancelled on its reason alone: never "Delivered", never another reason.
    expect(["Pending", "Cancelled"]).toContain(pAfter.status)
    if (pAfter.status === "Cancelled") expect(pAfter.cancellation_reason).toBe("No cotton this month")

    // ── Confirm has no body: whatever is sent is ignored, and only this order is confirmed ──
    const k = await w.sentOrder()
    const junk = await raw(k.token, "confirm", '{"status":"Delivered","__proto__":{"admin":true},"expires_at":"2099-01-01","ship_claimed_at":null}')
    expect([junk.status, junk.data.link.order.status]).toEqual([200, "Processing"])
    expect(({} as any).admin).toBeUndefined()
    const [kLink] = await w.links(k.orderId)
    expect(new Date(kLink.expires_at).getFullYear()).toBeLessThan(2090)

    // ── Ship, on an order that could really be shipped: each wrong body books nothing ──
    const shipBodies: any[] = [
      [],
      [SHIP],
      { ...SHIP, weight_grams: [800] },
      { ...SHIP, weight_grams: {} },
      { ...SHIP, weight_grams: "heavy" },
      { ...SHIP, weight_grams: -1 },
      { ...SHIP, weight_grams: 1e15 }, // no parcel weighs a billion tonnes
      { ...SHIP, dimensions_cm: { length: 1e9, breadth: 20, height: 10 } },
      { ...SHIP, declared_value: 1e15 },
      { ...SHIP, preferred_courier_id: "x".repeat(500) },
      { ...SHIP, carrier: ["india_post"] },
      { ...SHIP, carrier: { id: "india_post" } },
      { ...SHIP, carrier: 7 },
      { ...SHIP, carrier: "x".repeat(41) },
      { ...SHIP, dimensions_cm: "big" },
      { ...SHIP, dimensions_cm: [30, 20, 10] },
      { ...SHIP, dimensions_cm: { length: -30, breadth: 20, height: 10 } },
      { ...SHIP, notes: ["leave at the gate"] },
      { ...SHIP, notes: { text: "x" } },
      { ...SHIP, notes: "leave at the gate\u0000" }, // text the database cannot hold
      { ...SHIP, carrier: "india_post\u0000" },
      { ...SHIP, confirmed: "true" },
      { ...SHIP, confirmed: 1 },
      { ...SHIP, confirmed: [true] },
      { ...SHIP, confirmed: null },
      // Fields the portal's Ship takes and this form must not:
      { ...SHIP, payment_mode: "to_pay" },
      { ...SHIP, insurance: true },
      { ...SHIP, partner_id: "partner_01FAKE" },
      { ...SHIP, orderId: "inv_order_01FAKE" },
      { ...SHIP, from_location_id: "sloc_01FAKE" },
      { ...SHIP, to_location_id: "sloc_01FAKE" },
      { ...SHIP, status: "Delivered" },
    ]
    for (const body of shipBodies) {
      resetLinkLimiters()
      const res = await w.act(k.token, "ship", body)
      // The label names the field that differs from the right body.
      const label = JSON.stringify(body).replace('"carrier":"india_post","weight_grams":800,"confirmed":true,', "… ").slice(0, 90)
      expect([label, res.status]).toEqual([label, 400])
    }
    for (const text of [
      // `confirmed` only on the prototype: the summary was NOT confirmed.
      '{"carrier":"india_post","weight_grams":800,"__proto__":{"confirmed":true}}',
      '{"carrier":"india_post","weight_grams":800,"confirmed":true,',
      "carrier=india_post&weight_grams=800&confirmed=true",
      '{"carrier":"india_post","weight_grams":800,"confirmed":true,"notes":"' + "x".repeat(3 * 1024 * 1024) + '"}',
    ]) {
      resetLinkLimiters()
      const res = await raw(k.token, "ship", text)
      expect([text.slice(0, 50), res.status >= 400 && res.status < 500]).toEqual([text.slice(0, 50), true])
    }
    // A form post, as a hidden form on another site would send it, is not the Ship form.
    resetLinkLimiters()
    const form = await raw(k.token, "ship", "carrier=india_post&weight_grams=800&confirmed=true", "application/x-www-form-urlencoded")
    expect(form.status).toBeGreaterThanOrEqual(400)
    expect(form.status).toBeLessThan(500)
    expect(await w.bookings(k.orderId)).toEqual([])
    expect((await w.links(k.orderId))[0].ship_claimed_at).toBeNull()

    // The reads behind the link: wrong numbers are a clean refusal, and book nothing.
    for (const what of [
      "india-post-price",
      "india-post-price?weight_grams=-1&length=30&breadth=20&height=10",
      "india-post-price?weight_grams=abc&length=30&breadth=20&height=10",
      "india-post-price?weight_grams=800&weight_grams=900&length=30&breadth=20&height=10",
      "india-post-price?weight_grams=800&length=30&breadth=20&height=10&from_location_id=sloc_01FAKE&to_location_id=sloc_01FAKE",
      "india-post-price?weight_grams=1e999&length=30&breadth=20&height=10",
      "shipment-rates?weight_grams=-5&length=abc",
      "shipment-rates?carrier[]=shiprocket&carrier[]=delhivery",
      "shipment-rates?carrier=" + "x".repeat(2000),
      "shipment-rates?carrier=__proto__",
      "shipment-carriers?carrier=india_post&confirmed=true",
    ]) {
      resetLinkLimiters()
      const res = await w.read(k.token, what)
      expect([what.slice(0, 60), res.status < 500]).toEqual([what.slice(0, 60), true])
    }
    expect(await w.bookings(k.orderId)).toEqual([])
    // A `constructor` key beside the right fields. On this server the key is dropped before the
    // form is checked (seen: the Ship goes through on its real fields); refusing it whole would
    // be as good. What must hold either way: nothing is polluted, and there is ONE booking.
    resetLinkLimiters()
    const odd = await w.act(k.token, "ship", { ...SHIP, "constructor": { prototype: { confirmed: true, polluted: "yes" } } })
    expect([200, 400]).toContain(odd.status)
    expect(({} as any).polluted).toBeUndefined()
    expect(({} as any).confirmed).toBeUndefined()
    // After all of it the link is whole: the right body books, once.
    resetLinkLimiters()
    if (odd.status === 400) expect((await w.act(k.token, "ship", SHIP)).status).toBe(200)
    const made = await w.bookings(k.orderId)
    expect(made.map((b) => [b.carrier, b.status])).toEqual([["india_post", "booking_pending"]])
  })

  /**
   * 🔴 KNOWN FAULT, NOT FIXED HERE. It is in Medusa's own validation code, not ours
   * (`@medusajs/framework` zod-helpers, `formatInvalidType`): it writes the
   * refused value into the error sentence with a template string, and a value
   * that is an object whose `toString` is not a function makes that throw. So
   * on EVERY validated route a body like this answers 500 and not 400. Nothing
   * is changed or read by it; it is a wrong status and a noisy error log.
   * `it.failing`: this test is expected to fail while the fault stands, and
   * goes red the day the fault is fixed, so that this mark is then removed.
   */
  it.failing("KNOWN FAULT (Medusa validation): a field holding an object with a made-up toString answers 400", async () => {
    const w = await world()
    const o = await w.sentOrder()
    const res = await w.act(o.token, "cancel", { reason: { toString: "We cannot" } })
    // Whatever the status, the order is untouched; that part holds today.
    if ((await w.status(o.orderId)) !== "Pending") return
    expect(res.status).toBe(400)
  })

  it("each action only in its moment: out of order, after the order moved on, and two at the very same moment", async () => {
    const w = await world()

    // ── Cancel after Ship; Confirm after Ship ──
    const a = await w.sentOrder()
    expect((await w.act(a.token, "confirm")).status).toBe(200)
    expect((await w.act(a.token, "ship", SHIP)).status).toBe(200)
    const shippedFacts = await w.facts(a.orderId)
    expect(shippedFacts).toMatchObject({ bookings: 1, ship_claimed: true })
    for (const [action, body] of [["cancel", { reason: "Changed my mind" }], ["confirm", {}]] as const) {
      const res = await w.act(a.token, action, body)
      expect([action, res.status]).toEqual([action, 409])
    }
    expect(await w.facts(a.orderId)).toEqual(shippedFacts)

    // ── An order our team moved on: nothing from the link moves it back ──
    for (const moved of ["Delivered", "Cancelled", "Shipped", "Partial", "Ready for Delivery"]) {
      const o = await w.sentOrder()
      // Shipped, Delivered and the rest come after a booking in real life.
      await w.orders().updateInventoryOrders({ id: o.orderId, status: moved })
      const before = await w.facts(o.orderId)
      const seen = (await w.view(o.token)).data.link.order
      expect([moved, seen.status, seen.can.confirm, seen.can.cancel]).toEqual([moved, moved, false, false])
      for (const [action, body] of [["confirm", {}], ["cancel", { reason: "Too late" }]] as const) {
        const res = await w.act(o.token, action, body)
        expect([moved, action, res.status]).toEqual([moved, action, 409])
      }
      if (moved === "Delivered" || moved === "Cancelled") {
        expect(seen.can.ship).toBe(false)
        resetLinkLimiters()
        const res = await w.act(o.token, "ship", SHIP)
        expect([moved, res.status, res.data.message]).toEqual([moved, 409, "This order can no longer be shipped here."])
        for (const what of READS) expect((await w.read(o.token, what)).status).toBe(409)
      }
      expect(await w.facts(o.orderId)).toEqual(before)
    }

    // ── Confirm and Cancel pressed at the very same moment: one of them, never both ──
    for (let round = 0; round < 4; round++) {
      const o = await w.sentOrder()
      const [confirm, cancel] = await Promise.all([w.act(o.token, "confirm"), w.act(o.token, "cancel", { reason: "No cotton" })])
      const after = await w.facts(o.orderId)
      const outcome = { confirm: confirm.status, cancel: cancel.status, ...after }
      // Whichever won, the order is in ONE state and says so truthfully.
      if (after.status === "Cancelled") {
        expect(outcome).toMatchObject({ confirm: 409, cancel: 200, started: false, cancellation_reason: "No cotton" })
      } else {
        expect(outcome).toMatchObject({ confirm: 200, cancel: 409, status: "Processing", started: true, cancellation_reason: null })
      }
    }

    // ── Ship pressed five times at the very same moment: ONE booking ──
    const s = await w.sentOrder()
    expect((await w.act(s.token, "confirm")).status).toBe(200)
    resetLinkLimiters()
    const presses = await Promise.all([1, 2, 3, 4, 5].map(() => w.act(s.token, "ship", SHIP)))
    expect(presses.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409])
    expect(await w.bookings(s.orderId)).toHaveLength(1)

    // ── Ship on the link and Ship in the portal at the very same moment: ONE booking ──
    for (let round = 0; round < 3; round++) {
      const o = await w.sentOrder()
      expect((await w.act(o.token, "confirm")).status).toBe(200)
      resetLinkLimiters()
      const both = await Promise.all([
        w.act(o.token, "ship", SHIP),
        api.post(`/partners/inventory-orders/${o.orderId}/shipment`, { carrier: "india_post", weight_grams: 800 }, { ...w.partner.headers, ...ok }),
      ])
      expect(both.every((r) => r.status < 500)).toBe(true)
      expect([round, (await w.bookings(o.orderId)).filter((b) => String(b.status).toLowerCase() !== "cancelled").length]).toEqual([round, 1])
    }

    // ── Ship and Cancel at the same moment on a confirmed order: the cancel is refused, the booking stands ──
    const sc = await w.sentOrder()
    expect((await w.act(sc.token, "confirm")).status).toBe(200)
    resetLinkLimiters()
    const [ship, cancelLate] = await Promise.all([w.act(sc.token, "ship", SHIP), w.act(sc.token, "cancel", { reason: "No" })])
    expect([ship.status, cancelLate.status]).toEqual([200, 409])
    expect(await w.status(sc.orderId)).not.toBe("Cancelled")
  })

  it("an order given to another partner, and the edge of the link's days", async () => {
    const w = await world()
    const rival = await w.makePartner("dyers")

    // ── Re-assigned: the first partner's link opens nothing and does nothing ──
    const o = await w.sentOrder()
    expect((await w.act(o.token, "confirm")).status).toBe(200)
    await w.reassign(o.orderId, w.partner.id, rival.id)
    const before = await w.facts(o.orderId)
    const gone = await w.view(o.token)
    expect([gone.status, gone.data.link.state, gone.data.link.order]).toEqual([200, "gone", null])
    for (const action of ACTIONS) {
      resetLinkLimiters()
      const res = await w.act(o.token, action, BODY_OF[action])
      expect([action, res.status, res.data.message, res.data.link.order]).toEqual([action, 409, "This link no longer works.", null])
    }
    for (const what of READS) expect((await w.read(o.token, what)).status).toBe(409)
    expect(await w.facts(o.orderId)).toEqual(before)
    // The portal agrees: the first partner no longer reaches the order signed in either.
    const inPortal = await api.get(`/partners/inventory-orders/${o.orderId}`, { ...w.partner.headers, ...ok })
    expect(inPortal.status).toBeGreaterThanOrEqual(400)
    expect(inPortal.status).toBeLessThan(500)

    // The new partner gets a link of their own; the old one stays dead beside it.
    const sent = await emailOrderToPartner(getContainer(), { inventory_order_id: o.orderId, partner_id: rival.id })
    expect(sent).toMatchObject({ sent: true })
    const [theirMail] = await w.mails(rival.email, o.orderId)
    const theirToken = String(theirMail.data.order_url).split("/order-link/")[1]
    expect(theirToken).not.toBe(o.token)
    const theirs = await w.view(theirToken)
    expect([theirs.data.link.state, theirs.data.link.order.ref]).toEqual(["live", o.ref])
    for (const secret of [w.partner.id, w.partner.email, w.partner.name, rival.id]) expect(JSON.stringify(theirs.data)).not.toContain(secret)
    expect((await w.view(o.token)).data.link.state).toBe("gone")
    // Emailing the first partner "again" is refused: the order is not theirs.
    expect(await emailOrderToPartner(getContainer(), { inventory_order_id: o.orderId, partner_id: w.partner.id })).toEqual({ sent: false, reason: "not_this_partners_order" })

    // An order that no longer exists.
    const d = await w.sentOrder()
    await w.orders().softDeleteInventoryOrders([d.orderId])
    const deleted = await w.view(d.token)
    expect([deleted.status, deleted.data.link.state, deleted.data.link.order]).toEqual([200, "gone", null])
    expect((await w.act(d.token, "confirm")).status).toBe(409)

    // ── The last moments of a link: it works until its time, and not one moment after ──
    const e = await w.sentOrder()
    const [eLink] = await w.links(e.orderId)
    const firstExpiry = new Date(eLink.expires_at).getTime() - Date.now()
    // 30 days, give or take the seconds this test took.
    expect(Math.abs(firstExpiry - 30 * 864e5)).toBeLessThan(10 * 60 * 1000)
    const end = new Date(Date.now() + 4000)
    await w.orders().updatePartnerOrderLinks({ id: eLink.id, expires_at: end })
    const justBefore = await w.view(e.token)
    expect([justBefore.data.link.state, justBefore.data.link.expires_at]).toEqual(["live", end.toISOString()])
    const inTime = await w.act(e.token, "confirm")
    expect([inTime.status, inTime.data.link.order.status]).toEqual([200, "Processing"])
    await sleep(Math.max(0, end.getTime() - Date.now()) + 300)
    const justAfter = await w.view(e.token)
    expect([justAfter.data.link.state, justAfter.data.link.order]).toEqual(["expired", null])
    resetLinkLimiters()
    const late = await w.act(e.token, "ship", SHIP)
    expect([late.status, late.data.message, late.data.link.order]).toEqual([409, "This link has expired.", null])
    for (const what of READS) expect((await w.read(e.token, what)).status).toBe(409)
    expect(await w.bookings(e.orderId)).toEqual([])
    expect((await w.links(e.orderId))[0].ship_claimed_at).toBeNull()
    // A link with no end date at all is treated as ended, not as endless.
    await w.pg().raw(`alter table inventory_order_partner_link alter column expires_at drop not null`)
    await w.pg().raw(`update inventory_order_partner_link set expires_at = null where id = ?`, [eLink.id])
    expect((await w.view(e.token)).data.link.state).toBe("expired")
    await w.pg().raw(`update inventory_order_partner_link set expires_at = now() where id = ?`, [eLink.id])
    await w.pg().raw(`alter table inventory_order_partner_link alter column expires_at set not null`)
  })

  it("the answers give away nothing but the order itself", async () => {
    const w = await world()
    const rival = await w.makePartner("dyers")
    const theirs = await w.sentOrder(rival)
    const o = await w.sentOrder()
    const [link] = await w.links(o.orderId)
    const { data: withLines } = await (getContainer().resolve("query") as any).graph({ entity: "inventory_orders", fields: ["id", "orderlines.id"], filters: { id: o.orderId } })
    const line = withLines[0].orderlines[0].id as string
    expect(line).toBeTruthy()

    const answers: { what: string; data: any }[] = []
    const keep = (what: string, res: any) => {
      answers.push({ what, data: res.data })
      return res
    }
    keep("view pending", await w.view(o.token))
    keep("ship too early", await w.act(o.token, "ship", SHIP))
    keep("bad cancel", await w.act(o.token, "cancel", {}))
    keep("confirm", await w.act(o.token, "confirm"))
    keep("confirm again", await w.act(o.token, "confirm"))
    keep("price", await w.read(o.token, READS[2]))
    keep("rates", await w.read(o.token, READS[1]))
    keep("bad ship", await w.act(o.token, "ship", { ...SHIP, cod_amount: 1 }))
    resetLinkLimiters()
    keep("ship", await w.act(o.token, "ship", SHIP))
    keep("ship again", await w.act(o.token, "ship", SHIP))
    keep("view shipped", await w.view(o.token))

    // ── The parcel on the page (#3224): the courier by name, its number, a link, and where it is ──
    const [parcel] = await w.bookings(o.orderId)
    const parcelShown = async () => (await w.view(o.token)).data.link.order.shipments
    // Our team is still booking it: no number, so no link, and it is not called "Booked".
    expect(await parcelShown()).toEqual([
      { carrier: "india_post", carrier_name: "India Post", tracking_number: null, tracking_url: null, status: "booking_pending", status_label: "Being booked" },
    ])
    // Booked and on its way. India Post has REPORTED it delivered, and its own tracking has not
    // confirmed that yet: the parcel's history holds that line for our team, the status does not move.
    const setParcel = (fields: Record<string, any>) => w.pg()("inventory_shipment").where({ id: parcel.id }).update(fields)
    await setParcel({
      awb: "EX123456789IN",
      tracking_number: "EX123456789IN",
      status: "in_transit",
      tracking_url: "https://track.example.com/parcel?number=EX123456789IN",
      metadata: JSON.stringify({
        tracking_events: [
          { status: "In transit", scan: "Item Bagged", location: "EXAMPLE SO", at: "2027-01-04T03:00:00.000Z" },
          { status: REPORTED_NOT_CONFIRMED, scan: "Item Delivered", location: "EXAMPLE SO", at: "2027-01-05T03:07:52.000Z", unconfirmed: true },
        ],
      }),
    })
    const tracked = keep("view tracked", await w.view(o.token))
    expect(tracked.data.link.order.shipments).toEqual([
      {
        carrier: "india_post",
        carrier_name: "India Post",
        tracking_number: "EX123456789IN",
        tracking_url: "https://track.example.com/parcel?number=EX123456789IN",
        status: "in_transit",
        status_label: "In transit",
      },
    ])
    // A page with no sign-in is not told "delivered" before it is true, nor shown the scan history at all.
    const trackedText = JSON.stringify(tracked.data)
    for (const word of ["Reported by India Post", "not yet confirmed", "Item Delivered", "Item Bagged", "EXAMPLE SO", "tracking_events", "unconfirmed", "Delivered"]) {
      expect([word, trackedText.includes(word)]).toEqual([word, false])
    }
    // The link shown is the courier's page over https and nothing else: no script, no login in it, no plain http.
    for (const bad of [
      "http://track.example.com/parcel?number=EX123456789IN",
      "javascript:alert(document.cookie)",
      "data:text/html,<script>alert(1)</script>",
      "https://staff:secret@track.example.com/parcel",
      "//track.example.com/parcel",
      "track.example.com/parcel",
      `https://track.example.com/${"x".repeat(600)}`,
    ]) {
      await setParcel({ tracking_url: bad })
      expect([bad.slice(0, 40), (await parcelShown())[0].tracking_url]).toEqual([bad.slice(0, 40), null])
    }
    // (The database itself allows only the known status words, so no other word can reach the page.)
    // A courier name typed by hand is shown cleaned and short, not as a note.
    await setParcel({ carrier: "blue_dart-express " + "x".repeat(80), tracking_url: null })
    expect((await parcelShown())[0].carrier_name.length).toBeLessThanOrEqual(40)
    await setParcel({ carrier: "india_post" })
    // No number on the parcel: no link, whatever is stored as one.
    await setParcel({ awb: null, tracking_url: "https://track.example.com/parcel" })
    expect((await parcelShown())[0]).toMatchObject({ tracking_number: null, tracking_url: null })
    keep("made-up token", await w.view(crypto.randomBytes(32).toString("base64url")))
    keep("made-up action", await w.act(crypto.randomBytes(32).toString("base64url"), "confirm"))
    await w.orders().updatePartnerOrderLinks({ id: link.id, revoked_at: new Date() })
    keep("revoked", await w.view(o.token))
    keep("revoked act", await w.act(o.token, "confirm"))

    const [booking] = await w.bookings(o.orderId)
    const secrets: Record<string, string | undefined> = {
      "the order id": o.orderId,
      "the token": o.token,
      "the token's hash": link.token_hash,
      "the link id": link.id,
      "the partner id": w.partner.id,
      "the partner's login": w.partner.email,
      "the booking id": booking?.id,
      "the order line id": line,
      "the item id": w.itemId,
      "the delivery place id": w.locationIds[0],
      "the pickup place id": w.locationIds[1],
      "another partner's id": rival.id,
      "another partner's name": rival.name,
      "another partner's login": rival.email,
      "another partner's order": theirs.orderId,
      "another partner's order number": theirs.ref,
    }
    for (const { what, data } of answers) {
      const text = JSON.stringify(data ?? null)
      for (const [name, secret] of Object.entries(secrets)) {
        if (!secret) continue
        expect([what, name, text.includes(secret)]).toEqual([what, name, false])
      }
      // No database id of any kind, no stack trace, no SQL.
      expect([what, /\b(inv_order|iolink|partner|sloc|iitem|user|inv_ord_act|invship|ilev)_[0-9A-Za-z]{10,}/.exec(text)?.[0] ?? null]).toEqual([what, null])
      expect([what, /(\bat .+\(.+:\d+:\d+\)|node_modules|select .+ from |insert into |duplicate key)/i.test(text)]).toEqual([what, false])
    }

    // The page's answer has exactly the fields the page shows.
    const shown = answers.find((a) => a.what === "view shipped")!.data
    expect(Object.keys(shown).sort()).toEqual(["link"])
    expect(Object.keys(shown.link).sort()).toEqual(["expires_at", "order", "state"])
    expect(Object.keys(shown.link.order).sort()).toEqual(["can", "cancellation_reason", "is_sample", "lines", "place", "ref", "shipments", "status", "total"])
    expect(Object.keys(shown.link.order.lines[0]).sort()).toEqual(["amount", "title"])
    // The parcel: its courier (stored word and name), number, the courier's own tracking page, and
    // where it is (stored word and words). All of it is the partner's own order. No scan history.
    expect(Object.keys(shown.link.order.shipments[0]).sort()).toEqual(["carrier", "carrier_name", "status", "status_label", "tracking_number", "tracking_url"])
    // Dead or made-up: a state and no order, or nothing at all.
    expect(answers.find((a) => a.what === "revoked")!.data).toEqual({ link: { state: "revoked", expires_at: expect.any(String), order: null } })
    expect(answers.find((a) => a.what === "made-up token")!.data).toEqual({ message: "This link does not exist." })

    // The couriers list is the portal's own list for a signed-in partner: the same rule, minus the order and people.
    const c = await w.sentOrder()
    expect((await w.act(c.token, "confirm")).status).toBe(200)
    const carriers = await w.read(c.token, "shipment-carriers")
    expect(carriers.status).toBe(200)
    const carriersText = JSON.stringify(carriers.data)
    for (const secret of [c.orderId, c.token, w.partner.id, w.partner.email, rival.id, rival.name, rival.email]) expect(carriersText).not.toContain(secret)
  })

  it("too many tries are refused for a while, for that link only, and the page's headers are those of a private page", async () => {
    const w = await world()
    const a = await w.sentOrder()
    const b = await w.sentOrder()
    for (const o of [a, b]) expect((await w.act(o.token, "confirm")).status).toBe(200)

    // ── Courier prices: 30 from one link in ten minutes ──
    resetLinkLimiters()
    for (let i = 0; i < 30; i++) {
      const res = await w.read(a.token, READS[2])
      expect([i, res.status < 500 && res.status !== 429]).toEqual([i, true])
    }
    const over = await w.read(a.token, READS[2])
    expect(over.status).toBe(429)
    const wait = Number(over.headers["retry-after"])
    expect(wait).toBeGreaterThan(0)
    expect(wait).toBeLessThanOrEqual(600)
    expect(typeof over.data.message).toBe("string")
    expect(linkOf(over)).toBeUndefined()
    // The other price read shares the count; another link does not; the page itself still opens.
    expect((await w.read(a.token, READS[1])).status).toBe(429)
    expect((await w.read(b.token, READS[2])).status).not.toBe(429)
    expect((await w.view(a.token)).status).toBe(200)
    // After the wait it answers again.
    linkPriceLimiter.reset()
    expect((await w.read(a.token, READS[2])).status).not.toBe(429)

    // ── Ship: 5 tries from one link, whatever address the caller claims to come from ──
    resetLinkLimiters()
    for (let i = 0; i < 5; i++) {
      const res = await w.act(a.token, "ship", {}, { headers: { "X-Forwarded-For": `203.0.113.${i + 1}` } })
      expect([i, res.status]).toEqual([i, 400])
    }
    const sixth = await w.act(a.token, "ship", SHIP, { headers: { "X-Forwarded-For": "203.0.113.99" } })
    expect(sixth.status).toBe(429)
    expect(Number(sixth.headers["retry-after"])).toBeGreaterThan(0)
    expect(await w.bookings(a.orderId)).toEqual([])
    // The other link is not shut by it.
    expect((await w.act(b.token, "ship", SHIP)).status).toBe(200)
    // Guessing tokens at the Ship door is slowed the same way.
    const guess = crypto.randomBytes(32).toString("base64url")
    for (let i = 0; i < 5; i++) expect((await w.act(guess, "ship", SHIP)).status).toBe(404)
    expect((await w.act(guess, "ship", SHIP)).status).toBe(429)
    // After the wait the first link books, once.
    linkShipLimiter.reset()
    expect((await w.act(a.token, "ship", SHIP)).status).toBe(200)
    expect(await w.bookings(a.orderId)).toHaveLength(1)

    // ── Headers ──
    resetLinkLimiters()
    const c = await w.sentOrder()
    const answers = [
      await w.view(c.token),
      await w.act(c.token, "cancel", {}), // 400
      await w.act(c.token, "ship", SHIP), // 409
      await w.act(c.token, "confirm"), // 200
      await w.read(c.token, "shipment-carriers"),
    ]
    expect(answers.map((r) => r.status)).toEqual([200, 400, 409, 200, 200])
    for (const res of answers) {
      expect(String(res.headers["content-type"])).toContain("application/json")
      expect(res.headers["set-cookie"]).toBeUndefined()
      // The token is in the address: a browser must not send it on to other sites.
      expect(res.headers["location"]).toBeUndefined()
    }
    // Every answer that carries the order says not to keep a copy.
    for (const res of [answers[0], answers[2], answers[3], answers[4]]) expect(res.headers["cache-control"]).toBe("no-store")

    // Another site's page cannot read the link's answer in a visitor's browser.
    const allowed = String(process.env.PARTNER_CORS || process.env.AUTH_CORS || process.env.ADMIN_CORS || process.env.WEB_CORS || "").split(",")[0].trim()
    for (const path of [`/partners/order-links/${c.token}`, `/partners/order-links/${c.token}/ship`]) {
      const evil = await api.request({
        method: "options",
        url: path,
        headers: { Origin: "https://evil.example.com", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
        ...ok,
      })
      expect(evil.headers["access-control-allow-origin"]).toBeUndefined()
      const evilGet = await api.get(`/partners/order-links/${c.token}`, { ...ok, headers: { Origin: "https://evil.example.com" } })
      expect(evilGet.headers["access-control-allow-origin"]).toBeUndefined()
      if (allowed) {
        const own = await api.request({
          method: "options",
          url: path,
          headers: { Origin: allowed, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
          ...ok,
        })
        expect([own.status < 300, own.headers["access-control-allow-origin"]]).toEqual([true, allowed])
      }
    }
    expect(allowed).toBeTruthy()
  })
})
