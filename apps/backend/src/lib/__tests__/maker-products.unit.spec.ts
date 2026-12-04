import { isMakerOf, pickMakerArtisanFields, pickMakerSpecFields } from "../maker-products"
import { assertProductAccess } from "../../api/partners/products/lib/assert-product-ownership"

jest.mock("../../api/partners/helpers", () => ({
  tryGetPartnerSalesChannelId: jest.fn(async (auth: any) => ({
    partner: { id: auth.actor_id },
    salesChannelId: auth.actor_id === "seller" ? "sc_seller" : "sc_woven",
  })),
}))

/**
 * #2732 — the maker (supplier) of a product listed on another store may edit
 * its production details, and nothing that decides price or orderability.
 */
describe("isMakerOf", () => {
  it("knows the maker from the drop-ship record or the supplier record", () => {
    expect(isMakerOf({ dropship: { supplier_partner_id: "woven" } }, "woven")).toBe(true)
    expect(isMakerOf({ supplier_partner_id: "woven" }, "woven")).toBe(true)
    expect(isMakerOf({ supplier_partner_id: "other" }, "woven")).toBe(false)
    expect(isMakerOf(null, "woven")).toBe(false)
    expect(isMakerOf({ supplier_partner_id: "woven" }, null)).toBe(false)
  })
})

describe("maker field filters", () => {
  it("a maker cannot change made-to-order or the minimum order", () => {
    expect(
      pickMakerArtisanFields({
        maker_story: "Stitched in Murshidabad",
        lead_time_days: 10,
        made_to_order: true,
        min_order_quantity: 5,
        production_photos: ["https://x/1.jpg"],
      } as any)
    ).toEqual({ maker_story: "Stitched in Murshidabad", lead_time_days: 10, production_photos: ["https://x/1.jpg"] })
  })

  it("a maker cannot change custom-order switches or the buyer-facing options", () => {
    expect(
      pickMakerSpecFields({
        weave_technique: "kantha",
        colors: [{ name: "Indigo" }],
        accepting_custom_orders: true,
        custom_order_lead_time_days: 30,
        options: [{ label: "Size" }],
      } as any)
    ).toEqual({ weave_technique: "kantha", colors: [{ name: "Indigo" }] })
  })
})

describe("assertProductAccess", () => {
  const product = { id: "prod_quilt", metadata: { dropship: { supplier_partner_id: "woven" } }, sales_channels: [{ id: "sc_seller" }] }
  const req = (actor: string) =>
    ({
      auth_context: { actor_id: actor },
      scope: {
        resolve: () => ({
          graph: async ({ entity }: any) => (entity === "product" ? { data: [product] } : { data: [] }),
        }),
      },
    }) as any

  it("the seller owns it", async () => {
    await expect(assertProductAccess(req("seller"), "prod_quilt")).resolves.toMatchObject({ via: "owner" })
  })

  it("the maker gets in only where a route opts in", async () => {
    await expect(assertProductAccess(req("woven"), "prod_quilt")).rejects.toThrow(/not found/)
    await expect(assertProductAccess(req("woven"), "prod_quilt", { allowMaker: true })).resolves.toMatchObject({
      via: "maker",
    })
  })

  it("a stranger never gets in", async () => {
    await expect(assertProductAccess(req("stranger"), "prod_quilt", { allowMaker: true })).rejects.toThrow(/not found/)
  })
})
