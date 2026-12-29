import { paidJobsFrom, platformRange, type PaidJob } from "../platform-pay"

const now = new Date("2026-06-15T00:00:00Z")
const day = (iso: string) => new Date(iso).getTime()
let n = 0
const paid = (maker: string, unit: number, o: Partial<PaidJob> = {}): PaidJob => ({
  run_id: `r${++n}`, maker, unit, quantity: 10, sample: false, technique: "stitching", product_type: "kurta", currency: "inr",
  completed_at: day("2026-05-10"), ...o,
})
const job = { run_id: "open", maker: "me", sample: false, technique: "stitching", product_type: "kurta", currency: "inr", quantity: 12 }
const range = (jobs: PaidJob[], o: any = {}) => platformRange({ job: { ...job, ...o }, paid: jobs, now })
/** Three makers, two jobs each, around 200. */
const three = (o: Partial<PaidJob> = {}) => ["a", "b", "c"].flatMap((m, i) => [paid(m, 190 + i * 10, o), paid(m, 190 + i * 10, o)])

describe("what jobs like it paid", () => {
  it("gives a rounded range, never an exact price", () => {
    expect(range(three())).toEqual({ low: 180, high: 220 })
    // Everybody was paid the same: still a range, not that price.
    expect(range(["a", "b", "c"].flatMap((m) => [paid(m, 200), paid(m, 200)]))).toEqual({ low: 200, high: 220 })
    expect(range(["a", "b", "c"].flatMap((m) => [paid(m, 217), paid(m, 223)]))).toEqual({ low: 220, high: 240 })
  })

  it("🔴 two other makers are never enough, however many jobs they did, and the one asking does not count", () => {
    const two = ["a", "b"].flatMap((m) => Array.from({ length: 10 }, () => paid(m, 200)))
    expect(range(two)).toBeNull()
    expect(range([...two, ...Array.from({ length: 5 }, () => paid("me", 200))])).toBeNull()
    expect(range([...two, paid("c", 200)])).not.toBeNull()
  })

  it("needs five jobs behind it", () => {
    expect(range([paid("a", 200), paid("b", 200), paid("c", 200), paid("a", 200)])).toBeNull()
  })

  it("🔴 an odd job does not move it, and does not count as a maker either", () => {
    expect(range([...three(), paid("d", 9000)])).toEqual({ low: 180, high: 220 })
    expect(range([...three(), paid("d", 5)])).toEqual({ low: 180, high: 220 })
    // One odd job by a maker with usual ones: their middle price stands.
    expect(range([...three(), paid("a", 190), paid("a", 9000)])).toEqual({ low: 180, high: 220 })
    expect(range([...three().slice(0, 4), paid("c", 9000), paid("c", 9000)])).toBeNull()
  })

  it("🔴 compares only the same currency, kind of job, work, garment, size of job and last twelve months", () => {
    for (const other of [
      { currency: "aud" }, { sample: true }, { technique: "embroidery" }, { technique: null }, { product_type: "shirt" },
      { quantity: 5 }, { quantity: 21 }, { completed_at: day("2025-05-31") },
      // This month is not closed yet: a newly finished job must not show as a change.
      { completed_at: day("2026-06-02") },
    ]) {
      expect(range(three(other))).toBeNull()
      expect(range([...three().slice(0, 4), paid("c", 210, other), paid("c", 210, other)])).toBeNull()
    }
    expect(range(three({ sample: true }), { sample: true })).toEqual({ low: 180, high: 220 })
  })

  it("🔴 the same answer for every quantity in a band and for every maker", () => {
    const jobs = three()
    const all = [6, 7, 13, 20].map((quantity) => range(jobs, { quantity }))
    expect(new Set(all.map((r) => JSON.stringify(r))).size).toBe(1)
    // A maker who is one of many gets exactly what an outsider gets.
    const four = [...jobs, paid("d", 205)]
    expect(range(four, { maker: "a" })).toEqual(range(four))
    // One of only three gets nothing: the other two would be two unknowns.
    expect(range(jobs, { maker: "a" })).toBeNull()
  })

  it("leaves out this job itself, and says nothing when makers do not agree", () => {
    const jobs = three()
    expect(range(jobs.slice(0, 5), { run_id: jobs[0].run_id })).toBeNull()
    expect(range([paid("a", 100), paid("a", 100), paid("b", 105), paid("c", 195), paid("d", 200), paid("d", 200)])).toBeNull()
  })
})

describe("which jobs count", () => {
  const run = (o: any = {}) => ({
    id: "r", status: "completed", run_type: "production", role: "stitching", quantity: 10, design_id: "d", partner_id: "m",
    cost_currency: null, completed_at: "2026-05-01", metadata: null, ...o,
  })
  const line = (o: any = {}, sub: any = {}) => ({
    amount: 1500, quantity: 10, production_run_ids: ["r"], cost_breakdown: {}, ...o, submission: { id: "s", status: "Paid", currency: "inr", ...sub },
  })
  const from = (o: any = {}) =>
    paidJobsFrom({
      items: [line()], runs: [run()], designs: new Map([["d", { id: "d", product_type: "kurta", cost_currency: null }]]),
      rollups: new Set(), testMakers: new Set(), disputed: new Set(), overridden: new Set(), ...o,
    })

  it("what was finally paid per piece, approved or paid", () => {
    expect(from()).toMatchObject([{ maker: "m", unit: 150, quantity: 10, sample: false, technique: "stitching", currency: "inr" }])
    expect(from({ items: [line({}, { status: "Approved" })] })).toHaveLength(1)
    // A held-back part is still what the job paid; two part payouts are one job.
    expect(from({ items: [line({ amount: 1200, cost_breakdown: { retention: { full_amount: 1500 } } })] })[0].unit).toBe(150)
    expect(from({ items: [line({ amount: 600, quantity: 4 }), line({ amount: 900, quantity: 6 }, { id: "s2" })] })).toMatchObject([{ unit: 150 }])
    expect(from({ runs: [run({ role: "Sampling" })] })[0]).toMatchObject({ sample: true, technique: null })
  })

  it("🔴 never quotes, drafts, disputed, overruled, grouped, test or JYT-internal jobs", () => {
    for (const status of ["Draft", "Pending", "Under_Review", "Rejected"]) expect(from({ items: [line({}, { status })] })).toEqual([])
    for (const bad of [
      { status: "cancelled" }, { status: "in_progress" }, { partner_id: null }, { sub_partner_id: "x" }, { profit_share_percent: 10 },
      { metadata: { source: "partner.self_serve" } }, { metadata: { source: "order.fulfillment_created" } }, { completed_at: null },
      { cost_currency: "aud" },
    ]) expect(from({ runs: [run(bad)] })).toEqual([])
    expect(from({ disputed: new Set(["r"]) })).toEqual([])
    expect(from({ rollups: new Set(["r"]) })).toEqual([])
    expect(from({ testMakers: new Set(["m"]) })).toEqual([])
    expect(from({ overridden: new Set(["s"]) })).toEqual([])
    expect(from({ items: [line({ production_run_ids: ["r", "r2"] })] })).toEqual([])
    expect(from({ items: [line({ cost_breakdown: { fx: { rate: 55 } } })] })).toEqual([])
    expect(from({ designs: new Map([["d", { id: "d", product_type: null }]]) })).toEqual([])
  })
})
