import { jytCheckLast } from "../production-run-steps"
import { inRunStepOrder, withRunStepOrder } from "../run-step-order"

const step = (id: string, extra: any = {}) => ({
  id,
  title: id,
  metadata: { template_id: `t_${id}`, workflow_type: "production_run", production_run_id: "r1" },
  ...extra,
})
const jyt = step("jyt", { title: "JYT Quality Check", done_by: "jyt" })
const parent = { id: "parent", title: "production-run-r1", metadata: { workflow_type: "production_run", production_run_id: "r1" } }
const ids = (rows: any[]) => rows.map((r) => r.id)
const PICKED = ["t_cut", "t_stitch", "t_finish", "t_check", "t_jyt"]

describe("inRunStepOrder", () => {
  it("puts the steps in picked order, the run's own task first", () => {
    expect(ids(inRunStepOrder([step("check"), jyt, step("cut"), parent, step("finish"), step("stitch")], PICKED))).toEqual([
      "parent", "cut", "stitch", "finish", "check", "jyt",
    ])
  })
  it("keeps JYT's check last even when it was recorded elsewhere, and after steps with no record", () => {
    expect(ids(inRunStepOrder([jyt, step("extra"), step("cut")], ["t_jyt", "t_cut"]))).toEqual(["cut", "extra", "jyt"])
  })
  it("a partner's own step with JYT's name is only a step", () => {
    const theirs = { ...step("theirs"), title: "JYT Quality Check", done_by: "partner" }
    expect(ids(inRunStepOrder([step("cut"), theirs], ["t_theirs", "t_cut"]))).toEqual(["theirs", "cut"])
  })
  it("a run with no record keeps the order it came in; no tasks is an empty list", () => {
    expect(ids(inRunStepOrder([step("b"), step("a")], null))).toEqual(["b", "a"])
    expect(inRunStepOrder(null, PICKED)).toEqual([])
  })
  it("a step sent twice shows the older one first", () => {
    const again = { ...step("cut"), id: "cut2", created_at: "2026-12-02" }
    expect(ids(inRunStepOrder([again, { ...step("cut"), created_at: "2026-12-01" }], PICKED))).toEqual(["cut", "cut2"])
  })
})

describe("withRunStepOrder", () => {
  const scope = (data: any[]) => ({ resolve: () => ({ graph: async () => ({ data }) }) })
  it("orders each run among its own places and leaves other tasks where they are", async () => {
    const r2 = (id: string) => ({ ...step(id), metadata: { ...step(id).metadata, production_run_id: "r2" } })
    const other = { id: "photo", title: "Photos", metadata: null }
    const out = await withRunStepOrder(
      scope([
        { id: "r1", dispatched_template_ids: PICKED },
        { id: "r2", dispatched_template_ids: ["t_y", "t_x"] },
      ]),
      [step("finish"), r2("x"), other, step("cut"), r2("y")] as any[]
    )
    expect(ids(out)).toEqual(["cut", "y", "photo", "finish", "x"])
  })
  it("orders the steps inside the run's own task", async () => {
    const [out] = await withRunStepOrder(scope([{ id: "r1", dispatched_template_ids: PICKED }]), [
      { ...parent, subtasks: [step("finish"), step("cut")] },
    ] as any[])
    expect(ids(out.subtasks)).toEqual(["cut", "finish"])
  })
})

describe("jytCheckLast", () => {
  it("moves JYT's check to the end and leaves the rest as picked", () => {
    const t = (name: string, owner_partner_id: string | null = null) => ({ name, owner_partner_id })
    expect(jytCheckLast([t("JYT Quality Check"), t("B"), t("A")]).map((x) => x.name)).toEqual(["B", "A", "JYT Quality Check"])
    expect(jytCheckLast([t("JYT Quality Check", "p1"), t("A")]).map((x) => x.name)).toEqual(["JYT Quality Check", "A"])
  })
})
