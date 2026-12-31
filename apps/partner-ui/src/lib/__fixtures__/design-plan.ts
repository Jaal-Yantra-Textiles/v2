import type { DesignPlan, PlanStep, PlanStepKey } from "../design-plan"

/**
 * GET /partners/designs/:id/plan, as agreed with the server. Two cases of one
 * invented shirt: the fabric is held at the maker, or most of it is still to be
 * woven. Used by the unit tests and by the browser test that has no backend.
 */
const tiles = (over: Partial<PlanStep["tiles"]> = {}): PlanStep["tiles"] => ({
  media_ids: [],
  material_ids: [],
  partner_ids: [],
  sizes: false,
  time: false,
  ...over,
})
const step = (id: string, key: PlanStepKey, over: Partial<PlanStep>): PlanStep => ({
  id,
  key,
  state: "later",
  who: { kind: "you", name: null },
  days: null,
  days_source: "none",
  started_at: null,
  done_at: null,
  parcel: null,
  tiles: tiles(),
  action: null,
  request_id: null,
  run_id: null,
  ...over,
})

const maker = { kind: "maker" as const, name: "Neemstitch" }
const weaver = { kind: "fabric_maker" as const, name: "Oakloom" }
const courier = { kind: "courier" as const, name: null }
const days = (min: number, max = min) => ({ min, max })

const design = step("s_design", "design", {
  state: "done",
  done_at: "2026-12-01T00:00:00.000Z",
  tiles: tiles({ media_ids: ["photo_1", "photo_2", "photo_3"], sizes: true }),
})
const sample = (fabricId: string) => [
  step("s_choose", "fabric_choose", {
    state: "done",
    done_at: "2026-12-02T00:00:00.000Z",
    tiles: tiles({ material_ids: ["iitem_1", "iitem_2"] }),
  }),
  step("s_sample", "sample_make", {
    state: "your_turn",
    who: maker,
    days: days(6),
    days_source: "maker_price",
    tiles: tiles({ media_ids: ["photo_1"], material_ids: [fabricId], partner_ids: ["maker_1"] }),
    action: "accept_price",
    request_id: "req_1",
  }),
  step("s_sample_courier", "sample_courier", {
    state: "in_progress",
    who: { kind: "courier", name: "Swift Parcels" },
    parcel: { state: "on_the_way", carrier: "Swift Parcels", tracking_number: "TEST123", tracking_url: "https://example.test/TEST123" },
  }),
]
const options = (chosen: string): DesignPlan["fabric_options"] => [
  {
    material_id: "iitem_1", title: "Blue slub", photo: null, unit: "Meter", per_piece: 2, held_at_maker: 120, at_jyt: 0,
    pieces_now: 60, enough_for_sample: true, enough_for_full: true, chosen: chosen === "iitem_1",
  },
  {
    material_id: "iitem_2", title: "Red stripe", photo: null, unit: "Meter", per_piece: 1.75, held_at_maker: 12, at_jyt: 0,
    pieces_now: 6, enough_for_sample: true, enough_for_full: false, chosen: chosen === "iitem_2",
  },
  {
    material_id: "iitem_3", title: "White plain", photo: null, unit: "Meter", per_piece: null, held_at_maker: 8, at_jyt: 5,
    pieces_now: null, enough_for_sample: null, enough_for_full: null, chosen: false,
  },
]
const make = (materialId: string) =>
  step("s_make", "make", {
    who: maker,
    days: days(30),
    days_source: "maker_price",
    tiles: tiles({ media_ids: ["photo_2"], material_ids: [materialId], partner_ids: ["maker_1"], sizes: true }),
  })
const end = [
  step("s_deliver", "courier", { who: courier, tiles: tiles({ time: true }) }),
  step("s_check", "check", { tiles: tiles({ media_ids: ["photo_1", "photo_2"], sizes: true }) }),
]

/** Enough fabric stands at the maker: no order, no weaving, no fabric courier. */
export const heldPlan: DesignPlan = {
  quantity: 60,
  phases: [
    { key: "design", pieces: null, steps: [design], fabric: null, total_days: null, missing: [] },
    {
      key: "sample", pieces: 1, steps: sample("iitem_1"),
      fabric: { unit: "Meter", per_piece: 2, needed: 2, held_at_maker: 120, at_jyt: 0, at_weaver: 0, to_weave: 0, used: null, pieces_now: 1, pieces_waiting: 0 },
      total_days: null, missing: ["sample_courier"],
    },
    {
      key: "full", pieces: 60, steps: [make("iitem_1"), ...end],
      fabric: { unit: "Meter", per_piece: 2, needed: 120, held_at_maker: 120, at_jyt: 0, at_weaver: 0, to_weave: 0, used: null, pieces_now: 60, pieces_waiting: 0 },
      total_days: days(30), missing: ["courier"],
    },
  ],
  partners: [{ id: "maker_1", name: "Neemstitch", role: "stitching", state: "price_in", days: days(30) }],
  fabric_options: options("iitem_1"),
}

/** 12 m at the maker, 93 m still to weave. */
export const wovenPlan: DesignPlan = {
  quantity: 60,
  phases: [
    heldPlan.phases[0],
    {
      ...heldPlan.phases[1], steps: sample("iitem_2"),
      fabric: { unit: "Meter", per_piece: 1.75, needed: 1.75, held_at_maker: 12, at_jyt: 0, at_weaver: 0, to_weave: 0, used: null, pieces_now: 1, pieces_waiting: 0 },
    },
    {
      key: "full", pieces: 60,
      steps: [
        step("s_order", "fabric_order", { who: weaver, days: days(1), days_source: "jyt_set", tiles: tiles({ material_ids: ["iitem_2"], partner_ids: ["weaver_1"] }) }),
        step("s_weave", "fabric_weave", { who: weaver, days: days(20, 30), days_source: "jyt_set", tiles: tiles({ material_ids: ["iitem_2"], partner_ids: ["weaver_1"], time: true }) }),
        step("s_fabric_courier", "fabric_courier", { who: courier, tiles: tiles({ material_ids: ["iitem_2"] }) }),
        step("s_count", "fabric_count_in", { who: maker, days: days(1), days_source: "jyt_set", tiles: tiles({ material_ids: ["iitem_2"], partner_ids: ["maker_1"] }) }),
        make("iitem_2"),
        ...end,
      ],
      fabric: { unit: "Meter", per_piece: 1.75, needed: 105, held_at_maker: 12, at_jyt: 0, at_weaver: 0, to_weave: 93, used: null, pieces_now: 6, pieces_waiting: 54 },
      total_days: days(52, 62), missing: ["fabric_courier", "courier"],
    },
  ],
  partners: [
    { id: "weaver_1", name: "Oakloom", role: "fabric", state: "to_be_ordered", days: days(20, 30) },
    { id: "maker_1", name: "Neemstitch", role: "stitching", state: "price_in", days: days(30) },
  ],
  fabric_options: options("iitem_2"),
}
