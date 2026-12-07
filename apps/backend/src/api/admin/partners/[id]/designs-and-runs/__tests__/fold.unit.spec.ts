import { foldPartnerDesignsAndRuns, runState } from "../fold"

const run = (id: string, extra: Record<string, any> = {}) => ({
  id,
  design_id: "D1",
  status: "in_progress",
  quantity: 1,
  created_at: "2026-11-25T00:00:00.000Z",
  ...extra,
})

describe("foldPartnerDesignsAndRuns", () => {
  it("states: finished-but-not-completed is its own state; sent / not sent / cancelled", () => {
    expect(runState(run("a", { finished_at: "2026-12-05" }))).toBe("finished_not_completed")
    expect(runState(run("b"))).toBe("in_progress")
    expect(runState(run("c", { status: "sent_to_partner" }))).toBe("sent")
    expect(runState(run("d", { status: "approved" }))).toBe("not_sent")
    expect(runState(run("e", { status: "completed", finished_at: "x" }))).toBe("completed")
    expect(runState(run("f", { status: "cancelled" }))).toBe("cancelled")
  })

  it("groups by design with ordered / made / open pieces; cancelled counts toward nothing", () => {
    const s = foldPartnerDesignsAndRuns({
      runs: [
        run("r1", { status: "completed", quantity: 3, produced_quantity: 3, partner_cost_estimate: 1100, created_at: "2026-10-01" }),
        run("r2", { quantity: 4, finished_at: "2026-12-05", created_at: "2026-12-01" }),
        run("r3", { status: "cancelled", quantity: 10, created_at: "2026-11-01" }),
        run("r4", { design_id: "D2", quantity: 2, created_at: "2026-12-04" }),
        run("r5", { design_id: null, status: "completed", quantity: 1, produced_quantity: 1, created_at: "2026-08-01" }),
      ],
      designs: [
        { id: "D1", name: "Butterfly Shirt", status: "Approved" },
        { id: "D2", name: "Trouser 34", status: "Approved" },
        { id: "D3", name: "Linked, never run", status: "Conceptual", created_at: "2026-07-01" },
      ],
      links: [{ design_id: "D1", stage_role: "stitching" }, { design_id: "D3" }],
    })

    const by = Object.fromEntries(s.designs.map((g) => [g.design_id ?? "none", g]))
    expect(by.D1.totals).toMatchObject({ runs: 2, ordered: 7, made: 3, open_runs: 1, open_pieces: 4, finished_not_completed: 1, no_price: 1 })
    expect(by.D1.runs.map((r) => r.id)).toEqual(["r2", "r3", "r1"]) // newest first, cancelled still listed
    expect(by.D1).toMatchObject({ linked: true, stage_role: "stitching" })
    expect(by.D2).toMatchObject({ linked: false, totals: { runs: 1, open_pieces: 2 } })
    expect(by.D3.totals.runs).toBe(0)
    expect(by.none).toMatchObject({ name: "Runs with no design", totals: { made: 1 } })

    // Newest activity first: D2's latest run (12-04) beats D1's (12-01).
    expect(s.designs[0].design_id).toBe("D2")
    expect(s.totals).toMatchObject({ designs: 3, designs_with_runs: 2, runs: 4, ordered: 10, made: 4, open_runs: 2, open_pieces: 6 })
  })
})
