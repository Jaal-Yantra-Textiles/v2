import { HOUSE_WAIVER_BY, houseChargeDue, productionJobState } from "../jyt-link-production"

describe("productionJobState (#3062 slice 4)", () => {
  const accepted = (job_state: string | null, extra: Record<string, unknown> = {}) => ({
    status: "closed",
    estimates: [
      { response_id: "r1", submitted_at: "x", accepted_at: "y", bill: job_state ? { id: "b", job_state, ...extra } : null },
      { response_id: "r2", submitted_at: null, accepted_at: null },
    ],
  })

  it("reads the makers' answers before one is accepted", () => {
    expect(productionJobState({ status: "open", estimates: [{ submitted_at: null }] })).toBe("asking_makers")
    expect(productionJobState({ status: "open", estimates: [{ submitted_at: "x" }] })).toBe("estimates_in")
    expect(productionJobState({ status: "closed", estimates: [{ submitted_at: "x" }] })).toBe("cancelled")
    expect(productionJobState(null)).toBe("asking_makers")
  })

  it("follows the accepted estimate's job", () => {
    expect(productionJobState(accepted(null))).toBe("awaiting_payment")
    expect(productionJobState(accepted("awaiting_payment"))).toBe("awaiting_payment")
    expect(productionJobState(accepted("with_maker"))).toBe("with_maker")
    expect(productionJobState(accepted("awaiting_check"))).toBe("awaiting_check")
    expect(productionJobState(accepted("rework"))).toBe("rework")
    expect(productionJobState(accepted("cancelled"))).toBe("cancelled")
  })

  it("after the check, the pieces' transfers decide shipped and received", () => {
    expect(productionJobState(accepted("checked"), [])).toBe("checked")
    expect(productionJobState(accepted("checked"), [{ status: "in_transit" }])).toBe("shipped")
    expect(productionJobState(accepted("checked"), [{ status: "delivered" }, { status: "cancelled" }])).toBe("received")
    expect(productionJobState(accepted("checked"), [{ status: "delivered" }, { status: "pending" }])).toBe("shipped")
    expect(productionJobState(accepted("checked"), [{ status: "cancelled" }])).toBe("checked")
  })
})

describe("houseChargeDue", () => {
  it("charges only what JYT waived for the house, once", () => {
    const pays = [
      { status: "waived", waived_by: HOUSE_WAIVER_BY, amount: 4800 },
      { status: "waived", waived_by: "admin_1", amount: 100 },
      { status: "paid", waived_by: null, amount: 999 },
      { status: "waived", waived_by: HOUSE_WAIVER_BY, amount: 50, deleted_at: "x" },
    ]
    expect(houseChargeDue(pays, [])).toBe(4800)
    expect(houseChargeDue(pays, [{ amount: -4800 }])).toBe(0)
    expect(houseChargeDue(pays, [{ amount: -1000 }])).toBe(3800)
    expect(houseChargeDue(pays, [{ amount: -6000 }])).toBe(0)
    expect(houseChargeDue([{ status: "waived", waived_by: HOUSE_WAIVER_BY, amount: { numeric: 2400 } }], [])).toBe(2400)
  })
})
