import { describe, expect, it } from "vitest"

import { describeJytLine, howJytAttachIsPaid, previewIncomingCount } from "./jyt-material-line"

// Made-up figures throughout.
describe("howJytAttachIsPaid (said before the producer confirms)", () => {
  it("an ordinary producer pays now", () => {
    expect(howJytAttachIsPaid(null, 578)).toEqual({ terms: "prepaid", why: "not_on_account", room: null })
  })

  it("on account with no limit chosen by JYT: nothing to pay now", () => {
    expect(howJytAttachIsPaid({ enabled: true, unlimited: true, limit: null, outstanding: 1000 }, 578)).toEqual({
      terms: "on_account",
      owed_after: 1578,
      limit: null,
    })
  })

  it("on account switched on but no limit set: paid now, never on account by default", () => {
    expect(howJytAttachIsPaid({ enabled: true, limit: null, outstanding: 0 }, 578)).toMatchObject({
      terms: "prepaid",
      why: "limit_not_set",
    })
  })

  it("fits the limit exactly: on account", () => {
    expect(howJytAttachIsPaid({ enabled: true, limit: 2000, outstanding: 1422 }, 578)).toMatchObject({
      terms: "on_account",
      owed_after: 2000,
      limit: 2000,
    })
  })

  it("one rupee over the limit: paid now, and says how much room is left", () => {
    expect(howJytAttachIsPaid({ enabled: true, limit: 2000, outstanding: 1423 }, 578)).toEqual({
      terms: "prepaid",
      why: "over_limit",
      room: 577,
    })
  })
})

describe("previewIncomingCount (the maker's count)", () => {
  it("everything arrived and is good", () => {
    expect(previewIncomingCount(5, 5, 0)).toEqual({ accepted: 5, short: 0, extra: 0 })
  })

  it("short parcel", () => {
    expect(previewIncomingCount(5, 4, 0)).toEqual({ accepted: 4, short: 1, extra: 0 })
  })

  it("bad fabric is counted but not accepted", () => {
    expect(previewIncomingCount(5, 5, 1.5)).toEqual({ accepted: 3.5, short: 1.5, extra: 0 })
  })

  it("nothing arrived is an answer", () => {
    expect(previewIncomingCount(5, 0, 0)).toEqual({ accepted: 0, short: 5, extra: 0 })
  })

  it("more than was sent: only what was sent is accepted", () => {
    expect(previewIncomingCount(5, 6, 0)).toEqual({ accepted: 5, short: 0, extra: 1 })
  })
})

describe("describeJytLine (the producer's design page)", () => {
  const base = { terms: "prepaid", quantity: 5, where: "at_jyt", maker: null }

  it("unpaid: waiting for payment, can be taken back", () => {
    const d = describeJytLine({ ...base, status: "awaiting_payment", expires_at: "2030-01-10T00:00:00.000Z" })
    expect(d).toMatchObject({ status: "Waiting for payment", where: "At JYT", canTakeBack: true })
    expect(d.note).toContain("goes back to JYT")
  })

  it("paid and untouched: can be taken back", () => {
    expect(describeJytLine({ ...base, status: "active", held_quantity: 5 })).toMatchObject({ status: "Paid", canTakeBack: true })
  })

  it("on account says so", () => {
    expect(describeJytLine({ ...base, terms: "on_account", status: "active", held_quantity: 5 }).status).toBe("On account")
  })

  it("some of it cut: cannot be taken back", () => {
    const d = describeJytLine({ ...base, status: "active", accepted_quantity: 5, held_quantity: 3, where: "at_maker", maker: { id: "p", name: "Maker Co" } })
    expect(d).toMatchObject({ canTakeBack: false, where: "At Maker Co" })
  })

  it("a short count is not mistaken for cutting", () => {
    const d = describeJytLine({ ...base, status: "active", accepted_quantity: 4, held_quantity: 4, shortfall_quantity: 1 })
    expect(d.canTakeBack).toBe(true)
    expect(d.note).toContain("came off your bill")
  })

  it("a free replacement cannot be taken back", () => {
    expect(describeJytLine({ ...base, status: "active", held_quantity: 5, replaces_line_id: "x" })).toMatchObject({
      status: "Free replacement",
      canTakeBack: false,
    })
  })

  it("after the run: leftover went back to JYT, no credit", () => {
    const d = describeJytLine({ ...base, status: "closed", leftover_quantity: 1.2 })
    expect(d.canTakeBack).toBe(false)
    expect(d.note).toContain("no credit")
  })

  describe("cancelled work with part-cut fabric (only the cut metres are paid for)", () => {
    const settled = { ...base, quantity: 10, status: "closed", unit: "Meter", leftover_quantity: 6 }
    const figures = { cut_quantity: 4, released_quantity: 6, old_amount: 2310, new_amount: 924, credit: 1386 }

    it("paid: says what was cut, what is paid, and that the rest is a credit, not money back", () => {
      const d = describeJytLine({ ...settled, cut_settlement: { ...figures, payment_case: "paid" } })
      expect(d).toMatchObject({ status: "Work cancelled", canTakeBack: false, where: null })
      expect(d.note).toBe(
        "The work was cancelled after 4 m was cut. You pay for the 4 m that was cut: ₹924. The other 6 m went back to JYT. ₹1,386 is now a credit on your bill, not money back."
      )
    })

    it("on account: it comes off what is owed", () => {
      const d = describeJytLine({ ...settled, terms: "on_account", cut_settlement: { ...figures, payment_case: "on_account" } })
      expect(d.note).toContain("₹1,386 came off what you owe JYT.")
      expect(d.note).not.toContain("credit on your bill")
    })

    it("not paid yet: the bill drops to the cut metres", () => {
      const d = describeJytLine({ ...settled, cut_settlement: { ...figures, payment_case: "unpaid" } })
      expect(d.note).toContain("Your bill for it dropped from ₹2,310 to ₹924.")
    })

    it("freight already spent stays billed, and is said", () => {
      const d = describeJytLine({ ...settled, freight_amount: 150.5, cut_settlement: { ...figures, payment_case: "paid" } })
      expect(d.note).toContain("Freight already spent stays billed.")
    })

    it("is not mistaken for a finished run (no 'no credit for unused fabric')", () => {
      const d = describeJytLine({ ...settled, cut_settlement: { ...figures, payment_case: "paid" } })
      expect(d.status).not.toBe("Run finished")
      expect(d.note).not.toContain("no credit")
    })

    it("nothing was cut after all: all of it went back", () => {
      const d = describeJytLine({
        ...settled,
        status: "cancelled",
        cut_settlement: { cut_quantity: 0, released_quantity: 10, old_amount: 2310, new_amount: 0, credit: 2310, payment_case: "paid" },
      })
      expect(d.status).toBe("Work cancelled")
      expect(d.note).toContain("before any of it was cut")
      expect(d.note).toContain("All 10 m went back to JYT.")
    })
  })
})
