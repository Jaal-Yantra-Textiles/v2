import { describe, expect, it } from "vitest"

import {
  BoardInput,
  boardMoney,
  boardQuotes,
  boardRegions,
  boardTiles,
  formatMaterialQuantity,
  formatMeasurements,
  notesToPlainText,
  paidPercent,
  readBoardView,
  workName,
  writeBoardView,
} from "./design-board"
import { nextStepActions, designNextStep, stageSteps } from "./design-next-step"

const empty: BoardInput = {
  photos: [],
  materials: [],
  colours: [],
  sizes: [],
  moodboard: { hasContent: false, frameCount: 0, elementCount: 0 },
}

const material = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  planned_quantity: 7.8,
  inventory_item: { title: `${name}, natural`, raw_materials: [{ name, unit_of_measure: "Meter" }] },
  ...over,
})

const kinds = (input: BoardInput) => boardTiles(input).map((t) => t.kind)

describe("boardTiles — only what the design really has", () => {
  it("a brand-new design: an invitation to add a photo, and the way into the moodboard. Nothing invented", () => {
    expect(kinds(empty)).toEqual(["add_photo", "moodboard"])
    const moodboard = boardTiles(empty)[1]
    expect(moodboard).toMatchObject({ kind: "moodboard", started: false })
  })

  it("a full design, in board order", () => {
    const tiles = boardTiles({
      photos: [{ id: "a", url: "u1" }, { id: "b", url: "u2" }, null, { id: "c" }],
      materials: [material("m1", "Matka silk")],
      colours: [{ name: "Rust", value: "#C2571A" }],
      sizes: [{ label: "Medium", measurements: { chest: 96 } }, { label: "Large" }],
      description: "Boat neck.",
      notes: "Side slits 4 inches.",
      moodboard: { hasContent: true, frameCount: 2, elementCount: 5 },
    })
    expect(tiles.map((t) => t.kind)).toEqual(["photo", "photo", "material", "colours", "sizes", "notes", "moodboard"])
    expect(tiles[0]).toMatchObject({ kind: "photo", hero: true, index: 0, url: "u1" })
    expect(tiles[1]).toMatchObject({ kind: "photo", hero: false, index: 1, url: "u2" })
    expect(tiles[4]).toMatchObject({
      kind: "sizes",
      sizes: [
        { label: "Medium", measurements: "chest 96" },
        { label: "Large", measurements: null },
      ],
    })
    expect(tiles[5]).toMatchObject({ kind: "notes", text: "Boat neck.\n\nSide slits 4 inches." })
    expect(tiles[6]).toMatchObject({ kind: "moodboard", started: true, frames: 2, elements: 5 })
  })

  it("no colours, sizes or notes on the design → no such tiles", () => {
    const k = kinds({ ...empty, photos: [{ id: "a", url: "u" }], description: "   ", notes: "" })
    expect(k).toEqual(["photo", "moodboard"])
  })

  it("the first four photos get tiles; the rest are one '+N more' tile", () => {
    const photos = Array.from({ length: 7 }, (_, i) => ({ id: `p${i}`, url: `u${i}` }))
    const tiles = boardTiles({ ...empty, photos })
    expect(tiles.filter((t) => t.kind === "photo")).toHaveLength(4)
    expect(tiles.find((t) => t.kind === "more_photos")).toMatchObject({ count: 3 })
    expect(boardTiles({ ...empty, photos: photos.slice(0, 4) }).some((t) => t.kind === "more_photos")).toBe(false)
  })

  it("a material tile: name, quantity with its unit, its own photo when it has one", () => {
    const withPhoto = material("m2", "Block-print cotton", {
      planned_quantity: null,
      inventory_item: {
        title: "Block-print cotton",
        raw_materials: [{ name: "Block-print cotton", media: [{ url: "https://img/cotton.jpg" }] }],
      },
    })
    const [, a, b] = boardTiles({ ...empty, materials: [material("m1", "Matka silk"), withPhoto] })
    expect(a).toMatchObject({ kind: "material", name: "Matka silk", quantity: "7.8 m", photoUrl: null, fromJyt: false })
    expect(b).toMatchObject({ kind: "material", quantity: null, photoUrl: "https://img/cotton.jpg" })
  })

  it("reads the one fabric object the server really sends: its name, unit, photo and JYT's price", () => {
    const line = {
      id: "iitem_1",
      inventory_item_id: "iitem_1",
      planned_quantity: 3,
      inventory_item: {
        title: "Stock name",
        raw_materials: { name: "Striped linen", unit_of_measure: "Meter", media: { files: ["https://img/stripes.jpg"] } },
      },
    }
    const jytOffers = [{ id: "iitem_1", unit_price: 825, currency_code: "inr", unit: "Meter" }]
    const [, tile] = boardTiles({ ...empty, materials: [line], jytOffers })
    expect(tile).toMatchObject({
      name: "Striped linen",
      quantity: "3 m",
      photoUrl: "https://img/stripes.jpg",
      price: { amount: 825, currency: "inr", unit: "m" },
    })
  })

  it("says what JYT has of it: an amount, none, no price yet, or nothing when it is not known", () => {
    const line = (id: string) => ({ id, inventory_item_id: id, inventory_item: { title: id, raw_materials: { name: id } } })
    const offer = (id: string, available_quantity?: number) => ({ id, unit_price: 100, unit: "Meter", jyt: { available_quantity } })
    const stock = Object.fromEntries(
      boardRegions(
        boardTiles({
          ...empty,
          materials: ["some", "empty", "ask", "unpriced", "own", "old_server"].map(line),
          jytOffers: [offer("some", 47.5), offer("empty", 0), offer("old_server")],
          jytAsk: [
            { id: "ask", why: "no_stock" },
            { id: "unpriced", why: "no_price" },
          ],
        })
      ).materials.map((m) => [m.itemId, m.stock])
    )
    expect(stock).toEqual({
      some: { state: "in_stock", amount: "47.5 m" },
      empty: { state: "no_stock" },
      ask: { state: "no_stock" },
      unpriced: { state: "no_price" },
      own: null,
      old_server: null,
    })
  })

  it("no price for fabric JYT is not offering, and the stock photo when the fabric has none", () => {
    const line = {
      id: "iitem_2",
      inventory_item: { title: "Own linen", thumbnail: "https://img/thumb.jpg", raw_materials: { name: "Own linen", media: null } },
    }
    const jytOffers = [{ id: "iitem_1", unit_price: 825, unit: "Meter" }]
    const [, tile] = boardTiles({ ...empty, materials: [line], jytOffers })
    expect(tile).toMatchObject({ price: null, photoUrl: "https://img/thumb.jpg" })
  })

  it("'From JYT' only when a LIVE JYT line on the design carries the same name", () => {
    const line = material("m1", "Matka silk")
    const tile = (jytLines: BoardInput["jytLines"]) =>
      boardTiles({ ...empty, materials: [line], jytLines }).find((t) => t.kind === "material")
    expect(tile([{ title: "matka silk, natural ", status: "active" }])).toMatchObject({ fromJyt: true })
    expect(tile([{ title: "Matka silk", status: "awaiting_payment" }])).toMatchObject({ fromJyt: true })
    expect(tile([{ title: "Matka silk, natural", status: "cancelled" }])).toMatchObject({ fromJyt: false })
    expect(tile([{ title: "Tussar", status: "active" }])).toMatchObject({ fromJyt: false })
    expect(tile([{ title: null, status: "active" }])).toMatchObject({ fromJyt: false })
    expect(tile(undefined)).toMatchObject({ fromJyt: false })
  })

  it("more materials than fit: the rest are counted, and a line with no name is skipped", () => {
    const many = Array.from({ length: 9 }, (_, i) => material(`m${i}`, `Fabric ${i}`))
    const tiles = boardTiles({ ...empty, materials: many })
    expect(tiles.filter((t) => t.kind === "material")).toHaveLength(9)
    const nameless = { id: "x", inventory_item: { title: " ", raw_materials: [] } }
    expect(kinds({ ...empty, materials: [nameless] })).toEqual(["add_photo", "moodboard"])
  })

  it("the tiles are the same every time, and their keys are unique", () => {
    const input = { ...empty, photos: [{ id: "a", url: "u" }], materials: [material("m1", "Silk")] }
    expect(boardTiles(input)).toEqual(boardTiles(input))
    const tiles = boardTiles(input)
    expect(new Set(tiles.map((t) => t.key)).size).toBe(tiles.length)
  })
})

describe("the small formatters", () => {
  it("formatMaterialQuantity", () => {
    expect(formatMaterialQuantity(7.8, "Meter")).toBe("7.8 m")
    expect(formatMaterialQuantity(2, "Kilogram")).toBe("2 kg")
    expect(formatMaterialQuantity(1.23456, "Bundle")).toBe("1.235 bundle")
    expect(formatMaterialQuantity(3, null)).toBe("3")
    expect(formatMaterialQuantity(0, "Meter")).toBeNull()
    expect(formatMaterialQuantity(null, "Meter")).toBeNull()
    expect(formatMaterialQuantity("abc", "Meter")).toBeNull()
  })

  it("formatMeasurements", () => {
    expect(formatMeasurements({ chest: 96, body_length: 62, extra: null, nested: { a: 1 } })).toBe(
      "chest 96, body length 62"
    )
    expect(formatMeasurements("38 inch chest")).toBe("38 inch chest")
    expect(formatMeasurements({})).toBeNull()
    expect(formatMeasurements(null)).toBeNull()
    expect(formatMeasurements([1, 2])).toBeNull()
  })

  it("notesToPlainText reads TipTap notes (object or string) and plain text", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Boat neck, " }, { type: "text", text: "9 inches." }] },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Side slits" }] }] }] },
        { type: "paragraph" },
      ],
    }
    expect(notesToPlainText(doc)).toBe("Boat neck, 9 inches.\nSide slits")
    expect(notesToPlainText(JSON.stringify(doc))).toBe("Boat neck, 9 inches.\nSide slits")
    expect(notesToPlainText("  plain words  ")).toBe("plain words")
    expect(notesToPlainText("{not json")).toBe("{not json")
    expect(notesToPlainText(null)).toBe("")
    expect(notesToPlainText("")).toBe("")
  })

  it("boardMoney, paidPercent, workName", () => {
    expect(boardMoney(10800, "inr")).toBe("₹10,800")
    expect(boardMoney(120, "usd")).toBe("USD 120")
    expect(boardMoney(0)).toBe("₹0")
    expect(boardMoney(null)).toBe("—")
    expect(paidPercent(3000, 6000)).toBe(50)
    expect(paidPercent(7000, 6000)).toBe(100)
    expect(paidPercent(null, 6000)).toBe(0)
    expect(paidPercent(10, 0)).toBe(0)
    expect(workName("hand_embroidery")).toBe("Hand embroidery")
    expect(workName(null)).toBe("")
  })
})

describe("the view switch is remembered", () => {
  const store = () => {
    const data = new Map<string, string>()
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
  }

  it("the board is the default; the list sticks once chosen; and back", () => {
    const s = store()
    expect(readBoardView(s)).toBe("board")
    writeBoardView(s, "list")
    expect(readBoardView(s)).toBe("list")
    writeBoardView(s, "board")
    expect(readBoardView(s)).toBe("board")
  })

  it("no storage, or storage that throws, is the board and never an error", () => {
    expect(readBoardView(null)).toBe("board")
    const broken = {
      getItem: () => {
        throw new Error("denied")
      },
      setItem: () => {
        throw new Error("denied")
      },
    }
    expect(readBoardView(broken)).toBe("board")
    expect(() => writeBoardView(broken, "list")).not.toThrow()
  })
})

describe("where the tiles sit", () => {
  it("pictures on the grid, first photo first; words under them; none lost", () => {
    const tiles = boardTiles({
      ...empty,
      photos: [{ id: "a", url: "u1" }, { id: "b", url: "u2" }],
      materials: [material("m1", "Matka silk")],
      sizes: [{ label: "M" }],
      notes: "Side slits.",
    })
    const { pictures, materials, facts } = boardRegions(tiles)
    expect(pictures.map((t) => t.kind)).toEqual(["photo", "photo"])
    expect(materials.map((t) => t.kind)).toEqual(["material"])
    expect(pictures[0]).toMatchObject({ hero: true })
    expect(facts.map((t) => t.kind)).toEqual(["sizes", "notes", "moodboard"])
    const bare = boardRegions(boardTiles(empty))
    expect(bare.pictures.map((t) => t.kind)).toEqual(["add_photo"])
    expect(bare.facts.map((t) => t.kind)).toEqual(["moodboard"])
  })
})

describe("the makers' prices at the top", () => {
  const est = (state: string, total: number | null, over = {}) => ({ state, total, quantity: 10, currency_code: "inr", ...over })
  const stage = (estimates: ReturnType<typeof est>[], sources?: Array<string | undefined>) => ({
    request: { facets: { materials: sources?.map((source) => ({ source })) }, estimates },
  })

  it("only a price that can be chosen now; none while waiting, and none once a maker is chosen", () => {
    expect(boardQuotes([])).toEqual([])
    expect(boardQuotes([stage([est("awaiting", null)]), stage([est("expired", 900)]), stage([est("firm", null)])])).toEqual([])
    expect(boardQuotes([stage([est("accepted", 900), est("firm", 800)])])).toEqual([])
    const [q] = boardQuotes([stage([est("firm", 900), est("awaiting", null), est("declined", null)])])
    expect(q).toMatchObject({ lowest: null, waiting: 1, fabric: null })
    expect(q.quotes).toHaveLength(1)
  })

  it("names the lowest only among prices for the same pieces in the same money", () => {
    expect(boardQuotes([stage([est("firm", 900), est("firm", 800)])])[0].lowest).toBe(800)
    expect(boardQuotes([stage([est("firm", 900), est("firm", 800, { quantity: 5 })])])[0].lowest).toBeNull()
    expect(boardQuotes([stage([est("firm", 900), est("firm", 800, { currency_code: "aud" })])])[0].lowest).toBeNull()
  })

  it("says fabric is not in the price only when the request says who brings all of it", () => {
    const fabric = (sources?: Array<string | undefined>) => boardQuotes([stage([est("firm", 1)], sources)])[0].fabric
    expect(fabric(["jyt", "own"])).toBe("not_included")
    expect(fabric(["maker"])).toBe("included")
    expect(fabric(["maker", "jyt"])).toBeNull()
    expect(fabric(["jyt", undefined])).toBeNull()
    expect(fabric()).toBeNull()
  })
})

describe("what the next step's buttons do (shared by the list card and the board's band)", () => {
  const req = (id: string, estimates: any[], over: Record<string, unknown> = {}) => ({
    id,
    created_at: id,
    after_request_id: null,
    facets: { technique: "stitching", quantity: 6 },
    estimates,
    ...over,
  })
  const est = (state: string, over: Record<string, unknown> = {}) => ({
    response_id: `resp_${state}`,
    maker: { id: "m", name: "Maker" },
    state,
    total: 6000,
    job: null,
    bill: null,
    ...over,
  })

  it("add materials: one button; JYT fabric is chosen on that page", () => {
    const step = designNextStep({ materials: 0, requests: [] })
    expect(nextStepActions(step, "des_1")).toEqual([
      { type: "link", to: "/designs/des_1/add-inventory", label: "action", primary: true },
    ])
  })

  it("ask makers opens the form; a price in scrolls to its stage; a wait is never a main button", () => {
    expect(nextStepActions(designNextStep({ materials: 1, requests: [] }), "d")).toEqual([
      { type: "link", to: "/designs/d/estimate-request", label: "action", primary: true },
    ])
    expect(nextStepActions(designNextStep({ materials: 1, requests: [req("r1", [est("firm")])] }), "d")).toEqual([
      { type: "scroll", requestId: "r1", label: "action", primary: true },
    ])
    expect(nextStepActions(designNextStep({ materials: 1, requests: [req("r1", [est("awaiting")])] }), "d")).toEqual([
      { type: "scroll", requestId: "r1", label: "action", primary: false },
    ])
  })

  it("paying names the estimate; checking opens the task; JYT fabric opens its pay link", () => {
    const due = est("accepted", { bill: { id: "b", due_now: { kind: "deposit", amount: 3000 } } })
    expect(nextStepActions(designNextStep({ materials: 1, requests: [req("r1", [due])] }), "d")).toEqual([
      { type: "pay", responseId: "resp_accepted", primary: true },
    ])
    const check = est("accepted", {
      job: { maker_run_id: "rm", maker_run_status: "completed", producer_run_id: "rp" },
      bill: { id: "b", due_now: { kind: "balance", amount: 1 }, balance_on_hold: true, quality_check_task_id: "task_9" },
    })
    expect(nextStepActions(designNextStep({ materials: 1, requests: [req("r1", [check])] }), "d")).toEqual([
      { type: "link", to: "/tasks/task_9", label: "action", primary: true },
    ])
    const fabric = designNextStep({
      materials: 1,
      jytLines: [{ id: "l", status: "awaiting_payment", pay_link: "https://pay/x" }],
      requests: [req("r1", [est("awaiting")])],
    })
    expect(nextStepActions(fabric, "d")).toEqual([
      { type: "external", href: "https://pay/x", label: "action", primary: true },
    ])
  })

  it("a waiting job offers 'view job' only when there is a job to open; done offers only 'order again'", () => {
    const working = (producer_run_id: string | null) =>
      est("accepted", { job: { maker_run_id: "rm", maker_run_status: "in_progress", producer_run_id }, bill: null })
    expect(nextStepActions(designNextStep({ materials: 1, requests: [req("r1", [working("rp")])] }), "d")).toEqual([
      { type: "link", to: "/production-runs/rp", label: "action", primary: false },
    ])
    expect(nextStepActions(designNextStep({ materials: 1, requests: [req("r1", [working(null)])] }), "d")).toEqual([])
    const finished = est("accepted", {
      job: { maker_run_id: "rm", maker_run_status: "completed", producer_run_id: "rp" },
      bill: { id: "b", quality_checked_at: "2026-01-01" },
    })
    expect(nextStepActions(designNextStep({ materials: 1, requests: [req("r1", [finished])] }), "d")).toEqual([
      { type: "link", to: "/designs/d/estimate-request?again=r1", label: "action", primary: false },
    ])
  })

  it("stageSteps marks a priced later stage as blocked until the earlier stage is a paid job", () => {
    const steps = stageSteps([
      req("r1", [est("awaiting")]),
      req("r2", [est("firm")], { after_request_id: "r1" }),
    ])
    expect(steps.map((s) => [s.stage, s.step.key, s.blocked])).toEqual([
      [1, "wait_for_estimates", false],
      [2, "wait_for_estimates", true],
    ])
    const paid = est("accepted", { job: { maker_run_id: "rm", maker_run_status: "in_progress", producer_run_id: "rp" } })
    const open = stageSteps([req("r1", [paid]), req("r2", [est("firm")], { after_request_id: "r1" })])
    expect(open.map((s) => [s.step.key, s.blocked])).toEqual([
      ["in_production", false],
      ["choose_estimate", false],
    ])
  })
})
