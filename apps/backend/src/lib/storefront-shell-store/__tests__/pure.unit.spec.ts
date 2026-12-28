import { applyOps, emptyShell, fromLegacyTheme, ShellDoc, toLegacyTheme } from "../../storefront-shell"
import {
  canonicalJson,
  mergeLegacyEdit,
  publishedTheme,
  renderShellErrors,
  shellConversionReport,
  slugClashErrors,
  themeWithoutShell,
} from "../pure"

const apply = (doc: ShellDoc, ops: unknown[]): ShellDoc => {
  const out = applyOps(doc, ops)
  expect(out.errors).toEqual([])
  return out.doc
}

describe("store shell storage rules", () => {
  it("canonicalJson ignores key order, as jsonb does not keep it", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: 3 } })).toBe(
      canonicalJson({ a: { c: 3, d: [2, { y: 2, z: 1 }] }, b: 1 })
    )
    expect(canonicalJson({ a: [1, 2] })).not.toBe(canonicalJson({ a: [2, 1] }))
  })

  it("the published theme is the old theme plus the shell part, and the shell part is never read back as theme", () => {
    const doc = apply(emptyShell(), [{ op: "add_page", id: "story", slug: "our-story", title: "Our story" }])
    const theme = publishedTheme(doc)
    expect(theme.shell.pages.map((p: any) => p.slug)).toEqual(["our-story"])
    expect(themeWithoutShell(theme)).toEqual(toLegacyTheme(doc))
    expect(themeWithoutShell(null)).toEqual({})
  })

  describe("mergeLegacyEdit", () => {
    const published = apply(fromLegacyTheme({ hero: { title: "Before" } }), [
      { op: "add_page", id: "story", slug: "our-story", title: "Our story" },
      { op: "add_element", page: "story", type: "faq", id: "story_faq", settings: { heading: "Questions" } },
      { op: "add_element", region: "home", type: "featured_products", id: "picks", at: { index: 0 }, settings: { heading: "Picked" } },
    ])

    it("takes the old editor's edit and keeps what the old theme cannot say", () => {
      const theme = { ...publishedTheme(published), hero: { title: "After" } }
      const merged = mergeLegacyEdit(published, theme)!
      expect(merged.regions.home.find((e) => e.id === "hero")!.settings.title).toBe("After")
      // The page and its block survive.
      expect(merged.pages!.map((p) => [p.slug, p.elements.map((e) => e.id)])).toEqual([["our-story", ["story_faq"]]])
      // The shell-only block is back where it was.
      expect(merged.regions.home[0].id).toBe("picks")
    })

    it("does not read the stale shell part of the theme as content", () => {
      const merged = mergeLegacyEdit(published, { ...publishedTheme(published), hero: { title: "After" } })!
      expect(JSON.stringify(merged.legacy_extras ?? {})).not.toContain("our-story")
    })

    it("keeps the store's styles and drawing switch through an old-editor edit", () => {
      const styled = apply(published, [
        { op: "set_style", set: { "header.sticky": true, "cart.heading": "Your bag" } },
        { op: "set_drawing", drawing: "shell" },
      ])
      const merged = mergeLegacyEdit(styled, { ...publishedTheme(styled), hero: { title: "After" } })!
      expect(merged.styles).toEqual({ drawing: "shell", values: { header: { sticky: true }, cart: { heading: "Your bag" } } })
      expect(publishedTheme(merged).shell.styles.drawing).toBe("shell")
    })

    it("returns null rather than an invalid shell", () => {
      const broken = JSON.parse(JSON.stringify(published)) as ShellDoc
      broken.pages![0].slug = "Not A Slug"
      expect(mergeLegacyEdit(broken, {})).toBeNull()
    })
  })

  describe("slugClashErrors", () => {
    const cms = [{ id: "page_1", slug: "about", title: "About the studio" }]

    it("refuses a new page on a CMS page's address and names that page and the operation", () => {
      const before = emptyShell()
      const ops = [
        { op: "add_page", slug: "story", title: "Story" },
        { op: "add_page", slug: "about", title: "About" },
      ]
      const errors = slugClashErrors(apply(before, ops), cms, { before, ops })
      expect(errors).toHaveLength(1)
      expect(errors[0]).toMatchObject({ code: "slug_taken", got: "about", path: "pages[1].slug", op_index: 1 })
      expect(errors[0].message).toContain("About the studio")
      expect(errors[0].message).toContain("page_1")
    })

    it("refuses a page renamed onto a CMS page's address", () => {
      const before = apply(emptyShell(), [{ op: "add_page", id: "p", slug: "story", title: "Story" }])
      const ops = [{ op: "update_page", id: "p", set: { slug: "about" } }]
      expect(slugClashErrors(apply(before, ops), cms, { before, ops })[0]).toMatchObject({
        code: "slug_taken",
        op_index: 0,
      })
    })

    it("does not block unrelated edits over a clash that was already there", () => {
      const before = apply(emptyShell(), [{ op: "add_page", id: "p", slug: "about", title: "About" }])
      const ops = [{ op: "update_settings", id: "hero", set: { title: "Hi" } }]
      expect(slugClashErrors(apply(before, ops), cms, { before, ops })).toEqual([])
      // With nothing to compare against (publish), the clash is reported.
      expect(slugClashErrors(before, cms)).toHaveLength(1)
    })

    it("passes when no address is shared", () => {
      const doc = apply(emptyShell(), [{ op: "add_page", slug: "story", title: "Story" }])
      expect(slugClashErrors(doc, cms)).toEqual([])
    })
  })

  it("renderShellErrors says where, what, expected and got, and caps the list", () => {
    const out = applyOps(emptyShell(), [
      { op: "update_settings", id: "hero", set: { title: "ok" } },
      { op: "update_settings", id: "hero", set: { nope: 1 } },
    ])
    const text = renderShellErrors(out.errors)
    expect(text).toContain("op 1")
    expect(text).toContain("nope")
    expect(text).toMatch(/^- \[[a-z_]+\]/)
    const many = Array.from({ length: 20 }, () => out.errors[0])
    expect(renderShellErrors(many, 3).split("\n")).toHaveLength(4)
    expect(renderShellErrors(many, 3)).toContain("17 more")
  })

  describe("shellConversionReport", () => {
    it("a plain theme converts exactly, with nothing to list", () => {
      const report = shellConversionReport({ colors: { primary: "#112233" }, hero: { title: "Hello" } })
      expect(report).toMatchObject({ valid: true, round_trip_exact: true, changed_keys: [], notes: [] })
      // Settings the theme left out are written at their default: listed apart, not as a change.
      expect(report.defaults_written).toEqual(["home_sections", "product_page"])
      const full = shellConversionReport(toLegacyTheme(fromLegacyTheme({ hero: { title: "Hello" } })))
      expect(full).toMatchObject({ round_trip_exact: true, changed_keys: [], defaults_written: [] })
      expect(report.blocks).toBeGreaterThan(3)
    })

    it("lists what would be rewritten or dropped", () => {
      const report = shellConversionReport({ hero: { title: "<b>Hello</b>", cta_link: "javascript:alert(1)" } })
      expect(report.valid).toBe(true)
      expect(report.notes.length).toBeGreaterThan(0)
      expect(report.round_trip_exact).toBe(false)
      expect(report.changed_keys).toContain("hero")
    })

    it("ignores the shell part of a store already published from a shell", () => {
      const doc = apply(emptyShell(), [{ op: "add_page", slug: "story", title: "Story" }])
      expect(shellConversionReport(publishedTheme(doc)).changed_keys).not.toContain("shell")
    })
  })
})
