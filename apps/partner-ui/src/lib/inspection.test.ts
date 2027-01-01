import { describe, expect, it } from "vitest"

import { newOrder, type StageDraft, toBatchPayload } from "./estimate-request-draft"
import { chosenPrice } from "./finished-price"
import { draftInspectionQuestion } from "./inspection"

const stage = (over: Partial<StageDraft> = {}): StageDraft => ({
  technique: "stitching", quantity: "10", size: "", material: "", complexity: "", finishes: "", style: "", note: "",
  makers: [{ id: "m1", name: "Test Tailor", rate: { each: 800, setup: 500 } }], photoIds: [], waitsForPrevious: true, ...over,
})
const cloth = { key: "k", inventory_item_id: "i1", name: "Test cloth", perPiece: "2", source: "jyt" as const, on: true }

describe("asking for the inspection", () => {
  it("goes with the last maker's request, and nowhere when it is off", () => {
    const order = { ...newOrder([cloth]), pieces: "10" }
    expect(toBatchPayload([stage(), stage()], null, { ...order, inspect: true }).stages.map((s) => s.jyt_inspection)).toEqual([undefined, true])
    expect(toBatchPayload([stage()], null, order).stages[0]).not.toHaveProperty("jyt_inspection")
  })

  it("asks the price with the fabric and what the maker usually takes, never a guess for several makers", () => {
    const order = { ...newOrder([cloth]), pieces: "10" }
    expect(draftInspectionQuestion([stage()], order)).toMatchObject({ quantity: 10, materials: [{ inventory_item_id: "i1", metres_per_piece: 2 }], makers: [{ maker_id: "m1", price: 8500 }] })
    expect(draftInspectionQuestion([stage(), stage()], order)!.makers).toEqual([{ maker_id: "m1", price: null }])
    expect(draftInspectionQuestion([stage({ quantity: "" })], order)).toBeNull()
  })

  it("is paid like the making: half now, half after the check, and nothing is lost", () => {
    const p = chosenPrice({ making: 8000, pieces: 10, rows: [], ticked: [], inspection: 1113 })
    expect(p).toMatchObject({ total: 9113, deposit_now: 4557, balance: 4556 })
    expect(p.deposit_now + p.balance).toBe(p.total)
  })
})
