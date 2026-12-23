import { MAINTENANCE_JOBS } from "../registry"
import { reportShellConversionJob } from "../report-shell-conversion-job"

/** A website service that can only READ: any write throws. */
const readOnlyContainer = (websites: any[]) => {
  const calls: string[] = []
  const service = new Proxy(
    {},
    {
      get: (_t, prop: string) => {
        if (prop === "listWebsites") {
          return async (filter: any) => {
            calls.push(prop)
            return filter?.domain ? websites.filter((w) => w.domain === filter.domain) : websites
          }
        }
        return () => {
          throw new Error(`report-shell-conversion called ${prop}: it must only read`)
        }
      },
    }
  )
  return { container: { resolve: () => service }, calls }
}

const SITES = [
  { id: "w_exact", domain: "exact.test", theme: { hero: { title: "Hello" } } },
  { id: "w_rewrite", domain: "rewrite.test", theme: { hero: { title: "<b>Hello</b>" } } },
  { id: "w_shell", domain: "shell.test", theme: {}, published_shell_version: 4 },
  { id: "w_meta", domain: "meta.test", theme: null, metadata: { theme: { hero: { title: "From metadata" } } } },
]

describe("report-shell-conversion maintenance job", () => {
  it("is registered", () => {
    expect(MAINTENANCE_JOBS).toContain(reportShellConversionJob)
    expect(MAINTENANCE_JOBS.filter((j) => j.id === reportShellConversionJob.id)).toHaveLength(1)
  })

  it.each([true, false])("only reads and never reports applied (dry_run=%s)", async (dry_run) => {
    const { container, calls } = readOnlyContainer(SITES)
    const result = await reportShellConversionJob.run(container, { dry_run, params: {} })
    expect(calls).toEqual(["listWebsites"])
    expect(result.applied).toBe(false)
    expect(result.summary).toContain("4 website(s) read, nothing written")
    expect(result.summary).toContain("2 convert exactly")
    expect(result.summary).toContain("1 with drops or rewrites")
    expect(result.summary).toContain("1 already on the shell")
  })

  it("lists per store what would change and stays silent about exact ones", async () => {
    const { container } = readOnlyContainer(SITES)
    const result = await reportShellConversionJob.run(container, { dry_run: true, params: {} })
    const ids = result.changes.map((c) => c.id)
    expect(ids).not.toContain("w_exact")
    expect(ids).not.toContain("w_meta")
    expect(result.changes.filter((c) => c.id === "w_rewrite").some((c) => /rewritten|dropped/.test(c.note ?? ""))).toBe(true)
    expect(result.changes.find((c) => c.id === "w_shell")!.note).toContain("already on the shell")
  })

  it("can be limited to one domain", async () => {
    const { container } = readOnlyContainer(SITES)
    const result = await reportShellConversionJob.run(container, { dry_run: true, params: { domain: "rewrite.test" } })
    expect(result.summary).toContain("1 website(s) read")
  })
})
