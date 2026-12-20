jest.mock("../../../../lib/shipping-estimate", () => ({
  ...jest.requireActual("../../../../lib/shipping-estimate"),
  buildShippingEstimate: jest.fn(async () => ({ options: [], error: "no carrier in test" })),
}))

import { assessQuoteReadiness } from "../quote-readiness"

/**
 * A draft made from a partner's WhatsApp photos has NO catalogue price (the
 * Teal Pashmina Stole, 2026-12-21). The partner types a price on the quote;
 * the mint prices the line with it. The preflight refused the line anyway, so
 * the quote could not be sent. A typed price must satisfy the price check.
 */
const scope = () => {
  const graph = jest.fn(async (q: any) => {
    if (q.entity === "variant" && q.context) {
      return { data: [{ id: "v1", calculated_price: { calculated_amount: null } }] }
    }
    if (q.entity === "variant") {
      return {
        data: [
          {
            id: "v1",
            title: "Mill Spun",
            weight: 120,
            product: { id: "p1", title: "Teal Pashmina Stole", weight: null, metadata: null, sales_channels: [{ id: "sc1" }] },
          },
        ],
      }
    }
    return { data: [] }
  })
  return { resolve: () => ({ graph }) }
}

const base = {
  store: { id: "store1", default_location_id: "sloc1", sales_channel_id: "sc1" } as any,
  destination_country_code: "in",
  destination_postal_code: "560001",
  currency_code: "inr",
  freight_override_amount: 300,
}

const unpriced = (r: any) => r.issues.filter((i: any) => i.code === "line_unpriced")

describe("assessQuoteReadiness — a typed price", () => {
  it("refuses a line with no catalogue price and no typed price", async () => {
    const r = await assessQuoteReadiness(scope(), { ...base, lines: [{ variant_id: "v1", quantity: 5 }] })
    expect(unpriced(r)).toHaveLength(1)
  })

  it("accepts the same line once the partner types a price", async () => {
    const r = await assessQuoteReadiness(scope(), {
      ...base,
      lines: [{ variant_id: "v1", quantity: 5, override_unit_amount: 18000 }],
    })
    expect(unpriced(r)).toHaveLength(0)
  })

  it("a typed zero is not a price", async () => {
    const r = await assessQuoteReadiness(scope(), {
      ...base,
      lines: [{ variant_id: "v1", quantity: 5, override_unit_amount: 0 }],
    })
    expect(unpriced(r)).toHaveLength(1)
  })
})
