/**
 * "Send to": staff say where a finished run's goods go, the partner reads it,
 * and the partner's goods transfer goes there without naming a destination.
 *
 *   POST /admin/production-runs/:id/send-to
 *   GET  /partners/production-runs/:id          (send_to)
 *   POST /partners/production-runs/:id/transfers (no to_location_id)
 *
 * No carrier is booked anywhere here (there are no carrier credentials in CI):
 * every transfer is the "record without courier" kind.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PARTNER_MODULE } from "../../src/modules/partner"

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  describe("production run 'send to' destination", () => {
    const { api, getContainer } = getSharedTestEnv()
    let adminHeaders: { headers: Record<string, string> }
    const anyStatus = { validateStatus: () => true }

    async function createPartner(tag: string) {
      const email = `send-to-${tag}@jyt.test`
      const password = "supersecret"
      await api.post("/auth/partner/emailpass/register", { email, password })
      let login = await api.post("/auth/partner/emailpass", { email, password })
      const res = await api.post(
        "/partners",
        {
          name: `Send To ${tag}`,
          handle: `send-to-${tag}`,
          admin: { email, first_name: "Test", last_name: "Partner" },
        },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      expect(res.status).toBe(200)
      login = await api.post("/auth/partner/emailpass", { email, password })
      return {
        partnerId: res.data.partner.id as string,
        partnerHeaders: { Authorization: `Bearer ${login.data.token}` },
      }
    }

    async function createLocation(name: string, partnerId?: string) {
      const container = getContainer()
      const stockLocationService: any = container.resolve(Modules.STOCK_LOCATION)
      const created = await stockLocationService.createStockLocations({
        name,
        address: {
          address_1: "Khanyara Road",
          city: "Dharamshala",
          country_code: "IN",
          postal_code: "176215",
          phone: "9800000000",
        },
      })
      const locationId = Array.isArray(created) ? created[0].id : created.id
      if (partnerId) {
        const remoteLink: any = container.resolve(ContainerRegistrationKeys.LINK)
        await remoteLink.create({
          [PARTNER_MODULE]: { partner_id: partnerId },
          [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
        })
      }
      return locationId as string
    }

    async function createRun(partnerId: string, tag: string) {
      const design = await api.post(
        "/admin/designs",
        {
          name: `Send To Design ${tag}`,
          description: "x",
          design_type: "Original",
          status: "Approved",
          priority: "Medium",
        },
        adminHeaders
      )
      expect(design.status).toBe(201)
      const created = await api.post(
        "/admin/production-runs",
        { design_id: design.data.design.id, partner_id: partnerId, quantity: 1 },
        adminHeaders
      )
      expect(created.status).toBe(201)
      return created.data.production_run.id as string
    }

    beforeAll(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("🔴 a shop whose sales channel reaches several places sends from its default one", async () => {
      const tag = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      const { partnerId, partnerHeaders } = await createPartner(tag)
      const jytId = await createLocation(`JYT ${tag}`)
      const mineId = await createLocation(`Maker Warehouse ${tag}`)
      const container = getContainer()
      const link: any = container.resolve(ContainerRegistrationKeys.LINK)
      const channel = (await api.post("/admin/sales-channels", { name: `Shop ${tag}` }, adminHeaders)).data.sales_channel
      const storeService: any = container.resolve(Modules.STORE)
      const store = await storeService.createStores({
        name: `Shop ${tag}`,
        default_sales_channel_id: channel.id,
        supported_currencies: [{ currency_code: "inr", is_default: true }],
      })
      await link.create([
        { [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STORE]: { store_id: store.id } },
        ...[jytId, mineId].map((id) => ({
          [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id },
          [Modules.STOCK_LOCATION]: { stock_location_id: id },
        })),
      ])
      const runId = await createRun(partnerId, tag)
      await api.post(`/admin/production-runs/${runId}/send-to`, { kind: "location", location_id: jytId }, adminHeaders)
      const send = () => api.post(`/partners/production-runs/${runId}/transfers`, {}, { headers: partnerHeaders, ...anyStatus })

      // Nobody has said which place is theirs: refused, in words they can act on.
      const refused = await send()
      expect(refused.status).toBe(400)
      expect(String(refused.data.message)).toMatch(/Ask JYT to set your pickup location/)

      await storeService.updateStores(store.id, { default_location_id: mineId })
      const sent = await send()
      expect(sent.status).toBe(200)
      expect(sent.data.goods_transfer).toMatchObject({ from_location_id: mineId, to_location_id: jytId })
    })

    it("staff set a location, the partner reads it, and the transfer goes there", async () => {
      const tag = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      const { partnerId, partnerHeaders } = await createPartner(tag)
      await createLocation(`Maker Workshop ${tag}`, partnerId)
      const warehouseId = await createLocation(`JYT Warehouse ${tag}`)
      const elsewhereId = await createLocation(`Somewhere Else ${tag}`)
      const runId = await createRun(partnerId, tag)

      // Nothing set yet: the partner read says so with a null.
      const before = await api.get(`/partners/production-runs/${runId}`, {
        headers: partnerHeaders,
      })
      expect(before.status).toBe(200)
      expect(before.data.production_run.send_to).toBeNull()

      // A location that does not exist is refused.
      const missing = await api.post(
        `/admin/production-runs/${runId}/send-to`,
        { kind: "location", location_id: "sloc_does_not_exist" },
        { ...adminHeaders, ...anyStatus }
      )
      expect(missing.status).toBe(404)

      const set = await api.post(
        `/admin/production-runs/${runId}/send-to`,
        { kind: "location", location_id: warehouseId },
        adminHeaders
      )
      expect(set.status).toBe(200)
      expect(set.data.send_to).toMatchObject({
        kind: "location",
        location_id: warehouseId,
        name: `JYT Warehouse ${tag}`,
        summary: "Dharamshala 176215",
        missing: [],
      })

      // Read the row back: the typed columns, not a blob.
      const runService: any = getContainer().resolve("production_runs")
      const stored = await runService.retrieveProductionRun(runId)
      expect(stored.send_to_kind).toBe("location")
      expect(stored.send_to_location_id).toBe(warehouseId)
      expect(stored.send_to_order_id).toBeNull()

      // The partner sees it on the run, and on the list row.
      const read = await api.get(`/partners/production-runs/${runId}`, {
        headers: partnerHeaders,
      })
      expect(read.data.production_run.send_to).toMatchObject({
        kind: "location",
        location_id: warehouseId,
        name: `JYT Warehouse ${tag}`,
        city: "Dharamshala",
        postal_code: "176215",
      })
      expect(read.data.send_to).toMatchObject({ location_id: warehouseId })

      const list = await api.get(`/partners/production-runs?limit=50`, {
        headers: partnerHeaders,
      })
      const row = list.data.production_runs.find((r: any) => r.id === runId)
      expect(row.send_to).toMatchObject({ kind: "location", location_id: warehouseId })

      // A partner may not send it somewhere else.
      const elsewhere = await api.post(
        `/partners/production-runs/${runId}/transfers`,
        { to_location_id: elsewhereId },
        { headers: partnerHeaders, ...anyStatus }
      )
      expect(elsewhere.status).toBe(400)
      expect(String(elsewhere.data.message)).toMatch(/JYT has set where this work goes/)

      // No destination sent: it goes where staff said.
      const transfer = await api.post(
        `/partners/production-runs/${runId}/transfers`,
        { weight_grams: 400 },
        { headers: partnerHeaders, ...anyStatus }
      )
      expect(transfer.status).toBe(200)
      expect(transfer.data.goods_transfer.to_location_id).toBe(warehouseId)
      expect(transfer.data.goods_transfer.status).toBe("draft")

      const hops = await api.get(`/partners/production-runs/${runId}/transfers`, {
        headers: partnerHeaders,
      })
      expect(hops.data.goods_transfers).toHaveLength(1)
      expect(hops.data.goods_transfers[0]).toMatchObject({
        to_location_id: warehouseId,
        to_order_id: null,
        reason: "stock",
      })

      // Staff may still override on the admin mirror.
      const override = await api.post(
        `/admin/production-runs/${runId}/transfers`,
        { to_location_id: elsewhereId },
        { ...adminHeaders, ...anyStatus }
      )
      expect(override.status).toBe(200)
      expect(override.data.goods_transfer.to_location_id).toBe(elsewhereId)

      // Clearing puts the partner back to "ask JYT".
      const cleared = await api.post(
        `/admin/production-runs/${runId}/send-to`,
        { kind: null },
        adminHeaders
      )
      expect(cleared.data.send_to).toBeNull()
      const after = await api.get(`/partners/production-runs/${runId}`, {
        headers: partnerHeaders,
      })
      expect(after.data.production_run.send_to).toBeNull()
    })

    it("refuses a transfer with no destination on a run that has none", async () => {
      const tag = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      const { partnerId, partnerHeaders } = await createPartner(tag)
      await createLocation(`Maker Workshop ${tag}`, partnerId)
      const runId = await createRun(partnerId, tag)

      const refused = await api.post(
        `/partners/production-runs/${runId}/transfers`,
        {},
        { headers: partnerHeaders, ...anyStatus }
      )
      expect(refused.status).toBe(400)
      expect(String(refused.data.message)).toMatch(/Ask JYT where to send it/)

      const adminRefused = await api.post(
        `/admin/production-runs/${runId}/transfers`,
        {},
        { ...adminHeaders, ...anyStatus }
      )
      expect(adminRefused.status).toBe(400)

      const hops = await api.get(`/partners/production-runs/${runId}/transfers`, {
        headers: partnerHeaders,
      })
      expect(hops.data.goods_transfers).toHaveLength(0)
    })

    it("a customer destination shows the label only and records a customer leg", async () => {
      const tag = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      const { partnerId, partnerHeaders } = await createPartner(tag)
      await createLocation(`Maker Workshop ${tag}`, partnerId)
      const runId = await createRun(partnerId, tag)

      const orderService: any = getContainer().resolve(Modules.ORDER)
      const makeOrder = async (address: Record<string, any>) => {
        const created = await orderService.createOrders({
          currency_code: "inr",
          email: `buyer-${tag}@example.com`,
          shipping_address: address,
          items: [],
        })
        return (Array.isArray(created) ? created[0] : created).id as string
      }

      // No phone on the address: a courier could not deliver, so it is refused.
      const incompleteOrderId = await makeOrder({
        first_name: "Asha",
        last_name: "Rao",
        address_1: "12 Lake Road",
        city: "Pune",
        postal_code: "411001",
        country_code: "in",
      })
      const incomplete = await api.post(
        `/admin/production-runs/${runId}/send-to`,
        { kind: "customer", order_id: incompleteOrderId },
        { ...adminHeaders, ...anyStatus }
      )
      expect(incomplete.status).toBe(400)
      expect(String(incomplete.data.message)).toMatch(/missing phone/)

      // The run has no order of its own, so one must be named.
      const noOrder = await api.post(
        `/admin/production-runs/${runId}/send-to`,
        { kind: "customer" },
        { ...adminHeaders, ...anyStatus }
      )
      expect(noOrder.status).toBe(400)

      const orderId = await makeOrder({
        first_name: "Asha",
        last_name: "Rao",
        address_1: "12 Lake Road",
        city: "Pune",
        postal_code: "411001",
        country_code: "in",
        phone: "9811111111",
      })
      const set = await api.post(
        `/admin/production-runs/${runId}/send-to`,
        { kind: "customer", order_id: orderId },
        adminHeaders
      )
      expect(set.status).toBe(200)

      const read = await api.get(`/partners/production-runs/${runId}`, {
        headers: partnerHeaders,
      })
      const sendTo = read.data.production_run.send_to
      expect(sendTo).toMatchObject({
        kind: "customer",
        name: "Asha Rao",
        address_1: "12 Lake Road",
        summary: "Pune 411001",
        phone: "9811111111",
        location_id: null,
      })
      expect(JSON.stringify(sendTo)).not.toContain("example.com")

      const transfer = await api.post(
        `/partners/production-runs/${runId}/transfers`,
        {},
        { headers: partnerHeaders, ...anyStatus }
      )
      expect(transfer.status).toBe(200)
      expect(transfer.data.goods_transfer.to_location_id).toBeNull()
      expect(transfer.data.goods_transfer.to_order_id).toBe(orderId)

      const fulfilled: any = getContainer().resolve("fullfilled_orders")
      const row = await fulfilled.retrieveGoodsTransfer(transfer.data.goods_transfer.transfer_id)
      expect(row).toMatchObject({
        to_location_id: null,
        to_order_id: orderId,
        reason: "customer",
        status: "draft",
      })
    })
  })
})
