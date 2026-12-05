import { templatedTaskInput } from "../create-task"

describe("#2771 templatedTaskInput — a templated task gets the caller's fields", () => {
  it("unwraps originalInput and keeps the resolved template ids", () => {
    const out = templatedTaskInput({
      originalInput: { title: "t", status: "accepted", metadata: { workflow_type: "partner_assignment" }, template_names: ["a"] },
      template_ids: ["tmpl_1"],
    })
    expect(out).toEqual({ title: "t", status: "accepted", metadata: { workflow_type: "partner_assignment" }, template_ids: ["tmpl_1"] })
  })
  it("drops workflow-only keys", () => {
    const out: any = templatedTaskInput({ originalInput: { title: "t", child_tasks: [{}], child_template_ids: ["x"] }, template_ids: [] })
    expect(out.child_tasks).toBeUndefined()
    expect(out.child_template_ids).toBeUndefined()
    expect(out.originalInput).toBeUndefined()
  })
  it("accepts an already-flat input", () => {
    expect(templatedTaskInput({ title: "t", template_ids: ["tmpl_1"] } as any)).toEqual({ title: "t", template_ids: ["tmpl_1"] })
  })
})
