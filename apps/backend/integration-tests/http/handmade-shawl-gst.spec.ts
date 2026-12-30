import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"

import { recheckInGstSlabJob } from "../../src/api/admin/ops/maintenance-jobs/recheck-in-gst-slab-job"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(400 * 1000)

const settle = (p: Promise<any>) => p.catch((e: any) => e.response)

/**
 * A shawl made by hand is 5% GST at any price, but only once JYT staff marked
 * it. Quote, cart, order, order edit and the GST recheck must all agree, and a
 * partner must not be able to lower the rate.
 *
 * Runs on the real `in-gst` provider, with prices that include GST, as in India.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("handmade shawls and GST", () => {
    let admin: { headers: any }
    let shop: QuoteFixture
    let store: { headers: any }
    let n = 0

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(container)
      admin = { headers: (await getAuthHeaders(api)).headers }

      const pricing: any = container.resolve(Modules.PRICING)
      const [pref] = await pricing.listPricePreferences({ attribute: "currency_code", value: "inr" })
      if (pref) await pricing.updatePricePreferences(pref.id, { is_tax_inclusive: true })
      else await pricing.createPricePreferences({ attribute: "currency_code", value: "inr", is_tax_inclusive: true })

      shop = await setupQuoteFixture(api, getContainer)
      store = { headers: { "x-publishable-api-key": shop.publishableKey } }

      const tax: any = container.resolve(Modules.TAX)
      const [region] = await tax.listTaxRegions({ country_code: "in", parent_id: null })
      if (region) {
        await tax.updateTaxRegions({ id: region.id, provider_id: "tp_in-gst_in-gst" })
      } else {
        await createTaxRegionsWorkflow(container).run({
          input: [
            {
              country_code: "in",
              provider_id: "tp_in-gst_in-gst",
              default_tax_rate: { name: "India GST", code: "IN-GST", rate: 5 },
            } as any,
          ],
        })
      }
    })

    /** A product in the partner's shop at one price, GST included. */
    const product = async (price: number, opts: { hs_code?: string | null; title?: string } = {}) => {
      const tag = `${shop.unique}-${++n}`
      const { data } = await api.post(
        "/partners/products",
        {
          store_id: shop.storeId,
          product: {
            title: `${opts.title ?? "Sozni Shawl"} ${tag}`,
            status: "published",
            weight: 200,
            options: [{ title: "Size", values: ["One"] }],
            variants: [
              {
                title: "One",
                sku: `HS-${tag}`,
                options: { Size: "One" },
                manage_inventory: false,
                weight: 200,
                length: 30,
                width: 30,
                height: 5,
                prices: [{ amount: price, currency_code: "inr" }],
              },
            ],
          },
        },
        { headers: shop.headers }
      )
      const p = data.product
      const hs = opts.hs_code === undefined ? "62149090" : opts.hs_code
      if (hs) await api.post(`/admin/products/${p.id}`, { hs_code: hs }, admin)
      return { id: p.id as string, variant: p.variants[0].id as string, title: p.title as string }
    }

    const mark = (id: string, handmade = true) =>
      settle(api.post(`/admin/products/${id}/handmade-shawl`, { handmade, note: "Seen on the loom" }, admin))

    const address = {
      first_name: "Asha",
      last_name: "Rao",
      address_1: "1 Test Road",
      city: "Bengaluru",
      province: "Karnataka",
      postal_code: "560001",
      country_code: "in",
    }
    const cartOf = async (lines: Array<{ variant: string; quantity?: number }>, promo?: string) => {
      const made = await api.post(
        "/store/carts",
        {
          region_id: shop.regionId,
          email: "asha@example.com",
          shipping_address: address,
          items: lines.map((l) => ({ variant_id: l.variant, quantity: l.quantity ?? 1 })),
        },
        store
      )
      const id = made.data.cart.id
      if (promo) await api.post(`/store/carts/${id}/promotions`, { promo_codes: [promo] }, store)
      // Medusa works GST out before it puts the coupon on, so ask for it again.
      if (promo) await api.post(`/store/carts/${id}/taxes`, {}, store)
      await api.post(`/store/carts/${id}/shipping-methods`, { option_id: shop.shippingOptionId }, store)
      return id as string
    }
    const rates = async (entity: "cart" | "order", id: string) => {
      const { data } = await (getContainer().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
        entity,
        fields: [
          "id", "tax_total", "total",
          "items.id", "items.variant_id", "items.is_tax_inclusive", "items.tax_lines.rate", "items.tax_lines.provider_id",
          "shipping_methods.tax_lines.rate",
        ],
        filters: { id },
      })
      const row = data[0]
      return {
        total: Number(row.total),
        tax: Number(row.tax_total),
        row,
        of: (variant: string) =>
          row.items.find((i: any) => i.variant_id === variant)?.tax_lines.map((t: any) => Number(t.rate)),
        shipping: row.shipping_methods.flatMap((m: any) => m.tax_lines.map((t: any) => Number(t.rate))),
      }
    }

    it("5% just under the limit, 18% just over; a marked shawl is 5% on both sides, and shipping follows", async () => {
      const under = await product(2625)
      const over = await product(2626)
      const marked = await product(44000)
      expect((await mark(marked.id)).data.handmade_shawl).toMatchObject({
        confirmed: true,
        gst_5_at_any_price: true,
        note: "Seen on the loom",
      })

      const mixed = await rates("cart", await cartOf([under, over, marked]))
      expect(mixed.row.items.every((i: any) => i.is_tax_inclusive)).toBe(true)
      expect(mixed.of(under.variant)).toEqual([5])
      expect(mixed.of(over.variant)).toEqual([18])
      expect(mixed.of(marked.variant)).toEqual([5])
      expect(mixed.shipping).toEqual([18])

      const alone = await rates("cart", await cartOf([marked]))
      expect(alone.of(marked.variant)).toEqual([5])
      expect(alone.shipping).toEqual([5])

      expect((await mark(over.id)).status).toBe(200)
      expect((await rates("cart", await cartOf([over]))).of(over.variant)).toEqual([5])
      expect((await mark(over.id, false)).data.handmade_shawl.gst_5_at_any_price).toBe(false)
      const after = await rates("cart", await cartOf([over]))
      expect(after.of(over.variant)).toEqual([18])
      expect(after.shipping).toEqual([18])
    })

    it("a discount moves an unmarked shawl across the limit; a marked one is 5% either way", async () => {
      const plain = await product(3000)
      const marked = await product(3000)
      await mark(marked.id)
      const code = `LESS500${n}${Date.now()}`
      await api.post(
        "/partners/promotions",
        {
          code,
          type: "standard",
          status: "active",
          is_tax_inclusive: true,
          application_method: {
            type: "fixed",
            target_type: "items",
            allocation: "each",
            max_quantity: 1,
            value: 500,
            currency_code: "inr",
          },
        },
        { headers: shop.headers }
      )
      const full = await rates("cart", await cartOf([plain, marked]))
      expect([full.of(plain.variant), full.of(marked.variant)]).toEqual([[18], [5]])
      const less = await rates("cart", await cartOf([plain, marked], code))
      expect(less.total).toBe(full.total - 1000)
      expect([less.of(plain.variant), less.of(marked.variant)]).toEqual([[5], [5]])
    })

    it("a quote, the order it becomes, an edit of that order and the recheck agree", async () => {
      const shawl = await product(9000)
      const mint = (who: string) =>
        api.post(
          "/partners/quotes",
          mintBody(shop, {
            buyer_email: `${who}-${shop.unique}@example.com`,
            lines: [{ variant_id: shawl.variant, quantity: 4 }],
          }),
          { headers: shop.headers }
        )
      const goodsTax = (rate: number) => 36000 - 36000 / (1 + rate / 100)
      const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.05)

      // Not marked: 18%, on the quote and in the cart it becomes.
      const before = (await mint("before")).data
      const freight = Number(before.quote.quoted_freight)
      const taxAt = (rate: number) => goodsTax(rate) + (freight - freight / (1 + rate / 100))
      close(Number(before.quote.quoted_tax_total), taxAt(18))
      const cart18 = await api.post(`/store/b2b/quotes/${before.token}/accept`, {}, store)
      expect((await rates("cart", cart18.data.acceptance.cart_id)).of(shawl.variant)).toEqual([18])

      await mark(shawl.id)
      const quoted = (await mint("after")).data
      close(Number(quoted.quote.quoted_tax_total), taxAt(5))
      const accepted = await api.post(`/store/b2b/quotes/${quoted.token}/accept`, {}, store)
      expect(accepted.status).toBe(201)
      const cartId = accepted.data.acceptance.cart_id
      const cart = await rates("cart", cartId)
      expect(cart.of(shawl.variant)).toEqual([5])
      close(cart.tax, Number(quoted.quote.quoted_tax_total))

      await api.post(`/store/carts/${cartId}`, { shipping_address: address }, store)
      const pc = await api.post("/store/payment-collections", { cart_id: cartId }, store)
      await api.post(
        `/store/payment-collections/${pc.data.payment_collection.id}/payment-sessions`,
        { provider_id: "pp_system_default" },
        store
      )
      await markSystemSessionPaidOutOfBand(getContainer(), pc.data.payment_collection.id)
      const placed = await api.post(`/store/carts/${cartId}/complete`, {}, store)
      expect(placed.data.type).toBe("order")
      const orderId = placed.data.order.id
      const order = await rates("order", orderId)
      expect(order.of(shawl.variant)).toEqual([5])
      expect(order.shipping).toEqual([5])
      close(order.tax, Number(quoted.quote.quoted_tax_total))

      // One more piece, through an order edit.
      await api.post("/admin/order-edits", { order_id: orderId }, admin)
      await api.post(`/admin/order-edits/${orderId}/items/item/${order.row.items[0].id}`, { quantity: 5 }, admin)
      await api.post(`/admin/order-edits/${orderId}/request`, {}, admin)
      await api.post(`/admin/order-edits/${orderId}/confirm`, {}, admin)
      const edited = await rates("order", orderId)
      expect(edited.of(shawl.variant)).toEqual([5])
      expect(edited.tax).toBeGreaterThan(order.tax)

      const recheck = () => recheckInGstSlabJob.run(getContainer(), { dry_run: true, params: { order_id: orderId } } as any)
      expect((await recheck()).summary).toContain("already follows")
      await mark(shawl.id, false)
      expect((await recheck()).changes[0]).toMatchObject({ before: { rate: 5 }, after: { rate: 18 } })
    })

    it("staff cannot mark a product whose HSN is not a shawl's, and the mark stops with the HSN", async () => {
      const noCode = await product(9000, { hs_code: null })
      const coat = await product(9000, { hs_code: "6202", title: "Pashmina coat" })
      for (const p of [noCode, coat]) {
        const res = await mark(p.id)
        expect(res.status).toBe(400)
        expect(res.data.message).toContain("6117 or 6214")
        expect((await rates("cart", await cartOf([p]))).of(p.variant)).toEqual([18])
      }
      const shawl = await product(9000, { hs_code: "6117.10" })
      await mark(shawl.id)
      expect((await rates("cart", await cartOf([shawl]))).of(shawl.variant)).toEqual([5])
      await api.post(`/admin/products/${shawl.id}`, { hs_code: "6202" }, admin)
      expect((await rates("cart", await cartOf([shawl]))).of(shawl.variant)).toEqual([18])
    })

    it("a partner may say it is handmade, and the tax does not move", async () => {
      const shawl = await product(9000)
      const mine = { headers: shop.headers }
      const said = await api.post(`/partners/products/${shawl.id}/handmade-shawl`, { handmade: true }, mine)
      expect(said.data.handmade_shawl).toEqual({
        product_id: shawl.id,
        shawl: true,
        partner_says: true,
        confirmed: false,
      })
      const still18 = async () => expect((await rates("cart", await cartOf([shawl]))).of(shawl.variant)).toEqual([18])
      await still18()

      // Every other way in.
      for (const body of [
        { handmade: true, is_confirmed: true },
        { handmade: true, confirmed: true },
        { is_confirmed: true },
        { handmade: "yes" },
      ]) {
        expect((await settle(api.post(`/partners/products/${shawl.id}/handmade-shawl`, body, mine))).status).toBe(400)
      }
      const staffRoute = await settle(api.post(`/admin/products/${shawl.id}/handmade-shawl`, { handmade: true }, mine))
      expect(staffRoute.status).toBe(401)
      await settle(
        api.post(
          `/partners/stores/${shop.storeId}/products/${shawl.id}`,
          { metadata: { handmade: true, is_confirmed: true, handmade_shawl: true } },
          mine
        )
      )
      const written = await api.get(`/admin/products/${shawl.id}?fields=metadata`, admin)
      expect(written.data.product.metadata).toMatchObject({ handmade: true })
      await still18()

      // Somebody else's product is not theirs to talk about.
      const other = await setupQuoteFixture(api, getContainer)
      const foreign = await settle(
        api.post(`/partners/products/${shawl.id}/handmade-shawl`, { handmade: false }, { headers: other.headers })
      )
      expect(foreign.status).toBe(404)

      // Staff see the partner's word, and their own mark survives a new one.
      const seen = await api.get(`/admin/products/${shawl.id}/handmade-shawl`, admin)
      expect(seen.data.handmade_shawl).toMatchObject({ partner_says: true, confirmed: false })
      await mark(shawl.id)
      await api.post(`/partners/products/${shawl.id}/handmade-shawl`, { handmade: false }, mine)
      const read = await api.get(`/partners/products/${shawl.id}/handmade-shawl`, mine)
      expect(read.data.handmade_shawl).toMatchObject({ partner_says: false, confirmed: true })
      expect(JSON.stringify(read.data)).not.toContain("loom")
    })

    it("two first answers at once make one row", async () => {
      const shawl = await product(9000)
      const all = await Promise.all([
        mark(shawl.id),
        settle(api.post(`/partners/products/${shawl.id}/handmade-shawl`, { handmade: true }, { headers: shop.headers })),
      ])
      expect(all.map((r) => r.status)).toEqual([200, 200])
      const seen = await api.get(`/admin/products/${shawl.id}/handmade-shawl`, admin)
      expect(seen.data.handmade_shawl).toMatchObject({ partner_says: true, confirmed: true })
    })

    it("lists the shawls that are 18% and unmarked, for staff only, and changes nothing", async () => {
      const over = await product(7100)
      const byTitle = await product(7200, { hs_code: null, title: "Kani Pashmina" })
      const under = await product(2600)
      const marked = await product(7300)
      await mark(marked.id)
      const kurta = await product(7400, { hs_code: "6204", title: "Silk kurta" })
      const fabric = await product(7500, { hs_code: "5111", title: "Pashmina fabric" })
      const wrong = await product(7600)
      await mark(wrong.id)
      await api.post(`/admin/products/${wrong.id}`, { hs_code: "6202" }, admin)
      await api.post(`/partners/products/${over.id}/handmade-shawl`, { handmade: true }, { headers: shop.headers })

      const { data } = await api.get("/admin/handmade-shawls?limit=200", admin)
      const find = (id: string) => data.products.find((p: any) => p.product_id === id)
      expect(find(over.id)).toMatchObject({
        highest_price: 7100,
        hs_code: "62149090",
        partner_says: true,
        status: "published",
        marked_but_wrong_hsn: false,
      })
      expect(find(over.id).stores).toHaveLength(1)
      expect(find(byTitle.id)).toMatchObject({ highest_price: 7200, hs_code: null })
      expect(find(wrong.id)).toMatchObject({ marked_but_wrong_hsn: true })
      for (const p of [under, marked, kurta, fabric]) expect(find(p.id)).toBeUndefined()
      expect(data.count).toBe(data.products.length)
      const second = await api.get("/admin/handmade-shawls?limit=1&offset=1", admin)
      expect(second.data.products).toEqual([data.products[1]])
      expect(second.data.count).toBe(data.count)

      expect((await settle(api.get("/admin/handmade-shawls", { headers: shop.headers }))).status).toBe(401)
      expect((await rates("cart", await cartOf([over]))).of(over.variant)).toEqual([18])
    })
  })
})
