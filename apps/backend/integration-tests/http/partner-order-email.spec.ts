/**
 * Every inventory order SENT to a partner also goes to them by email, with a
 * private link that opens that one order with no sign-in, and three buttons:
 * Confirm, Cancel, Ship (founder, 2026-12-31 and 2027-01-01). The visual flow
 * "Partner order email" sends it.
 *
 * Here, on real orders through the real send-to-partner and the real flow:
 * the email goes once, only while the flow is switched on; opening a link
 * never changes an order; a made-up, expired or revoked link does nothing;
 * each button works once and only when the order is in the state for it.
 * Ship books a courier on JYT's account through the portal's own code, so it
 * is tried hardest: before Confirm, twice at once, replayed, with a made-up or
 * dead link, with fields the form does not have, and too often.
 * Invented names and figures.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-order-email
 */
import crypto from "crypto"

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { emailOrderToPartner, hashPartnerOrderToken, linkShipIpLimiter, linkShipLimiter } from "../../src/lib/partner-order-link"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { VISUAL_FLOWS_MODULE } from "../../src/modules/visual_flows"
import { PARTNER_ORDER_EMAIL_FLOW_DEF } from "../../src/scripts/seed-partner-message-flows"
import { logInboundOrderUpdateWorkflow } from "../../src/workflows/inbound-emails/log-inbound-order-update"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

const INSTALL = "/admin/ops/maintenance-jobs/install-partner-message-flows/run"
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const ok = { validateStatus: () => true }
/** What the Ship form sends for a parcel by India Post, after the summary was confirmed. */
const SHIP = { carrier: "india_post", weight_grams: 800, confirmed: true }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const orders = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const flows = () => getContainer().resolve(VISUAL_FLOWS_MODULE) as any
  const pg = () => getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const theFlow = async () => (await flows().listVisualFlows({ name: PARTNER_ORDER_EMAIL_FLOW_DEF.name }))[0]

  /** An admin, a partner with one login, a stocked item and a place to deliver to. The flow installed, and on or off. */
  const world = async (flow: "on" | "off") => {
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    // No India Post account here: a request waits for the team, as in the portal's own spec.
    delete process.env.INDIA_POST_PROXY_URL
    delete process.env.INDIA_POST_PROXY_API_KEY
    linkShipLimiter.reset()
    linkShipIpLimiter.reset()
    const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`

    // send-to-partner refuses without these task templates (prod has them).
    for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
      await api.post(
        "/admin/task-templates",
        { name, description: `${name} template`, priority: "medium", estimated_duration: 30, eventable: true, notifiable: true, metadata: { workflow_type: "partner_assignment" } },
        { ...admin, ...ok }
      )
    }

    const email = `order-mail-${unique}@example.com`
    const reg = await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" }, ok)
    expect([reg.status, reg.data?.message]).toEqual([200, undefined])
    const login = await api.post("/auth/partner/emailpass", { email, password: "supersecret" }, ok)
    const made = await api.post(
      "/partners",
      { name: `Test Weavers ${unique}`, handle: `test-weavers-${unique}`, admin: { email, first_name: "Asha", last_name: "Test" } },
      { headers: { Authorization: `Bearer ${login.data.token}` }, ...ok }
    )
    expect([made.status, made.data?.message]).toEqual([200, undefined])
    const partnerId = made.data.partner.id as string
    // A fresh sign-in: the first token was made before the partner existed.
    const signedIn = await api.post("/auth/partner/emailpass", { email, password: "supersecret" }, ok)
    const partnerHeaders = { headers: { Authorization: `Bearer ${signedIn.data.token}` } }

    const item = await api.post("/admin/inventory-items", { title: "Test cotton" }, { ...admin, ...ok })
    expect(item.status).toBe(200)
    await (getContainer().resolve("inventory") as any).updateInventoryItems({ id: item.data.inventory_item.id, unit_of_measure: "Meter" } as any)
    const location = await api.post(
      "/admin/stock-locations",
      { name: `Test Warehouse ${unique}`, address: { address_1: "1 Example Road", city: "Testpur", country_code: "IN", postal_code: "000000" } },
      { ...admin, ...ok }
    )
    expect([location.status, location.data?.message]).toEqual([200, undefined])
    const from = await api.post("/admin/stock-locations", { name: `Test Loom ${unique}` }, { ...admin, ...ok })
    expect(from.status).toBe(200)

    const install = await api.post(INSTALL, { dry_run: false }, { ...admin, ...ok })
    expect(install.status).toBe(200)
    const f = await theFlow()
    // What staff do in the flow editor: the Active switch.
    const sw = await api.put(`/admin/visual-flows/${f.id}`, { status: flow === "on" ? "active" : "inactive" }, { ...admin, ...ok })
    expect([sw.status, sw.status === 200 ? null : sw.data]).toEqual([200, null])

    const newOrder = async () => {
      const res = await api.post(
        "/admin/inventory-orders",
        {
          order_lines: [{ inventory_item_id: item.data.inventory_item.id, quantity: 10, price: 300 }],
          quantity: 10,
          total_price: 3000,
          status: "Pending",
          expected_delivery_date: new Date(Date.now() + 7 * 864e5).toISOString(),
          order_date: new Date().toISOString(),
          shipping_address: {},
          stock_location_id: location.data.stock_location.id,
          to_stock_location_id: location.data.stock_location.id,
          from_stock_location_id: from.data.stock_location.id,
          is_sample: false,
        },
        { ...admin, ...ok }
      )
      expect([res.status, res.data?.message]).toEqual([201, undefined])
      return res.data.inventoryOrder.id as string
    }
    const send = async (orderId: string) => {
      const res = await api.post(`/admin/inventory-orders/${orderId}/send-to-partner`, { partnerId }, { ...admin, ...ok })
      expect([res.status, res.status === 200 ? null : res.data]).toEqual([200, null])
    }
    /** The order emails this partner's address got, oldest first. */
    const mails = async (orderId?: string) => {
      const rows: any[] = await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
        { to: email, channel: "email" },
        { take: null, order: { created_at: "ASC" } }
      )
      return rows.filter((r) => r.trigger_type === "partner_order_email" && (!orderId || r.resource_id === orderId))
    }
    const waitForMail = async (orderId: string) => {
      for (let i = 0; i < 60; i++) {
        const rows = await mails(orderId)
        if (rows.length) return rows
        await sleep(250)
      }
      return []
    }
    /** A sent order and the token from its email. */
    const sentOrder = async () => {
      const orderId = await newOrder()
      await send(orderId)
      const [mail] = await waitForMail(orderId)
      expect(mail).toBeTruthy()
      const token = String(mail.data.order_url).split("/order-link/")[1]
      return { orderId, token, mail }
    }
    const status = async (orderId: string) => (await orders().retrieveInventoryOrder(orderId)).status as string
    const links = (orderId: string) => orders().listPartnerOrderLinks({ inventory_order_id: orderId }, { take: null })
    /** The order's courier bookings, as rows. */
    const bookings = async (orderId: string): Promise<any[]> => {
      const { data } = await (getContainer().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
        entity: "inventory_orders",
        fields: ["id", "inventory_shipments.id", "inventory_shipments.carrier", "inventory_shipments.status"],
        filters: { id: orderId },
      })
      const raw = data?.[0]?.inventory_shipments
      return !raw ? [] : Array.isArray(raw) ? raw.filter(Boolean) : [raw]
    }
    const view = (token: string, query = "") => api.get(`/partners/order-links/${token}${query}`, ok)
    const act = (token: string, action: string, body: any = {}) => api.post(`/partners/order-links/${token}/${action}`, body, ok)
    const read = (token: string, what: string) => api.get(`/partners/order-links/${token}/${what}`, ok)
    return { admin, email, partnerId, partnerHeaders, newOrder, send, mails, waitForMail, sentOrder, status, links, bookings, view, act, read, flowId: f.id as string }
  }

  it("goes once per order sent, with the approved words, and not at all while the flow is switched off", async () => {
    // ── Switched off: the order is sent, nobody is emailed, no link exists ──
    const off = await world("off")
    const quiet = await off.newOrder()
    await off.send(quiet)
    await sleep(2500)
    expect(await off.mails()).toEqual([])
    expect(await off.links(quiet)).toEqual([])

    // ── Switched on ──
    const w = await world("on")
    const { orderId, token, mail } = await w.sentOrder()
    await sleep(1500)
    expect(await w.mails(orderId)).toHaveLength(1)
    expect(mail.to).toBe(w.email)
    const ref = orderId.slice(-6).toUpperCase()
    expect(mail.data._template_subject).toBe(`New order from Jaal Yantra Textiles: ${ref}`)
    const text = String(mail.data._template_html_content).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
    expect(text).toContain("We would like to order these from you: Test cotton 10 m @ ₹300/m Total: ₹3,000. Deliver to: Test Warehouse")
    expect(text).toContain("1 Example Road, Testpur 000000. Open this order Confirm Cancel Ship On that page you can confirm the order, tell us what you cannot supply, and book the courier. You do not need to sign in.")
    // Founder, 2027-01-01: no bill from the page yet, so the email does not promise one.
    expect(text).not.toMatch(/bill/i)
    expect(text).toContain("You can also just reply to this email. Your reply reaches us and is saved with this order.")
    for (const key of ["order_url", "confirm_url", "cancel_url", "ship_url"]) {
      expect(mail.data[key]).toContain(`/order-link/${token}`)
      expect(mail.data._template_html_content).toContain(`/order-link/${token}`)
    }

    // The link: one row, the token only as its hash, 30 days.
    const [link, ...more] = await w.links(orderId)
    expect(more).toEqual([])
    expect(link.token_hash).toBe(hashPartnerOrderToken(token))
    expect(JSON.stringify(link)).not.toContain(token)
    const days = (new Date(link.expires_at).getTime() - Date.now()) / 864e5
    expect(days).toBeGreaterThan(29.9)
    expect(days).toBeLessThan(30.1)
    expect(link.emailed_to).toEqual([w.email])

    // ── The same send again, five ways at once: nothing more goes ──
    const again = await Promise.all([1, 2, 3].map(() => emailOrderToPartner(getContainer(), { inventory_order_id: orderId, partner_id: w.partnerId })))
    expect(again).toEqual([1, 2, 3].map(() => ({ sent: false, reason: "already_sent" })))
    const byHand = await api.post(
      `/admin/visual-flows/${w.flowId}/execute`,
      { trigger_data: { inventory_order_id: orderId, partner_id: w.partnerId } },
      { ...w.admin, ...ok }
    )
    expect([byHand.data?.status, byHand.data?.data_chain?.email_order]).toEqual(["completed", { sent: false, reason: "already_sent" }])
    expect(await w.mails(orderId)).toHaveLength(1)
    expect(await w.links(orderId)).toHaveLength(1)
    // …and the old link still opens the order.
    expect((await w.view(token)).data.link.state).toBe("live")

    // ── Two first sends at the very same moment: one email ──
    const racing = await w.newOrder()
    await pg().raw(`update visual_flow set status = 'inactive' where id = ?`, [w.flowId])
    await w.send(racing)
    await sleep(1500)
    const race = await Promise.all([1, 2, 3, 4].map(() => emailOrderToPartner(getContainer(), { inventory_order_id: racing, partner_id: w.partnerId })))
    expect(race.filter((r) => r.sent)).toHaveLength(1)
    expect(race.filter((r) => !r.sent).map((r: any) => r.reason)).toEqual(["already_sent", "already_sent", "already_sent"])
    expect(await w.mails(racing)).toHaveLength(1)
    expect(await w.links(racing)).toHaveLength(1)

    // ── Not for somebody else's order, or one that is not theirs ──
    const unsent = await w.newOrder()
    expect(await emailOrderToPartner(getContainer(), { inventory_order_id: unsent, partner_id: w.partnerId })).toEqual({ sent: false, reason: "not_this_partners_order" })
    expect(await emailOrderToPartner(getContainer(), { inventory_order_id: "inv_order_01FAKE", partner_id: w.partnerId })).toEqual({ sent: false, reason: "order_not_found" })
    expect(await w.mails(unsent)).toEqual([])
  })

  it("opening a link changes nothing; a made-up, expired, revoked or re-homed link does nothing", async () => {
    const w = await world("on")
    const { orderId, token } = await w.sentOrder()

    // ── A mail scanner opens every link in the email ──
    for (const query of ["", "?action=confirm", "?action=cancel", "?action=ship"]) {
      const res = await w.view(token, query)
      expect([res.status, res.data.link.state, res.data.link.order.status]).toEqual([200, "live", "Pending"])
    }
    // …and tries the action addresses as plain links: there is nothing there.
    for (const action of ["confirm", "cancel", "ship"]) {
      const res = await api.get(`/partners/order-links/${token}/${action}`, ok)
      expect(res.status).toBe(404)
    }
    // The Ship form's own reads (couriers, prices) are closed until the order is confirmed.
    for (const what of ["shipment-carriers", "shipment-rates?weight_grams=800", "india-post-price?weight_grams=800&length=30&breadth=20&height=10"]) {
      expect((await w.read(token, what)).status).toBe(409)
    }
    expect(await w.status(orderId)).toBe("Pending")
    expect((await orders().retrieveInventoryOrder(orderId)).cancellation_reason ?? null).toBeNull()
    expect(await w.bookings(orderId)).toEqual([])

    // What the page shows: the order, never an id or another partner's data.
    const shown = (await w.view(token)).data.link
    expect(shown.order).toMatchObject({
      ref: orderId.slice(-6).toUpperCase(),
      lines: [{ title: "Test cotton", amount: "10 m @ ₹300/m" }],
      total: "₹3,000",
      shipments: [],
      can: { confirm: true, cancel: true, ship: false },
    })
    expect(JSON.stringify(shown)).not.toContain(orderId)
    expect(JSON.stringify(shown)).not.toContain(w.partnerId)

    // ── Made-up tokens ──
    const [link] = await w.links(orderId)
    const forged = [
      crypto.randomBytes(32).toString("base64url"),
      link.token_hash, // the stored hash is not the key
      link.id,
      `${token}x`,
      token.slice(0, -1),
      "x",
    ]
    for (const bad of forged) {
      expect((await w.view(bad)).status).toBe(404)
      for (const [action, body] of [["confirm", {}], ["ship", SHIP], ["cancel", { reason: "no" }]] as const) {
        expect((await w.act(bad, action, body)).status).toBe(404)
      }
      for (const what of ["shipment-carriers", "shipment-rates", "india-post-price"]) {
        expect((await w.read(bad, what)).status).toBe(404)
      }
    }
    expect(await w.status(orderId)).toBe("Pending")

    // ── Dead links: expired, revoked, and an order that went to someone else ──
    const dead = async (sql: string, undo: string, state: string) => {
      await pg().raw(`update inventory_order_partner_link set ${sql} where id = ?`, [link.id])
      const seen = await w.view(token)
      expect([seen.status, seen.data.link.state, seen.data.link.order]).toEqual([200, state, null])
      for (const [action, body] of [["confirm", {}], ["cancel", { reason: "cannot" }], ["ship", SHIP]] as const) {
        const res = await w.act(token, action, body)
        expect([res.status, res.data.link.order]).toEqual([409, null])
      }
      expect(await w.status(orderId)).toBe("Pending")
      await pg().raw(`update inventory_order_partner_link set ${undo} where id = ?`, [link.id])
    }
    await dead(`expires_at = now() - interval '1 second'`, `expires_at = now() + interval '30 days'`, "expired")
    await dead(`revoked_at = now()`, `revoked_at = null`, "revoked")
    await dead(`partner_id = 'partner_01FAKE'`, `partner_id = '${w.partnerId}'`, "gone")

    // Alive again after the undo: the checks above were the link, not a broken order.
    expect((await w.view(token)).data.link.state).toBe("live")
    expect((await w.act(token, "confirm")).status).toBe(200)
    expect(await w.status(orderId)).toBe("Processing")
  })

  it("Confirm, Ship and Cancel each work once, in their own moment, through the portal's and the admin's own code", async () => {
    const w = await world("on")

    // ── Ship before Confirm: no, and nothing is booked or taken ──
    const a = await w.sentOrder()
    const early = await w.act(a.token, "ship", SHIP)
    expect([early.status, early.data.message]).toEqual([409, "Please confirm the order first."])
    expect(early.data.link.order.shipments).toEqual([])
    expect(await w.bookings(a.orderId)).toEqual([])
    expect((await w.links(a.orderId))[0].ship_claimed_at).toBeNull()

    // ── Confirm: twice at once, one wins; the order is started as from the portal ──
    const both = await Promise.all([w.act(a.token, "confirm"), w.act(a.token, "confirm")])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect(await w.status(a.orderId)).toBe("Processing")
    const late = await w.act(a.token, "confirm")
    expect([late.status, late.data.message, late.data.link.order.status]).toEqual([409, "This order is already confirmed.", "Processing"])
    const order = await orders().retrieveInventoryOrder(a.orderId)
    expect(order.metadata?.partner_started_at).toBeTruthy()
    // The partner sees the same thing signed in to the portal.
    const portal = await api.get(`/partners/inventory-orders/${a.orderId}`, { ...w.partnerHeaders, ...ok })
    expect([portal.status, (portal.data.inventoryOrder ?? portal.data.inventory_order ?? portal.data.order)?.status]).toEqual([200, "Processing"])
    // …and cannot start it a second time there either.
    expect((await api.post(`/partners/inventory-orders/${a.orderId}/start`, {}, { ...w.partnerHeaders, ...ok })).status).toBe(400)

    // ── Cancel after Confirm: no ──
    const tooLate = await w.act(a.token, "cancel", { reason: "Changed my mind" })
    expect(tooLate.status).toBe(409)
    expect(await w.status(a.orderId)).toBe("Processing")

    // ── Ship: only the form's fields, and only after the summary was confirmed ──
    const refusedBodies = [
      {},
      { carrier: "india_post", weight_grams: 800 }, // the summary was not confirmed
      { ...SHIP, confirmed: false },
      { ...SHIP, carrier: "  " },
      { ...SHIP, weight_grams: -5 },
      { ...SHIP, pickup_stock_location_id: "sloc_01FAKE" }, // not a field of this form
      { ...SHIP, cod_amount: 5000 },
      { ...SHIP, delivered_quantities: { line_01FAKE: 10 } },
    ]
    for (const body of refusedBodies) {
      linkShipLimiter.reset()
      expect((await w.act(a.token, "ship", body)).status).toBe(400)
    }
    expect(await w.bookings(a.orderId)).toEqual([])
    linkShipLimiter.reset()

    // The form's couriers are the portal's.
    const offered = await w.read(a.token, "shipment-carriers")
    const portalOffered = await api.get(`/partners/inventory-orders/${a.orderId}/shipment-carriers`, { ...w.partnerHeaders, ...ok })
    expect([offered.status, portalOffered.status]).toEqual([200, 200])
    expect(offered.data).toEqual(portalOffered.data)
    expect(offered.data.carriers.map((c: any) => c.id)).toContain("india_post")

    // A courier that refuses cleanly (no account here) books nothing, and the Ship is given back.
    const refused = await w.act(a.token, "ship", { ...SHIP, carrier: "shiprocket" })
    expect([400, 409]).toContain(refused.status)
    expect(await w.bookings(a.orderId)).toEqual([])
    expect((await w.links(a.orderId))[0].ship_claimed_at).toBeNull()
    expect(refused.data.link.order.can.ship).toBe(true)

    // ── Three presses at the very same moment: ONE booking ──
    const presses = await Promise.all([1, 2, 3].map(() => w.act(a.token, "ship", SHIP)))
    expect(presses.map((r) => r.status).sort()).toEqual([200, 409, 409])
    const booked = await w.bookings(a.orderId)
    expect(booked.map((b) => [b.carrier, b.status])).toEqual([["india_post", "booking_pending"]])
    const [after] = await w.links(a.orderId)
    expect(after.ship_claimed_at).toBeTruthy()
    expect(after.shipment_id).toBe(booked[0].id)
    const won = presses.find((r) => r.status === 200)!
    expect(won.data.link.order.shipments).toEqual([
        { carrier: "india_post", carrier_name: "India Post", tracking_number: null, tracking_url: null, status: "booking_pending", status_label: "Being booked" },
      ])
    expect(won.data.link.order.can.ship).toBe(false)

    // ── A reload, a second press, the same POST replayed: nothing more ──
    linkShipLimiter.reset()
    for (let i = 0; i < 3; i++) {
      const more = await w.act(a.token, "ship", SHIP)
      expect([more.status, more.data.message]).toEqual([409, "A courier is already booked for this order."])
    }
    expect(await w.bookings(a.orderId)).toHaveLength(1)
    // The Ship form's reads close with it.
    expect((await w.read(a.token, "shipment-carriers")).status).toBe(409)
    // Even after our team cancels that booking, this link books nothing more.
    await pg().raw(`update inventory_shipment set status = 'cancelled' where id = ?`, [booked[0].id])
    const afterCancel = await w.act(a.token, "ship", SHIP)
    expect(afterCancel.status).toBe(409)
    expect(await w.bookings(a.orderId)).toHaveLength(1)

    const timeline: any[] = await orders().listInventoryOrderActivities({ inventory_order_id: a.orderId }, { take: null })
    expect(timeline.map((t) => t.kind)).toEqual(expect.arrayContaining(["partner_order_email_sent", "partner_link_confirmed", "partner_link_shipped"]))
    expect(timeline.find((t) => t.kind === "partner_link_shipped")).toMatchObject({ actor_type: "partner", partner_id: w.partnerId })

    // ── A booking made in the portal closes Ship on the link; the portal's own one-open-booking rule answers the same way ──
    const c = await w.sentOrder()
    expect((await w.act(c.token, "confirm")).status).toBe(200)
    const inPortal = await api.post(`/partners/inventory-orders/${c.orderId}/shipment`, { carrier: "india_post", weight_grams: 800 }, { ...w.partnerHeaders, ...ok })
    expect(inPortal.status).toBe(200)
    expect((await api.post(`/partners/inventory-orders/${c.orderId}/shipment`, { carrier: "india_post", weight_grams: 800 }, { ...w.partnerHeaders, ...ok })).status).toBe(409)
    const viaLink = await w.act(c.token, "ship", SHIP)
    expect([viaLink.status, viaLink.data.message]).toEqual([409, "A courier is already booked for this order."])
    expect(await w.bookings(c.orderId)).toHaveLength(1)
    expect((await w.links(c.orderId))[0].ship_claimed_at).toBeNull()

    // ── A dead link books nothing, on an order that could be shipped ──
    const d = await w.sentOrder()
    expect((await w.act(d.token, "confirm")).status).toBe(200)
    const [dLink] = await w.links(d.orderId)
    for (const [sql, undo, words] of [
      [`expires_at = now() - interval '1 second'`, `expires_at = now() + interval '30 days'`, "This link has expired."],
      [`revoked_at = now()`, `revoked_at = null`, "This link no longer works."],
      [`partner_id = 'partner_01FAKE'`, `partner_id = '${w.partnerId}'`, "This link no longer works."],
    ]) {
      await pg().raw(`update inventory_order_partner_link set ${sql} where id = ?`, [dLink.id])
      const res = await w.act(d.token, "ship", SHIP)
      expect([res.status, res.data.message]).toEqual([409, words])
      expect((await w.read(d.token, "shipment-carriers")).status).toBe(409)
      await pg().raw(`update inventory_order_partner_link set ${undo} where id = ?`, [dLink.id])
    }
    expect(await w.bookings(d.orderId)).toEqual([])
    expect((await w.links(d.orderId))[0].ship_claimed_at).toBeNull()

    // ── Too often: five tries in ten minutes, then the door is shut whatever is sent ──
    linkShipLimiter.reset()
    linkShipIpLimiter.reset()
    for (let i = 0; i < 5; i++) expect((await w.act(d.token, "ship", {})).status).toBe(400)
    const sixth = await w.act(d.token, "ship", SHIP)
    expect(sixth.status).toBe(429)
    expect(sixth.headers["retry-after"]).toBeTruthy()
    expect(await w.bookings(d.orderId)).toEqual([])
    // …and the link itself was fine: after the wait it books, once.
    linkShipLimiter.reset()
    expect((await w.act(d.token, "ship", SHIP)).status).toBe(200)
    expect(await w.bookings(d.orderId)).toHaveLength(1)

    // ── Cancel: a reason is required; then the order is cancelled, once ──
    const b = await w.sentOrder()
    for (const body of [{}, { reason: "" }, { reason: "   " }]) {
      expect((await w.act(b.token, "cancel", body)).status).toBe(400)
    }
    expect(await w.status(b.orderId)).toBe("Pending")
    const cancelled = await w.act(b.token, "cancel", { reason: "We have no cotton this month" })
    expect([cancelled.status, cancelled.data.link.order.status, cancelled.data.link.order.cancellation_reason]).toEqual([200, "Cancelled", "We have no cotton this month"])
    expect(cancelled.data.link.order.can).toEqual({ confirm: false, cancel: false, ship: false })
    const row = await orders().retrieveInventoryOrder(b.orderId)
    expect([row.status, row.cancellation_reason, row.cancelled_by]).toEqual(["Cancelled", "We have no cotton this month", w.partnerId])
    for (const [action, body] of [["cancel", { reason: "again" }], ["confirm", {}], ["ship", SHIP]] as const) {
      expect((await w.act(b.token, action, body)).status).toBe(409)
    }
    expect(await w.status(b.orderId)).toBe("Cancelled")

    // ── One order's link is no key to another ──
    expect(await w.status(a.orderId)).toBe("Processing")
  })

  it("a reply to the email is saved on the order it is about, and changes nothing", async () => {
    const w = await world("on")
    const { orderId } = await w.sentOrder()
    const other = await w.sentOrder()
    const ref = orderId.slice(-6).toUpperCase()
    const inbound: any = getContainer().resolve("inbound_emails")
    const reply = await inbound.createInboundEmails({
      imap_uid: `uid_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      from_address: w.email,
      to_addresses: ["hello@example.com"],
      subject: `Re: New order from Jaal Yantra Textiles: ${ref}`,
      html_body: "<p>We are 2 m short on the cotton.</p>",
      folder: "JYT_INBOUND_ORDERS",
      received_at: new Date(),
      status: "received",
    })
    // Stored is enough: the reply is saved from that moment, with no flow and no AI step
    // (partner-order-email-reply.spec.ts tries this door hard).
    let mine: any[] = []
    for (let i = 0; i < 60 && !mine.length; i++) {
      mine = await orders().listInventoryOrderActivities({ inventory_order_id: orderId, kind: "partner_email_reply" }, { take: null })
      if (!mine.length) await sleep(250)
    }
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ actor_type: "partner", partner_id: w.partnerId, summary: "The partner replied by email: We are 2 m short on the cotton." })
    // The flow "Inbound Order Updates" runs this workflow for the same email: it finds the reply saved.
    const { result } = await logInboundOrderUpdateWorkflow(getContainer()).run({
      input: { inbound_email_id: reply.id, extracted: { summary: "We are 2 m short on the cotton." } },
    })
    expect(["logged", "already_logged"]).toContain((result as any).outcome)
    expect((result as any).inventory_order_id).toBe(orderId)
    expect(await orders().listInventoryOrderActivities({ inventory_order_id: other.orderId, kind: "partner_email_reply" }, { take: null })).toEqual([])
    expect(await w.status(orderId)).toBe("Pending")

    // The same email run again logs nothing more.
    const again = await logInboundOrderUpdateWorkflow(getContainer()).run({ input: { inbound_email_id: reply.id, extracted: {} } })
    expect((again.result as any).outcome).toBe("already_logged")
    expect(await orders().listInventoryOrderActivities({ inventory_order_id: orderId, kind: "partner_email_reply" }, { take: null })).toHaveLength(1)
  })
})
