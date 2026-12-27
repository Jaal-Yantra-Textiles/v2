import { pickMakerJobRun, sameLines } from "../supplier-to-maker"

const run = (over: Record<string, any> = {}) => ({
  id: "run_1",
  design_id: "des_1",
  partner_id: "maker_b",
  status: "sent_to_partner",
  parent_run_id: null,
  metadata: { producer_partner_id: "producer" },
  ...over,
})
const base = { parentPartnerById: {}, producerId: "producer", makerId: "maker_b", designId: "des_1" }

describe("pickMakerJobRun — which job a supplier delivery is for (#3062 slice 3)", () => {
  it("the maker's open estimate job on the producer's design", () => {
    expect(pickMakerJobRun({ ...base, runs: [run()] }).id).toBe("run_1")
  })

  it("a run under the producer's own parent run counts as their job", () => {
    const r = run({ metadata: {}, parent_run_id: "parent_1" })
    expect(pickMakerJobRun({ ...base, runs: [r], parentPartnerById: { parent_1: "producer" } }).id).toBe("run_1")
  })

  it("refuses a maker with no job of the producer's on that design", () => {
    expect(() => pickMakerJobRun({ ...base, runs: [run({ metadata: { producer_partner_id: "someone_else" } })] })).toThrow(
      /no open job of yours/
    )
    expect(() => pickMakerJobRun({ ...base, runs: [run({ design_id: "des_2" })] })).toThrow(/no open job of yours/)
    expect(() => pickMakerJobRun({ ...base, runs: [] })).toThrow(/no open job of yours/)
  })

  it("refuses a finished or cancelled job", () => {
    for (const status of ["completed", "cancelled", "draft"]) {
      expect(() => pickMakerJobRun({ ...base, runs: [run({ status })] })).toThrow(/finished or cancelled/)
    }
  })

  it("refuses the producer naming themselves as the maker", () => {
    expect(() =>
      pickMakerJobRun({ ...base, makerId: "producer", runs: [run({ partner_id: "producer" })] })
    ).toThrow(/no open job of yours/)
  })

  it("two open jobs: asks which; run_id picks one; a run_id that is not theirs is not found", () => {
    const runs = [run(), run({ id: "run_2" })]
    expect(() => pickMakerJobRun({ ...base, runs })).toThrow(/2 open jobs/)
    expect(pickMakerJobRun({ ...base, runs, runId: "run_2" }).id).toBe("run_2")
    expect(() => pickMakerJobRun({ ...base, runs, runId: "run_x" })).toThrow(/no job of yours/)
    expect(() => pickMakerJobRun({ ...base, runs: [run({ status: "completed" })], runId: "run_1" })).toThrow(
      /finished or cancelled/
    )
  })
})

describe("sameLines — a double tap is the same order", () => {
  const a = { inventory_item_id: "i1", quantity: 4.8, price: 1000 }
  const b = { inventory_item_id: "i2", quantity: 2, price: 50 }
  it("same lines in any order", () => {
    expect(sameLines([a, b], [b, a])).toBe(true)
  })
  it("a different quantity, price or line is a different order", () => {
    expect(sameLines([a], [{ ...a, quantity: 5 }])).toBe(false)
    expect(sameLines([a], [{ ...a, price: 999 }])).toBe(false)
    expect(sameLines([a], [a, b])).toBe(false)
  })
})
