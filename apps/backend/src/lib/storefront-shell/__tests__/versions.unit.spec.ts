import {
  SHELL_SCHEMA_VERSION,
  ShellVersion,
  emptyShell,
  firstVersion,
  fromLegacyTheme,
  migrate,
  nextVersion,
  publishVersion,
  restoreVersion,
  validateShell,
} from "../index"
import { FULL_THEME } from "./shell-fixtures"

const T1 = "2026-01-01T00:00:00.000Z"
const T2 = "2026-01-02T00:00:00.000Z"
const T3 = "2026-01-03T00:00:00.000Z"

const v1 = (): ShellVersion => {
  const made = firstVersion(fromLegacyTheme(FULL_THEME), { author: "admin", now: T1, note: "converted" })
  if (!made.ok) throw new Error("fixture")
  return made.version
}

const must = (r: ReturnType<typeof nextVersion>): ShellVersion => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors))
  return r.version
}

describe("versions", () => {
  it("version 1 is a draft with no base and no operations", () => {
    expect(v1()).toMatchObject({
      version: 1,
      based_on: null,
      status: "draft",
      ops: [],
      author: "admin",
      note: "converted",
      created_at: T1,
      published_at: null,
    })
  })

  it("refuses to make version 1 from an invalid document", () => {
    const bad: any = emptyShell()
    bad.regions.header = []
    const made = firstVersion(bad, { author: "admin", now: T1 })
    expect(made.ok).toBe(false)
  })

  it("a save makes the next version and records who, when, from what and how", () => {
    const first = v1()
    const ops = [{ op: "update_settings", id: "hero", set: { title: "Second" } }]
    const made = nextVersion(first, { based_on: 1, ops, author: "assistant", now: T2, note: "new headline" })
    expect(made.ok).toBe(true)
    if (!made.ok) return
    expect(made.changed_ids).toEqual(["hero"])
    expect(made.version).toMatchObject({
      version: 2,
      based_on: 1,
      status: "draft",
      ops,
      author: "assistant",
      note: "new headline",
      created_at: T2,
      published_at: null,
    })
    expect(made.version.doc.regions.home[0].settings.title).toBe("Second")
    // The version before is untouched: history is never rewritten.
    expect(first.doc.regions.home[0].settings.title).toBe("Woven slowly")
    expect(first.version).toBe(1)
    // The stored ops are a copy.
    ;(ops[0].set as any).title = "MUTATED"
    expect((made.version.ops[0] as any).set.title).toBe("Second")
  })

  it("refuses a save made against a version that is no longer the latest", () => {
    const first = v1()
    const second = must(
      nextVersion(first, { based_on: 1, ops: [{ op: "set_hidden", id: "banner", hidden: true }], author: "partner", now: T2 })
    )
    // The assistant was still looking at version 1.
    const late = nextVersion(second, {
      based_on: 1,
      ops: [{ op: "update_settings", id: "hero", set: { title: "Late" } }],
      author: "assistant",
      now: T3,
    })
    expect(late).toEqual({
      ok: false,
      errors: [
        {
          path: "based_on",
          code: "stale_base",
          expected: "2",
          got: "1",
          message: expect.stringContaining("latest is 2"),
        },
      ],
    })
    for (const based_on of [0, 3, null, undefined as any, "2" as any]) {
      expect(nextVersion(second, { based_on, ops: [], author: "partner", now: T3 }).ok).toBe(false)
    }
    expect(nextVersion(null, { based_on: null, ops: [], author: "partner", now: T3 }).ok).toBe(false)
    expect(nextVersion(second, { based_on: 2, ops: [], author: "partner", now: T3 }).ok).toBe(true)
  })

  it("refuses a save whose operations are wrong, and makes no version", () => {
    const first = v1()
    const made = nextVersion(first, {
      based_on: 1,
      ops: [
        { op: "set_hidden", id: "banner", hidden: true },
        { op: "update_settings", id: "hero", set: { cta_link: "javascript:alert(1)" } },
      ],
      author: "assistant",
      now: T2,
    })
    expect(made.ok).toBe(false)
    if (made.ok) return
    expect(made.errors[0]).toMatchObject({ op_index: 1, path: "ops[1].set.cta_link" })
  })

  it("restore copies an old document into a NEW version, with the same stale check", () => {
    const first = v1()
    const second = must(
      nextVersion(first, { based_on: 1, ops: [{ op: "remove_element", id: "banner" }], author: "assistant", now: T2 })
    )
    const restored = restoreVersion(second, first, { based_on: 2, author: "partner", now: T3 })
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(restored.version).toMatchObject({
      version: 3,
      based_on: 2,
      restored_from: 1,
      status: "draft",
      ops: [],
      author: "partner",
      created_at: T3,
    })
    expect(restored.version.doc).toEqual(first.doc)
    expect(restored.version.doc).not.toBe(first.doc)
    expect(second.doc.regions.home.some((e) => e.id === "banner")).toBe(false)
    expect(restoreVersion(second, first, { based_on: 1, author: "partner", now: T3 }).ok).toBe(false)
  })

  it("publish marks a copy and leaves the draft as it was", () => {
    const first = v1()
    const live = publishVersion(first, T2)
    expect(live).toMatchObject({ version: 1, status: "published", published_at: T2 })
    expect(first).toMatchObject({ status: "draft", published_at: null })
  })
})

describe("migrate", () => {
  it("leaves a current document alone (same object)", () => {
    const doc = emptyShell()
    const result = migrate(doc)
    expect(result).toMatchObject({ ok: true, from: SHELL_SCHEMA_VERSION, to: SHELL_SCHEMA_VERSION, errors: [] })
    expect(result.doc).toBe(doc)
  })

  it("refuses what it cannot read: no version, a newer version, a gap in the steps", () => {
    for (const bad of [null, "x", {}, { schema_version: "1" }, { schema_version: 0 }, { schema_version: 1.5 }]) {
      expect(migrate(bad).ok).toBe(false)
    }
    const newer = migrate({ ...emptyShell(), schema_version: SHELL_SCHEMA_VERSION + 1 })
    expect(newer.ok).toBe(false)
    expect(newer.errors[0]).toMatchObject({ path: "schema_version", code: "cannot_migrate" })
    expect(newer.errors[0].message).toContain("newer")
    const gap = migrate({ ...emptyShell() }, {}, 3)
    expect(gap.ok).toBe(false)
    expect(gap.errors[0].message).toContain("no migration from schema version 1")
  })

  it("runs the steps in order, stamps each version, and does not touch the input", () => {
    const doc = emptyShell()
    const before = JSON.stringify(doc)
    const steps = {
      1: (d: any) => ({ ...d, trail: ["1>2"] }),
      2: (d: any) => ({ ...d, trail: [...d.trail, "2>3"] }),
    }
    const result = migrate(doc, steps, 3)
    expect(result).toMatchObject({ ok: true, from: 1, to: 3 })
    expect((result.doc as any).trail).toEqual(["1>2", "2>3"])
    expect(result.doc.schema_version).toBe(3)
    expect(JSON.stringify(doc)).toBe(before)
    // A document from the middle only takes the later step.
    const mid = migrate({ ...doc, schema_version: 2, trail: [] }, steps, 3)
    expect((mid.doc as any).trail).toEqual(["2>3"])
  })

  it("the document a migration yields today validates", () => {
    expect(validateShell(migrate(emptyShell()).doc).ok).toBe(true)
  })
})
