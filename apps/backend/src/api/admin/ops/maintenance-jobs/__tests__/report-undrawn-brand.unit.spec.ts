import { MAINTENANCE_JOBS } from "../registry"
import { reportUndrawnBrandJob } from "../report-undrawn-brand-job"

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
          throw new Error(`report-undrawn-brand called ${prop}: it must only read`)
        }
      },
    }
  )
  return { container: { resolve: () => service }, calls }
}

const SITES = [
  // Only drawn settings: primary colour, fonts, button radius.
  {
    id: "w_drawn",
    domain: "drawn.test",
    theme: { colors: { primary: "#111111" }, typography: { font_family: "Inter" }, buttons: { border_radius: "4px" } },
  },
  // A kit-styled store: background + accent saved, plus an outline button.
  {
    id: "w_kit",
    domain: "kit.test",
    theme: {
      colors: { primary: "#222222", background: "#faf7f2", accent: "#c2410c", muted: "" },
      buttons: { primary_style: "outline" },
    },
  },
  { id: "w_meta", domain: "meta.test", theme: null, metadata: { theme: { colors: { text: "#333333" } } } },
  { id: "w_empty", domain: "empty.test", theme: null },
]

describe("report-undrawn-brand maintenance job", () => {
  it("is registered once", () => {
    expect(MAINTENANCE_JOBS.filter((j) => j.id === reportUndrawnBrandJob.id)).toHaveLength(1)
  })

  it.each([true, false])("only reads and never reports applied (dry_run=%s)", async (dry_run) => {
    const { container, calls } = readOnlyContainer(SITES)
    const result = await reportUndrawnBrandJob.run(container, { dry_run, params: {} })
    expect(calls).toEqual(["listWebsites"])
    expect(result.applied).toBe(false)
    expect(result.summary).toContain("4 website(s) read, nothing written: 2 have settings saved but not drawn, 2 would look the same")
  })

  it("lists each saved-but-not-drawn setting with its value, and nothing that is drawn", async () => {
    const { container } = readOnlyContainer(SITES)
    const result = await reportUndrawnBrandJob.run(container, { dry_run: true, params: {} })
    const rows = result.changes.map((c) => [c.id, c.field, c.before])
    expect(rows).toEqual([
      ["w_kit", "colors.background", "#faf7f2"],
      ["w_kit", "colors.accent", "#c2410c"],
      ["w_kit", "buttons.primary_style", "outline"],
      ["w_meta", "colors.text", "#333333"],
    ])
    // primary, fonts and button radius are drawn; an empty string is not a saved value
    expect(result.changes.some((c) => c.field === "colors.primary" || c.field === "colors.muted")).toBe(false)
  })

  it("can be limited to one domain", async () => {
    const { container } = readOnlyContainer(SITES)
    const result = await reportUndrawnBrandJob.run(container, { dry_run: true, params: { domain: "drawn.test" } })
    expect(result.summary).toContain("1 website(s) read, nothing written: 0 have settings saved but not drawn")
    expect(result.changes).toEqual([])
  })
})
