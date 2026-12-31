import i18next from "i18next"
import { beforeAll, describe, expect, it } from "vitest"

import en from "../i18n/translations/en.json"
import { heldPlan, wovenPlan } from "./__fixtures__/design-plan"
import { type BoardTile, boardTiles } from "./design-board"
import {
  type PlanStep,
  type Say,
  daysText,
  fabricLine,
  missingLine,
  phaseTime,
  optionLine,
  pieceWord,
  piecesLine,
  planActionTarget,
  planSteps,
  readPlan,
  stepDays,
  stepOfTile,
  stepTitle,
  tilesOfStep,
  whoText,
} from "./design-plan"

let t: Say
beforeAll(async () => {
  await i18next.init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } })
  t = i18next.t as unknown as Say
})

const line = (n: number) => ({
  id: `line_${n}`,
  inventory_item_id: `iitem_${n}`,
  inventory_item: { title: `Fabric ${n}`, raw_materials: { id: `raw_${n}`, name: `Fabric ${n}` } },
})
const tiles: BoardTile[] = boardTiles({
  photos: [1, 2, 3, 4, 5, 6].map((n) => ({ id: `photo_${n}`, url: `https://img.test/${n}.jpg` })),
  materials: [line(1), line(2), line(3)],
  colours: [],
  sizes: [{ label: "M" }],
  moodboard: { hasContent: false, frameCount: 0, elementCount: 0 },
})
const all = (plan: typeof heldPlan) => {
  const steps = planSteps(plan)
  return { steps, of: new Map(steps.map((s) => [s.id, tilesOfStep(s, tiles, plan.partners)])) }
}
const step = (id: string, plan = wovenPlan) => planSteps(plan).find((s) => s.id === id)!

describe("an activity and its tiles", () => {
  it("finds photos, fabrics, makers, sizes and time", () => {
    const { of } = all(wovenPlan)
    expect([...of.get("s_design")!]).toEqual(["photo-photo_1", "photo-photo_2", "photo-photo_3", "sizes"])
    expect([...of.get("s_weave")!]).toEqual(["material-line_2", "partner-weaver_1", "time"])
    expect([...of.get("s_make")!]).toEqual(["photo-photo_2", "material-line_2", "sizes", "partner-maker_1"])
    // A courier's trip has no tile: nothing is faded for it.
    expect(of.get("s_sample_courier")!.size).toBe(0)
  })

  it("knows a fabric by its line, its stock item or its own id, and a photo behind '+2 more'", () => {
    const none = { media_ids: [], material_ids: [], partner_ids: [], sizes: false, time: false }
    const about = (over: Partial<PlanStep["tiles"]>) => [...tilesOfStep({ ...step("s_check"), tiles: { ...none, ...over } }, tiles, [])]
    for (const id of ["line_3", "iitem_3", "raw_3"]) expect(about({ material_ids: [id] })).toEqual(["material-line_3"])
    expect(about({ media_ids: ["photo_6"] })).toEqual(["more-photos"])
    expect(about({ media_ids: ["gone"], partner_ids: ["gone"] })).toEqual([])
  })

  it("leads from a tile to what happens now, else to what comes next, else to what is done", () => {
    const { steps, of } = all(wovenPlan)
    expect(stepOfTile("photo-photo_1", steps, of)).toBe("s_sample")
    expect(stepOfTile("sizes", steps, of)).toBe("s_make")
    expect(stepOfTile("photo-photo_3", steps, of)).toBe("s_design")
    expect(stepOfTile("moodboard", steps, of)).toBeNull()
  })
})

describe("days", () => {
  it("says a range, one figure, or that nobody knows; never 0", () => {
    expect(daysText({ min: 20, max: 30 }, t)).toBe("20 to 30 days")
    expect(daysText({ min: 1, max: 1 }, t)).toBe("1 day")
    expect(daysText(null, t)).toBeNull()
    expect(stepDays(step("s_deliver"), t)).toBe("Days not known yet")
    expect(stepDays(step("s_design"), t)).toBeNull()
  })
})

describe("fabric in words", () => {
  const [, sample, full] = wovenPlan.phases
  it("follows where it is", () => {
    expect(fabricLine(full, t)).toBe("Needs 105 m, 12 m at Neemstitch, 93 m to weave")
    expect(fabricLine(heldPlan.phases[2], t)).toBe("Needs 120 m, 120 m at Neemstitch")
    expect(fabricLine({ ...full, fabric: { ...full.fabric!, held_at_maker: 0, at_jyt: 40, at_weaver: 65, to_weave: 0, used: 3 } }, t)).toBe(
      "Needs 105 m, 40 m at JYT, 65 m ready at Oakloom, 3 m used"
    )
    expect(fabricLine({ ...full, fabric: { ...full.fabric!, needed: null, to_weave: null } }, t)).toBe(
      "How much fabric it needs is not known yet, 12 m at Neemstitch"
    )
    expect(fabricLine(wovenPlan.phases[0], t)).toBeNull()
  })

  it("says how many can be made now and what the rest waits for", () => {
    expect(piecesLine(full, t)).toBe("6 can be made now. 54 wait for weaving, 20 to 30 days.")
    expect(piecesLine(heldPlan.phases[2], t)).toBe("The fabric for all of it is at the maker.")
    const unknown = full.steps.map((s) => (s.key === "fabric_weave" ? { ...s, days: null } : s))
    expect(piecesLine({ ...full, steps: unknown }, t)).toBe("6 can be made now. 54 wait for weaving. The time is not known yet.")
    const noWeave = full.steps.filter((s) => s.key !== "fabric_weave")
    expect(piecesLine({ ...full, steps: noWeave, fabric: { ...full.fabric!, pieces_now: 0, pieces_waiting: 60 } }, t)).toBe("60 wait for more fabric.")
    expect(piecesLine({ ...full, fabric: { ...full.fabric!, pieces_now: null } }, t)).toBeNull()
    expect(piecesLine({ ...sample, fabric: null }, t)).toBeNull()
  })

  it("counts each fabric to choose from in the design's own word", () => {
    const [blue, red, white] = wovenPlan.fabric_options!
    expect(optionLine(red, "Shirt", t)).toBe("12 m at the maker, enough for 6 shirts.")
    expect(optionLine(blue, null, t)).toBe("120 m at the maker, enough for 60 pieces.")
    expect(optionLine(white, "shirt", t)).toBe("8 m at the maker. 5 m at JYT. Add metres per piece to see how many this makes.")
    expect(optionLine({ ...red, held_at_maker: 0, pieces_now: 0 }, "shirt", t)).toBe("None at the maker yet.")
    expect(["scarf", "dress", "trousers"].map((w) => pieceWord(w, 2, t))).toEqual(["scarves", "dresses", "trousers"])
    expect(pieceWord("sari", 1, t)).toBe("sari")
  })

  it("says what is still to go, and that a finished phase is done", () => {
    expect(phaseTime(full, t)).toBe("52 to 62 days to go")
    expect(phaseTime({ ...full, total_days: null }, t)).toBeNull()
    const steps = full.steps.map((s) => ({ ...s, state: "done" as const }))
    expect(phaseTime({ ...full, steps, total_days: { min: 0, max: 0 } }, t)).toBe("Done")
    expect(phaseTime({ ...full, total_days: { min: 0, max: 0 } }, t)).toBeNull()
  })

  it("names what is missing in plain words, and never prints a word it does not have", () => {
    expect(missingLine(full, t)).toBe("Not known yet: courier time for the fabric, courier time to you.")
    expect(missingLine({ ...full, missing: ["metres_per_piece", "choose_fabric"] }, t)).toBe("Not known yet: metres per piece, which fabric.")
    expect(missingLine({ ...full, missing: ["some_new_code"] }, t)).toBe("Some of the times are not known yet.")
    expect(missingLine({ ...full, missing: [] }, t)).toBeNull()
  })
})

it("has words for every step, state and person", () => {
  const words = en.partner.designs.activity
  for (const s of [...planSteps(heldPlan), ...planSteps(wovenPlan)]) {
    expect(stepTitle(s, 60, t)).not.toContain("partner.designs")
    expect(whoText(s.who, t)).not.toContain("partner.designs")
    expect(words.state).toHaveProperty(s.state)
    expect(words.about).toHaveProperty(s.key)
  }
  expect(Object.keys(words.timeOf)).toEqual(Object.keys(words.about))
  expect(whoText({ kind: "maker", name: null }, t)).toBe("Maker not chosen yet")
})

it("leads the one button to where the action is done, or has none", () => {
  const est = (state: string, bill: any = null) => ({ response_id: "resp", state, bill })
  const target = (action: PlanStep["action"], estimates: any[] = [], over: Partial<PlanStep> = {}, jyt: any[] = []) =>
    planActionTarget({ action, request_id: "req", run_id: null, ...over }, "d", [{ id: "req", estimates }], jyt)

  expect(target(null)).toBeNull()
  expect(target("choose_fabric")).toBeNull()
  expect(target("ask_sample")).toEqual({ type: "link", to: "/designs/d/estimate-request" })
  expect(target("accept_price", [est("firm")])).toEqual({ type: "prices", requestId: "req" })
  expect(target("accept_price", [est("expired")])).toBeNull()
  expect(target("pay", [est("accepted", { due_now: {}, quality_check_task_id: null })])).toEqual({ type: "pay", responseId: "resp" })
  expect(target("pay", [est("accepted", { due_now: null })])).toBeNull()
  expect(target("pay", [], { request_id: null }, [{ status: "awaiting_payment", pay_link: "https://pay.test" }])).toEqual({
    type: "external", href: "https://pay.test",
  })
  expect(target("check_work", [est("accepted", { quality_check_task_id: "task" })])).toEqual({ type: "link", to: "/tasks/task" })
  expect(target("count_in", [], { run_id: "run" })).toEqual({ type: "link", to: "/production-runs/run" })
  expect(target("count_in")).toBeNull()
  expect(target("decide_sample")).toEqual({ type: "decide", requestId: "req" })
  expect(target("decide_sample", [], { request_id: "other" })).toBeNull()
})

it("reads anything that is not a plan as no plan", () => {
  for (const body of [undefined, null, {}, { design: {} }, { phases: [] }, { phases: [{ steps: [] }] }, "x"]) expect(readPlan(body)).toBeNull()
  expect(readPlan({ plan: { phases: heldPlan.phases } })).toMatchObject({ partners: [], fabric_options: [] })
  expect(readPlan(heldPlan)?.phases).toHaveLength(3)
})
