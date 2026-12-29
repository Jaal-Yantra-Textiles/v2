import {
  FULL_DAY_MS, GAP_MS, lastUpdateShown, LinkServerUpdateQuerySchema, LinkServerUpdateSchema, mayTakeBuild, staffUpdateNotice, type ServerUpdate,
} from "../dedicated-server-update"

const A = "a".repeat(40)
const B = "b".repeat(40)
const NOW = new Date("2026-12-29T21:30:00Z")
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const run = (over: any = {}) => ({ commit: A, started_at: ago(FULL_DAY_MS + 60_000), last_seen_at: ago(60_000), ...over })

describe("may a dedicated server take this version", () => {
  it.each([
    ["a full day on main and still there", run(), "ok"],
    ["one minute short", run({ started_at: ago(FULL_DAY_MS) }), "not_a_day_yet"],
    ["main runs another version: newer, or this one pulled back", run({ commit: B }), "main_runs_another"],
    ["pulled back and put on again: the day starts over", run({ started_at: ago(3_600_000) }), "not_a_day_yet"],
    ["main has not been seen lately", run({ started_at: ago(3 * FULL_DAY_MS), last_seen_at: ago(GAP_MS + 1) }), "not_known"],
    ["nothing written yet", null, "not_known"],
    ["dates that cannot be read", run({ last_seen_at: "x" }), "not_known"],
  ])("%s", (_n, r, reason) => {
    expect(mayTakeBuild(r as any, A, NOW)).toEqual({ allowed: reason === "ok", reason })
  })
  it("asks for a full commit id only", () => {
    for (const commit of ["abc1234", "", undefined, "A".repeat(40), `${A} `, [A]]) {
      expect(LinkServerUpdateQuerySchema.safeParse({ commit }).success).toBe(false)
    }
  })
})

const U: ServerUpdate = { result: "went_back", reason: "not_healthy", from: A, to: B, db: "unchanged", at: ago(3_600_000) }

describe("telling staff", () => {
  const say = (over: Partial<ServerUpdate>) => staffUpdateNotice("Invented Shop", { ...U, ...over })
  it("nothing when it worked; nothing changed when it never started", () => {
    expect(say({ result: "updated", reason: null })).toBeNull()
    expect(say({ result: "stopped", reason: "backup" })!.description).toMatch(/could not be backed up.*Nothing was changed/)
  })
  it("says when going back is not safe, and never when it is", () => {
    expect(say({ db: "changed" })).toMatchObject({ severity: "error", description: expect.stringMatching(/not safe/) })
    expect(say({ db: "not_known" })).toMatchObject({ severity: "error" })
    for (const db of ["unchanged", "added"] as const) {
      expect(say({ db })).toMatchObject({ severity: "warning", description: expect.not.stringMatching(/not safe/) })
    }
    expect(say({ result: "down" })!.title).toMatch(/DOWN/)
    expect(say({ result: "unclear", reason: "another_update", db: "not_known" })!.description).not.toMatch(/Nothing was changed/)
  })
  it("a report carries words from a list, nothing else", () => {
    expect(LinkServerUpdateSchema.safeParse(U).success).toBe(true)
    for (const over of [{ reason: "x" }, { result: "ok" }, { from: "10.0.0.1" }, { partner_id: "p" }, { log: "secret" }, { at: "today" }]) {
      expect([over, LinkServerUpdateSchema.safeParse({ ...U, ...over }).success]).toEqual([over, false])
    }
  })
})

describe("on the page", () => {
  it("only while it is still true", () => {
    expect(lastUpdateShown(null, A)).toBeNull()
    expect(lastUpdateShown(U, A)).toEqual({ result: "went_back", at: U.at })
    expect(lastUpdateShown(U, A.slice(0, 7))).not.toBeNull()
    expect(lastUpdateShown(U, B)).toBeNull() // updated by hand since
    expect(lastUpdateShown({ ...U, result: "updated" }, B)).toMatchObject({ result: "updated" })
    expect(lastUpdateShown({ ...U, result: "updated" }, A)).toBeNull()
    expect(lastUpdateShown(U, null)).not.toBeNull()
  })
})
