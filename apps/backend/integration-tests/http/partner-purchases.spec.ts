/**
 * #2732 S1 — a producer partner orders materials from a supplier partner.
 *
 * What must hold:
 * - only a partner whose active plan has `producer: true` may create one;
 * - the order goes FROM the supplier's warehouse TO the producer's, and the
 *   producer is recorded as the buyer;
 * - it is NOT sent: the supplier is not linked and does not see it (that waits
 *   for payment, S1b);
 * - the producer's existing incoming-deliveries screen finds it, and their
 *   count posts the stock at THEIR warehouse;
 * - nobody else can read it.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("partner purchases (#2732 S1)", () => {
    let adminHeaders: any
    let unique: number

    const post = async (url: string, body: any, cfg?: any) => {
      try {
        return await api.post(url, body, cfg)
      } catch (err: any) {
        throw new Error(`POST ${url} failed: ${err?.response?.status} ${JSON.stringify(err?.response?.data)}`)
      }
    }

    const makePartner = async (label: string) => {
      const email = `purchase-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `Purchase ${label} ${unique}`, handle: `purchase-${label}-${unique}`, admin: { email, first_name: "P", last_name: "B" } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const l2 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      return { id: p.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    const makeLocation = async (name: string) =>
      (await post("/admin/stock-locations", { name: `${name} ${unique}` }, adminHeaders)).data.stock_location.id as string

    const linkWarehouse = async (partnerId: string, locationId: string) => {
      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: locationId } }])
    }

    const makeItem = async (title: string) =>
      (await post("/admin/inventory-items", { title, sku: `${title}-${unique}`.replace(/\s+/g, "-") }, adminHeaders)).data
        .inventory_item.id as string

    const stockItemAt = async (itemId: string, locationId: string, qty: number) => {
      const inv: any = getContainer().resolve(Modules.INVENTORY)
      await inv.createInventoryLevels([{ inventory_item_id: itemId, location_id: locationId, stocked_quantity: qty }])
    }

    const stockAt = async (itemId: string, locationId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "inventory_level",
        fields: ["stocked_quantity"],
        filters: { inventory_item_id: itemId, location_id: locationId },
      })
      return Number(data?.[0]?.stocked_quantity ?? 0)
    }

    /** Put the partner on a plan; `producer` decides the feature. Cancels any other active subscription first. */
    const subscribe = async (partnerId: string, producer: boolean) => {
      const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
      const existing = await plans.listPartnerSubscriptions({ partner_id: partnerId, status: "active" })
      for (const s of existing) await plans.updatePartnerSubscriptions({ id: s.id, status: "canceled" })
      const plan = await plans.createPartnerPlans({
        name: `Plan ${producer ? "prod" : "basic"} ${unique}`,
        slug: `plan-${producer ? "prod" : "basic"}-${unique}-${Math.random().toString(36).slice(2, 7)}`,
        price: producer ? 2000 : 0,
        currency_code: "inr",
        features: producer ? { producer: true, payment_processing_fee: "2%" } : { analytics: false },
      })
      await plans.createPartnerSubscriptions({
        partner_id: partnerId,
        plan_id: plan.id,
        status: "active",
        current_period_start: new Date(),
      })
    }

    /** A producer, a supplier, and one material the supplier stocks. */
    const setup = async () => {
      const producer = await makePartner("producer")
      const supplier = await makePartner("supplier")
      // Self-registered partners start pending until we activate them (#2725).
      const partners: any = getContainer().resolve(PARTNER_MODULE)
      await partners.updatePartners({ id: supplier.id, status: "active" })
      const producerWh = await makeLocation("Producer WH")
      const supplierWh = await makeLocation("Supplier WH")
      await linkWarehouse(producer.id, producerWh)
      await linkWarehouse(supplier.id, supplierWh)
      const silk = await makeItem("Eri Silk")
      await stockItemAt(silk, supplierWh, 100)
      return { producer, supplier, producerWh, supplierWh, silk }
    }

    beforeEach(async () => {
      unique = Date.now()
      await createAdminUser(getContainer())
      await ensureHouseStoreRegion(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("a producer orders material; it is recorded, unsent, and lands in THEIR warehouse on receipt", async () => {
      const { producer, supplier, producerWh, supplierWh, silk } = await setup()
      await subscribe(producer.id, true)

      const created = await post(
        "/partners/purchases",
        {
          supplier_partner_id: supplier.id,
          order_lines: [{ inventory_item_id: silk, quantity: 12, price: 450 }],
          notes: "natural ecru",
        },
        producer.headers
      )
      expect(created.status).toBe(201)
      const purchase = created.data.purchase
      expect(purchase.status).toBe("Pending")
      expect(purchase.total_price).toBe(5400)
      expect(purchase.supplier).toEqual({ id: supplier.id, name: `Purchase supplier ${unique}` })
      expect(purchase.notes).toBe("natural ecru")
      expect(purchase.lines).toHaveLength(1)
      expect(purchase.lines[0]).toMatchObject({ quantity: 12, price: 450, received: 0 })

      // Read the row back: buyer recorded, route supplier → producer.
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data: rows } = await query.graph({
        entity: "inventory_orders",
        fields: ["id", "buyer_partner_id", "supplier_partner_id", "payment_terms", "partner.id", "stock_locations.id"],
        filters: { id: purchase.id },
      })
      expect(rows[0].buyer_partner_id).toBe(producer.id)
      expect(rows[0].supplier_partner_id).toBe(supplier.id)
      expect(rows[0].payment_terms).toBe("on_receipt")
      const partnerLink = rows[0].partner
      expect(Array.isArray(partnerLink) ? partnerLink.length : partnerLink ? 1 : 0).toBe(0)
      expect((rows[0].stock_locations ?? []).map((l: any) => l.id).sort()).toEqual([producerWh, supplierWh].sort())

      // NOT sent: the supplier's work list does not contain it.
      const supplierList = await api.get("/partners/inventory-orders", supplier.headers)
      expect(Array.isArray(supplierList.data.inventory_orders)).toBe(true)
      const supplierIds = supplierList.data.inventory_orders.map((o: any) => o.id)
      expect(supplierIds).not.toContain(purchase.id)

      // The producer's purchase list and detail.
      const list = await api.get("/partners/purchases", producer.headers)
      expect(list.data.purchases.map((p: any) => p.id)).toContain(purchase.id)
      const detail = await api.get(`/partners/purchases/${purchase.id}`, producer.headers)
      expect(detail.data.purchase.id).toBe(purchase.id)

      // Their existing incoming-deliveries screen finds it, and their count posts stock there.
      let incoming = await api.get("/partners/incoming-deliveries", producer.headers)
      expect(incoming.data.incoming_deliveries.map((d: any) => d.id)).toContain(purchase.id)

      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      await svc.updateInventoryOrders({ id: purchase.id, status: "Shipped" })
      const res = await post(
        `/partners/incoming-deliveries/${purchase.id}/receive`,
        { lines: [{ order_line_id: purchase.lines[0].id, quantity: 12 }] },
        producer.headers
      )
      expect(res.status).toBe(200)
      expect(await stockAt(silk, producerWh)).toBeCloseTo(12)

      const after = await api.get(`/partners/purchases/${purchase.id}`, producer.headers)
      expect(after.data.purchase.lines[0].received).toBeCloseTo(12)
    })

    it("refuses a partner without the producer plan, and writes nothing", async () => {
      const { producer, supplier, silk } = await setup()
      await subscribe(producer.id, false)

      const res = await api
        .post(
          "/partners/purchases",
          { supplier_partner_id: supplier.id, order_lines: [{ inventory_item_id: silk, quantity: 1, price: 1 }] },
          producer.headers
        )
        .catch((e: any) => e.response)
      expect(res.status).toBe(400)
      expect(JSON.stringify(res.data)).toMatch(/producer plan/)

      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const orders = await svc.listInventoryOrders({ buyer_partner_id: producer.id })
      expect(orders).toHaveLength(0)
    })

    it("refuses material the supplier does not stock", async () => {
      const { producer, supplier } = await setup()
      await subscribe(producer.id, true)
      const notStocked = await makeItem("Hemp")

      const res = await api
        .post(
          "/partners/purchases",
          { supplier_partner_id: supplier.id, order_lines: [{ inventory_item_id: notStocked, quantity: 1, price: 1 }] },
          producer.headers
        )
        .catch((e: any) => e.response)
      expect(res.status).toBe(400)
      expect(JSON.stringify(res.data)).toMatch(/not stocked/)
    })

    // #2935 — a supplier's PRODUCTS are not for sale to other partners until
    // the supplier opens them, per product. Raw material stays buyable.
    it("a supplier's product is offered to other partners only after the supplier opens it", async () => {
      const { producer, supplier, supplierWh, silk } = await setup()
      await subscribe(producer.id, true)

      // The supplier's own product, with stock at their warehouse.
      const created = await post(
        "/admin/products",
        {
          title: `Handloom sheet ${unique}`,
          options: [{ title: "Size", values: ["Queen"] }],
          variants: [{ title: "Queen", sku: `SHEET-${unique}`, manage_inventory: true, options: { Size: "Queen" }, prices: [] }],
        },
        adminHeaders
      )
      const productId = created.data.product.id as string
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data: vlinks } = await query.graph({
        entity: "product_variant_inventory_item",
        fields: ["inventory_item_id"],
        filters: { variant_id: created.data.product.variants[0].id },
      })
      const sheet = vlinks[0].inventory_item_id as string
      await stockItemAt(sheet, supplierWh, 10)
      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await link.create([{ [PARTNER_MODULE]: { partner_id: supplier.id }, [Modules.PRODUCT]: { product_id: productId } }])

      const offered = async () => ({
        bySupplier: (await api.get(`/partners/purchases/suppliers/${supplier.id}/materials`, producer.headers)).data.materials.map((m: any) => m.id),
        catalog: (await api.get("/partners/purchases/materials", producer.headers)).data.materials
          .filter((m: any) => m.supplier.id === supplier.id)
          .map((m: any) => m.id),
      })
      const buy = () =>
        api
          .post(
            "/partners/purchases",
            { supplier_partner_id: supplier.id, order_lines: [{ inventory_item_id: sheet, quantity: 1, price: 900 }] },
            producer.headers
          )
          .catch((e: any) => e.response)

      // Closed: not listed anywhere, and a direct purchase is refused.
      let o = await offered()
      expect(o.bySupplier).toEqual([silk])
      expect(o.catalog).toEqual([silk])
      const refused = await buy()
      expect(refused.status).toBe(400)

      // Only the OWNER can open it.
      const notOwner = await api
        .post(`/partners/products/${productId}/open-to-partners`, { open_to_partners: true }, producer.headers)
        .catch((e: any) => e.response)
      expect(notOwner.status).toBeGreaterThanOrEqual(400)

      await post(`/partners/products/${productId}/open-to-partners`, { open_to_partners: true }, supplier.headers)
      o = await offered()
      expect(o.bySupplier.sort()).toEqual([silk, sheet].sort())
      expect(o.catalog.sort()).toEqual([silk, sheet].sort())
      const bought = await buy()
      expect(bought.status).toBe(201)

      // Closed again: gone from the catalog.
      await post(`/partners/products/${productId}/open-to-partners`, { open_to_partners: false }, supplier.headers)
      o = await offered()
      expect(o.bySupplier).toEqual([silk])
    })

    it("a producer sees active suppliers with a warehouse and what they stock; a non-producer sees nothing", async () => {
      const { producer, supplier, silk } = await setup()
      const pending = await makePartner("pending")
      await linkWarehouse(pending.id, await makeLocation("Pending WH"))
      await subscribe(producer.id, true)

      const res = await api.get("/partners/purchases/suppliers", producer.headers)
      expect(res.data.producer).toBe(true)
      expect(res.data.has_warehouse).toBe(true)
      const ids = res.data.suppliers.map((s: any) => s.id)
      expect(ids).toContain(supplier.id)
      expect(ids).not.toContain(producer.id)
      expect(ids).not.toContain(pending.id)

      const mats = await api.get(`/partners/purchases/suppliers/${supplier.id}/materials`, producer.headers)
      expect(mats.data.materials.map((m: any) => m.id)).toEqual([silk])
      expect(mats.data.materials[0].stocked_quantity).toBeUndefined()

      await subscribe(producer.id, false)
      const none = await api.get("/partners/purchases/suppliers", producer.headers)
      expect(none.data.producer).toBe(false)
      expect(none.data.suppliers).toEqual([])
      const denied = await api
        .get(`/partners/purchases/suppliers/${supplier.id}/materials`, producer.headers)
        .catch((e: any) => e.response)
      expect(denied.status).toBe(400)
    })

    it("the material catalogue shows photos, the listed price and who sells it, across suppliers", async () => {
      const { producer, supplier, silk } = await setup()
      await subscribe(producer.id, true)

      // A second supplier in a named town, selling a photographed, priced cotton.
      const weaver = await makePartner("weaver")
      const partners: any = getContainer().resolve(PARTNER_MODULE)
      await partners.updatePartners({ id: weaver.id, status: "active" })
      const weaverWh = (
        await post(
          "/admin/stock-locations",
          { name: `Weaver WH ${unique}`, address: { address_1: "1 Loom Lane", city: "Bhuj", province: "GJ", country_code: "in" } },
          adminHeaders
        )
      ).data.stock_location.id as string
      await linkWarehouse(weaver.id, weaverWh)
      const kala = await makeItem("Kala Cotton")
      await stockItemAt(kala, weaverWh, 40)
      await post(
        `/admin/inventory-items/${kala}/rawmaterials`,
        {
          rawMaterialData: {
            name: "Kala Cotton",
            composition: "100% Kala cotton",
            unit_of_measure: "Meter",
            unit_cost: 300,
            cost_currency: "INR",
            color: "Rust",
            width: "50",
            minimum_order_quantity: 3,
            lead_time_days: 10,
            media: { files: ["https://cdn.jyt.test/kala-1.jpg", "https://cdn.jyt.test/kala-2.jpg"] },
            status: "Active",
          },
        },
        adminHeaders
      )

      const res = await api.get("/partners/purchases/materials", producer.headers)
      const rows = res.data.materials as any[]
      expect(res.data.count).toBe(rows.length)

      const cotton = rows.find((r) => r.id === kala && r.supplier.id === weaver.id)
      expect(cotton).toMatchObject({
        title: "Kala Cotton",
        photos: ["https://cdn.jyt.test/kala-1.jpg", "https://cdn.jyt.test/kala-2.jpg"],
        unit: "Meter",
        unit_price: 300,
        currency_code: "inr",
        composition: "100% Kala cotton",
        width: "50",
        minimum_order_quantity: 3,
        lead_time_days: 10,
        supplier: { id: weaver.id, name: `Purchase weaver ${unique}`, place: "Bhuj, GJ" },
      })
      // Stock counts stay the supplier's business.
      expect(cotton.stocked_quantity).toBeUndefined()

      // An unpriced, unphotographed material still shows, after the ones a buyer can judge.
      const plain = rows.find((r) => r.id === silk && r.supplier.id === supplier.id)
      expect(plain).toMatchObject({ photos: [], unit_price: null })
      expect(rows.indexOf(cotton)).toBeLessThan(rows.indexOf(plain))

      // Never offers the producer's own stock.
      expect(rows.some((r) => r.supplier.id === producer.id)).toBe(false)

      await subscribe(producer.id, false)
      const denied = await api.get("/partners/purchases/materials", producer.headers).catch((e: any) => e.response)
      expect(denied.status).toBe(400)
    })

    it("material a storeless producer stocks is pickable for their design, and the BOM line sits at their warehouse", async () => {
      const { producer, supplier, producerWh, supplierWh, silk } = await setup()
      // What they bought: a plain inventory item (no raw-material record) at their warehouse.
      await stockItemAt(silk, producerWh, 12)
      // Someone else's stock must not leak into their picker.
      const otherOnly = await makeItem("Supplier Only Yarn")
      await stockItemAt(otherOnly, supplierWh, 5)

      const picker = await api.get("/partners/inventory-items/raw-materials?limit=100", producer.headers)
      const own = picker.data.inventory_items.filter((r: any) => r.own_stock)
      expect(own.map((r: any) => r.inventory_item_id)).toEqual([silk])
      expect(picker.data.inventory_items.map((r: any) => r.inventory_item_id)).not.toContain(otherOnly)
      const searched = await api.get("/partners/inventory-items/raw-materials?q=eri", producer.headers)
      expect(searched.data.inventory_items.map((r: any) => r.inventory_item_id)).toContain(silk)
      void supplier

      const design = (await post("/partners/designs", { name: `Throw ${unique}` }, producer.headers)).data.design
      await post(`/partners/designs/${design.id}/inventory`, { inventoryIds: [silk] }, producer.headers)
      const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      const rows = await pg("design_design_inventory_inventory_item")
        .where({ design_id: design.id, inventory_item_id: silk })
        .whereNull("deleted_at")
        .select("location_id")
      expect(rows).toHaveLength(1)
      expect(rows[0].location_id).toBe(producerWh)
    })

    it("another partner cannot read a producer's purchase", async () => {
      const { producer, supplier, silk } = await setup()
      await subscribe(producer.id, true)
      const created = await post(
        "/partners/purchases",
        { supplier_partner_id: supplier.id, order_lines: [{ inventory_item_id: silk, quantity: 2, price: 10 }] },
        producer.headers
      )
      const id = created.data.purchase.id

      for (const who of [supplier]) {
        const res = await api.get(`/partners/purchases/${id}`, who.headers).catch((e: any) => e.response)
        expect(res.status).toBe(404)
        const list = await api.get("/partners/purchases", who.headers)
        expect(list.data.purchases.map((p: any) => p.id)).not.toContain(id)
      }
    })
  })
})
