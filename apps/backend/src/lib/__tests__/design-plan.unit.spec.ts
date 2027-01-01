import { type FabricFacts, type PhaseFacts, type StageFacts, metresNeeded, piecesFrom, planPhase, poolAfterSample, totalDays } from "../design-plan"
import { placeOfHolder } from "../fabric-stock"
import { liveChain } from "../read-design-plan"

const NOW = new Date("2030-01-01T00:00:00Z")
const stage = (over: Partial<StageFacts> = {}): StageFacts => ({
  request_id: "req", request: "paid", maker: { id: "m", name: "Tailor" }, days: { min: 30, max: 30 }, run: null, parcels: [],
  can_count_in_by_hand: false, loss: "none", check: { open: false, allowed: false, done_at: null }, inspection: "none", balance_due: false, media_ids: [], ...over,
})
const fabric = (at_maker: number, at_jyt: number, at_weaver: number, over: Partial<FabricFacts> = {}): FabricFacts => ({
  material_id: "silk", unit: "Meter", per_piece: 2, pool: { at_maker, at_jyt, at_weaver }, used: null,
  weave_days: { min: 20, max: 30 }, weaver: { id: "w", name: "Weaver" }, line: null, order: null, ...over,
})
const phase = (over: Partial<PhaseFacts> = {}): PhaseFacts => ({
  key: "full", pieces: 10, fabric: fabric(20, 0, 0), choose_fabric: false, show_choose: true, stages: [stage()], decide: "no", ...over,
})
const box = (state: string, over: any = {}): any => ({
  transfer_id: "t", state, to: "you", quantity: 10, received_quantity: null, by_hand: false, carrier_name: "Courier", tracking_number: "1",
  tracking_link: null, tracking_available: true, sent_at: "2029-12-30T00:00:00.000Z", delivered_at: null, received_at: null, expected_at: null, can_count_in: true, problem: null, ...over,
})
const plan = (over: Partial<PhaseFacts> = {}, opts = {}) => planPhase(phase(over), NOW, opts)
const keys = (p: ReturnType<typeof plan>) => p.steps.map((s) => s.key)
const at = (p: ReturnType<typeof plan>, key: string) => p.steps.find((s) => s.key === key)!
const END = ["make", "courier", "check"]

describe("steps by where the 20 m needed are", () => {
  const COURIER = ["fabric_courier", "fabric_count_in"]
  it.each([
    ["held at the maker", [20, 0, 0], ["fabric_choose", ...END], { min: 30, max: 30 }],
    ["a hair of float dust short", [19.9999999, 0, 0], ["fabric_choose", ...END], { min: 30, max: 30 }],
    ["at JYT", [0, 20, 0], ["fabric_choose", ...COURIER, ...END], { min: 30, max: 30 }],
    ["ready at the weaver", [0, 0, 20], ["fabric_choose", "fabric_order", ...COURIER, ...END], { min: 30, max: 30 }],
    ["to be woven", [0, 0, 0], ["fabric_choose", "fabric_order", "fabric_weave", ...COURIER, ...END], { min: 50, max: 60 }],
    ["mixed: maker and JYT", [8, 12, 0], ["fabric_choose", ...COURIER, ...END], { min: 30, max: 30 }],
    ["mixed: all three", [8, 6, 6], ["fabric_choose", "fabric_order", ...COURIER, ...END], { min: 30, max: 30 }],
    ["mixed: one metre to weave", [8, 6, 5], ["fabric_choose", "fabric_order", "fabric_weave", ...COURIER, ...END], { min: 50, max: 60 }],
  ])("%s", (_n, [m, j, w], want, total) => {
    const p = plan({ fabric: fabric(m, j, w) })
    expect(keys(p)).toEqual(want)
    expect(p.total_days).toEqual(total)
    // The courier gave no days: named, never guessed.
    expect(p.missing).toContain("courier")
  })

  it("weaving days nobody set: no total, and it says why", () => {
    const p = plan({ fabric: fabric(0, 0, 0, { weave_days: null }) })
    expect(p.total_days).toBeNull()
    expect(p.missing).toContain("fabric_weave")
  })

  it("no metres per piece: nothing is worked out from it", () => {
    const p = plan({ fabric: fabric(20, 0, 0, { per_piece: null }) })
    expect(p.fabric).toMatchObject({ needed: null, to_weave: null, pieces_now: null, pieces_waiting: null })
    expect(p.total_days).toBeNull()
    expect(p.missing).toContain("metres_per_piece")
  })

  it("no price from the maker: no total", () => {
    expect(plan({ stages: [stage({ request: "asked", days: null })] })).toMatchObject({ total_days: null })
  })

  it("a sample in each of several fabrics: nothing to choose, and the fabric's way is named", () => {
    const p = plan({ key: "sample", fabric: null, several_fabrics: true })
    expect(keys(p)).toEqual(["sample_make", "sample_courier", "sample_check"])
    expect(p).toMatchObject({ total_days: { min: 30, max: 30 }, missing: expect.arrayContaining(["fabric_courier"]) })
  })

  it("nothing chosen: asks for the fabric first", () => {
    const p = plan({ fabric: null, choose_fabric: true })
    expect(at(p, "fabric_choose")).toMatchObject({ state: "your_turn", action: "choose_fabric" })
    expect(p.total_days).toBeNull()
  })
})

describe("JYT inspects the pieces first", () => {
  const run = { id: "r", status: "completed", started_at: null, done_at: null, rework: false }
  const toJyt = box("delivered_not_counted", { to: "elsewhere", can_count_in: false })
  const of = (over: Partial<StageFacts>) => plan({ key: "sample", stages: [stage({ run, parcels: [toJyt], inspection: "waiting", ...over })] })
  it("waits for JYT, and never asks the producer to count in a box that is not theirs", () => {
    const p = of({})
    expect(at(p, "sample_courier")).toMatchObject({ state: "waiting", action: null })
    expect(at(p, "sample_check")).toMatchObject({ state: "waiting", who: { kind: "jyt" }, action: null })
  })
  it("the report is in: they check from it, whatever the box says", () => {
    const p = of({ inspection: "reported", check: { open: true, allowed: true, done_at: null } })
    expect(at(p, "sample_courier").state).toBe("done")
    expect(at(p, "sample_check")).toMatchObject({ state: "your_turn", action: "check_work" })
  })
})

describe("what really happened wins", () => {
  it("fabric on the road is a step under way, and stays in the list when counted in", () => {
    const line = { unpaid: false, at_maker: false, parcel: box("on_the_way"), taken_at: null, received_at: null }
    const moving = plan({ fabric: fabric(0, 20, 0, { line }) })
    expect(at(moving, "fabric_courier").state).toBe("in_progress")
    expect(at(moving, "make").state).toBe("later")
    const there = plan({
      fabric: fabric(20, 0, 0, { line: { ...line, at_maker: true, parcel: box("received"), received_at: "2029-12-31T00:00:00.000Z" } }),
    })
    expect(at(there, "fabric_courier").state).toBe("done")
    expect(at(there, "fabric_count_in").state).toBe("done")
    expect(at(there, "make").state).toBe("waiting")
  })

  it.each([
    ["Pending", "in_progress", "later", "later"],
    ["Processing", "done", "in_progress", "later"],
    ["Ready for Delivery", "done", "done", "waiting"],
    ["Shipped", "done", "done", "in_progress"],
    ["Delivered", "done", "done", "done"],
  ])("weaver's order %s", (status, order, weave, courier) => {
    const p = plan({ fabric: fabric(0, 0, 0, { order: { status, placed_at: null, parcel: null, counted_in: false, ready: false, metres: 20, to_set_aside: false } }) })
    expect([at(p, "fabric_order").state, at(p, "fabric_weave").state, at(p, "fabric_courier").state]).toEqual([order, weave, courier])
    expect(new Set(p.steps.map((s) => s.id)).size).toBe(p.steps.length)
  })

  it("counted in but not set aside for this producer: JYT's move, and never woven twice", () => {
    const order = { status: "Delivered", placed_at: null, parcel: null, counted_in: true, ready: false, metres: 18, to_set_aside: true }
    const wait = plan({ fabric: fabric(2, 0, 0, { order }) })
    expect(at(wait, "fabric_count_in")).toMatchObject({ state: "in_progress", who: { kind: "jyt" } })
    expect(wait.steps.filter((s) => s.key === "fabric_weave")).toHaveLength(1)
    expect(wait.fabric).toMatchObject({ held_at_maker: 2, at_jyt: 18, to_weave: 0 })
    // Set aside, three metres short of what was ordered: only those are woven again.
    const short = plan({ fabric: fabric(17, 0, 0, { order: { ...order, metres: 15, to_set_aside: false } }) })
    expect(short.fabric).toMatchObject({ to_weave: 3 })
    expect(short.steps.filter((s) => s.key === "fabric_weave").map((s) => s.state)).toEqual(["done", "later"])
    expect(new Set(short.steps.map((s) => s.id)).size).toBe(short.steps.length)
  })

  it("the job walks from price to checked", () => {
    const states = (s: Partial<StageFacts>) => {
      const p = plan({ stages: [stage(s)] })
      return END.map((k) => [at(p, k).state, at(p, k).action].filter(Boolean).join(":"))
    }
    const run = { id: "r", status: "in_progress", started_at: null, done_at: null, rework: false }
    const made = { ...run, status: "completed", done_at: "2030-01-01T00:00:00.000Z" }
    const checked = { open: false, allowed: true, done_at: "2030-01-02T00:00:00.000Z" }
    expect(states({ request: "asked" })).toEqual(["waiting", "later", "later"])
    expect(states({ request: "priced" })).toEqual(["your_turn:accept_price", "later", "later"])
    expect(states({ request: "accepted" })).toEqual(["your_turn:pay", "later", "later"])
    expect(states({ request: "paid" })).toEqual(["waiting", "later", "later"])
    expect(states({ run })).toEqual(["in_progress", "later", "later"])
    expect(states({ run: made })).toEqual(["done", "waiting", "later"])
    expect(states({ run: made, parcels: [box("on_the_way")] })).toEqual(["done", "in_progress:count_in", "later"])
    expect(states({ run: made, parcels: [box("delivered_not_counted")] })).toEqual(["done", "your_turn:count_in", "later"])
    expect(states({ run: made, parcels: [box("lost")], loss: "settle" })).toEqual(["done", "problem", "later"])
    const got = { run: made, parcels: [box("received")] }
    expect(states({ ...got, check: { open: true, allowed: true, done_at: null } })).toEqual(["done", "done", "your_turn:check_work"])
    expect(states({ ...got, check: checked, balance_due: true })).toEqual(["done", "done", "your_turn:pay"])
    expect(states({ ...got, check: checked })).toEqual(["done", "done", "done"])
  })

  it("a replacement on its way opens the courier step again", () => {
    const made = { id: "r", status: "completed", started_at: null, done_at: null, rework: false }
    const p = plan({ stages: [stage({ run: made, loss: "replacement", parcels: [box("lost")] })] })
    expect(at(p, "courier").state).toBe("waiting")
  })

  it("two makers: the first sends to the second", () => {
    const p = plan({ stages: [stage(), stage({ maker: { id: "n", name: "Finisher" }, days: { min: 5, max: 5 } })] })
    expect(keys(p)).toEqual(["fabric_choose", "stage_make", "stage_courier", "make", "courier", "check"])
    expect(p.total_days).toEqual({ min: 35, max: 35 })
    expect(new Set(p.steps.map((s) => s.id)).size).toBe(p.steps.length)
  })

  it("a full order nobody asked for yet waits for the sample", () => {
    const p = plan({ stages: [stage({ request: "none", request_id: null })] }, { blocked: true })
    expect(p.steps.every((s) => s.action === null)).toBe(true)
    expect(at(p, "make").state).toBe("later")
  })
})

describe("metres and pieces", () => {
  it.each([
    [1.75, 1.75, 1], [5.25, 1.75, 3], [1.7499, 1.75, 0], [0.3, 0.1, 3], [0, 1.75, 0], [-4, 1.75, 0], [10, 3, 3],
  ])("%d m at %d a piece makes %d", (m, per, n) => expect(piecesFrom(m, per)).toBe(n))
  it("without metres per piece there is no count", () => {
    expect(piecesFrom(10, null)).toBeNull()
    expect(piecesFrom(10, 0)).toBeNull()
    expect(metresNeeded(10, 0)).toBeNull()
    expect(metresNeeded(null, 2)).toBeNull()
  })
  it("the sample's metres never count twice", () => {
    const zero = { at_maker: 0, at_jyt: 0, at_weaver: 0 }
    expect(poolAfterSample({ at_maker: 10, at_jyt: 5, at_weaver: 0 }, zero, 1.75)).toEqual({ at_maker: 8.25, at_jyt: 5, at_weaver: 0 })
    // Already taken for the sample: the free ones stay whole.
    expect(poolAfterSample({ at_maker: 7, at_jyt: 0, at_weaver: 0 }, { ...zero, at_maker: 3 }, 1.75).at_maker).toBe(7)
    expect(poolAfterSample({ at_maker: 1, at_jyt: 1, at_weaver: 1 }, zero, 99)).toEqual(zero)
  })
  it("cut fabric is in the pieces: a running job does not ask for it again", () => {
    const run = { id: "r", status: "in_progress", started_at: null, done_at: null, rework: false }
    expect(plan({ fabric: fabric(8, 0, 0, { used: 12 }), stages: [stage({ run })] }).fabric).toMatchObject({ to_weave: 0, pieces_now: 10, pieces_waiting: 0 })
  })
})

it("fabric at a maker who was not asked about reads as at JYT", () => {
  expect(placeOfHolder("m", "m", "w")).toBe("at_maker")
  expect(placeOfHolder("w", "m", "w")).toBe("at_weaver")
  for (const maker of [null, "someone-else"]) expect(placeOfHolder("m", maker, "w")).toBe("at_jyt")
  expect(placeOfHolder(null, null, null)).toBe("at_jyt")
})

it("the live chain: withdrawn requests are gone, an accepted one beats a newer ask", () => {
  const r = (id: string, over: any = {}) => ({ id, purpose: "production", cancelled_at: null, after_request_id: null, estimates: [], ...over })
  const took = [{ accepted_at: "x" }]
  expect(liveChain([r("new"), r("old", { estimates: took })], "production").map((x) => x.id)).toEqual(["old"])
  expect(liveChain([r("b", { after_request_id: "a" }), r("a")], "production").map((x) => x.id)).toEqual(["a", "b"])
  expect(liveChain([r("a", { cancelled_at: "x" })], "production")).toEqual([])
  expect(liveChain([r("a")], "sample")).toEqual([])
})

it("nothing left to do takes no days", () => expect(totalDays([])).toEqual({ total_days: { min: 0, max: 0 }, missing: [] }))

describe("what a step says about its parcel", () => {
  const sent = (over: any) => at(plan({ fabric: fabric(0, 20, 0, { line: { unpaid: false, at_maker: false, parcel: box("sent", over), taken_at: null, received_at: null } }) }), "fabric_courier").parcel
  it("passes on whether the courier has scanned it, so an unscanned parcel is not called sent", () => {
    expect(sent({ carrier_name: "India Post", tracking_number: "ZZ000000021IN", tracking_available: false })).toEqual({
      state: "sent", carrier: "India Post", tracking_number: "ZZ000000021IN", tracking_url: null, tracking_available: false, waiting_for_jyt: false,
    })
    expect(sent({ tracking_available: true })!.tracking_available).toBe(true)
  })
  it("says when JYT is still booking the courier", () => {
    const p = at(plan({ fabric: fabric(0, 20, 0, { line: { unpaid: false, at_maker: false, parcel: box("not_sent", { tracking_number: null, tracking_available: false, problem: "waiting_for_courier" }), taken_at: null, received_at: null } }) }), "fabric_courier").parcel
    expect(p).toMatchObject({ state: "not_sent", waiting_for_jyt: true, tracking_available: false })
  })
  it("by hand or the maker's own courier has no tracking to wait for", () => {
    expect(sent({ by_hand: true, tracking_number: null, tracking_available: false })!.tracking_available).toBe(true)
    expect(sent({ own_courier: true, tracking_available: false })!.tracking_available).toBe(true)
  })
})
