import * as fs from "fs"
import * as path from "path"

import {
  BRAND_TOKENS,
  ELEMENT_CATALOGUE,
  ELEMENT_TYPES,
  FREE_LAYOUT_MAX_CHILDREN,
  FREE_LAYOUT_MAX_DEPTH,
  FREE_LAYOUT_MAX_NODES,
  MAX_ELEMENTS_PER_REGION,
  describeCatalogue,
  MAX_DETAILED_ELEMENTS,
  emptyShell,
  isPlainText,
  isSafeImageUrl,
  isSafeLink,
  GRID_PLACEMENT_KEYS,
  listSettingKeys,
  measureFreeLayout,
  settingKeys,
  stripTags,
  unwrapCdnCgi,
  validateSettings,
  validateShell,
} from "../index"
import { SAMPLE_SETTINGS } from "./shell-fixtures"

const check = (type: string, settings: unknown) =>
  validateSettings(ELEMENT_CATALOGUE[type], settings, (p) => p.join("."))

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/** Every string leaf of a sample, as [path, value]. */
function stringLeaves(value: any, at: Array<string | number> = []): Array<[Array<string | number>, string]> {
  if (typeof value === "string") return [[at, value]]
  if (Array.isArray(value)) return value.flatMap((v, i) => stringLeaves(v, [...at, i]))
  if (value && typeof value === "object") {
    return Object.keys(value).flatMap((k) => stringLeaves(value[k], [...at, k]))
  }
  return []
}

const setAt = (root: any, at: Array<string | number>, value: any) => {
  let cur = root
  for (const part of at.slice(0, -1)) cur = cur[part]
  cur[at[at.length - 1]] = value
}

describe("value rules", () => {
  it("accepts ordinary links", () => {
    for (const ok of [
      "/store",
      "/collections/shawls?sort=new",
      "#faq",
      "store",
      "https://example.com/a?b=c#d",
      "http://example.com",
      "mailto:hello@example.com",
      "tel:+10000000000",
    ]) {
      expect([ok, isSafeLink(ok)]).toEqual([ok, true])
    }
  })

  it("refuses links that can run code or leave by a side door", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      " javascript:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "//evil.example.com/x",
      "https://",
      "/store\" onclick=\"x",
      "/a<b>",
      "/a\\b",
      "",
      "mailto:",
      42,
      null,
    ]) {
      expect([bad, isSafeLink(bad)]).toEqual([bad, false])
    }
  })

  it("accepts http(s) and shop-relative images only", () => {
    expect(isSafeImageUrl("https://cdn.example.com/a.jpg")).toBe(true)
    expect(isSafeImageUrl("/logo.png")).toBe(true)
    for (const bad of [
      "data:image/png;base64,AAAA",
      "javascript:alert(1)",
      "logo.png",
      "//cdn.example.com/a.jpg",
      "https://shop.example.com/cdn-cgi/image/width=800/https://cdn.example.com/a.jpg",
      "/cdn-cgi/image/width=800/photos/a.jpg",
      "https://cdn.example.com/a b.jpg",
      "",
    ]) {
      expect([bad, isSafeImageUrl(bad)]).toEqual([bad, false])
    }
  })

  it("unwraps a resizer URL back to the photo, even when wrapped twice", () => {
    expect(
      unwrapCdnCgi("https://shop.example.com/cdn-cgi/image/width=800/https://cdn.example.com/a.jpg")
    ).toBe("https://cdn.example.com/a.jpg")
    expect(unwrapCdnCgi("https://shop.example.com/cdn-cgi/image/w=8,q=70/photos/a.jpg")).toBe(
      "https://shop.example.com/photos/a.jpg"
    )
    expect(
      unwrapCdnCgi(
        "https://a.example.com/cdn-cgi/image/w=8/https://b.example.com/cdn-cgi/image/w=9/https://cdn.example.com/a.jpg"
      )
    ).toBe("https://cdn.example.com/a.jpg")
    expect(unwrapCdnCgi("https://cdn.example.com/a.jpg")).toBe("https://cdn.example.com/a.jpg")
  })

  it("refuses HTML in text but not a stray angle bracket", () => {
    expect(isPlainText("Sizes < 40 and a heart <3")).toBe(true)
    expect(isPlainText("5 > 3")).toBe(true)
    for (const bad of ["<script>alert(1)</script>", "hi <b>there</b>", "<img src=x onerror=y>", "</div>", "<!-- x -->"]) {
      expect([bad, isPlainText(bad)]).toEqual([bad, false])
    }
    expect(stripTags("hi <b>there</b><script>x</script>")).toBe("hi therex")
  })
})

describe("element catalogue", () => {
  it("has a test sample for every element type (add one when adding a type)", () => {
    expect(Object.keys(SAMPLE_SETTINGS).sort()).toEqual([...ELEMENT_TYPES].sort())
  })

  it("every sample exercises every setting of its type", () => {
    for (const type of ELEMENT_TYPES) {
      expect([type, Object.keys(SAMPLE_SETTINGS[type]).sort()]).toEqual([
        type,
        settingKeys(ELEMENT_CATALOGUE[type]).sort(),
      ])
    }
  })

  describe.each(ELEMENT_TYPES)("%s", (type) => {
    const def = ELEMENT_CATALOGUE[type]
    const sample = SAMPLE_SETTINGS[type]

    it("accepts its full sample and stores it unchanged", () => {
      expect(check(type, sample)).toEqual([])
      expect(def.settings.parse(sample)).toEqual(sample)
    })

    it("refuses an unknown key, naming it and listing the real ones", () => {
      const errors = check(type, { ...clone(sample), made_up: 1 })
      expect(errors).toHaveLength(1)
      expect(errors[0]).toMatchObject({ path: "made_up", code: "unknown_key", got: "made_up" })
      for (const key of settingKeys(def)) expect(errors[0].expected).toContain(key)
    })

    it("refuses a wrong type on every setting, with the path", () => {
      for (const key of settingKeys(def)) {
        // An object is never valid for a boolean, number, string or list
        // setting; `root` (free layout) is an object, so it gets a number.
        const errors = check(type, { ...clone(sample), [key]: key === "root" ? 7 : { nope: true } })
        expect([key, errors.length > 0]).toEqual([key, true])
        expect(errors[0].path.startsWith(key)).toBe(true)
        expect(errors[0].expected).toBeTruthy()
        expect(errors[0].got).toBeTruthy()
      }
    })

    it("refuses script, javascript: and resizer-wrapped values in every string field", () => {
      for (const [at, value] of stringLeaves(sample)) {
        const leaf = String(at[at.length - 1])
        const isUrl = /url$|link$|href$/.test(leaf)
        // Enum fields refuse everything but their values; that is covered above.
        const isImage =
          /image_url$|avatar_url$/.test(leaf) || (leaf === "url" && type === "free_layout")
        const attacks = isUrl
          ? ["javascript:alert(1)", "data:text/html,x", "//evil.example.com/x"]
          : ["<script>alert(1)</script>"]
        // A photo must never be stored inside the resizer's wrapper.
        if (isImage) attacks.push("https://shop.example.com/cdn-cgi/image/w=800/https://cdn.example.com/a.jpg")
        for (const attack of attacks) {
          const bad = clone(sample)
          setAt(bad, at, attack)
          const errors = check(type, bad)
          expect([at.join("."), value, attack, errors.length > 0]).toEqual([at.join("."), value, attack, true])
        }
      }
    })

    it("declares only variants and regions that validate", () => {
      const doc = emptyShell()
      const region = def.regions[0]
      doc.regions[region] = doc.regions[region].filter((el) => el.type !== type)
      for (const variant of [undefined, ...def.variants]) {
        const el: any = { id: "probe", type, settings: clone(sample) }
        if (variant) el.variant = variant
        const withEl = { ...doc, regions: { ...doc.regions, [region]: [...doc.regions[region], el] } }
        expect([variant, validateShell(withEl).errors]).toEqual([variant, []])
      }
      const wrong: any = { id: "probe", type, variant: "no-such-look", settings: clone(sample) }
      const result = validateShell({ ...doc, regions: { ...doc.regions, [region]: [...doc.regions[region], wrong] } })
      expect(result.errors.map((e) => e.code)).toContain("invalid_variant")
    })

    it("has a description a model can act on and is tied to the old theme (or says it is not)", () => {
      expect(def.description.length).toBeGreaterThan(30)
      expect(def.max_per_region).toBeGreaterThanOrEqual(1)
      if (def.required) expect(def.max_per_region).toBe(1)
      if (!["free_layout", "featured_products", "chapter_strip", "collection_feature", "editorial_feature"].includes(type)) expect(def.legacy).not.toBeNull()
    })
  })

  it("enforces list limits", () => {
    const many = (n: number, item: any) => Array.from({ length: n }, () => clone(item))
    const cases: Array<[string, string, number]> = [
      ["site_header", "links", 30],
      ["site_footer", "social_links", 12],
      ["hero", "features", 8],
      ["trust_banner", "items", 8],
      ["testimonials", "items", 24],
      ["process_steps", "items", 6],
      ["makers", "items", 12],
      ["faq", "items", 20],
      ["lookbook", "items", 12],
      ["product_detail_band", "blocks", 8],
      ["featured_products", "product_handles", 12],
      ["site_header", "meta_right", 4],
      ["site_footer", "links", 12],
      ["chapter_strip", "items", 6],
      ["editorial_feature", "thumbnails", 4],
    ]
    for (const [type, key, max] of cases) {
      const item = SAMPLE_SETTINGS[type][key][0]
      expect([type, check(type, { [key]: many(max, item) })]).toEqual([type, []])
      const errors = check(type, { [key]: many(max + 1, item) })
      expect([type, errors.map((e) => e.code)]).toEqual([type, ["too_big"]])
      expect(errors[0].path).toBe(key)
    }
    expect(cases.map((c) => `${c[0]}.${c[1]}`).sort()).toEqual(
      ELEMENT_TYPES.flatMap((t) => listSettingKeys(ELEMENT_CATALOGUE[t]).map((k) => `${t}.${k}`)).sort()
    )
  })

  it("enforces number ranges", () => {
    expect(check("hero", { overlay_opacity: 101 })[0]).toMatchObject({ path: "overlay_opacity", code: "too_big" })
    expect(check("hero", { overlay_opacity: -1 })[0]).toMatchObject({ code: "too_small" })
    expect(check("collections", { count: 11 })[0]).toMatchObject({ path: "count", code: "too_big" })
    expect(check("collections", { products_per_collection: 0 })[0]).toMatchObject({ code: "too_small" })
    expect(check("hero", { min_height: "calc(100vh - 1px)" })).toHaveLength(1)
    expect(check("trust_banner", { background: "red" })[0]).toMatchObject({ path: "background", got: '"red"' })
  })

  it("requires the fields that make a list entry what it is", () => {
    expect(check("site_header", { links: [{ label: "Shop" }] })[0].path).toBe("links.0.href")
    expect(check("testimonials", { items: [{ quote: "x" }] })[0].path).toBe("items.0.author")
    expect(check("product_detail_band", { blocks: [{ label: "x" }] })[0].path).toBe("blocks.0.source")
    expect(check("product_detail_band", { blocks: [{ source: "weather" }] })[0].code).toBe("invalid_value")
  })
})

describe("placing a block on the page grid", () => {
  it("every home block takes a start column and a span, 1 to 12, whole numbers only", () => {
    for (const type of ELEMENT_TYPES.filter((t) => ELEMENT_CATALOGUE[t].regions.includes("home"))) {
      expect([type, check(type, { ...SAMPLE_SETTINGS[type], column_start: 12, column_span: 1 })]).toEqual([type, []])
      for (const bad of [0, 13, 2.5, "3", -1]) {
        const errors = check(type, { ...SAMPLE_SETTINGS[type], column_start: bad })
        expect([type, bad, errors.map((e) => e.path)]).toEqual([type, bad, ["column_start"]])
        expect(check(type, { ...SAMPLE_SETTINGS[type], column_span: bad })).toHaveLength(1)
      }
    }
  })

  it("the page frame, product page and cart cannot be placed", () => {
    for (const type of ["site_header", "site_footer", "product_info", "cart_contents"]) {
      const errors = check(type, { ...SAMPLE_SETTINGS[type], column_start: 2 })
      expect([type, errors.map((e) => e.code)]).toEqual([type, ["unknown_key"]])
    }
  })
})

describe("the editorial header, footer and blocks", () => {
  it("takes only a real time zone name", () => {
    for (const zone of ["Asia/Kolkata", "America/Argentina/Buenos_Aires", "Etc/GMT+5"]) {
      expect([zone, check("site_header", { time_zone: zone })]).toEqual([zone, []])
    }
    for (const zone of ["Kolkata", "Asia/Kolkata; x", "<b>", "../etc/passwd", "Asia/"]) {
      expect([zone, check("site_header", { time_zone: zone }).length]).toEqual([zone, 1])
    }
  })

  it("names the allowed looks, and refuses any other", () => {
    expect(ELEMENT_CATALOGUE.site_header.variants).toContain("editorial")
    expect(check("site_header", { nav_style: "marker", logo_position: "offset", logo_size: "large" })).toEqual([])
    expect(check("site_header", { nav_style: "blink" })[0]).toMatchObject({ path: "nav_style", code: "invalid_value" })
    expect(check("site_header", { logo_position: "absolute; top:0" })).toHaveLength(1)
    expect(check("site_footer", { style: "editorial" })).toEqual([])
    expect(check("site_footer", { style: "mega" })).toHaveLength(1)
    expect(check("chapter_strip", { numbering: "greek" })).toHaveLength(1)
    expect(check("chapter_strip", { active: 7 })[0]).toMatchObject({ path: "active", code: "too_big" })
  })

  it("a thumbnail needs its picture; links and pictures are checked like everywhere else", () => {
    expect(check("editorial_feature", { thumbnails: [{ alt: "x" }] })[0].path).toBe("thumbnails.0.image_url")
    expect(check("editorial_feature", { cta_link: "javascript:alert(1)" })).toHaveLength(1)
    expect(check("chapter_strip", { items: [{ image_url: "data:image/png;base64,AA" }] })).toHaveLength(1)
    expect(check("site_footer", { links: [{ label: "x", href: "javascript:alert(1)" }] })[0].path).toBe("links.0.href")
    expect(check("site_header", { meta_right: [{ text: "<b>x</b>" }] })[0].path).toBe("meta_right.0.text")
  })
})

describe("free layout", () => {
  const leaf = { kind: "text", text: "x" }
  const nest = (depth: number): any =>
    depth === 1 ? leaf : { kind: "stack", children: [nest(depth - 1)] }

  it("allows exactly the depth limit and refuses one more", () => {
    expect(check("free_layout", { root: nest(FREE_LAYOUT_MAX_DEPTH) })).toEqual([])
    const errors = check("free_layout", { root: nest(FREE_LAYOUT_MAX_DEPTH + 1) })
    expect(errors.map((e) => e.code)).toEqual(["too_deep"])
    expect(errors[0].path).toBe("root")
  })

  it("allows exactly the piece limit and refuses one more", () => {
    // 1 root + 3 grids + their text leaves.
    const tree = (leaves: number[]) => ({
      kind: "stack",
      children: leaves.map((n) => ({ kind: "grid", columns: 2, children: Array.from({ length: n }, () => leaf) })),
    })
    const atLimit = tree([12, 12, FREE_LAYOUT_MAX_NODES - 4 - 24])
    expect(measureFreeLayout(atLimit).nodes).toBe(FREE_LAYOUT_MAX_NODES)
    expect(check("free_layout", { root: atLimit })).toEqual([])
    const over = tree([12, 12, FREE_LAYOUT_MAX_NODES - 4 - 24 + 1])
    expect(check("free_layout", { root: over }).map((e) => e.code)).toEqual(["too_many_nodes"])
  })

  it("refuses too many children in one stack", () => {
    const root = { kind: "stack", children: Array.from({ length: FREE_LAYOUT_MAX_CHILDREN + 1 }, () => leaf) }
    expect(check("free_layout", { root })[0]).toMatchObject({ path: "root.children", code: "too_big" })
  })

  it("refuses an unknown primitive, raw HTML and unknown props", () => {
    expect(check("free_layout", { root: { kind: "html", html: "<b>x</b>" } }).length).toBeGreaterThan(0)
    expect(check("free_layout", { root: { kind: "script", src: "https://example.com/x.js" } }).length).toBeGreaterThan(0)
    expect(check("free_layout", { root: { kind: "text", text: "x", style: { color: "red" } } }).length).toBeGreaterThan(0)
    expect(check("free_layout", { root: { kind: "text", text: "x", dangerouslySetInnerHTML: "y" } }).length).toBeGreaterThan(0)
    expect(check("free_layout", { root: { kind: "button", label: "x", href: "javascript:alert(1)" } }).length).toBeGreaterThan(0)
    expect(check("free_layout", { root: { kind: "grid", columns: 9, children: [] } })[0].path).toBe("root.columns")
  })

  it("does not blow the stack on a hostile, very deep tree", () => {
    let deep: any = leaf
    for (let i = 0; i < 50_000; i++) deep = { kind: "stack", children: [deep] }
    expect(check("free_layout", { root: deep }).map((e) => e.code)).toContain("too_deep")
  })
})

describe("validateShell", () => {
  const base = () => emptyShell()

  it("accepts the starting document", () => {
    expect(validateShell(base())).toEqual({ ok: true, errors: [] })
  })

  it("refuses things that are not a document", () => {
    for (const bad of [null, undefined, 1, "x", [], () => 1]) {
      expect(validateShell(bad).ok).toBe(false)
    }
    const cyclic: any = base()
    cyclic.regions.home[0].settings.self = cyclic
    expect(validateShell(cyclic).errors[0].code).toBe("not_json")
  })

  it("refuses another schema version and points at migrate()", () => {
    const result = validateShell({ ...base(), schema_version: 2 })
    expect(result.errors[0]).toMatchObject({ path: "schema_version", code: "wrong_schema_version", expected: "1", got: "2" })
  })

  it("refuses unknown top-level keys, regions, brand groups and tokens", () => {
    expect(validateShell({ ...base(), css: "body{}" }).errors[0]).toMatchObject({ path: "css", code: "unknown_key" })
    const d1: any = base()
    d1.regions.checkout = []
    expect(validateShell(d1).errors[0]).toMatchObject({ path: "regions.checkout", code: "unknown_key" })
    const d2: any = base()
    d2.brand.css = {}
    expect(validateShell(d2).errors[0]).toMatchObject({ path: "brand.css", code: "unknown_key" })
    const d3: any = base()
    d3.brand.colors.sparkle = "#ffffff"
    expect(validateShell(d3).errors[0]).toMatchObject({ path: "brand.colors.sparkle", code: "unknown_token" })
    const d4: any = base()
    d4.brand.spacing.section = "airy"
    expect(validateShell(d4).errors[0].code).toBe("unknown_token")
  })

  it("checks every brand token's value", () => {
    const good: Record<string, any> = {
      "identity.store_name": "Example Weaves",
      "identity.tagline": "Handwoven",
      "identity.logo_url": "/logo.png",
      "identity.favicon_url": "https://cdn.example.com/f.ico",
      "identity.kit": "heritage",
      "colors.primary": "#112233",
      "colors.secondary": "#112233",
      "colors.background": "#112233",
      "colors.text": "#112233",
      "colors.accent": "#112233",
      "colors.muted": "#112233",
      "colors.border": "#112233",
      "typography.font_family": "DM Sans",
      "typography.heading_font_family": "'Playfair Display', serif",
      "typography.base_font_size": "16px",
      "typography.heading_weight": "600",
      "buttons.primary_style": "underline",
      "radius.button": "999px",
      "radius.image": "0px",
      "typography.letter_case": "uppercase",
      "typography.heading_scale": "text",
      "typography.link_style": "underline",
      "motion.enabled": false,
      "motion.duration": "slow",
      "motion.hero_entrance": "zoom-in",
      "motion.section_entrance": "stagger",
      "motion.stagger_delay": 200,
    }
    const bad: Record<string, any> = {
      "identity.store_name": "<b>x</b>",
      "identity.tagline": 5,
      "identity.logo_url": "javascript:alert(1)",
      "identity.favicon_url": "data:image/png;base64,AA",
      "identity.kit": "<i>",
      "colors.primary": "red",
      "colors.secondary": "#12",
      "colors.background": "rgb(0,0,0)",
      "colors.text": "#11223",
      "colors.accent": "112233",
      "colors.muted": "#gggggg",
      "colors.border": 0,
      "typography.font_family": "Inter; } body { display:none",
      "typography.heading_font_family": "x</style><script>",
      "typography.base_font_size": "16",
      "typography.heading_weight": "bold",
      "buttons.primary_style": "ghost",
      "radius.button": "calc(1px)",
      "radius.image": "1px; color:red",
      "typography.letter_case": "shouting",
      "typography.heading_scale": "huge",
      "typography.link_style": "blink",
      "motion.enabled": "yes",
      "motion.duration": "instant",
      "motion.hero_entrance": "spin",
      "motion.section_entrance": "bounce",
      "motion.stagger_delay": 5000,
    }
    expect(Object.keys(good).sort()).toEqual(Object.keys(BRAND_TOKENS).sort())
    expect(Object.keys(bad).sort()).toEqual(Object.keys(BRAND_TOKENS).sort())
    for (const token of Object.keys(BRAND_TOKENS)) {
      const [group, key] = token.split(".")
      const ok: any = base()
      ok.brand[group][key] = good[token]
      expect([token, validateShell(ok).errors]).toEqual([token, []])
      const no: any = base()
      no.brand[group][key] = bad[token]
      const errors = validateShell(no).errors
      expect([token, errors.length]).toEqual([token, 1])
      expect(errors[0].path).toBe(`brand.${group}.${key}`)
    }
  })

  it("refuses duplicate ids, even across regions", () => {
    const doc: any = base()
    doc.regions.home.push({ id: "site_header", type: "banner", settings: {} })
    const errors = validateShell(doc).errors
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ code: "duplicate_id", got: '"site_header"' })
  })

  it("refuses bad ids, unknown types and unknown element keys", () => {
    for (const id of ["", "Hero", "1hero", "a b", "x".repeat(49), 5, "hero!", "__proto__"]) {
      const doc: any = base()
      doc.regions.home.push({ id, type: "banner", settings: {} })
      expect([id, validateShell(doc).errors.map((e) => e.code)]).toEqual([id, ["invalid_id"]])
    }
    const d1: any = base()
    d1.regions.home.push({ id: "x1", type: "iframe", settings: {} })
    expect(validateShell(d1).errors[0]).toMatchObject({ code: "unknown_type", path: "regions.home[3].type" })
    const d2: any = base()
    d2.regions.home.push({ id: "x1", type: "banner", settings: {}, component: "() => null" })
    expect(validateShell(d2).errors[0]).toMatchObject({ code: "unknown_key", path: "regions.home[3].component" })
    const d3: any = base()
    d3.regions.home.push({ id: "x1", type: "toString", settings: {} })
    expect(validateShell(d3).errors[0].code).toBe("unknown_type")
  })

  it("keeps every type in its own region", () => {
    for (const type of ELEMENT_TYPES) {
      const def = ELEMENT_CATALOGUE[type]
      for (const region of ["header", "footer", "home", "product", "cart"] as const) {
        if (def.regions.includes(region)) continue
        const doc: any = base()
        doc.regions[region].push({ id: "probe", type, settings: SAMPLE_SETTINGS[type] })
        expect([type, region, validateShell(doc).errors.map((e) => e.code)]).toEqual([type, region, ["wrong_region"]])
      }
    }
  })

  it("allows at most one hero, and the stated number of every other type", () => {
    for (const type of ELEMENT_TYPES) {
      const def = ELEMENT_CATALOGUE[type]
      const region = def.regions[0]
      const doc: any = base()
      doc.regions[region] = doc.regions[region].filter((el: any) => el.type !== type)
      for (let n = 0; n < def.max_per_region; n++) {
        doc.regions[region].push({ id: `probe-${n}`, type, settings: SAMPLE_SETTINGS[type] })
      }
      expect([type, validateShell(doc).errors]).toEqual([type, []])
      doc.regions[region].push({ id: "probe-extra", type, settings: SAMPLE_SETTINGS[type] })
      expect([type, validateShell(doc).errors.map((e) => e.code)]).toEqual([type, ["too_many"]])
    }
    expect(ELEMENT_CATALOGUE.hero.max_per_region).toBe(1)
  })

  it("requires the page-frame elements and will not hide them", () => {
    const required = ELEMENT_TYPES.filter((t) => ELEMENT_CATALOGUE[t].required)
    expect(required.sort()).toEqual(
      ["cart_contents", "cart_empty_state", "product_gallery", "product_info", "site_footer", "site_header"].sort()
    )
    for (const type of required) {
      const region = ELEMENT_CATALOGUE[type].regions[0]
      const gone: any = base()
      gone.regions[region] = gone.regions[region].filter((el: any) => el.type !== type)
      expect([type, validateShell(gone).errors.map((e) => e.code)]).toEqual([type, ["missing_required"]])
      const hidden: any = base()
      hidden.regions[region].find((el: any) => el.type === type).hidden = true
      expect([type, validateShell(hidden).errors.map((e) => e.code)]).toEqual([type, ["required_element"]])
    }
  })

  it("caps a region's length and the document's size", () => {
    const doc: any = base()
    doc.regions.home = Array.from({ length: MAX_ELEMENTS_PER_REGION + 1 }, (_, i) => ({
      id: `f-${i}`,
      type: "free_layout",
      settings: { root: { kind: "text", text: "x" } },
    }))
    expect(validateShell(doc).errors[0]).toMatchObject({ path: "regions.home", code: "too_big" })
    const big: any = base()
    big.legacy_extras = { blob: "x".repeat(300_000) }
    expect(validateShell(big).errors[0]).toMatchObject({ path: "", code: "too_big" })
    const extras: any = base()
    extras.legacy_extras = { blob: "x".repeat(20_000) }
    expect(validateShell(extras).errors[0]).toMatchObject({ path: "legacy_extras", code: "too_big" })
  })

  it("never changes what it checks", () => {
    const doc = base()
    const before = JSON.stringify(doc)
    validateShell(doc)
    expect(JSON.stringify(doc)).toBe(before)
  })
})

describe("describeCatalogue", () => {
  // Every type in full, for the checks below. The tool itself never answers
  // with all of them at once: see the size budgets.
  const described = describeCatalogue({ elements: [...ELEMENT_TYPES] })

  it("is plain JSON", () => {
    const json = JSON.stringify(described)
    expect(JSON.parse(json)).toEqual(described)
  })

  // Size budgets (#3033). The answer is what a model reads, so it must stay
  // small however many blocks we add: the overview carries every type's words,
  // variants, limits and setting NAMES; exact settings come only for the types
  // asked for (at most MAX_DETAILED_ELEMENTS). The overview stays under 32k
  // (the old single limit was 40k for everything, and was full); one type's
  // settings add under 6k; the worst-case answer (overview + the 8 largest
  // types in full) must still fit 45k.
  it("keeps the overview small, and every answer bounded", () => {
    const overview = JSON.stringify(describeCatalogue())
    expect(overview.length).toBeLessThan(32_000)
    expect(Object.values(describeCatalogue().elements).filter((e) => e.settings !== undefined)).toEqual([])
    const bySize = [...ELEMENT_TYPES]
      .map((t) => [t, JSON.stringify(describeCatalogue({ elements: [t] })).length - overview.length] as const)
      .sort((a, b) => b[1] - a[1])
    for (const [type, extra] of bySize) expect([type, extra < 6_000]).toEqual([type, true])
    const worst = JSON.stringify(describeCatalogue({ elements: bySize.slice(0, MAX_DETAILED_ELEMENTS).map(([t]) => t) }))
    expect(worst.length).toBeLessThan(45_000)
  })

  it("details exactly the types asked for, and names every setting of the rest", () => {
    const d = describeCatalogue({ elements: ["hero"] })
    expect(d.elements.hero.settings.properties.title).toBeDefined()
    expect(d.elements.site_header.settings).toBeUndefined()
    expect(d.elements.site_header.setting_names).toContain("nav_style")
    expect(d.elements.hero.setting_names).not.toContain("column_start")
  })

  it("lists every element, brand token and operation, from the same source as the checks", () => {
    expect(Object.keys(described.elements).sort()).toEqual([...ELEMENT_TYPES].sort())
    expect(Object.keys(described.brand_tokens).sort()).toEqual(Object.keys(BRAND_TOKENS).sort())
    expect(Object.keys(described.operations).sort()).toEqual(
      [
        "add_element",
        "update_settings",
        "set_variant",
        "set_hidden",
        "move_element",
        "remove_element",
        "insert_item",
        "update_item",
        "remove_item",
        "move_item",
        "set_nav_links",
        "set_brand",
        "add_page",
        "update_page",
        "move_page",
        "remove_page",
      ].sort()
    )
    for (const type of ELEMENT_TYPES) {
      const entry = described.elements[type]
      // The two grid placement settings are described once, not per element.
      const placeable = ELEMENT_CATALOGUE[type].regions.includes("home")
      expect([type, entry.placeable_on_grid]).toEqual([type, placeable])
      expect([...Object.keys(entry.settings.properties ?? {}), ...(placeable ? GRID_PLACEMENT_KEYS : [])].sort()).toEqual(
        settingKeys(ELEMENT_CATALOGUE[type]).sort()
      )
      expect(entry.variants).toEqual([...ELEMENT_CATALOGUE[type].variants])
    }
    expect(described.elements.hero.settings.properties.overlay_opacity).toMatchObject({ minimum: 0, maximum: 100 })
    expect(Object.keys(described.grid_placement.settings)).toEqual(GRID_PLACEMENT_KEYS)
    expect(described.elements.site_header.placeable_on_grid).toBe(false)
    expect(described.elements.free_layout.drawn_by_storefront).toBe(false)
    expect(described.elements.site_header.variants).toEqual(expect.arrayContaining(["mega", "drawer"]))
    expect(described.elements.hero.variants).toEqual(expect.arrayContaining(["editorial", "minimal", "framed"]))
    expect(described.elements.hero.drawn_by_storefront).toBe(true)
  })
})

describe("the core stays framework-free", () => {
  it("imports nothing but zod and its own files", () => {
    const dir = path.resolve(__dirname, "..")
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".ts"))
    expect(files.length).toBeGreaterThan(8)
    for (const file of files) {
      const src = fs.readFileSync(path.join(dir, file), "utf8")
      const imports = [
        ...src.matchAll(/\bfrom\s+["']([^"']+)["']\s*$/gm),
        ...src.matchAll(/\b(?:require|import)\(\s*["']([^"']+)["']/g),
        ...src.matchAll(/^import\s+["']([^"']+)["']/gm),
      ].map((m) => m[1])
      for (const spec of imports) {
        expect([file, spec, spec === "zod" || spec.startsWith("./")]).toEqual([file, spec, true])
      }
      expect([file, /\bprocess\.|\bDate\.now\(|new Date\(|Math\.random\(/.test(src)]).toEqual([file, false])
    }
  })
})
