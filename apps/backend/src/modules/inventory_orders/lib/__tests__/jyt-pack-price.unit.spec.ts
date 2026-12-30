import { supplierUnitPrice } from "../../../../admin/lib/supplier-pack-price"
import { jytPack, packsFor, priceJytMaterial, unitCostFor, wholePacks } from "../jyt-material"

/** The price for whole packs of a handwoven fabric. Invented figures: 100 a metre. */
const pack = { size: 12, discount_percent: 10 }
const terms = { fee_bps: 1000, gst_bps: 500 }
const sold = (quantity: number, available?: number, p: any = pack) => {
  const { unit_cost, packs } = unitCostFor({ unit_cost: 100, quantity, pack: p, available })
  return { packs, ...priceJytMaterial({ unit_cost, quantity, ...terms }) }
}

describe("what counts as a pack price", () => {
  it("needs both parts, a real length and a sane percent; anything else is no pack price", () => {
    expect(jytPack({ pack_size: "11.8", pack_discount_percent: 10 })).toEqual({ size: 11.8, discount_percent: 10 })
    for (const raw of [null, {}, { pack_size: 12 }, { pack_discount_percent: 10 }, { pack_size: 0, pack_discount_percent: 10 },
      { pack_size: -12, pack_discount_percent: 10 }, { pack_size: 12, pack_discount_percent: 51 }, { pack_size: "x", pack_discount_percent: 10 }]) {
      expect(jytPack(raw)).toBeNull()
    }
  })
})

describe("whole packs", () => {
  it("an exact number of packs, wherever it is taken from", () => {
    expect([12, 24, 36].map((q) => wholePacks(q, pack, 100))).toEqual([1, 2, 3])
    expect(wholePacks(35.4, { size: 11.8, discount_percent: 10 }, 100)).toBe(3)
  })

  it("everything left, when it is a pack give or take what packs differ by", () => {
    expect(wholePacks(11.8, pack, 11.8)).toBe(1)
    expect(wholePacks(23.8, pack, 23.8)).toBe(2)
  })

  it("never a cut length: near a pack with more in stock, a cut end, or a pack with a bit cut off", () => {
    expect(wholePacks(11.8, pack, 23.8)).toBe(0)
    expect(wholePacks(11.8, pack)).toBe(0)
    expect(wholePacks(11.99, pack, 100)).toBe(0)
    expect(wholePacks(4, pack, 4)).toBe(0)
    expect(wholePacks(9, pack, 9)).toBe(0)
    // 3 m cut from any number of packs shows, however long the rest is.
    for (const n of [2, 5, 10, 40]) expect(wholePacks(n * 12 - 3, pack, n * 12 - 3)).toBe(0)
    expect(wholePacks(0, pack, 0)).toBe(0)
    expect(wholePacks(-12, pack, 100)).toBe(0)
  })
})

describe("the packs that cover a need", () => {
  it("rounds up, says what is left over, and only offers what is in stock", () => {
    expect(packsFor({ needed: 30, pack, available: 60 })).toEqual({ packs: 3, quantity: 36, left_over: 6, in_stock: true })
    expect(packsFor({ needed: 24, pack, available: 60 })).toMatchObject({ packs: 2, left_over: 0 })
    expect(packsFor({ needed: 30, pack, available: 31 })).toMatchObject({ packs: 3, in_stock: false })
    expect(packsFor({ needed: 11, pack, available: 11.8 })).toEqual({ packs: 1, quantity: 11.8, left_over: 0.8, in_stock: true })
    expect(packsFor({ needed: 11.9, pack, available: 11.8 })).toMatchObject({ in_stock: false })
    expect(packsFor({ needed: 0, pack, available: 60 })).toBeNull()
  })
  it("what it offers is always sold at the pack price", () => {
    for (let needed = 1; needed < 70; needed += 0.7) {
      for (const available of [11.8, 23.8, 36, 60]) {
        const o = packsFor({ needed, pack, available })!
        if (o.in_stock) expect(wholePacks(o.quantity, pack, available)).toBe(o.packs)
      }
    }
  })
})

describe("the money", () => {
  it("3 packs at 10% off, fee and GST on the lower price", () => {
    expect(sold(36, 60)).toEqual({ packs: 3, cost_amount: 3240, fee_amount: 324, gst_amount: 178.2, amount: 3742 })
    expect(sold(36, 60, null)).toEqual({ packs: 0, cost_amount: 3600, fee_amount: 360, gst_amount: 198, amount: 4158 })
  })
  it("metres that are not whole packs pay the normal price for all of them", () => {
    expect(sold(30, 60)).toEqual(sold(30, 60, null))
    expect(sold(37, 60).cost_amount).toBe(3700)
  })
})

describe("what JYT pays the supplier for the same packs", () => {
  const rm = { unit_cost: 100, pack_size: 12, pack_discount_percent: 10 }
  it("less only when the supplier gives the discount, and only for whole packs", () => {
    expect(supplierUnitPrice({ ...rm, pack_discount_from_supplier: true }, 36)).toBe(90)
    expect(supplierUnitPrice({ ...rm, pack_discount_from_supplier: true }, 30)).toBe(100)
    expect(supplierUnitPrice({ ...rm, pack_discount_from_supplier: false }, 36)).toBe(100)
    expect(supplierUnitPrice(rm, 36)).toBe(100)
    expect(supplierUnitPrice({ unit_cost: null }, 36)).toBeNull()
  })
  it("so JYT keeps its whole fee: paid 90, sold at 90 plus 10%", () => {
    const { cost_amount, fee_amount } = sold(36, 60)
    expect(cost_amount - supplierUnitPrice({ ...rm, pack_discount_from_supplier: true }, 36)! * 36).toBe(0)
    expect(fee_amount).toBe(324)
  })
})
