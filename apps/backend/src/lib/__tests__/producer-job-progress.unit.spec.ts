import { producerJobPhotos, producerJobSteps, RUN_PHOTOS_KIND } from "../producer-job-progress"

const task = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Step ${id}`,
  status: "pending",
  done_by: "partner",
  parent_task_id: "task_parent",
  metadata: { template_id: `tpl_${id}`, workflow_type: "production_run", note: "private" },
  created_at: "2026-12-01T00:00:00Z",
  ...extra,
})

describe("producerJobSteps", () => {
  it("shows the steps in the order picked, without the run's umbrella task or anything private", () => {
    const steps = producerJobSteps(
      [task("b"), task("a", { status: "completed" }), task("parent", { parent_task_id: null, title: "production-run-1" })],
      "in_progress",
      ["tpl_a", "tpl_b"]
    )
    expect(steps).toEqual([
      { id: "a", title: "Step a", done: true, done_by: "maker" },
      { id: "b", title: "Step b", done: false, done_by: "maker" },
    ])
  })

  it("names JYT's own check as JYT's, and copes with nothing", () => {
    expect(producerJobSteps([task("q", { done_by: "jyt" })], "in_progress", null)[0].done_by).toBe("jyt")
    expect(producerJobSteps(null, "in_progress", null)).toEqual([])
  })
})

describe("producerJobPhotos", () => {
  const added = (actor_id: string, occurred_at: string, urls: unknown) => ({ kind: RUN_PHOTOS_KIND, actor_id, occurred_at, payload: { urls } })

  it("newest first, each once, by whom; after a swap the first maker's photos still count as the maker's", () => {
    const photos = producerJobPhotos(
      [
        added("maker_old", "2026-12-01T00:00:00Z", ["u1", "u2"]),
        added("producer", "2026-12-03T00:00:00Z", ["u3"]),
        added("maker_new", "2026-12-02T00:00:00Z", ["u2", "u4"]),
      ],
      "producer"
    )
    expect(photos.map((p) => [p.url, p.by])).toEqual([
      ["u3", "producer"],
      ["u2", "maker"],
      ["u4", "maker"],
      ["u1", "maker"],
    ])
  })

  it("ignores other activity and broken payloads", () => {
    expect(producerJobPhotos([{ kind: "accepted", payload: { urls: ["x"] } }, added("m", "2026-12-01", "x"), added("m", "2026-12-01", [null, 3, ""])], "p")).toEqual([])
    expect(producerJobPhotos(undefined, "p")).toEqual([])
  })
})
