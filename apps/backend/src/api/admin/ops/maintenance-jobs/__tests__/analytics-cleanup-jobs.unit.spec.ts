import { clearFalsePageNotFoundFlagsJob } from "../clear-false-page-not-found-flags-job"
import { removeDeclaredBotVisitsJob } from "../remove-declared-bot-visits-job"

/**
 * Both jobs write with bulk SQL, so the fake connection records every
 * statement. What matters is WHICH statements run in a preview (no update at
 * all) and what the updates are scoped to.
 */
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"
const BING =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0 Safari/537.36"

const makeContainer = (answer: (sql: string, bindings?: any[]) => any) => {
  const calls: Array<{ sql: string; bindings?: any[] }> = []
  const raw = jest.fn(async (sql: string, bindings?: any[]) => {
    calls.push({ sql: sql.replace(/\s+/g, " ").trim(), bindings })
    return answer(sql, bindings) ?? { rows: [], rowCount: 0 }
  })
  return { calls, container: { resolve: () => ({ raw }) } as any }
}

const updates = (calls: Array<{ sql: string }>) => calls.filter((c) => c.sql.startsWith("update"))

describe("clear-false-page-not-found-flags", () => {
  const answer = (sql: string) =>
    sql.includes("group by website_id")
      ? { rows: [{ website_id: "web_1", flagged: 40 }, { website_id: "web_2", flagged: 2 }] }
      : { rowCount: 42 }

  it("a preview counts and writes nothing", async () => {
    const { calls, container } = makeContainer(answer)
    const res = await clearFalsePageNotFoundFlagsJob.run(container, { dry_run: true, params: {} })
    expect(updates(calls)).toHaveLength(0)
    expect(res.applied).toBe(false)
    expect(res.summary).toContain("42 visits across 2 websites would")
    expect(res.changes).toHaveLength(2)
  })

  it("clears only the flag, only before the cutoff", async () => {
    const { calls, container } = makeContainer(answer)
    const before = "2026-12-26T10:00:00.000Z"
    const res = await clearFalsePageNotFoundFlagsJob.run(container, {
      dry_run: false,
      params: { before },
    })
    const [update] = updates(calls)
    expect(updates(calls)).toHaveLength(1)
    expect(update.sql).toContain("set is_404 = false")
    expect(update.sql).toContain('where is_404 = true and deleted_at is null and "timestamp" < ?')
    expect(update.sql).not.toContain("deleted_at =")
    expect((calls[1].bindings as any[])[0]).toEqual(new Date(before))
    expect(res.applied).toBe(true)
    expect(res.summary).toContain("42 visits")
  })

  it("refuses a cutoff that is not a date", async () => {
    const { container } = makeContainer(answer)
    await expect(
      clearFalsePageNotFoundFlagsJob.run(container, { dry_run: true, params: { before: "yesterday" } })
    ).rejects.toThrow()
  })

  it("nothing flagged, nothing written", async () => {
    const { calls, container } = makeContainer(() => ({ rows: [] }))
    const res = await clearFalsePageNotFoundFlagsJob.run(container, { dry_run: false, params: {} })
    expect(updates(calls)).toHaveLength(0)
    expect(res.applied).toBe(false)
  })
})

describe("remove-declared-bot-visits", () => {
  const answer = (sql: string) => {
    if (sql.includes("group by user_agent")) {
      return {
        rows: [
          { user_agent: CHROME, visits: 500 },
          { user_agent: BING, visits: 30 },
          { user_agent: "pc", visits: 4 },
          { user_agent: null, visits: 1 },
        ],
      }
    }
    if (sql.includes("group by visitor_id")) return { rows: [{ visitor_id: "v_bot1" }, { visitor_id: "v_bot2" }] }
    if (sql.includes("select count(*)")) return { rows: [{ n: 3 }] }
    return { rowCount: 35 }
  }

  it("a preview writes nothing and never lists a browser", async () => {
    const { calls, container } = makeContainer(answer)
    const res = await removeDeclaredBotVisitsJob.run(container, { dry_run: true, params: {} })
    expect(updates(calls)).toHaveLength(0)
    expect(res.applied).toBe(false)
    expect(res.summary).toContain("35 visits from 2 crawler-only visitors would be removed")
    const visitorQuery = calls.find((c) => c.sql.includes("group by visitor_id"))!
    expect(visitorQuery.bindings![0]).toEqual([BING, "pc", ""])
    expect(visitorQuery.bindings![0]).not.toContain(CHROME)
  })

  it("marks every row with one timestamp and scopes other tables to bot-only visitors", async () => {
    const { calls, container } = makeContainer(answer)
    const res = await removeDeclaredBotVisitsJob.run(container, { dry_run: false, params: {} })
    const ups = updates(calls)
    expect(ups.map((u) => u.sql.match(/update "?([a-z_]+)"?/)![1])).toEqual([
      "analytics_session",
      "conversion",
      "customer_journey",
      "campaign_attribution",
      "analytics_event",
    ])
    const stamps = new Set(ups.map((u: any) => u.bindings[0].toISOString()))
    expect(stamps.size).toBe(1)
    for (const u of ups.slice(0, 4) as any[]) {
      expect(u.sql).toContain("visitor_id = any(?)")
      expect(u.bindings[1]).toEqual(["v_bot1", "v_bot2"])
    }
    const eventUpdate: any = ups[4]
    expect(eventUpdate.bindings[1]).toEqual([BING, "pc", ""])
    expect(res.applied).toBe(true)
    expect(res.summary).toContain(`undo: set deleted_at = null where deleted_at = '${[...stamps][0]}'`)
  })

  it("only browsers stored, nothing touched", async () => {
    const { calls, container } = makeContainer((sql) =>
      sql.includes("group by user_agent") ? { rows: [{ user_agent: CHROME, visits: 9 }] } : { rows: [] }
    )
    const res = await removeDeclaredBotVisitsJob.run(container, { dry_run: false, params: {} })
    expect(calls).toHaveLength(1)
    expect(res.applied).toBe(false)
  })
})
