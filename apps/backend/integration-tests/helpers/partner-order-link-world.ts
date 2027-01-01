/**
 * The world the order-link specs stand in: an admin, partners with one login
 * each, a stocked item, a place to deliver to, the "Partner order email" flow
 * installed and switched on, and orders sent to a partner through the real
 * send-to-partner, so each token is read out of a real email.
 * No courier account exists here: nothing can be booked for real. India Post
 * requests wait for the team (`booking_pending`), as in the portal's own spec.
 * Invented names and figures.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { linkPriceIpLimiter, linkPriceLimiter, linkShipIpLimiter, linkShipLimiter } from "../../src/lib/partner-order-link"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { VISUAL_FLOWS_MODULE } from "../../src/modules/visual_flows"
import { PARTNER_ORDER_EMAIL_FLOW_DEF } from "../../src/scripts/seed-partner-message-flows"
import { createAdminUser, getAuthHeaders } from "./create-admin-user"

const INSTALL = "/admin/ops/maintenance-jobs/install-partner-message-flows/run"
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const ok = { validateStatus: () => true }
/** What the Ship form sends for a parcel by India Post, after the summary was confirmed. */
export const SHIP = { carrier: "india_post", weight_grams: 800, confirmed: true }

export const resetLinkLimiters = () => {
  linkShipLimiter.reset()
  linkShipIpLimiter.reset()
  linkPriceLimiter.reset()
  linkPriceIpLimiter.reset()
}

export async function partnerOrderLinkWorld(api: any, getContainer: () => any) {
  const container = getContainer()
  const orders = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const pg = () => getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  await createAdminUser(container)
  const admin = await getAuthHeaders(api)
  delete process.env.INDIA_POST_PROXY_URL
  delete process.env.INDIA_POST_PROXY_API_KEY
  resetLinkLimiters()
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`

  // send-to-partner refuses without these task templates (prod has them).
  for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
    await api.post(
      "/admin/task-templates",
      { name, description: `${name} template`, priority: "medium", estimated_duration: 30, eventable: true, notifiable: true, metadata: { workflow_type: "partner_assignment" } },
      { ...admin, ...ok }
    )
  }

  /** A partner with one login. */
  const makePartner = async (label: string) => {
    const email = `${label}-${unique}@example.com`
    const name = `Test ${label} ${unique}`
    const reg = await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" }, ok)
    expect([reg.status, reg.data?.message]).toEqual([200, undefined])
    const login = await api.post("/auth/partner/emailpass", { email, password: "supersecret" }, ok)
    const made = await api.post(
      "/partners",
      { name, handle: `test-${label}-${unique}`, admin: { email, first_name: "Asha", last_name: "Test" } },
      { headers: { Authorization: `Bearer ${login.data.token}` }, ...ok }
    )
    expect([made.status, made.data?.message]).toEqual([200, undefined])
    // A fresh sign-in: the first token was made before the partner existed.
    const signedIn = await api.post("/auth/partner/emailpass", { email, password: "supersecret" }, ok)
    return { id: made.data.partner.id as string, email, name, headers: { headers: { Authorization: `Bearer ${signedIn.data.token}` } } }
  }
  const partner = await makePartner("weavers")

  const item = await api.post("/admin/inventory-items", { title: "Test cotton" }, { ...admin, ...ok })
  expect(item.status).toBe(200)
  const itemId = item.data.inventory_item.id as string
  await (getContainer().resolve("inventory") as any).updateInventoryItems({ id: itemId, unit_of_measure: "Meter" } as any)
  const location = await api.post(
    "/admin/stock-locations",
    { name: `Test Warehouse ${unique}`, address: { address_1: "1 Example Road", city: "Testpur", country_code: "IN", postal_code: "000000" } },
    { ...admin, ...ok }
  )
  expect([location.status, location.data?.message]).toEqual([200, undefined])
  const from = await api.post("/admin/stock-locations", { name: `Test Loom ${unique}` }, { ...admin, ...ok })
  expect(from.status).toBe(200)
  const locationIds = [location.data.stock_location.id as string, from.data.stock_location.id as string]

  const install = await api.post(INSTALL, { dry_run: false }, { ...admin, ...ok })
  expect(install.status).toBe(200)
  const flows = getContainer().resolve(VISUAL_FLOWS_MODULE) as any
  const [flow] = await flows.listVisualFlows({ name: PARTNER_ORDER_EMAIL_FLOW_DEF.name })
  // What staff do in the flow editor: the Active switch.
  const sw = await api.put(`/admin/visual-flows/${flow.id}`, { status: "active" }, { ...admin, ...ok })
  expect([sw.status, sw.status === 200 ? null : sw.data]).toEqual([200, null])

  const newOrder = async () => {
    const res = await api.post(
      "/admin/inventory-orders",
      {
        order_lines: [{ inventory_item_id: itemId, quantity: 10, price: 300 }],
        quantity: 10,
        total_price: 3000,
        status: "Pending",
        expected_delivery_date: new Date(Date.now() + 7 * 864e5).toISOString(),
        order_date: new Date().toISOString(),
        shipping_address: {},
        stock_location_id: locationIds[0],
        to_stock_location_id: locationIds[0],
        from_stock_location_id: locationIds[1],
        is_sample: false,
      },
      { ...admin, ...ok }
    )
    expect([res.status, res.data?.message]).toEqual([201, undefined])
    return res.data.inventoryOrder.id as string
  }
  /** The order emails one address got, oldest first. */
  const mails = async (to: string, orderId?: string) => {
    const rows: any[] = await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
      { to, channel: "email" },
      { take: null, order: { created_at: "ASC" } }
    )
    return rows.filter((r) => r.trigger_type === "partner_order_email" && (!orderId || r.resource_id === orderId))
  }
  const waitForMail = async (to: string, orderId: string) => {
    for (let i = 0; i < 80; i++) {
      const rows = await mails(to, orderId)
      if (rows.length) return rows
      await sleep(250)
    }
    return []
  }
  /** An order sent to a partner (ours unless another is named), and the token from its email. */
  const sentOrder = async (to: { id: string; email: string } = partner) => {
    const orderId = await newOrder()
    const res = await api.post(`/admin/inventory-orders/${orderId}/send-to-partner`, { partnerId: to.id }, { ...admin, ...ok })
    expect([res.status, res.status === 200 ? null : res.data]).toEqual([200, null])
    const [mail] = await waitForMail(to.email, orderId)
    expect(mail).toBeTruthy()
    const token = String(mail.data.order_url).split("/order-link/")[1]
    return { orderId, token, mail, ref: orderId.slice(-6).toUpperCase() }
  }
  const order = (orderId: string) => orders().retrieveInventoryOrder(orderId)
  const status = async (orderId: string) => (await order(orderId)).status as string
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
  const timeline = (orderId: string, kind?: string): Promise<any[]> =>
    orders().listInventoryOrderActivities({ inventory_order_id: orderId, ...(kind ? { kind } : {}) }, { take: null })
  /** Take the order from one partner and give it to another: the link row itself moves, as an admin's deliberate re-assignment does. */
  const reassign = async (orderId: string, fromPartnerId: string, toPartnerId: string) => {
    const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    await link.dismiss({ [PARTNER_MODULE]: { partner_id: fromPartnerId }, [ORDER_INVENTORY_MODULE]: { inventory_orders_id: orderId } })
    await link.create({ [PARTNER_MODULE]: { partner_id: toPartnerId }, [ORDER_INVENTORY_MODULE]: { inventory_orders_id: orderId } })
  }
  const view = (token: string, query = "") => api.get(`/partners/order-links/${token}${query}`, ok)
  const act = (token: string, action: string, body: any = {}, config: any = {}) =>
    api.post(`/partners/order-links/${token}/${action}`, body, { ...ok, ...config })
  const read = (token: string, what: string) => api.get(`/partners/order-links/${token}/${what}`, ok)
  /** Everything about an order that an action could change. */
  const facts = async (orderId: string) => {
    const o = await order(orderId)
    const [l] = await links(orderId)
    return {
      status: o.status,
      cancellation_reason: o.cancellation_reason ?? null,
      cancelled_by: o.cancelled_by ?? null,
      started: !!o.metadata?.partner_started_at,
      bookings: (await bookings(orderId)).length,
      ship_claimed: !!l?.ship_claimed_at,
    }
  }
  return { admin, partner, makePartner, itemId, locationIds, newOrder, mails, sentOrder, order, status, links, bookings, timeline, reassign, view, act, read, facts, orders, pg }
}
