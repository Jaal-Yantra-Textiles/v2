import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { createAdminUser } from "../helpers/create-admin-user"
import {
  mintBody,
  setupQuoteFixture,
  type QuoteFixture,
} from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PAYMENT_SCHEDULE_MODULE } from "../../src/modules/payment_schedule"

jest.setTimeout(240 * 1000)

/**
 * Optional extras on a quote, against a real accepted cart.
 *
 * The unit tests prove the arithmetic of turning picks into lines. They cannot
 * prove that adding those lines to a quote cart keeps the quote's price-list
 * prices and its quoted freight, or that the payment schedule (and so the
 * deposit) is worked out from a total that includes them. This does.
 *
 * The basket from `mintBody` is 25 + 4 = 29 pieces.
 */
setupSharedTestSuite(() => {
  describe("quote extras: offered at mint, picked at accept", () => {
    let seed: QuoteFixture
    let storeHeaders: Record<string, string>

    const container = () => getSharedTestEnv().getContainer()

    beforeAll(async () => {
      const { api, getContainer } = getSharedTestEnv()
      await createAdminUser(getContainer())
      seed = await setupQuoteFixture(api, getContainer)
      storeHeaders = { "x-publishable-api-key": seed.publishableKey }
    })

    const EXTRAS = [
      { label: "Her own colour", amount: 500, per: "each", each_label: "colour" },
      { label: "Fibre certificate", amount: 500, per: "order" },
      { label: "GI tag", amount: 500, per: "piece" },
    ]

    const mint = async (extras: any[] = EXTRAS) => {
      const { api } = getSharedTestEnv()
      const res = await api.post(
        "/partners/quotes",
        mintBody(seed, {
          buyer_email: `extras-${seed.unique}-${Date.now()}@jaalyantra.test`,
          extras,
        }),
        { headers: seed.headers }
      )
      expect(res.status).toBe(201)
      return res.data
    }

    const readCart = async (cartId: string) => {
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "cart",
        fields: [
          "id",
          "total",
          "item_total",
          "shipping_total",
          "items.id",
          "items.title",
          "items.quantity",
          "items.unit_price",
          "items.variant_id",
          "items.metadata",
          "items.requires_shipping",
          "shipping_methods.id",
          "shipping_methods.amount",
        ],
        filters: { id: cartId },
      })
      return (data ?? [])[0]
    }

    it("adds the picked extras as their own lines and the deposit is worked out on the new total", async () => {
      const { api } = getSharedTestEnv()
      const minted = await mint()

      // Baseline: the same quote accepted with NO extras, to know the quoted cart.
      const plain = await mint()
      const plainAccepted = await api.post(
        `/store/b2b/quotes/${plain.token}/accept`,
        {},
        { headers: storeHeaders }
      )
      expect(plainAccepted.status).toBe(201)
      const plainCart = await readCart(plainAccepted.data.acceptance.cart_id)

      const accepted = await api.post(
        `/store/b2b/quotes/${minted.token}/accept`,
        { extras: [{ id: "qx_1", count: 2 }, { id: "qx_2" }, { id: "qx_3" }] },
        { headers: storeHeaders }
      )
      expect(accepted.status).toBe(201)
      const cartId = accepted.data.acceptance.cart_id
      const cart = await readCart(cartId)

      const extraLines = (cart.items as any[]).filter((i) => i.metadata?.quote_extra_id)
      const byId = new Map(extraLines.map((i) => [i.metadata.quote_extra_id, i]))
      expect(extraLines).toHaveLength(3)
      const shape = (i: any) => ({
        quantity: Number(i?.quantity),
        unit_price: Number(i?.unit_price),
        requires_shipping: i?.requires_shipping,
      })
      expect(shape(byId.get("qx_1"))).toEqual({ quantity: 2, unit_price: 500, requires_shipping: false })
      expect(shape(byId.get("qx_2"))).toEqual({ quantity: 1, unit_price: 500, requires_shipping: false })
      expect(shape(byId.get("qx_3"))).toEqual({ quantity: 29, unit_price: 500, requires_shipping: false })

      // The quoted product lines keep their quote prices; freight is untouched.
      const productLines = (cart.items as any[]).filter((i) => !i.metadata?.quote_extra_id)
      const plainProduct = (plainCart.items as any[])
        .map((i) => `${i.variant_id}:${i.quantity}:${Number(i.unit_price)}`)
        .sort()
      expect(
        productLines.map((i) => `${i.variant_id}:${i.quantity}:${Number(i.unit_price)}`).sort()
      ).toEqual(plainProduct)
      expect(cart.shipping_methods).toHaveLength(1)
      expect(Number(cart.shipping_total)).toBeCloseTo(Number(plainCart.shipping_total), 2)

      // 2×500 + 1×500 + 29×500 = 16,000 more than the plain quote.
      expect(Number(cart.item_total) - Number(plainCart.item_total)).toBeCloseTo(16000, 2)

      const schedules: any = container().resolve(PAYMENT_SCHEDULE_MODULE)
      const schedule = await schedules.findByCartId(cartId)
      expect(Number(schedule.total_due)).toBeCloseTo(Number(cart.total), 2)
      const plainSchedule = await schedules.findByCartId(plainCart.id)
      expect(Number(schedule.deposit_amount)).toBeGreaterThan(Number(plainSchedule.deposit_amount))
    })

    it("refuses an extra the quote does not offer, before any cart exists", async () => {
      const { api } = getSharedTestEnv()
      const minted = await mint()
      const res = await api
        .post(
          `/store/b2b/quotes/${minted.token}/accept`,
          { extras: [{ id: "qx_9" }] },
          { headers: storeHeaders }
        )
        .catch((e: any) => e.response)
      expect(res.status).toBe(400)
      expect(JSON.stringify(res.data)).toContain("qx_9")

      // Still acceptable afterwards: nothing half-done was left behind.
      const retry = await api.post(
        `/store/b2b/quotes/${minted.token}/accept`,
        { extras: [{ id: "qx_2" }] },
        { headers: storeHeaders }
      )
      expect(retry.status).toBe(201)
    })

    it("a quote with extras accepted without picking any is billed exactly as quoted", async () => {
      const { api } = getSharedTestEnv()
      const minted = await mint()
      const accepted = await api.post(
        `/store/b2b/quotes/${minted.token}/accept`,
        {},
        { headers: storeHeaders }
      )
      expect(accepted.status).toBe(201)
      const cart = await readCart(accepted.data.acceptance.cart_id)
      expect((cart.items as any[]).some((i) => i.metadata?.quote_extra_id)).toBe(false)
    })
  })
})
