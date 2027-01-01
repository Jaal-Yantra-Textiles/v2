import i18next from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import en from "../../../../../i18n/translations/en.json"
import { heldPlan, wovenPlan } from "../../../../../lib/__fixtures__/design-plan"
import { type DesignPlan, type PlanStepState, planSteps } from "../../../../../lib/design-plan"

vi.mock("@medusajs/ui", async (orig) => {
  const Box = ({ children }: any) => <div>{children}</div>
  return { ...(await orig<any>()), Drawer: Object.assign(Box, { Content: Box, Header: Box, Body: Box, Footer: Box, Title: Box, Description: Box }) }
})
vi.mock("../design-estimates-section", () => ({ PayEstimateButton: () => <button>Pay deposit</button> }))
vi.mock("../sample-actions", () => ({ SampleDecision: () => <div>decide here</div> }))

import { ActivityDrawer } from "./activity-drawer"
import { ActivityList } from "./activity-list"
import { PlanPartners } from "./plan-partners"
import type { PlanHighlight } from "./use-plan-highlight"

const lit = (id: string | null): PlanHighlight =>
  ({
    row: (x: string) => ({ "data-step": x, "data-lit": x === id ? "" : undefined }),
    tile: (x: string) => ({ "data-tile": x, "data-lit": undefined }),
    isTouch: () => false,
  }) as any
const list = (plan: DesignPlan, id: string | null = null) =>
  renderToStaticMarkup(<ActivityList plan={plan} highlight={lit(id)} onOpen={() => {}} />)
const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|").replace(/\u00a0/g, " ")

beforeAll(async () => {
  await i18next.use(initReactI18next).init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } })
})

describe("the list", () => {
  it("has no weaving when the maker holds the fabric, and has it when they do not", () => {
    const held = text(list(heldPlan))
    expect(held).not.toMatch(/Weave the fabric|Send the fabric|Order the fabric/)
    expect(held).toContain("Needs 120 m, 120 m at Neemstitch")
    const woven = text(list(wovenPlan))
    for (const s of ["Order the fabric", "Weave the fabric", "Send the fabric to the maker", "Count the fabric in", "Make 60 pieces"]) expect(woven).toContain(s)
    expect(woven).toContain("Oakloom · 20 to 30 days")
    expect(woven).toContain("6 can be made now. 54 wait for weaving, 20 to 30 days.")
    expect(woven).toContain("52 to 62 days to go")
    expect(woven).toContain("Total time not known yet")
  })

  it("shows an open step's parcel on its row: courier, number, link and where it is", () => {
    const html = list(wovenPlan)
    expect(html).toMatch(/data-testid="step-parcel-s_sample_courier"[^>]*><a href="https:\/\/example\.test\/TEST123"[^>]*>Swift Parcels TEST123<\/a> · On the way/)
    // The link is not inside the row's button.
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<a /s)
  })
  it("an India Post parcel not scanned yet, or still being booked, is not said to be on the road", () => {
    const row = (parcel: any, state = "in_progress") => {
      const full = wovenPlan.phases.find((p) => p.steps.some((s) => s.id === "s_sample_courier"))!
      const step = full.steps.find((s) => s.id === "s_sample_courier")!
      return text(list({ ...wovenPlan, phases: [{ ...full, steps: [{ ...step, state: state as PlanStepState, parcel }] }] }))
    }
    const unscanned = row({ state: "sent", carrier: "India Post", tracking_number: "ZZ000000021IN", tracking_url: null, tracking_available: false, waiting_for_jyt: false })
    expect(unscanned).toContain("India Post ZZ000000021IN · Tracking not available yet")
    expect(unscanned).not.toContain("· Sent")
    const booking = row({ state: "not_sent", carrier: "India Post", tracking_number: null, tracking_url: null, tracking_available: false, waiting_for_jyt: true }, "waiting")
    expect(booking).toContain("|Waiting for JYT|")
    expect(booking).not.toContain("Not sent yet")
    // A finished step keeps its row short.
    expect(row({ state: "received", carrier: "India Post", tracking_number: "ZZ000000021IN", tracking_url: null, tracking_available: true }, "done")).not.toContain("ZZ000000021IN")
  })

  it("shows every state in words, and marks only the step pointed at", () => {
    const words: Record<PlanStepState, string> = {
      done: "Done", your_turn: "Your turn", in_progress: "In progress", waiting: "Waiting", later: "Later", problem: "Problem",
    }
    for (const [state, word] of Object.entries(words)) {
      const full = heldPlan.phases[2]
      const plan = { ...heldPlan, phases: [{ ...full, steps: [{ ...full.steps[0], state: state as PlanStepState }] }] }
      expect(text(list(plan))).toContain(`|${word}|`)
    }
    const html = list(wovenPlan, "s_weave")
    expect(html.match(/data-lit=""/g)).toHaveLength(1)
    expect(html).toMatch(/data-step="s_weave" data-lit=""/)
  })
})

describe("an activity opened", () => {
  const show = (id: string, over: any = {}) => {
    const phase = wovenPlan.phases.find((p) => p.steps.some((s) => s.id === id))!
    return text(
      renderToStaticMarkup(
        <ActivityDrawer
          designId="d" productType="shirt" plan={wovenPlan} phase={phase} step={planSteps(wovenPlan).find((s) => s.id === id)!}
          target={null} requests={[]} choosing={false} onChooseFabric={() => {}} onSeePrices={() => {}} onClose={() => {}} {...over}
        />
      )
    )
  }
  it("says who, how long and where that comes from", () => {
    expect(show("s_weave")).toContain("20 to 30 days. Set by JYT")
    expect(show("s_deliver")).toContain("Days not known yet")
    expect(show("s_sample_courier")).toMatch(/On the way.*Swift Parcels TEST123/)
  })
  it("does not say where a parcel is before the courier has scanned it", () => {
    const step = planSteps(wovenPlan).find((s) => s.id === "s_sample_courier")!
    const html = show("s_sample_courier", { step: { ...step, parcel: { ...step.parcel, tracking_available: false } } })
    expect(html).toMatch(/Tracking not available yet.*Swift Parcels TEST123/)
    expect(html).not.toContain("On the way")
  })
  it("lists the fabrics to choose from, with the chosen one marked", () => {
    const html = show("s_choose")
    expect(html).toContain("12 m at the maker, enough for 6 shirts.|Chosen")
    expect(html.match(/\|Chosen\|/g)).toHaveLength(1)
    expect(html).toContain("Add metres per piece to see how many this makes.")
  })
  it("has the one button only when it leads somewhere", () => {
    expect(show("s_sample")).not.toContain("See the prices")
    expect(show("s_sample", { target: { type: "prices", requestId: "req_1" } })).toContain("See the prices")
    const requests = [{ id: "req_1", estimates: [{ response_id: "r", bill: {} }] }]
    expect(show("s_sample", { target: { type: "pay", responseId: "r" }, requests })).toContain("Pay deposit")
    expect(show("s_sample", { target: { type: "decide", requestId: "req_1" }, requests })).toContain("decide here")
  })
})

it("names every partner, and JYT", () => {
  const html = text(renderToStaticMarkup(<PlanPartners plan={wovenPlan} highlight={lit(null)} />))
  expect(html).toContain("Oakloom|Makes the fabric, 20 to 30 days")
  expect(html).toContain("Neemstitch|Makes the pieces, 30 days")
  expect(html).toContain("JYT|Takes the payments and books the couriers")
})
