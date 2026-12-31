import {
  facetsForMaker,
  fullOrderPrice,
  metresFor,
  prefillForQuantity,
  raisesAgreedPrice,
  sampleQuantityProblem,
  whySampleNotDecidable,
  withMaterialText,
} from "../lib/sample"

const rate = (over: any = {}) => ({
  id: "r1", technique: "stitching", unit: "piece", price_low: 100, status: "confirmed", min_qty: null, max_qty: null, ...over,
})

describe("sample before the full order", () => {
  it("fills a price in only from a per-piece rate that covers the quantity", () => {
    const ask = { technique: "stitching", quantity: 1 }
    expect(prefillForQuantity([rate({ min_qty: 50 })], ask)).toBeNull()
    expect(prefillForQuantity([rate({ unit: "metre" })], ask)).toBeNull()
    expect(prefillForQuantity([rate({ price_low: 0 })], ask)).toBeNull()
    expect(prefillForQuantity([rate({ min_qty: 50 }), rate({ id: "r2", max_qty: 5, price_low: 300 })], ask)).toMatchObject({
      rate_id: "r2", total: 300, fits_quantity: true,
    })
  })

  it("quantities", () => {
    expect(sampleQuantityProblem({ purpose: "sample", quantity: 1 })).toMatch(/full order/)
    expect(sampleQuantityProblem({ purpose: "sample", quantity: 5, full_quantity: 5 })).toMatch(/more/)
    expect(sampleQuantityProblem({ purpose: "sample", quantity: 1, full_quantity: 2 })).toBeNull()
    expect(sampleQuantityProblem({ quantity: 80, full_quantity: 90 })).toMatch(/Only a sample/)
    expect(metresFor(2.335, 3)).toBe(7.01)
    expect(metresFor(null, 3)).toBeNull()
  })

  it("the full order's price is worked out here and must be there", () => {
    const now = new Date("2026-06-01T00:00:00Z")
    expect(() => fullOrderPrice(null, 80, now)).toThrow(/80/)
    expect(fullOrderPrice({ unit_price: 450.5, setup_fee: 100 }, 80, now)).toMatchObject({ total: 36140, quantity: 80 })
  })

  it("makers never read the item or where it comes from", () => {
    const seen = facetsForMaker(
      { technique: "stitching", quantity: 2, materials: [{ inventory_item_id: "iitem_x", name: "Linen", metres_per_piece: 2, source: "partner" }] },
      10
    )
    expect(seen.materials).toEqual([{ name: "Linen", metres_per_piece: 2, metres: 4, full_metres: 20, you_supply: false }])
    expect(facetsForMaker({ quantity: 2, material: "Linen" })).toEqual({ quantity: 2, material: "Linen" })
    expect(facetsForMaker(null)).toBeNull()
  })

  it("the one-line material comes from the names, unless something was typed", () => {
    const base: any = { technique: "x", quantity: 1, materials: [{ name: "Linen", source: "jyt" }, { name: "Buttons", source: "own" }] }
    expect(withMaterialText(base).material).toBe("Linen, Buttons")
    expect(withMaterialText({ ...base, material: "Soft linen" }).material).toBe("Soft linen")
  })

  it("an agreed price may fall, not rise, while it holds", () => {
    const now = new Date("2026-06-01T00:00:00Z")
    const agreed = { unit_price: 450, setup_fee: 100, quantity: 80, submitted_at: now, firm_until: "2026-06-10T00:00:00Z" }
    const next = { unit_price: 450, setup_fee: 100, quantity: 80 }
    expect(raisesAgreedPrice(agreed, next, now)).toBe(false)
    expect(raisesAgreedPrice(agreed, { ...next, unit_price: 440 }, now)).toBe(false)
    expect(raisesAgreedPrice(agreed, { ...next, unit_price: 451 }, now)).toBe(true)
    expect(raisesAgreedPrice(agreed, { ...next, setup_fee: 101 }, now)).toBe(true)
    expect(raisesAgreedPrice(agreed, { ...next, quantity: 40 }, now)).toBe(true)
    expect(raisesAgreedPrice({ ...agreed, firm_until: "2026-05-01T00:00:00Z" }, { ...next, unit_price: 900 }, now)).toBe(false)
    expect(raisesAgreedPrice({ ...agreed, submitted_at: null }, { ...next, unit_price: 900 }, now)).toBe(false)
  })

  it("is decided once, after the last stage passed its check", () => {
    const ok = { purpose: "sample", cancelled: false, is_last: true, decided: null, stages: [{ accepted: true, job_state: "checked" }] }
    expect(whySampleNotDecidable(ok)).toBeNull()
    expect(whySampleNotDecidable({ ...ok, purpose: "production" })).toBeTruthy()
    expect(whySampleNotDecidable({ ...ok, is_last: false })).toMatch(/last stage/)
    expect(whySampleNotDecidable({ ...ok, decided: "approve" })).toMatch(/already approved/)
    expect(whySampleNotDecidable({ ...ok, cancelled: true })).toMatch(/cancelled/)
    expect(whySampleNotDecidable({ ...ok, stages: [{ ...ok.stages[0], report_open: true }] })).toMatch(/reported a problem/)
    for (const job_state of [null, "awaiting_payment", "with_maker", "awaiting_check", "rework", "cancelled"]) {
      expect(whySampleNotDecidable({ ...ok, stages: [...ok.stages, { accepted: true, job_state }] })).toBeTruthy()
    }
  })
})
