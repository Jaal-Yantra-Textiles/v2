import { createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { resolveMintSalesChannel } from "../../src/workflows/designs/lib/mint-sales-channel"
import { createRunsForDesignOrder } from "../../src/workflows/designs/create-runs-for-design-order"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"

jest.setTimeout(120 * 1000)

/**
 * #2595 — a shop product on a design order (Nikhil's case): a one-of-one shirt
 * from stock, a shirt in M made to order, and a new design, in ONE order.
 *
 * Real routes and real Medusa stock: the from-stock piece must be reserved when
 * the order is converted, the made-to-order one must not touch stock, and the
 * produce door must make a run for the made-to-order line only.
 *
 * Run: pnpm test:integration:http:shared ./integration-tests/http/design-order-product-lines
 */
setupSharedTestSuite(() => {
  describe("#2595 — shop products on a design order", () => {
    const { api, getContainer } = getSharedTestEnv()
    let adminHeaders: { headers: Record<string, string> }
    let lionVariantId: string
    let lionInventoryItemId: string
    let shirtVariantMId: string
    let locationId: string
    let lionDesignId: string

    const newDesign = async (name: string) =>
      (
        await api.post(
          "/admin/designs",
          {
            name: `${name} ${Date.now()}-${Math.random()}`,
            description: "x",
            design_type: "Original",
            status: "Commerce_Ready",
            priority: "Medium",
            estimated_cost: 3000,
            cost_currency: "inr",
          },
          adminHeaders
        )
      ).data.design.id as string

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)

      const { regions } = (await api.get("/admin/regions?limit=100", adminHeaders)).data
      const hasInr = (regions ?? []).some(
        (r: any) =>
          String(r.currency_code).toLowerCase() === "inr" &&
          (r.countries ?? []).some((c: any) => c.iso_2 === "in")
      )
      if (!hasInr) {
        await (container.resolve(Modules.REGION) as any).createRegions({
          name: "Product Lines INR",
          currency_code: "inr",
          countries: ["in"],
          automatic_taxes: true,
        })
      }
      const tax: any = container.resolve(Modules.TAX)
      if (!(await tax.listTaxRegions({ country_code: "in" })).length) {
        await createTaxRegionsWorkflow(container).run({
          input: [
            {
              country_code: "in",
              provider_id: "tp_system",
              default_tax_rate: { name: "GST", code: "GST", rate: 5 },
            } as any,
          ],
        })
      }

      // The design order's cart lives in the house channel; the stock has to
      // be reachable from it, as in prod.
      const channel = await resolveMintSalesChannel(container, {})
      if (!channel.sales_channel_id) throw new Error(`no house channel: ${channel.reason}`)
      const salesChannelId = channel.sales_channel_id

      const loc = await api.post(
        "/admin/stock-locations",
        { name: `Product Lines WH ${Date.now()}` },
        adminHeaders
      )
      locationId = loc.data.stock_location.id
      await api.post(
        `/admin/stock-locations/${locationId}/sales-channels`,
        { add: [salesChannelId] },
        adminHeaders
      )

      const mkProduct = async (title: string, sizes: string[]) => {
        const res = await api.post(
          "/admin/products",
          {
            title: `${title} ${Date.now()}`,
            status: "published",
            options: [{ title: "Size", values: sizes }],
            variants: sizes.map((s) => ({
              title: s,
              sku: `${title.slice(0, 3).toUpperCase()}-${s}-${Date.now()}`,
              manage_inventory: true,
              options: { Size: s },
              prices: [{ amount: 5000, currency_code: "inr" }],
            })),
            sales_channels: [{ id: salesChannelId }],
          },
          adminHeaders
        )
        return res.data.product
      }

      // The Lion shirt: one of one, in stock.
      const lion = await mkProduct("Lion Shirt", ["Default variant"])
      lionVariantId = lion.variants[0].id
      lionDesignId = await newDesign("Chupa")
      await api.post(`/admin/products/${lion.id}/linkDesign`, { designId: lionDesignId }, adminHeaders)
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: vrows } = await query.graph({
        entity: "product_variant",
        fields: ["id", "inventory_items.inventory_item_id"],
        filters: { id: lionVariantId },
      })
      lionInventoryItemId = vrows[0].inventory_items[0].inventory_item_id
      await api.post(
        `/admin/inventory-items/${lionInventoryItemId}/location-levels`,
        { location_id: locationId, stocked_quantity: 1 },
        adminHeaders
      )

      // The Tangaliya shirt in M: none on the shelf, made to order.
      const shirt = await mkProduct("Tangaliya Weave Shirt", ["S", "M"])
      shirtVariantMId = shirt.variants.find((v: any) => v.title === "M").id
      await api.post(
        `/admin/products/${shirt.id}/linkDesign`,
        { designId: await newDesign("Luong") },
        adminHeaders
      )
    })

    it("builds Nikhil's order from 2 products + 1 design, reserves the stock piece on convert, and produces only the made-to-order line", async () => {
      const container = getContainer()
      const trouserDesignId = await newDesign("Trouser")

      // The Lion shirt's design is already in ANOTHER open checkout as a design
      // line. That blocked Nikhil's order; a product line must not be blocked.
      const other = await api
        .post("/admin/designs/draft-order", { design_ids: [lionDesignId], currency_code: "inr", country_code: "in" }, adminHeaders)
        .catch((e: any) => e.response)
      expect(other.status).toBe(200)

      const res = await api
        .post(
          "/admin/designs/draft-order",
          {
            design_ids: [trouserDesignId],
            price_overrides: { [trouserDesignId]: 4000 },
            override_currency: "inr",
            product_lines: [
              { variant_id: lionVariantId, price: 6000, fulfil: "stock" },
              { variant_id: shirtVariantMId, price: 4500, fulfil: "make" },
            ],
            currency_code: "inr",
            country_code: "in",
          },
          adminHeaders
        )
        .catch((e: any) => e.response)
      if (res.status !== 200) throw new Error(`draft-order ${res.status}: ${JSON.stringify(res.data)}`)
      const cartId = res.data.cart.id

      // Read the lines back — the response is not the record.
      const carts: any = container.resolve(Modules.CART)
      const lines = await carts.listLineItems({ cart_id: cartId })
      expect(lines).toHaveLength(3)
      const lionLine = lines.find((l: any) => l.metadata?.product_variant_id === lionVariantId)
      const shirtLine = lines.find((l: any) => l.metadata?.product_variant_id === shirtVariantMId)
      expect(lionLine).toMatchObject({ variant_id: lionVariantId, metadata: expect.objectContaining({ fulfil: "stock" }) })
      expect(Number(lionLine.unit_price)).toBe(6000)
      // The shop name and the size, not the design's name.
      expect(shirtLine.title).toMatch(/^Tangaliya Weave Shirt \d+ \(M\)$/)
      expect(shirtLine.variant_id ?? null).toBeNull()

      // Nothing is reserved until the order exists.
      const inventory: any = container.resolve(Modules.INVENTORY)
      expect(await inventory.listReservationItems({ inventory_item_id: lionInventoryItemId })).toHaveLength(0)

      const conv = await api
        .post(`/admin/designs/orders/${lionLine.id}/convert`, { payment_mode: "prepaid" }, adminHeaders)
        .catch((e: any) => e.response)
      if (conv.status !== 200) throw new Error(`convert ${conv.status}: ${JSON.stringify(conv.data)}`)
      const orderId = conv.data.design_order_conversion.order_id

      const orders: any = container.resolve(Modules.ORDER)
      const order = await orders.retrieveOrder(orderId, { relations: ["items"] })
      const lionItem = order.items.find((i: any) => i.metadata?.product_variant_id === lionVariantId)
      const shirtItem = order.items.find((i: any) => i.metadata?.product_variant_id === shirtVariantMId)
      expect(lionItem.variant_id).toBe(lionVariantId)
      expect(shirtItem.variant_id ?? null).toBeNull()

      // The one-of-one is now held for this order: the shop can't sell it again.
      const reservations = await inventory.listReservationItems({ inventory_item_id: lionInventoryItemId })
      expect(reservations).toHaveLength(1)
      expect(reservations[0].line_item_id).toBe(lionItem.id)
      const [level] = await inventory.listInventoryLevels({ inventory_item_id: lionInventoryItemId, location_id: locationId })
      expect(Number(level.reserved_quantity)).toBe(1)

      // Produce: the trouser design and the made-to-order shirt get runs; the
      // stock shirt is already made.
      const produced = await createRunsForDesignOrder(container, orderId)
      expect(produced.created).toBe(2)
      const runs = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).listProductionRuns(
        { order_id: [orderId] },
        { select: ["id", "order_line_item_id", "product_id", "variant_id"] }
      )
      expect(runs.map((r: any) => r.order_line_item_id).sort()).toEqual(
        order.items
          .filter((i: any) => i.id !== lionItem.id)
          .map((i: any) => i.id)
          .sort()
      )
      const shirtRun = runs.find((r: any) => r.order_line_item_id === shirtItem.id)
      expect(shirtRun.variant_id).toBe(shirtVariantMId)
    })

    it("a product line in an open checkout does not lock its design for a NEW piece of that design", async () => {
      const designId = await newDesign("Shared")
      const channel = await resolveMintSalesChannel(getContainer(), {})
      const product = (
        await api.post(
          "/admin/products",
          {
            title: `Shared ${Date.now()}`,
            status: "published",
            options: [{ title: "Size", values: ["One"] }],
            variants: [{ title: "One", manage_inventory: false, options: { Size: "One" }, prices: [{ amount: 100, currency_code: "inr" }] }],
            sales_channels: [{ id: channel.sales_channel_id }],
          },
          adminHeaders
        )
      ).data.product
      await api.post(`/admin/products/${product.id}/linkDesign`, { designId }, adminHeaders)

      const first = await api
        .post(
          "/admin/designs/draft-order",
          { product_lines: [{ variant_id: product.variants[0].id, price: 100, fulfil: "make" }], currency_code: "inr", country_code: "in" },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(first.status).toBe(200)

      // Same design, as a design line (a new piece): still allowed.
      const second = await api
        .post(
          "/admin/designs/draft-order",
          { design_ids: [designId], currency_code: "inr", country_code: "in" },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(second.status).toBe(200)

      // A design LINE still blocks a second design line, as before.
      const third = await api
        .post(
          "/admin/designs/draft-order",
          { design_ids: [designId], currency_code: "inr", country_code: "in" },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(third.status).not.toBe(200)
      expect(JSON.stringify(third.data)).toMatch(/already in checkout/)
    })

    // A product whose design is ALREADY on someone else's converted sale — the
    // Lion shirt's design on Rohan's #5013.
    const productOnSoldDesign = async () => {
      const designId = await newDesign("Sold")
      const sale = await api.post(
        "/admin/designs/draft-order",
        { design_ids: [designId], currency_code: "inr", country_code: "in" },
        adminHeaders
      )
      const [saleLine] = await (getContainer().resolve(Modules.CART) as any).listLineItems({ cart_id: sale.data.cart.id })
      const conv = await api
        .post(`/admin/designs/orders/${saleLine.id}/convert`, { payment_mode: "prepaid" }, adminHeaders)
        .catch((e: any) => e.response)
      if (conv.status !== 200) throw new Error(`convert ${conv.status}: ${JSON.stringify(conv.data)}`)
      const channel = await resolveMintSalesChannel(getContainer(), {})
      const product = (
        await api.post(
          "/admin/products",
          {
            title: `Sold Design Product ${Date.now()}`,
            status: "published",
            options: [{ title: "Size", values: ["One"] }],
            variants: [{ title: "One", manage_inventory: false, options: { Size: "One" }, prices: [{ amount: 100, currency_code: "inr" }] }],
            sales_channels: [{ id: channel.sales_channel_id }],
          },
          adminHeaders
        )
      ).data.product
      await api.post(`/admin/products/${product.id}/linkDesign`, { designId }, adminHeaders)
      return product.variants[0].id as string
    }

    it("an order of products whose design sold before is NOT read as converted: deposit and amend still work", async () => {
      const variantId = await productOnSoldDesign()
      const res = await api
        .post(
          "/admin/designs/draft-order",
          { product_lines: [{ variant_id: variantId, price: 2000, fulfil: "make" }], currency_code: "inr", country_code: "in" },
          adminHeaders
        )
        .catch((e: any) => e.response)
      if (res.status !== 200) throw new Error(`draft-order ${res.status}: ${JSON.stringify(res.data)}`)
      const [line] = await (getContainer().resolve(Modules.CART) as any).listLineItems({ cart_id: res.data.cart.id })

      // The detail page and the list must not show the OTHER buyer's sale
      // (reached through the product's design) as this order's.
      const detail = await api.get(`/admin/designs/orders/${line.id}`, adminHeaders)
      expect(detail.data.design_order.order).toBeNull()
      const list = await api.get(`/admin/designs/orders?limit=500`, adminHeaders)
      const row = list.data.design_orders.find((o: any) => o.cart_id === res.data.cart.id)
      expect(row.order).toBeNull()
      expect(row.items[0]).toMatchObject({ kind: "product", quantity: 1 })

      const dep = await api
        .post(`/admin/designs/orders/${line.id}/deposit`, { deposit_pct: 50, notify_buyer: false }, adminHeaders)
        .catch((e: any) => e.response)
      expect([dep.status, dep.data?.reason]).toEqual([200, undefined])

      // Amend: add a shop product; the same variant again is refused.
      const amend = await api
        .post(
          `/admin/designs/orders/${line.id}/items`,
          { add_product_lines: [{ variant_id: shirtVariantMId, price: 4500, fulfil: "make" }] },
          adminHeaders
        )
        .catch((e: any) => e.response)
      if (amend.status !== 200) throw new Error(`amend ${amend.status}: ${JSON.stringify(amend.data)}`)
      const lines = await (getContainer().resolve(Modules.CART) as any).listLineItems({ cart_id: res.data.cart.id })
      const added = lines.find((l: any) => l.metadata?.product_variant_id === shirtVariantMId)
      expect(added.title).toMatch(/^Tangaliya Weave Shirt \d+ \(M\)$/)
      expect(added.metadata).toMatchObject({ line_kind: "product", added_by_amend: true })

      const again = await api
        .post(
          `/admin/designs/orders/${line.id}/items`,
          { add_product_lines: [{ variant_id: shirtVariantMId, price: 4500, fulfil: "make" }] },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(again.status).toBe(400)
      expect(again.data.reason).toBe("product_already_in_order")
    })

    it("refuses a product with no design behind it, before any cart is made", async () => {
      const channel = await resolveMintSalesChannel(getContainer(), {})
      const bare = (
        await api.post(
          "/admin/products",
          {
            title: `Bare ${Date.now()}`,
            status: "published",
            options: [{ title: "Size", values: ["One"] }],
            variants: [{ title: "One", manage_inventory: false, options: { Size: "One" }, prices: [{ amount: 100, currency_code: "inr" }] }],
            sales_channels: [{ id: channel.sales_channel_id }],
          },
          adminHeaders
        )
      ).data.product
      const res = await api
        .post(
          "/admin/designs/draft-order",
          { product_lines: [{ variant_id: bare.variants[0].id, price: 100, fulfil: "make" }], currency_code: "inr", country_code: "in" },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(res.status).toBe(400)
      expect(JSON.stringify(res.data)).toMatch(/no design behind it/)
    })
  })
})
