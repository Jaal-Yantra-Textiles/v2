import { websiteThemeSchema } from "../../../api/partners/storefront/website/theme/validators"
import { THEME_KITS } from "../../storefront/theme-kits"
import {
  applyOps,
  convertLegacyTheme,
  emptyShell,
  fromLegacyTheme,
  legacyGaps,
  toLegacyTheme,
  validateShell,
} from "../index"
import {
  EXPLICIT_DEFAULTS,
  FULL_THEME,
  HOME_SECTIONS,
  SAMPLE_SETTINGS,
  prng,
  randomLegacyTheme,
} from "./shell-fixtures"

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const isObject = (v: any) => !!v && typeof v === "object" && !Array.isArray(v)

/** theme -> shell -> theme */
const roundTrip = (theme: any) => toLegacyTheme(fromLegacyTheme(theme))

const merge = (a: any, b: any): any => {
  const out = clone(a)
  for (const key of Object.keys(b)) {
    out[key] = isObject(out[key]) && isObject(b[key]) ? merge(out[key], b[key]) : clone(b[key])
  }
  return out
}

/**
 * What a visitor is SHOWN, modelled on the storefront's own rules
 * (home page.tsx, products/templates, cart/templates, newsletter component).
 */
const shown = (t: any) => {
  const hs = t.home_sections ?? {}
  const order: string[] = hs.sections_order || ["hero", "collections", "categories"]
  const home = order
    .filter((s, i) => order.indexOf(s) === i && HOME_SECTIONS.includes(s))
    .filter((s) => {
      if (s === "collections") return hs.show_featured_collections !== false
      if (s === "categories") return hs.show_categories === true
      if (s === "newsletter") return !!hs.newsletter
      return true
    })
  const pp = t.product_page ?? {}
  return {
    home,
    tabs: pp.show_tabs !== false,
    related: pp.show_related_products !== false,
    detail_band: pp.detail_band?.enabled === true,
    free_shipping_bar: t.cart?.show_free_shipping_bar ?? false,
  }
}

const SWITCHES = new Set([
  "sections_order",
  "show_featured_collections",
  "show_categories",
  "show_tabs",
  "show_related_products",
  "show_free_shipping_bar",
])

/** Everything except the switches and the order, with empty objects removed. */
const content = (t: any, at: string[] = []): any => {
  const out: Record<string, any> = {}
  for (const key of Object.keys(t)) {
    if (SWITCHES.has(key)) continue
    if (key === "enabled" && at.join(".") === "product_page.detail_band") continue
    const value = isObject(t[key]) ? content(t[key], [...at, key]) : t[key]
    if (isObject(value) && Object.keys(value).length === 0) continue
    out[key] = value
  }
  return out
}

describe("fixtures are realistic", () => {
  it("the full theme and every style kit pass TODAY's theme validator", () => {
    expect(websiteThemeSchema.safeParse(FULL_THEME).success).toBe(true)
    for (const kit of THEME_KITS) {
      expect(websiteThemeSchema.safeParse({ ...kit.theme, kit: kit.id }).success).toBe(true)
    }
  })
})

describe("theme -> shell -> theme, exact", () => {
  it("a theme using every setting comes back identical", () => {
    const { doc, notes } = convertLegacyTheme(FULL_THEME)
    expect(notes).toEqual([])
    expect(validateShell(doc)).toEqual({ ok: true, errors: [] })
    expect(doc.legacy_extras).toBeUndefined()
    expect(toLegacyTheme(doc)).toEqual(FULL_THEME)
  })

  it("puts every setting of the full theme somewhere in the shell", () => {
    const doc = fromLegacyTheme(FULL_THEME)
    const all = Object.values(doc.regions).flat()
    for (const el of all) {
      expect([el.type, el.settings]).toEqual([el.type, SAMPLE_SETTINGS[el.type]])
      expect(el.hidden).toBeUndefined()
    }
    expect(doc.regions.header.map((e) => [e.type, e.variant])).toEqual([["site_header", "stacked"]])
    expect(doc.regions.footer.map((e) => e.type)).toEqual(["site_footer"])
    expect(doc.regions.home.map((e) => e.id)).toEqual(FULL_THEME.home_sections.sections_order)
    expect(doc.regions.home.find((e) => e.type === "hero")!.variant).toBe("split")
    expect(doc.regions.home.find((e) => e.type === "text_with_image")!.variant).toBe("image-left")
    expect(doc.regions.product.map((e) => [e.type, e.variant])).toEqual([
      ["product_gallery", "gallery"],
      ["product_info", undefined],
      ["product_description", "accordion"],
      ["product_detail_band", "grid-2"],
      ["related_products", undefined],
    ])
    expect(doc.regions.cart.map((e) => e.type)).toEqual(["cart_contents", "cart_empty_state", "free_shipping_bar"])
    expect(doc.brand).toEqual({
      identity: { ...FULL_THEME.branding, kit: "heritage" },
      colors: FULL_THEME.colors,
      typography: FULL_THEME.typography,
      buttons: { primary_style: "filled" },
      radius: { button: "0px", image: "0px" },
      spacing: {},
      motion: {
        enabled: true,
        duration: "normal",
        hero_entrance: "fade-up",
        section_entrance: "stagger",
        stagger_delay: 120,
      },
    })
  })

  it("shell -> theme -> shell is identical too", () => {
    const doc = fromLegacyTheme(FULL_THEME)
    expect(fromLegacyTheme(toLegacyTheme(doc))).toEqual(doc)
  })

  it.each(THEME_KITS.map((k) => [k.id, k] as const))(
    "style kit %s comes back as itself plus the defaults said out loud",
    (_id, kit) => {
      const theme = { ...kit.theme, kit: kit.id }
      const { doc, notes } = convertLegacyTheme(theme)
      expect(notes).toEqual([])
      expect(validateShell(doc).errors).toEqual([])
      expect(toLegacyTheme(doc)).toEqual(merge(theme, EXPLICIT_DEFAULTS))
    }
  )

  it("an empty or missing theme becomes today's defaults, said out loud", () => {
    for (const nothing of [{}, null, undefined, "theme", 5, []]) {
      const doc = fromLegacyTheme(nothing)
      expect(validateShell(doc).errors).toEqual([])
      expect(toLegacyTheme(doc)).toEqual(EXPLICIT_DEFAULTS)
    }
    expect(emptyShell().regions.home.map((e) => [e.id, e.hidden])).toEqual([
      ["hero", undefined],
      ["collections", undefined],
      ["categories", true],
    ])
  })

  it("keeps a hidden section's words (hero written but not in the order)", () => {
    const theme = merge(EXPLICIT_DEFAULTS, {
      hero: { title: "Kept for later" },
      home_sections: { sections_order: ["collections"], banner: { title: "Also kept" } },
    })
    delete theme.home_sections.show_categories
    const doc = fromLegacyTheme(theme)
    expect(doc.regions.home.map((e) => [e.id, e.hidden])).toEqual([
      ["collections", undefined],
      ["hero", true],
      ["banner", true],
    ])
    expect(toLegacyTheme(doc)).toEqual(theme)
  })

  it("carries keys it has no place for, at the top and inside sections, and no operation can touch them", () => {
    const theme = merge(FULL_THEME, {
      seo: { title: "Custom" },
      hero: { video_url: "https://cdn.example.com/v.mp4" },
      home_sections: { instagram_feed: { handle: "example" }, banner: { ribbon: true } },
      product_page: { detail_band: { sticky: true }, size_guide: "on" },
      layout: { footer: "wide" },
    })
    const { doc, notes } = convertLegacyTheme(theme)
    expect(notes).toEqual([])
    expect(doc.legacy_extras).toEqual({
      seo: { title: "Custom" },
      hero: { video_url: "https://cdn.example.com/v.mp4" },
      home_sections: { instagram_feed: { handle: "example" }, banner: { ribbon: true } },
      product_page: { detail_band: { sticky: true }, size_guide: "on" },
      layout: { footer: "wide" },
    })
    expect(validateShell(doc).errors).toEqual([])
    expect(toLegacyTheme(doc)).toEqual(theme)
    const after = applyOps(doc, [{ op: "update_settings", id: "hero", set: { title: "x" } }]).doc
    expect(after.legacy_extras).toEqual(doc.legacy_extras)
    expect(applyOps(doc, [{ op: "update_settings", id: "hero", set: { video_url: "https://x.example.com" } }]).errors[0].code).toBe("unknown_key")
  })
})

describe("theme -> shell -> theme, the differences (each one on purpose)", () => {
  const base = () => clone(FULL_THEME) as any

  it("1. a missing section order comes back as the order the storefront already used", () => {
    const theme = base()
    delete theme.home_sections.sections_order
    const out = roundTrip(theme)
    expect(out.home_sections.sections_order).toEqual(["hero", "collections", "categories"])
    expect(shown(out)).toEqual(shown(theme))
    expect(content(out)).toEqual(content(theme))
  })

  it("2. unset on/off switches come back as true/false, matching what was shown", () => {
    const theme = base()
    delete theme.home_sections.show_featured_collections
    delete theme.home_sections.show_categories
    delete theme.product_page.show_tabs
    delete theme.product_page.show_related_products
    delete theme.product_page.detail_band.enabled
    delete theme.cart.show_free_shipping_bar
    const out = roundTrip(theme)
    expect(out.home_sections.show_featured_collections).toBe(true)
    expect(out.home_sections.show_categories).toBe(false)
    expect(out.product_page.show_tabs).toBe(true)
    expect(out.product_page.show_related_products).toBe(true)
    expect(out.product_page.detail_band.enabled).toBe(false)
    expect(out.cart.show_free_shipping_bar).toBe(false)
    expect(shown(out)).toEqual(shown(theme))
    expect(content(out)).toEqual(content(theme))
  })

  it("3. a switched-off collections block keeps its place; an unlisted one is listed last, switched off", () => {
    const off = base()
    off.home_sections.show_featured_collections = false
    expect(roundTrip(off)).toEqual(off)
    expect(fromLegacyTheme(off).regions.home[2]).toMatchObject({ id: "collections", hidden: true })

    const unlisted = base()
    unlisted.home_sections.sections_order = ["hero", "banner"]
    const out = roundTrip(unlisted)
    expect(out.home_sections.sections_order).toEqual(["hero", "banner", "collections", "categories"])
    expect(out.home_sections.show_featured_collections).toBe(false)
    expect(out.home_sections.show_categories).toBe(false)
    expect(shown(out)).toEqual(shown(unlisted))
    expect(content(out)).toEqual(content(unlisted))
  })

  it("4. an empty settings object is dropped, except the newsletter's, which is what shows it", () => {
    const theme = base()
    theme.home_sections.faq = {}
    theme.home_sections.newsletter = {}
    theme.footer = {}
    const out = roundTrip(theme)
    expect("faq" in out.home_sections).toBe(false)
    expect("footer" in out).toBe(false)
    expect(out.home_sections.newsletter).toEqual({})
    expect(out.home_sections.sections_order).toEqual(theme.home_sections.sections_order)
    expect(shown(out)).toEqual(shown(theme))
  })

  it("5. a newsletter listed with no settings shows nothing today, and comes back unlisted", () => {
    const theme = base()
    delete theme.home_sections.newsletter
    expect(shown(theme).home).not.toContain("newsletter")
    const doc = fromLegacyTheme(theme)
    expect(doc.regions.home.find((e) => e.id === "newsletter")).toEqual({
      id: "newsletter",
      type: "newsletter",
      settings: {},
      hidden: true,
    })
    const out = toLegacyTheme(doc)
    expect(out.home_sections.sections_order).toEqual(
      theme.home_sections.sections_order.filter((s: string) => s !== "newsletter")
    )
    expect(shown(out)).toEqual(shown(theme))
  })

  it("6. a section listed twice is listed once; an unknown section name is dropped (both noted)", () => {
    const theme = base()
    theme.home_sections.sections_order = ["hero", "banner", "banner", "carousel", "collections", "categories"]
    const { doc, notes } = convertLegacyTheme(theme)
    expect(toLegacyTheme(doc).home_sections.sections_order.slice(0, 4)).toEqual(["hero", "banner", "collections", "categories"])
    expect(notes.map((n) => n.path)).toEqual(["home_sections.sections_order[2]", "home_sections.sections_order[3]"])
  })

  it("7. values the shell refuses are dropped and reported, never stored", () => {
    const theme = base()
    theme.hero.cta_link = "javascript:alert(1)"
    theme.colors.primary = "tomato"
    theme.typography.heading_weight = "bold"
    theme.navigation.links.push({ label: "Bad", href: "javascript:void(0)" })
    theme.navigation.links[0].target = "_blank"
    theme.hero.features = Array.from({ length: 10 }, (_, i) => ({ title: `F${i}` }))
    theme.layout.header = "diagonal"
    theme.home_sections.show_categories = "yes"
    theme.footer = "none"
    const { doc, notes } = convertLegacyTheme(theme)
    expect(validateShell(doc).errors).toEqual([])
    const out = toLegacyTheme(doc)
    expect("cta_link" in out.hero).toBe(false)
    expect("primary" in out.colors).toBe(false)
    expect("heading_weight" in out.typography).toBe(false)
    expect(out.navigation.links).toEqual(FULL_THEME.navigation.links)
    expect(out.hero.features).toHaveLength(8)
    expect(out.layout).toBeUndefined()
    expect(out.home_sections.show_categories).toBe(false)
    expect(out.footer).toBeUndefined()
    expect(JSON.stringify(out)).not.toContain("javascript:")
    expect(notes.every((n) => n.action === "dropped")).toBe(true)
    expect(notes.map((n) => n.path).sort()).toEqual(
      [
        "colors.primary",
        "typography.heading_weight",
        "site_header.settings.links[0].target",
        "site_header.settings.links[2].href",
        "site_header.settings.links[2]",
        "hero.settings.cta_link",
        "hero.settings.features",
        "layout.header",
        "home_sections.show_categories",
        "footer",
      ].sort()
    )
    // Everything that was fine is still exactly there.
    expect(out.hero.title).toBe(FULL_THEME.hero.title)
    expect(out.colors.secondary).toBe(FULL_THEME.colors.secondary)
  })

  it("8. a resizer-wrapped photo URL is unwrapped and HTML is stripped from text (both noted)", () => {
    const theme = base()
    theme.hero.background_image_url =
      "https://shop.example.com/cdn-cgi/image/width=1200,quality=80/https://cdn.example.com/photos/one.jpg"
    theme.hero.title = "Woven <em>slowly</em>"
    theme.home_sections.makers.items[0].image_url = "/cdn-cgi/image/w=300/photos/maker.jpg"
    const { doc, notes } = convertLegacyTheme(theme)
    expect(validateShell(doc).errors).toEqual([])
    const out = toLegacyTheme(doc)
    expect(out.hero.background_image_url).toBe("https://cdn.example.com/photos/one.jpg")
    expect(out.hero.title).toBe("Woven slowly")
    expect(out.home_sections.makers.items[0].image_url).toBe("/photos/maker.jpg")
    expect(JSON.stringify(doc)).not.toContain("cdn-cgi")
    expect(notes.map((n) => [n.path, n.action])).toEqual([
      ["hero.title", "rewritten"],
      ["hero.background_image_url", "rewritten"],
      ["home_sections.makers.items[0].image_url", "rewritten"],
    ])
  })
})

describe("shell -> theme", () => {
  it("writes 'off' for a removed block the storefront would otherwise show by default", () => {
    const doc = fromLegacyTheme(FULL_THEME)
    const { doc: next, errors } = applyOps(doc, [
      { op: "remove_element", id: "related_products" },
      { op: "remove_element", id: "product_description" },
      { op: "remove_element", id: "collections" },
      { op: "remove_element", id: "hero" },
    ])
    expect(errors).toEqual([])
    const out = toLegacyTheme(next)
    expect(out.product_page.show_related_products).toBe(false)
    expect(out.product_page.show_tabs).toBe(false)
    expect(out.home_sections.show_featured_collections).toBe(false)
    expect(out.home_sections.sections_order).not.toContain("collections")
    expect(out.home_sections.sections_order).not.toContain("hero")
    expect(out.hero).toBeUndefined()
    expect(shown(out).home).toEqual(shown(FULL_THEME).home.filter((s) => s !== "hero" && s !== "collections"))
  })

  it("hiding and moving show up in what the storefront is told", () => {
    const doc = fromLegacyTheme(FULL_THEME)
    const next = applyOps(doc, [
      { op: "set_hidden", id: "banner", hidden: true },
      { op: "set_hidden", id: "categories", hidden: true },
      { op: "set_hidden", id: "free_shipping_bar", hidden: true },
      { op: "set_hidden", id: "product_detail_band", hidden: true },
      { op: "move_element", id: "faq", at: { index: 0 } },
      { op: "set_variant", id: "site_header", variant: "inline" },
      { op: "set_variant", id: "hero", variant: null },
    ]).doc
    const out = toLegacyTheme(next)
    expect(shown(out)).toEqual({
      home: ["faq", "hero", "trust_banner", "collections", "text_with_image", "testimonials", "process_steps", "makers", "lookbook", "newsletter"],
      tabs: true,
      related: true,
      detail_band: false,
      free_shipping_bar: false,
    })
    expect(out.home_sections.banner).toEqual(FULL_THEME.home_sections.banner)
    expect(out.layout.header).toBe("inline")
    expect("layout" in out.hero).toBe(false)
    expect(websiteThemeSchema.safeParse(out).success).toBe(true)
  })

  it("leaves out what today's storefront cannot draw, and says so", () => {
    const doc = fromLegacyTheme(FULL_THEME)
    const next = applyOps(doc, [
      { op: "add_element", region: "home", type: "free_layout", id: "note", settings: SAMPLE_SETTINGS.free_layout },
    ]).doc
    expect(toLegacyTheme(next)).toEqual(FULL_THEME)
    expect(legacyGaps(next)).toEqual([{ id: "note", type: "free_layout", reason: expect.any(String) }])
    expect(legacyGaps(doc)).toEqual([])
    const hidden = applyOps(next, [{ op: "set_hidden", id: "note", hidden: true }]).doc
    expect(legacyGaps(hidden)).toEqual([])
  })

  it("never changes the document it reads", () => {
    const doc = fromLegacyTheme(FULL_THEME)
    const before = JSON.stringify(doc)
    const out = toLegacyTheme(doc)
    out.hero.title = "MUTATED"
    out.navigation.links.push({ label: "x", href: "/" })
    expect(JSON.stringify(doc)).toBe(before)
    const theme = clone(FULL_THEME)
    fromLegacyTheme(theme)
    expect(theme).toEqual(FULL_THEME)
  })
})

describe("random themes (seeded)", () => {
  const RUNS = 3000

  it(`${RUNS} loosely-shaped themes: valid shell, same things shown, same content, stable on a second pass`, () => {
    const tally = { implicitOrder: 0, emptyObjects: 0, hiddenWithData: 0 }
    for (let seed = 1; seed <= RUNS; seed++) {
      const theme = randomLegacyTheme(prng(seed))
      const snapshot = JSON.stringify(theme)
      expect(websiteThemeSchema.safeParse(theme).success).toBe(true)

      const { doc, notes } = convertLegacyTheme(theme)
      const out = toLegacyTheme(doc)
      const label = `seed ${seed}`

      expect([label, notes]).toEqual([label, []])
      expect([label, validateShell(doc).errors]).toEqual([label, []])
      expect([label, shown(out)]).toEqual([label, shown(theme)])
      expect([label, content(out)]).toEqual([label, content(theme)])
      expect([label, roundTrip(out)]).toEqual([label, out])
      expect([label, websiteThemeSchema.safeParse(out).success]).toEqual([label, true])
      expect(JSON.stringify(theme)).toBe(snapshot)

      if (!theme.home_sections?.sections_order) tally.implicitOrder++
      if (snapshot.includes("{}")) tally.emptyObjects++
      if (doc.regions.home.some((e) => e.hidden && Object.keys(e.settings).length)) tally.hiddenWithData++
    }
    // The generator really did produce the awkward shapes this test is for.
    expect(tally.implicitOrder).toBeGreaterThan(RUNS / 10)
    expect(tally.emptyObjects).toBeGreaterThan(RUNS / 12)
    expect(tally.hiddenWithData).toBeGreaterThan(RUNS / 10)
  })
})
