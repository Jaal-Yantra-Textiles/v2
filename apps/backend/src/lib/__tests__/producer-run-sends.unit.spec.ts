import { assertWithinSendable, isStalled, sendablePieces, STALL_DAYS } from "../producer-run-sends"

describe("the piece cap: all live hops together never exceed what was made", () => {
  const made6 = { id: "r", quantity: 10, produced_quantity: 6 }

  it("counts what was made once there is a count, else what was ordered", () => {
    expect(sendablePieces(made6)).toBe(6)
    expect(sendablePieces({ id: "r", quantity: 10, produced_quantity: null })).toBe(10)
    expect(sendablePieces({ id: "r", quantity: 10, produced_quantity: 0 })).toBe(0)
    expect(sendablePieces({ id: "r", quantity: null, produced_quantity: null })).toBe(Infinity)
  })

  it("refuses 60 from a run that made 6", () => {
    expect(() => assertWithinSendable(made6, 0, 60)).toThrow(/Only 6 more/)
  })

  it("refuses a second 6 after the first 6 (the sum, not each hop)", () => {
    expect(() => assertWithinSendable(made6, 0, 6)).not.toThrow()
    expect(() => assertWithinSendable(made6, 6, 6)).toThrow(/All 6 pieces/)
    expect(() => assertWithinSendable(made6, 4, 2)).not.toThrow()
    expect(() => assertWithinSendable(made6, 4, 3)).toThrow(/Only 2 more/)
  })

  it("an explicit 0 made blocks every send", () => {
    expect(() => assertWithinSendable({ id: "r", quantity: 10, produced_quantity: 0 }, 0, 1)).toThrow()
  })
})

describe("a stalled maker", () => {
  const now = new Date("2026-12-28T12:00:00Z")
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000)
  it(`is open and untouched for ${STALL_DAYS} days`, () => {
    expect(isStalled({ status: "in_progress", updated_at: daysAgo(STALL_DAYS) }, now)).toBe(true)
    expect(isStalled({ status: "sent_to_partner", updated_at: daysAgo(STALL_DAYS + 1) }, now)).toBe(true)
    expect(isStalled({ status: "in_progress", updated_at: daysAgo(STALL_DAYS - 1) }, now)).toBe(false)
    expect(isStalled({ status: "completed", updated_at: daysAgo(30) }, now)).toBe(false)
    expect(isStalled({ status: "in_progress", updated_at: null }, now)).toBe(false)
  })
})
