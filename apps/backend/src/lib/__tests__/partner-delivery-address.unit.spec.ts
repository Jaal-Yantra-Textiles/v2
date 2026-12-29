import { hasPiecesToSend } from "../partner-delivery-address"

const RUN = { status: "completed", quantity: 10, produced_quantity: 8, rejected_quantity: 2, send_to_location_id: "sloc_home" }

describe("a finished job that still has pieces for the address", () => {
  it.each([
    ["nothing sent", {}, 0, true],
    ["part sent", {}, 7, true],
    ["all the good pieces sent: refused ones never travel", {}, 8, false],
    ["more sent than counted", {}, 9, false],
    ["made none", { produced_quantity: 0 }, 0, false],
    ["no count: what was ordered", { produced_quantity: null }, 8, true],
    ["no count, all ordered sent", { produced_quantity: null }, 10, false],
    ["no number at all", { produced_quantity: null, quantity: null }, 0, true],
    ["no number at all, something sent", { produced_quantity: null, quantity: null }, 1, false],
    ["already arrived without a transfer", { arrived_quantity: 8 }, 0, false],
    ["handed over without a transfer", { handed_over_quantity: 8 }, 0, false],
    ["stocked at the address", { stocked_at_location_id: "sloc_home" }, 0, false],
    ["stocked somewhere else", { stocked_at_location_id: "sloc_maker" }, 0, true],
    ["refused at the check", { approval_decision: "rejected" }, 0, false],
    ["not finished", { status: "in_progress" }, 0, false],
    ["cancelled", { status: "cancelled" }, 0, false],
  ])("%s", (_n, over, sent, want) => {
    expect(hasPiecesToSend({ ...RUN, ...(over as any) }, sent as number)).toBe(want)
  })
})
