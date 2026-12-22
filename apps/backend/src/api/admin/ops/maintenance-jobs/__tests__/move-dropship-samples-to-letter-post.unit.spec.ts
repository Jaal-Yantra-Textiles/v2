import { samplesOnGoodsProfile } from "../move-dropship-samples-to-letter-post-job"

const state = (supplier = "A") => ({
  dropship: { supplier_partner_id: supplier, supplier_name: `Maker ${supplier}`, location_id: `sloc_${supplier}` },
})
const product = (id: string, type: string | null, profile: string, metadata: any = state()) => ({
  id,
  title: `Product ${id}`,
  metadata,
  type: type ? { value: type } : null,
  sales_channels: [{ id: "sc_seller" }],
  shipping_profile_id: profile,
})

describe("#3004 move maker-shipped samples onto the samples profile", () => {
  const profiles = [
    { id: "sp_goods", type: "dropship", metadata: { supplier_partner_id: "A" } },
    { id: "sp_samples", type: "dropship", metadata: { supplier_partner_id: "A", samples: true } },
    { id: "sp_own", type: "custom", metadata: null },
  ]
  const products = [
    product("prod_2", "Swatch", "sp_goods"),
    product("prod_1", "Sample", "sp_goods"),
    product("prod_fabric", "Fabric", "sp_goods"),
    product("prod_untyped", null, "sp_goods"),
    product("prod_off", "Sample", "sp_goods", { dropship: null }),
    product("prod_done", "Sample", "sp_samples"),
    product("prod_own", "Sample", "sp_own"),
  ]

  it("picks only samples that ship from a maker and still sit on a goods profile", () => {
    const rows = samplesOnGoodsProfile(profiles, products)
    expect(rows.map((r) => r.product_id)).toEqual(["prod_1", "prod_2"])
    expect(rows[0]).toEqual({
      product_id: "prod_1",
      title: "Product prod_1",
      supplier_partner_id: "A",
      supplier_name: "Maker A",
      profile_id: "sp_goods",
      channel_ids: ["sc_seller"],
    })
  })

  it("one product id limits it to that product; an already moved one is left alone", () => {
    expect(samplesOnGoodsProfile(profiles, products, "prod_2").map((r) => r.product_id)).toEqual(["prod_2"])
    expect(samplesOnGoodsProfile(profiles, products, "prod_done")).toEqual([])
    expect(samplesOnGoodsProfile([], products)).toEqual([])
  })
})
