import { partnerVisibleRunTasks } from "../partner-visible-run-tasks"
import { isRunParentTask, runJobTitle, withoutRunParents } from "../run-parent-task"

const meta = (id: string) => ({ workflow_type: "production_run", production_run_id: id })
const parent = (id: string) => ({ id: `p_${id}`, title: `production-run-${id}`, status: "pending", metadata: meta(id) })
const step = (id: string, run: string, status = "pending") => ({
  id, title: "Stitching", status, parent_task_id: `p_${run}`, metadata: meta(run),
})
const ids = (rows: any[]) => rows.map((r) => r.id)

describe("a run's own parent task", () => {
  it("is left out where one of its steps is there, per run", () => {
    expect(ids(withoutRunParents([parent("a"), step("a1", "a"), parent("b")]))).toEqual(["a1", "p_b"])
  })

  it("stays when a run has no steps, and never takes a real task with it", () => {
    const shoot = { id: "shoot", title: "Photoshoot", metadata: null }
    const own = { id: "own", title: "production-run-notes", metadata: null }
    expect(ids(withoutRunParents<any>([shoot, own, parent("a")]))).toEqual(["shoot", "own", "p_a"])
  })

  it("is known by its run, not by a title someone else could type", () => {
    expect(isRunParentTask(parent("a"))).toBe(true)
    expect(isRunParentTask({ title: "production-run-b", metadata: meta("a") })).toBe(false)
    expect(isRunParentTask({ ...parent("a"), parent_task_id: "x" })).toBe(false)
  })

  it("is not among the steps of a live run; a cancelled first dispatch still goes too", () => {
    const list = [{ ...parent("a"), status: "cancelled" }, step("old", "a", "cancelled"), parent("a"), step("new", "a")]
    expect(ids(partnerVisibleRunTasks(list, "in_progress"))).toEqual(["new"])
    expect(ids(partnerVisibleRunTasks(list, "cancelled"))).toEqual(["old", "new"])
  })

  it("reads as the job, never as an id", () => {
    expect(runJobTitle({ design_name: "Indigo jacket", quantity: 12 })).toBe("Indigo jacket · 12 pieces")
    expect(runJobTitle({ design_name: "Indigo jacket", quantity: 1, run_type: "sample" })).toBe("Indigo jacket · sample · 1 piece")
    expect(runJobTitle(null)).toBe("Production job")
  })
})
