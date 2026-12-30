import { confirmedHandmadeShawls } from "../lib/handmade"
import { decideInGstSlab, isShawlHsCode } from "../lib/slab"
import { shouldAssignOver2500 } from "../../../workflows/tax/classify-product-tax-class"

describe("handmade shawls: 5% at any price, only when staff marked them", () => {
  const rate = (unit_price: number, extra: any = {}) =>
    decideInGstSlab({ unit_price, quantity: 1, is_tax_inclusive: true, hs_code: "6214", ...extra }).rate

  it("just under and over the limit, marked and not", () => {
    expect([rate(2625), rate(2626), rate(44000)]).toEqual([5, 18, 18])
    const marked = { handmade_shawl: true }
    expect([rate(2625, marked), rate(2626, marked), rate(44000, marked)]).toEqual([5, 5, 5])
    expect(rate(44000, { handmade_shawl: false })).toBe(18)
  })

  it("the classifier label follows the mark", () => {
    expect(shouldAssignOver2500(9000, "6214")).toBe(true)
    expect(shouldAssignOver2500(9000, "6214", true)).toBe(false)
  })

  it("knows the two shawl headings and nothing near them", () => {
    for (const yes of ["6117", "6214", "62149090", "6117.10"]) expect(isShawlHsCode(yes)).toBe(true)
    for (const no of ["6215", "6116", "621", "", null, undefined, "96214", "5007"]) expect(isShawlHsCode(no)).toBe(false)
  })

  it("a database that cannot answer means not marked, never 5%", async () => {
    const warn = jest.fn()
    const broken = { raw: jest.fn().mockRejectedValue(new Error("no table")) }
    expect([...(await confirmedHandmadeShawls(broken, ["prod_1"], warn))]).toEqual([])
    expect(warn).toHaveBeenCalled()
    expect([...(await confirmedHandmadeShawls(undefined, ["prod_1"]))]).toEqual([])
    const raw = jest.fn()
    await confirmedHandmadeShawls({ raw }, [null, undefined, ""])
    expect(raw).not.toHaveBeenCalled()
  })
})
