import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { getSharedTestEnv, setupSharedTestSuite } from "../shared-test-setup"
import { FX_RATES_MODULE } from "../../../src/modules/fx_rates"
import type FxRatesService from "../../../src/modules/fx_rates/service"
import fanoutPricesWorkflow from "../../../src/workflows/fx/fanout-prices"
import { createStoresWorkflow } from "@medusajs/medusa/core-flows"

jest.setTimeout(90 * 1000)

// Workflow behavior tests for fanout-prices-from-source.
//
// The full happy-path fanout (variant → product → sales_channel →
// store → fan out) needs real partner provisioning to wire the
// link chain — covered by manual end-to-end testing once the partner
// UI piece is live and we can drive it via real partner data. This
// file covers the guards + edge cases that don't need the full chain:
// recursion guard via fx_price_meta link, orphan variant (no store
// resolvable), and source-not-found.

function fakeProviderResult(rates: Record<string, number>) {
  return {
    base_currency: "usd",
    fetched_at: new Date("2026-05-26T00:00:00Z"),
    source: "test-fake",
    rates,
  }
}

setupSharedTestSuite(() => {
  const { getContainer } = getSharedTestEnv()

  describe("workflows/fx/fanout-prices-from-source", () => {
    let container: any
    let fxService: FxRatesService

    beforeEach(async () => {
      container = getContainer()
      fxService = container.resolve(FX_RATES_MODULE) as FxRatesService

      fxService.setProvider({
        fetchRates: async () =>
          fakeProviderResult({
            usd: 1,
            inr: 83.33,
            eur: 0.92,
            gbp: 0.79,
          }),
      })
      await fxService.refreshRatesFromProvider()
    })

    it("skips when source price has a linked fx_price_meta (recursion guard)", async () => {
      const pricingService = container.resolve(Modules.PRICING) as any
      const link = container.resolve(ContainerRegistrationKeys.LINK) as any

      const [priceSet] = await pricingService.createPriceSets([
        { prices: [{ amount: 1000, currency_code: "usd", rules: {} }] },
      ])
      const sourcePriceId = priceSet.prices[0].id

      const [meta] = await fxService.createFxPriceMetas([
        {
          base_currency: "inr",
          base_amount: 83330,
          fx_rate: 0.012,
          source_price_id: "price_source_synth",
        },
      ])
      await link.create([
        {
          [Modules.PRICING]: { price_id: sourcePriceId },
          [FX_RATES_MODULE]: { fx_price_meta_id: meta.id },
        },
      ])

      const { result } = await fanoutPricesWorkflow(container).run({
        input: { source_price_id: sourcePriceId },
      })

      expect(result.skipped_reason).toMatch(/auto-converted/)
      expect(result.created_count).toBe(0)
    })

    it("skips when no store is resolvable from the variant link", async () => {
      // Orphan price_set — created without linking to any variant.
      // The workflow's variant-link lookup returns nothing →
      // skipped_reason.
      const pricingService = container.resolve(Modules.PRICING) as any
      const [priceSet] = await pricingService.createPriceSets([
        {
          prices: [
            { amount: 500, currency_code: "inr", rules: {} },
          ],
        },
      ])

      const { result } = await fanoutPricesWorkflow(container).run({
        input: { source_price_id: priceSet.prices[0].id },
      })

      expect(result.skipped_reason).toMatch(/no store resolvable/)
      expect(result.created_count).toBe(0)
    })

    it("re-converts its FX prices when the base price changes, and leaves typed prices alone (#2826)", async () => {
      const pricingService = container.resolve(Modules.PRICING) as any
      const { result: stores } = await createStoresWorkflow(container).run({
        input: {
          stores: [
            {
              name: `FX follow ${Date.now()}`,
              supported_currencies: [
                { currency_code: "inr", is_default: true },
                { currency_code: "usd" },
                { currency_code: "eur" },
              ],
            },
          ],
        },
      })
      const storeId = stores[0].id

      // INR base price plus a EUR price the partner typed by hand (no meta).
      const [priceSet] = await pricingService.createPriceSets([
        {
          prices: [
            { amount: 1000, currency_code: "inr", rules: {} },
            { amount: 50, currency_code: "eur", rules: {} },
          ],
        },
      ])
      const inr = priceSet.prices.find((p: any) => p.currency_code === "inr")

      const first = await fanoutPricesWorkflow(container).run({
        input: { source_price_id: inr.id, store_id: storeId },
      })
      expect(first.result.created_count).toBe(1) // usd only; eur already priced

      const usdOf = async () => {
        const set = await pricingService.retrievePriceSet(priceSet.id, { relations: ["prices"] })
        return {
          usd: set.prices.find((p: any) => p.currency_code === "usd"),
          eur: set.prices.find((p: any) => p.currency_code === "eur"),
          inr: set.prices.find((p: any) => p.currency_code === "inr"),
          count: set.prices.length,
        }
      }
      const before = await usdOf()
      expect(Number(before.usd.amount)).toBeCloseTo(1000 / 83.33, 1)

      // The partner changes the rupee price.
      await pricingService.updatePrices([{ id: inr.id, amount: 2000 }])
      await fanoutPricesWorkflow(container).run({
        input: { source_price_id: inr.id, store_id: storeId },
      })

      const after = await usdOf()
      expect(after.usd.id).toBe(before.usd.id)
      expect(Number(after.usd.amount)).toBeCloseTo(2000 / 83.33, 1)
      expect(Number(after.eur.amount)).toBe(50) // typed by hand: untouched
      expect(Number(after.inr.amount)).toBe(2000)
      expect(after.count).toBe(3)

      const { data: metas } = await container
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({ entity: "price", filters: { id: after.usd.id }, fields: ["fx_price_meta.base_amount"] })
      expect(Number(metas[0].fx_price_meta.base_amount)).toBe(2000)
    })

    it("skips when source price doesn't exist", async () => {
      const { result } = await fanoutPricesWorkflow(container).run({
        input: { source_price_id: "price_does_not_exist" },
      })

      expect(result.skipped_reason).toMatch(/not found/)
      expect(result.created_count).toBe(0)
    })
  })
})
