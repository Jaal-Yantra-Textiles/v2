import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow } from "@medusajs/medusa/core-flows"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"

/**
 * #2707 — what the partner API says about an India Post request.
 *
 * The bot's record (metadata.auto_booking: booking reference, payment, errors,
 * admin emails) is staff-only. Partners get booking_stage instead.
 */

const PARTNER_PASSWORD = "supersecret"

// App boot alone can pass 60 s on a CI runner (both tests timed out in setup on #2713).
jest.setTimeout(180 * 1000)

const TEMPLATES = [
  { name: "partner-order-sent", step: "sent", type: "partner_assignment", priority: "medium" },
  { name: "partner-order-received", step: "received", type: "partner_assignment", priority: "medium" },
  { name: "partner-order-shipped", step: "shipped", type: "partner_assignment", priority: "high" },
]

async function registerPartner(api: any, email: string, handle: string) {
  await api.post("/auth/partner/emailpass/register", { email, password: PARTNER_PASSWORD })
  const login1 = await api.post("/auth/partner/emailpass", { email, password: PARTNER_PASSWORD })
  let headers = { Authorization: `Bearer ${login1.data.token}` }

  const partnerRes = await api.post(
    "/partners",
    { name: handle, handle, admin: { email, first_name: "P", last_name: handle } },
    { headers }
  )
  // Fresh token after partner creation (links partner ↔ auth identity).
  const login2 = await api.post("/auth/partner/emailpass", { email, password: PARTNER_PASSWORD })
  headers = { Authorization: `Bearer ${login2.data.token}` }
  return { partnerId: partnerRes.data.partner.id, headers }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner API — India Post booking stage (#2707)", () => {
    let adminHeaders: any
    let ownerHeaders: any
    let ownerPartnerId: string
    let inventoryItemId: string
    let stockLocationId: string
    let inventoryOrderId: string

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)

      const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
      const owner = await registerPartner(api, `owner-${unique}@sec-test.com`, `owner-${unique}`)
      ownerHeaders = owner.headers
      ownerPartnerId = owner.partnerId

      // Task templates the send-to-partner workflow needs to assign the order.
      let categoryId: string | undefined
      for (const t of TEMPLATES) {
        const payload: any = {
          name: t.name,
          description: `Template ${t.name}`,
          priority: t.priority,
          estimated_duration: 30,
          required_fields: { order_id: { type: "string", required: true }, partner_id: { type: "string", required: true } },
          eventable: true,
          notifiable: true,
          message_template: "Order {{order_id}}.",
          metadata: { workflow_type: t.type, workflow_step: t.step },
        }
        if (categoryId) payload.category_id = categoryId
        else payload.category = "Partner Orders"
        const res = await api.post("/admin/task-templates", payload, adminHeaders)
        expect(res.status).toBe(201)
        if (!categoryId) categoryId = res.data.task_template.category_id
      }

      const itemRes = await api.post("/admin/inventory-items", { title: `Sec Fabric ${unique}` }, adminHeaders)
      expect(itemRes.status).toBe(200)
      inventoryItemId = itemRes.data.inventory_item.id

      const locRes = await api.post("/admin/stock-locations", { name: `Sec WH ${unique}` }, adminHeaders)
      expect(locRes.status).toBe(200)
      stockLocationId = locRes.data.stock_location.id

      const fromLocRes = await api.post("/admin/stock-locations", { name: `Sec From ${unique}` }, adminHeaders)
      expect(fromLocRes.status).toBe(200)
      const fromStockLocationId = fromLocRes.data.stock_location.id

      await createInventoryLevelsWorkflow(container).run({
        input: { inventory_levels: [{ inventory_item_id: inventoryItemId, location_id: stockLocationId, stocked_quantity: 0 }] },
      })

      const orderRes = await api.post(
        "/admin/inventory-orders",
        {
          order_lines: [{ inventory_item_id: inventoryItemId, quantity: 10, price: 5 }],
          quantity: 10,
          total_price: 50,
          status: "Pending",
          expected_delivery_date: new Date(Date.now() + 7 * 864e5).toISOString(),
          order_date: new Date().toISOString(),
          shipping_address: { address_1: "1 Ram Nagar Road", city: "Dharamshala", postal_code: "176215", country_code: "in", phone: "7580067026" },
          stock_location_id: stockLocationId,
          to_stock_location_id: stockLocationId,
          from_stock_location_id: fromStockLocationId,
          is_sample: false,
        },
        adminHeaders
      )
      expect(orderRes.status).toBe(201)
      inventoryOrderId = orderRes.data.inventoryOrder.id

      // Assign to the OWNER partner (creates the partner↔order ownership link).
      const sendRes = await api.post(
        `/admin/inventory-orders/${inventoryOrderId}/send-to-partner`,
        { partnerId: ownerPartnerId, notes: "sec-test" },
        adminHeaders
      )
      expect(sendRes.status).toBe(200)
    })

    it("shows booking_stage and never the bot's record", async () => {
      delete process.env.INDIA_POST_PROXY_URL
      delete process.env.INDIA_POST_PROXY_API_KEY

      const start = await api.post(`/partners/inventory-orders/${inventoryOrderId}/start`, {}, { headers: ownerHeaders })
      expect(start.status).toBe(200)

      const req = await api.post(
        `/partners/inventory-orders/${inventoryOrderId}/shipment`,
        { carrier: "india_post", weight_grams: 800, notes: "fragile" },
        { headers: ownerHeaders }
      )
      expect(req.status).toBe(200)
      expect(req.data.shipment).toMatchObject({ status: "booking_pending", awb: null, booking_stage: "requested" })
      const shipmentId = req.data.shipment.id

      const view1 = await api.get(`/partners/inventory-orders/${inventoryOrderId}`, { headers: ownerHeaders })
      const row1 = view1.data.inventoryOrder.shipments.find((s: any) => s.id === shipmentId)
      expect(row1).toMatchObject({ carrier: "india_post", status: "booking_pending", booking_stage: "requested", awb: null })

      // The bot booked it: AWB + reference recorded, still waiting for payment and the label.
      const fulfilled: any = getContainer().resolve(FULLFILLED_ORDERS_MODULE)
      const current = await fulfilled.retrieveInventoryShipment(shipmentId)
      await fulfilled.updateInventoryShipments({
        id: shipmentId,
        metadata: {
          ...(current.metadata || {}),
          auto_booking: {
            status: "booked",
            article_number: "EY751774445IN",
            booking_ref: "1584002829112643997",
            actor: "admin@jaalyantra.com",
            error: "secret bot error",
          },
        },
      })

      const view2 = await api.get(`/partners/inventory-orders/${inventoryOrderId}`, { headers: ownerHeaders })
      const row2 = view2.data.inventoryOrder.shipments.find((s: any) => s.id === shipmentId)
      expect(row2.booking_stage).toBe("waiting_confirm")
      expect(row2.status).toBe("booking_pending")
      expect(row2.awb).toBeNull()
      expect(row2.metadata?.auto_booking).toBeUndefined()
      const raw = JSON.stringify(view2.data)
      for (const secret of ["1584002829112643997", "EY751774445IN", "secret bot error", "admin@jaalyantra.com"]) {
        expect(raw).not.toContain(secret)
      }
      // What the partner asked for is still theirs to see.
      expect(row2.metadata?.manual_booking?.notes).toBe("fragile")
    })
    it("refuses a second booking while one is open; allows it after cancel or once moving", async () => {
      delete process.env.INDIA_POST_PROXY_URL
      delete process.env.INDIA_POST_PROXY_API_KEY

      const start = await api.post(`/partners/inventory-orders/${inventoryOrderId}/start`, {}, { headers: ownerHeaders })
      expect(start.status).toBe(200)

      const carriers0 = await api.get(`/partners/inventory-orders/${inventoryOrderId}/shipment-carriers`, { headers: ownerHeaders })
      expect(carriers0.status).toBe(200)
      expect(carriers0.data.open_booking).toBeNull()

      const first = await api.post(
        `/partners/inventory-orders/${inventoryOrderId}/shipment`,
        { carrier: "india_post", weight_grams: 800 },
        { headers: ownerHeaders }
      )
      expect(first.status).toBe(200)
      const firstId = first.data.shipment.id

      // Any carrier is refused while it is open — this is how the accidental
      // second (Delhivery) booking happened.
      for (const carrier of ["india_post", "delhivery"]) {
        const again = await api
          .post(`/partners/inventory-orders/${inventoryOrderId}/shipment`, { carrier, weight_grams: 800 }, { headers: ownerHeaders })
          .catch((e: any) => e.response)
        expect(again.status).toBe(409)
        expect(again.data.open_booking).toMatchObject({ id: firstId, carrier: "india_post", status: "booking_pending" })
        expect(again.data.message).toContain("open India Post booking")
      }

      const carriers1 = await api.get(`/partners/inventory-orders/${inventoryOrderId}/shipment-carriers`, { headers: ownerHeaders })
      expect(carriers1.data.open_booking).toMatchObject({ id: firstId })
      expect(carriers1.data.open_booking_message).toContain("Cancel it before booking another shipment")
      const view1 = await api.get(`/partners/inventory-orders/${inventoryOrderId}`, { headers: ownerHeaders })
      expect(view1.data.inventoryOrder.open_booking).toMatchObject({ id: firstId })

      // Cancelled → a new booking is allowed.
      const fulfilled: any = getContainer().resolve(FULLFILLED_ORDERS_MODULE)
      await fulfilled.updateInventoryShipments({ id: firstId, status: "cancelled" })
      const carriers2 = await api.get(`/partners/inventory-orders/${inventoryOrderId}/shipment-carriers`, { headers: ownerHeaders })
      expect(carriers2.data.open_booking).toBeNull()
      const second = await api.post(
        `/partners/inventory-orders/${inventoryOrderId}/shipment`,
        { carrier: "india_post", weight_grams: 800 },
        { headers: ownerHeaders }
      )
      expect(second.status).toBe(200)

      // In transit → the goods are moving; a further part-shipment is allowed.
      await fulfilled.updateInventoryShipments({ id: second.data.shipment.id, status: "in_transit" })
      const view2 = await api.get(`/partners/inventory-orders/${inventoryOrderId}`, { headers: ownerHeaders })
      expect(view2.data.inventoryOrder.open_booking).toBeNull()
      const third = await api.post(
        `/partners/inventory-orders/${inventoryOrderId}/shipment`,
        { carrier: "india_post", weight_grams: 800 },
        { headers: ownerHeaders }
      )
      expect(third.status).toBe(200)
    })
  })
})
