/**
 * Full inventory scoped to the partner (#3062 slice 6), through the real routes.
 *
 * A partner with two warehouses creates an item stocked at both, adjusts stock
 * with a reason (and reads that history back), reserves some, and lists with
 * filters. Another partner sees none of it: every route answers 404 and lists
 * come back empty. JYT's own warehouse, linked to the partner by mistake, is
 * still not theirs. Stock JYT holds at the partner's own warehouse (an active
 * earmark) can be seen but not changed by hand.
 *
 * Setup with no route of its own (marked "setup:"): linking warehouses to a
 * partner, marking JYT's core location, the JYT earmark.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/partner-inventory-full.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PARTNER_MODULE } from "../../src/modules/partner"

jest.setTimeout(240_000)

const PASSWORD = "supersecret"
const ok = { validateStatus: () => true }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  async function createPartner(label: string) {
    const unique = Date.now() + Math.random().toString(36).slice(2, 6)
    const email = `pinv-${label}-${unique}@jyt.test`
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    let login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    const res = await api.post(
      "/partners",
      { name: `PInv ${label} ${unique}`, handle: `pinv-${label}-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${login.data.token}` } }
    )
    expect(res.status).toBe(200)
    login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    return { id: res.data.partner.id as string, h: { headers: { Authorization: `Bearer ${login.data.token}` } } }
  }

  // setup: a warehouse linked to the partner (the warehouses route also registers carriers).
  async function linkWarehouse(partnerId: string, name: string) {
    const container = getContainer()
    const sl: any = container.resolve(Modules.STOCK_LOCATION)
    const wh = await sl.createStockLocations({ name, address: { address_1: "1 Mill Road", city: "Panipat", country_code: "in" } })
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: wh.id } }])
    return wh.id as string
  }

  describe("partner inventory, full and scoped", () => {
    it("create at two warehouses, adjust with a reason, reserve, filter; others and JYT stay out", async () => {
      const A = await createPartner("a")
      const B = await createPartner("b")
      const wh1 = await linkWarehouse(A.id, "A Panipat")
      const wh2 = await linkWarehouse(A.id, "A Jaipur")
      const whB = await linkWarehouse(B.id, "B Surat")

      // setup: JYT's own warehouse, marked core, and linked to A by mistake.
      const container = getContainer()
      const jyt = await linkWarehouse(A.id, "JYT Dharamshala")
      const ownership: any = container.resolve("location_ownership")
      await ownership.createLocationOwnerships({ stock_location_id: jyt, is_core: true })

      // ── Locations: A sees its two, never JYT's ──────────────────────────
      const locs = await api.get("/partners/inventory/stock-locations", A.h)
      expect(locs.status).toBe(200)
      expect(locs.data.stock_locations.map((l: any) => l.id).sort()).toEqual([wh1, wh2].sort())
      expect((await api.get(`/partners/inventory/stock-locations/${jyt}`, { ...A.h, ...ok })).status).toBe(404)
      const renamed = await api.post(`/partners/inventory/stock-locations/${wh2}`, { name: "A Jaipur Godown" }, A.h)
      expect(renamed.data.stock_location.name).toBe("A Jaipur Godown")

      // ── Create an item stocked at both warehouses ───────────────────────
      const created = await api.post(
        "/partners/inventory/items",
        {
          sku: `KANTHA-${Date.now()}`,
          title: "Kantha cotton, indigo",
          location_levels: [
            { location_id: wh1, stocked_quantity: 40 },
            { location_id: wh2, stocked_quantity: 10 },
          ],
        },
        A.h
      )
      expect(created.status).toBe(201)
      const itemId = created.data.inventory_item.id
      expect(created.data.inventory_item).toMatchObject({ stocked_quantity: 50 })

      // Creating at someone else's or JYT's warehouse is refused as "not found".
      const atJyt = await api.post("/partners/inventory/items", { title: "x", location_levels: [{ location_id: jyt }] }, { ...A.h, ...ok })
      expect(atJyt.status).toBe(404)
      const atB = await api.post("/partners/inventory/items", { title: "x", location_levels: [{ location_id: whB }] }, { ...A.h, ...ok })
      expect(atB.status).toBe(404)

      // ── Adjust with a reason; history reads it back ─────────────────────
      const adj = await api.post(
        `/partners/inventory/items/${itemId}/location-levels/${wh1}/adjust`,
        { adjustment: -4, reason: "damaged", note: "water stain" },
        A.h
      )
      expect(adj.status).toBe(200)
      expect(adj.data.adjustment).toMatchObject({ delta: -4, stocked_before: 40, stocked_after: 36, reason: "damaged" })
      const tooMuch = await api.post(
        `/partners/inventory/items/${itemId}/location-levels/${wh1}/adjust`,
        { adjustment: -100, reason: "lost" },
        { ...A.h, ...ok }
      )
      expect(tooMuch.status).toBe(400)
      const history = await api.get(`/partners/inventory/adjustments?inventory_item_id=${itemId}`, A.h)
      expect(history.data.adjustments).toHaveLength(1)
      expect(history.data.adjustments[0]).toMatchObject({ location_id: wh1, reason: "damaged", note: "water stain" })

      // ── Reserve at one warehouse ────────────────────────────────────────
      const res = await api.post("/partners/inventory/reservations", { inventory_item_id: itemId, location_id: wh1, quantity: 6 }, A.h)
      expect(res.status).toBe(201)
      const reservationId = res.data.reservation.id
      const item = await api.get(`/partners/inventory/items/${itemId}`, A.h)
      expect(item.data.inventory_item).toMatchObject({ stocked_quantity: 46, reserved_quantity: 6, available_quantity: 40 })
      // Stock can't drop below what is reserved.
      const belowReserved = await api.post(
        `/partners/inventory/items/${itemId}/location-levels/${wh1}/adjust`,
        { adjustment: -33, reason: "count" },
        { ...A.h, ...ok }
      )
      expect(belowReserved.status).toBe(400)

      // ── Lists with filters ──────────────────────────────────────────────
      const atJaipur = await api.get(`/partners/inventory/items?location_id=${wh2}`, A.h)
      expect(atJaipur.data.inventory_items.map((i: any) => i.id)).toContain(itemId)
      const byQ = await api.get(`/partners/inventory/items?q=indigo`, A.h)
      expect(byQ.data.inventory_items.map((i: any) => i.id)).toEqual([itemId])
      const reservations = await api.get(`/partners/inventory/reservations?inventory_item_id=${itemId}`, A.h)
      expect(reservations.data.reservations.map((r: any) => r.id)).toEqual([reservationId])

      // ── Partner B: nothing of A's, anywhere ─────────────────────────────
      const bList = await api.get("/partners/inventory/items", B.h)
      expect(bList.data.inventory_items.map((i: any) => i.id)).not.toContain(itemId)
      expect((await api.get(`/partners/inventory/items?location_id=${wh1}`, B.h)).data.count).toBe(0)
      for (const [method, url, body] of [
        ["get", `/partners/inventory/items/${itemId}`, undefined],
        ["post", `/partners/inventory/items/${itemId}`, { title: "mine now" }],
        ["delete", `/partners/inventory/items/${itemId}`, undefined],
        ["get", `/partners/inventory/items/${itemId}/location-levels`, undefined],
        ["post", `/partners/inventory/items/${itemId}/location-levels/${wh1}/adjust`, { adjustment: 1, reason: "found" }],
        ["get", `/partners/inventory/reservations/${reservationId}`, undefined],
        ["delete", `/partners/inventory/reservations/${reservationId}`, undefined],
        ["get", `/partners/inventory/stock-locations/${wh1}`, undefined],
        ["post", `/partners/inventory/stock-locations/${wh1}`, { name: "taken" }],
      ] as const) {
        const r = method === "get" || method === "delete"
          ? await (api as any)[method](url, { ...B.h, ...ok })
          : await (api as any)[method](url, body, { ...B.h, ...ok })
        expect([method, url, r.status]).toEqual([method, url, 404])
      }
      expect((await api.get("/partners/inventory/reservations", B.h)).data.reservations.map((r: any) => r.id)).not.toContain(reservationId)
      expect((await api.get("/partners/inventory/adjustments", B.h)).data.count).toBe(0)

      // ── JYT-held stock at A's own warehouse: visible, not changeable ────
      // setup: JYT fabric set aside for A at A's Jaipur warehouse (an earmark).
      const inv: any = container.resolve(Modules.INVENTORY)
      const silk = await inv.createInventoryItems({ sku: `JYT-SILK-${Date.now()}`, title: "Matka silk" })
      await inv.createInventoryLevels([{ inventory_item_id: silk.id, location_id: wh2, stocked_quantity: 30 }])
      const orders: any = container.resolve("inventory_orders")
      await orders.createMaterialEarmarks({
        inventory_item_id: silk.id,
        location_id: wh2,
        holder_partner_id: A.id,
        held_for_partner_id: A.id,
        quantity: 30,
        status: "active",
      })
      expect((await api.get(`/partners/inventory/items/${silk.id}`, A.h)).status).toBe(200)
      const silkAdjust = await api.post(
        `/partners/inventory/items/${silk.id}/location-levels/${wh2}/adjust`,
        { adjustment: -5, reason: "used" },
        { ...A.h, ...ok }
      )
      expect(silkAdjust.status).toBe(400)
      expect(String(silkAdjust.data.message)).toMatch(/JYT's/)
      const silkDelete = await api.delete(`/partners/inventory/items/${silk.id}`, { ...A.h, ...ok })
      expect(silkDelete.status).toBe(400)
      const [lvl] = await inv.listInventoryLevels({ inventory_item_id: silk.id, location_id: wh2 })
      expect(Number(lvl.stocked_quantity)).toBe(30)

      // ── A's own item: a level with stock won't delete; an empty one will; the last one won't ─
      const notEmpty = await api.delete(`/partners/inventory/items/${itemId}/location-levels/${wh2}`, { ...A.h, ...ok })
      expect(notEmpty.status).toBe(400)
      await api.post(`/partners/inventory/items/${itemId}/location-levels/${wh2}/adjust`, { adjustment: -10, reason: "count" }, A.h)
      const dropJaipur = await api.delete(`/partners/inventory/items/${itemId}/location-levels/${wh2}`, A.h)
      expect(dropJaipur.status).toBe(200)
      const dropLast = await api.delete(`/partners/inventory/items/${itemId}/location-levels/${wh1}`, { ...A.h, ...ok })
      expect(dropLast.status).toBe(400)
    })

    it("#3131: the stock item behind someone else's product is read-only, even stocked only at the maker; their own product's item stays editable", async () => {
      const maker = await createPartner("dsmaker")
      const other = await createPartner("dsother")
      const wh = await linkWarehouse(maker.id, "Maker Jaipur")
      const container = getContainer()
      const link: any = container.resolve(ContainerRegistrationKeys.LINK)
      const products: any = container.resolve(Modules.PRODUCT)
      const inv: any = container.resolve(Modules.INVENTORY)
      const channels: any = container.resolve(Modules.SALES_CHANNEL)
      const stores: any = container.resolve(Modules.STORE)

      // setup: a store (and its channel) for a partner.
      const storeFor = async (partnerId: string, name: string) => {
        const [ch] = await channels.createSalesChannels([{ name: `${name} channel` }])
        const [st] = await stores.createStores([{ name, default_sales_channel_id: ch.id }])
        await link.create({ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STORE]: { store_id: st.id } })
        return ch.id as string
      }
      // setup: a product in `channelId` whose one variant's stock item sits ONLY at the maker's warehouse.
      const productAtMaker = async (title: string, channelId: string | null) => {
        const u = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
        const [product] = await products.createProducts([
          { title: `${title} ${u}`, options: [{ title: "Size", values: ["M"] }], variants: [{ title: "M", options: { Size: "M" } }] },
        ])
        if (channelId) {
          await link.create({ [Modules.PRODUCT]: { product_id: product.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: channelId } })
        }
        const [item] = await inv.createInventoryItems([{ sku: `SKU-${u}`, title: `${title} M` }])
        await inv.createInventoryLevels([{ inventory_item_id: item.id, location_id: wh, stocked_quantity: 5 }])
        await link.create({ [Modules.PRODUCT]: { variant_id: product.variants[0].id }, [Modules.INVENTORY]: { inventory_item_id: item.id } })
        return item.id as string
      }

      const makerChannel = await storeFor(maker.id, "Maker store")
      const otherChannel = await storeFor(other.id, "Other store")
      const [jytChannel] = await channels.createSalesChannels([{ name: "JYT house" }])

      const jytItem = await productAtMaker("JYT kurta", jytChannel.id) // drop-ship: JYT's product, maker's stock
      const otherItem = await productAtMaker("Other's stole", otherChannel)
      const ownItem = await productAtMaker("Maker's own dupatta", makerChannel)

      for (const [itemId, title] of [[jytItem, "JYT kurta M"], [otherItem, "Other's stole M"]] as const) {
        // They see it and count their own stock of it (the drop-ship rule).
        expect((await api.get(`/partners/inventory/items/${itemId}`, maker.h)).status).toBe(200)
        const adjust = await api.post(`/partners/inventory/items/${itemId}/location-levels/${wh}/adjust`, { adjustment: -1, reason: "used" }, { ...maker.h, ...ok })
        expect(adjust.status).toBe(200)
        // They cannot rename or delete it.
        const rename = await api.post(`/partners/inventory/items/${itemId}`, { title: "hijacked" }, { ...maker.h, ...ok })
        const del = await api.delete(`/partners/inventory/items/${itemId}`, { ...maker.h, ...ok })
        expect([itemId, rename.status, del.status]).toEqual([itemId, 400, 400])
        expect(String(rename.data.message)).toMatch(/not yours/)
        const after = await inv.listInventoryItems({ id: itemId })
        expect(after.map((i: any) => i.title)).toEqual([title])
        const [lvl] = await inv.listInventoryLevels({ inventory_item_id: itemId, location_id: wh })
        expect(Number(lvl.stocked_quantity)).toBe(4)
      }

      // Their own product's item: rename and delete work.
      const renamed = await api.post(`/partners/inventory/items/${ownItem}`, { title: "Dupatta, mulberry" }, maker.h)
      expect(renamed.status).toBe(200)
      expect(renamed.data.inventory_item.title).toBe("Dupatta, mulberry")
      expect((await api.delete(`/partners/inventory/items/${ownItem}`, maker.h)).status).toBe(200)
    })
  })
})
