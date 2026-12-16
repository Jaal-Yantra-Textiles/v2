import { deepMergeTheme, stripNulls, withNullRemovals } from "../merge-theme"

describe("theme merge patch (RFC 7386, jyt#2636)", () => {
  const stored = {
    hero: { title: "T", subtitle: "S", layout: "left" },
    home_sections: { banner: { title: "B", description: "D" } },
    navigation: { links: [{ label: "A", href: "/a" }, { label: "B", href: "/b" }] },
    branding: { store_name: "Shop" },
  }

  it("keeps what the patch leaves out, at every depth", () => {
    const out = deepMergeTheme(stored, { home_sections: { banner: { title: "X" } } })
    expect(out.home_sections.banner).toEqual({ title: "X", description: "D" })
    expect(out.hero).toEqual(stored.hero)
  })

  it("replaces arrays whole", () => {
    const out = deepMergeTheme(stored, { navigation: { links: [{ label: "A", href: "/a" }] } })
    expect(out.navigation.links).toEqual([{ label: "A", href: "/a" }])
  })

  it("null removes a key or a whole section", () => {
    const out = deepMergeTheme(stored, { hero: { subtitle: null }, branding: null })
    expect(out.hero).toEqual({ title: "T", layout: "left" })
    expect(out).not.toHaveProperty("branding")
  })

  it("does not mutate the stored theme", () => {
    const copy = JSON.parse(JSON.stringify(stored))
    deepMergeTheme(stored, { hero: { subtitle: null, title: "N" } })
    expect(stored).toEqual(copy)
  })

  it("validation round trip: nulls stripped, then restored from the raw body", () => {
    const raw = { hero: { subtitle: null, title: "N" }, branding: null }
    const stripped = stripNulls(raw) as any
    expect(stripped).toEqual({ hero: { title: "N" } })

    const patch = withNullRemovals(stripped, raw)
    expect(patch).toEqual({ hero: { subtitle: null, title: "N" }, branding: null })
  })

  it("restores ONLY nulls from the raw body, never other raw values", () => {
    // the validated body is the source of truth for values
    const patch = withNullRemovals({ hero: { title: "clean" } }, { hero: { title: "<raw>", x: null } })
    expect(patch).toEqual({ hero: { title: "clean", x: null } })
  })

  it("leaves arrays alone when stripping (a null inside a list is not a removal)", () => {
    expect(stripNulls({ a: [null, 1] })).toEqual({ a: [null, 1] })
  })
})
