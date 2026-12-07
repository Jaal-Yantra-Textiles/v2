import { ensureProductDetailLink } from "../upsert-artisan-product-detail"

/**
 * #2732 — every maker-story save after the first failed with "Cannot create
 * multiple links between 'product' and 'artisanProductDetail'": the upsert
 * re-created a one-to-one link that already existed.
 */
const setup = (rows: Array<{ product_id: string; artisan_product_detail_id: string }>) => {
  const link = { create: jest.fn(async () => undefined), dismiss: jest.fn(async () => undefined) }
  const query = { graph: jest.fn(async () => ({ data: rows })) }
  return { link, query }
}

describe("ensureProductDetailLink", () => {
  it("a second save with the link already in place creates nothing (the bug)", async () => {
    const { link, query } = setup([{ product_id: "prod_1", artisan_product_detail_id: "apd_1" }])
    await ensureProductDetailLink(link, query, "prod_1", "apd_1")
    expect(link.create).not.toHaveBeenCalled()
    expect(link.dismiss).not.toHaveBeenCalled()
  })

  it("the first save creates the link", async () => {
    const { link, query } = setup([])
    await ensureProductDetailLink(link, query, "prod_1", "apd_1")
    expect(link.create).toHaveBeenCalledTimes(1)
  })

  it("a link to a stale row is replaced, never doubled", async () => {
    const { link, query } = setup([{ product_id: "prod_1", artisan_product_detail_id: "apd_old" }])
    await ensureProductDetailLink(link, query, "prod_1", "apd_1")
    expect(link.dismiss).toHaveBeenCalledTimes(1)
    expect((link.dismiss.mock.calls[0] as any)[0]).toMatchObject({
      artisanProductDetail: { artisan_product_detail_id: "apd_old" },
    })
    expect(link.create).toHaveBeenCalledTimes(1)
  })
})
