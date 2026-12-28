import {
  ELEMENT_CATALOGUE,
  ELEMENT_TYPES,
  MAX_OPS_PER_CALL,
  OP_NAMES,
  ShellDoc,
  applyOps,
  fromLegacyTheme,
  generateElementId,
  validateOps,
  validateShell,
} from "../index"
import { FULL_THEME, SAMPLE_SETTINGS } from "./shell-fixtures"

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const full = (): ShellDoc => fromLegacyTheme(FULL_THEME)
const byId = (doc: ShellDoc, id: string) =>
  Object.values(doc.regions)
    .flat()
    .find((el) => el.id === id)
const ids = (doc: ShellDoc, region: keyof ShellDoc["regions"]) => doc.regions[region].map((el) => el.id)

/** Apply and insist it worked. */
const ok = (doc: ShellDoc, ops: unknown[]) => {
  const result = applyOps(doc, ops)
  expect(result.errors).toEqual([])
  expect(validateShell(result.doc)).toEqual({ ok: true, errors: [] })
  return result
}

/** Apply and insist it was refused WHOLE: same document back, untouched. */
const refused = (doc: ShellDoc, ops: unknown) => {
  const before = JSON.stringify(doc)
  const result = applyOps(doc, ops)
  expect(result.errors.length).toBeGreaterThan(0)
  expect(result.doc).toBe(doc)
  expect(JSON.stringify(doc)).toBe(before)
  expect(result.changed_ids).toEqual([])
  expect(result.brand_changed).toBe(false)
  for (const e of result.errors) {
    expect(typeof e.path).toBe("string")
    expect(e.code).toBeTruthy()
    expect(e.message).toBeTruthy()
  }
  return result.errors
}

describe("add_element", () => {
  it("adds at the end by default, with a made id, and touches nothing else", () => {
    const doc = full()
    const { doc: next, changed_ids } = ok(doc, [
      { op: "add_element", region: "home", type: "free_layout", settings: SAMPLE_SETTINGS.free_layout },
    ])
    expect(changed_ids).toEqual(["free_layout"])
    expect(ids(next, "home")).toEqual([...ids(doc, "home"), "free_layout"])
    expect(next.regions.home.slice(0, -1)).toEqual(doc.regions.home)
    expect(byId(next, "free_layout")).toEqual({
      id: "free_layout",
      type: "free_layout",
      settings: SAMPLE_SETTINGS.free_layout,
    })
  })

  it("places by index, after and before", () => {
    const doc = full()
    const el = { op: "add_element", region: "home", type: "free_layout", settings: SAMPLE_SETTINGS.free_layout }
    expect(ids(ok(doc, [{ ...el, id: "a1", at: { index: 0 } }]).doc, "home")[0]).toBe("a1")
    const after = ids(ok(doc, [{ ...el, id: "a1", at: { after: "hero" } }]).doc, "home")
    expect(after.indexOf("a1")).toBe(after.indexOf("hero") + 1)
    const before = ids(ok(doc, [{ ...el, id: "a1", at: { before: "banner" } }]).doc, "home")
    expect(before.indexOf("a1")).toBe(before.indexOf("banner") - 1)
    const end = ids(ok(doc, [{ ...el, id: "a1", at: { index: doc.regions.home.length } }]).doc, "home")
    expect(end[end.length - 1]).toBe("a1")
  })

  it("makes ids that never collide", () => {
    let doc = full()
    const el = { op: "add_element", region: "home", type: "free_layout", settings: SAMPLE_SETTINGS.free_layout }
    doc = ok(doc, [el, el, el]).doc
    expect(ids(doc, "home").slice(-3)).toEqual(["free_layout", "free_layout-2", "free_layout-3"])
    expect(generateElementId(doc, "free_layout")).toBe("free_layout-4")
  })

  it("keeps variant and hidden", () => {
    let doc = full()
    doc = ok(doc, [{ op: "remove_element", id: "hero" }]).doc
    doc = ok(doc, [{ op: "add_element", region: "home", type: "hero", id: "hero-new", variant: "left", hidden: true }]).doc
    expect(byId(doc, "hero-new")).toEqual({ id: "hero-new", type: "hero", variant: "left", hidden: true, settings: {} })
  })

  it("refuses: unknown type, wrong region, over the limit, taken id, bad variant, bad settings, bad position", () => {
    const doc = full()
    const base = { op: "add_element", region: "home", type: "free_layout", settings: SAMPLE_SETTINGS.free_layout }

    let e = refused(doc, [{ ...base, type: "iframe" }])
    expect(e[0]).toMatchObject({ op_index: 0, path: "ops[0].type", code: "unknown_type", got: '"iframe"' })
    for (const type of ELEMENT_TYPES) expect(e[0].expected).toContain(type)

    e = refused(doc, [{ ...base, region: "cart" }])
    expect(e[0]).toMatchObject({ path: "ops[0].region", code: "wrong_region", expected: "one of: home" })

    e = refused(doc, [{ op: "add_element", region: "home", type: "hero" }])
    expect(e[0]).toMatchObject({ path: "ops[0].type", code: "too_many" })
    expect(e[0].message).toContain("hero")

    e = refused(doc, [{ ...base, id: "hero" }])
    expect(e[0]).toMatchObject({ path: "ops[0].id", code: "duplicate_id" })

    e = refused(doc, [{ ...base, variant: "wide" }])
    expect(e[0]).toMatchObject({ path: "ops[0].variant", code: "invalid_variant" })

    e = refused(doc, [{ ...base, settings: { root: { kind: "button", label: "x", href: "javascript:alert(1)" } } }])
    expect(e[0].path).toBe("ops[0].settings.root.href")

    e = refused(doc, [{ ...base, settings: {} }])
    expect(e[0]).toMatchObject({ path: "ops[0].settings.root", code: "invalid_type", got: "nothing" })

    e = refused(doc, [{ ...base, settings: { root: { kind: "html", html: "x" } } }])
    expect(e[0].path).toBe("ops[0].settings.root.kind")
    expect(e[0].expected).toContain("stack")

    e = refused(doc, [{ ...base, at: { index: 99 } }])
    expect(e[0]).toMatchObject({ path: "ops[0].at.index", code: "out_of_range", expected: `0 to ${doc.regions.home.length}` })

    e = refused(doc, [{ ...base, at: { after: "site_header" } }])
    expect(e[0]).toMatchObject({ path: "ops[0].at.after", code: "unknown_id" })

    e = refused(doc, [{ ...base, at: { index: 0, after: "hero" } }])
    expect(e[0]).toMatchObject({
      path: "ops[0].at",
      expected: "one of: { index: number } | { after: id } | { before: id }",
    })

    e = refused(doc, [{ ...base, id: "Bad Id" }])
    expect(e[0]).toMatchObject({ path: "ops[0].id" })
  })
})

describe("update_settings", () => {
  it("sets only the keys it lists and leaves every other key alone", () => {
    const doc = full()
    const { doc: next, changed_ids } = ok(doc, [
      { op: "update_settings", id: "hero", set: { title: "New title", overlay_opacity: 10 } },
    ])
    expect(changed_ids).toEqual(["hero"])
    expect(byId(next, "hero")!.settings).toEqual({
      ...byId(doc, "hero")!.settings,
      title: "New title",
      overlay_opacity: 10,
    })
    expect(byId(next, "hero")!.variant).toBe("split")
    // Every other element is exactly as it was.
    for (const region of Object.keys(doc.regions) as Array<keyof ShellDoc["regions"]>) {
      expect(next.regions[region].filter((el) => el.id !== "hero")).toEqual(
        doc.regions[region].filter((el) => el.id !== "hero")
      )
    }
    expect(next.brand).toEqual(doc.brand)
  })

  it("unsets explicitly, and unsetting an absent key is harmless", () => {
    const doc = full()
    const next = ok(doc, [{ op: "update_settings", id: "hero", unset: ["badge_text", "min_height"] }]).doc
    const settings = byId(next, "hero")!.settings
    expect("badge_text" in settings).toBe(false)
    expect("min_height" in settings).toBe(false)
    expect(settings.title).toBe(byId(doc, "hero")!.settings.title)
    ok(next, [{ op: "update_settings", id: "hero", unset: ["badge_text"] }])
  })

  it("replaces a list only when the list itself is set (shallow, per key)", () => {
    const doc = full()
    const next = ok(doc, [
      { op: "update_settings", id: "faq", set: { items: [{ question: "Only one?", answer: "Yes." }] } },
    ]).doc
    expect(byId(next, "faq")!.settings).toEqual({
      column_start: 2,
      column_span: 6,
      heading: "Questions",
      items: [{ question: "Only one?", answer: "Yes." }],
    })
  })

  it("refuses: unknown id, unknown key, bad value, null, set+unset of one key, nothing to do", () => {
    const doc = full()
    let e = refused(doc, [{ op: "update_settings", id: "nope", set: { title: "x" } }])
    expect(e[0]).toMatchObject({ path: "ops[0].id", code: "unknown_id", got: '"nope"' })
    expect(e[0].expected).toContain("hero")

    e = refused(doc, [{ op: "update_settings", id: "hero", set: { headline: "x" } }])
    expect(e[0]).toMatchObject({ path: "ops[0].set.headline", code: "unknown_key" })
    expect(e[0].expected).toContain("title")

    e = refused(doc, [{ op: "update_settings", id: "hero", set: { cta_link: "javascript:alert(1)" } }])
    expect(e[0]).toMatchObject({ path: "ops[0].set.cta_link", code: "invalid_value", got: '"javascript:alert(1)"' })
    expect(e[0].expected).toContain("link")

    e = refused(doc, [{ op: "update_settings", id: "hero", set: { overlay_opacity: "40" } }])
    expect(e[0]).toMatchObject({ path: "ops[0].set.overlay_opacity", code: "invalid_type", expected: "number", got: '"40"' })

    e = refused(doc, [{ op: "update_settings", id: "hero", set: { title: null } }])
    expect(e[0]).toMatchObject({ path: "ops[0].set.title", code: "null_value" })
    expect(e[0].expected).toContain("unset")

    e = refused(doc, [{ op: "update_settings", id: "hero", set: { title: "x" }, unset: ["title"] }])
    expect(e[0]).toMatchObject({ path: "ops[0].unset[0]", code: "set_and_unset" })

    e = refused(doc, [{ op: "update_settings", id: "hero", unset: ["headline"] }])
    expect(e[0]).toMatchObject({ path: "ops[0].unset[0]", code: "unknown_key" })

    e = refused(doc, [{ op: "update_settings", id: "hero" }])
    expect(e[0]).toMatchObject({ code: "empty_change" })

    e = refused(doc, [{ op: "update_settings", id: "hero", set: { features: [{ icon: "x" }] } }])
    expect(e[0].path).toBe("ops[0].set.features[0].title")

    e = refused(doc, [{ op: "update_settings", id: "free", set: { root: 1 } }])
    expect(e[0].code).toBe("unknown_id")
  })

  it("cannot be used to reach an object's prototype", () => {
    const doc = full()
    const ops = JSON.parse('[{"op":"update_item","id":"faq","key":"items","index":0,"set":{"__proto__":{"question":"x"}}}]')
    expect(refused(doc, ops)[0].code).toBe("forbidden_key")
    const ops2 = JSON.parse('[{"op":"update_settings","id":"faq","set":{"__proto__":{"heading":"x"}}}]')
    expect(refused(doc, ops2)[0].code).toBe("forbidden_key")
    expect(({} as any).question).toBeUndefined()
  })
})

describe("set_variant / set_hidden", () => {
  it("sets a variant, and null goes back to the default", () => {
    const doc = full()
    let next = ok(doc, [{ op: "set_variant", id: "hero", variant: "center" }]).doc
    expect(byId(next, "hero")!.variant).toBe("center")
    expect(byId(next, "hero")!.settings).toEqual(byId(doc, "hero")!.settings)
    next = ok(next, [{ op: "set_variant", id: "hero", variant: null }]).doc
    expect("variant" in byId(next, "hero")!).toBe(false)
  })

  it("refuses a variant the type does not have, listing the ones it has", () => {
    const doc = full()
    let e = refused(doc, [{ op: "set_variant", id: "hero", variant: "diagonal" }])
    expect(e[0]).toMatchObject({
      path: "ops[0].variant",
      code: "invalid_variant",
      expected: "one of: center | left | right | split | editorial | minimal | framed",
      got: '"diagonal"',
    })
    e = refused(doc, [{ op: "set_variant", id: "banner", variant: "center" }])
    expect(e[0].expected).toContain("nothing")
    e = refused(doc, [{ op: "set_variant", id: "ghost", variant: "center" }])
    expect(e[0].code).toBe("unknown_id")
  })

  it("accepts every declared variant of every type", () => {
    let doc = full()
    for (const type of ELEMENT_TYPES) {
      // Types the old theme cannot hold are not in the full fixture: add one.
      if (!Object.values(doc.regions).flat().some((x) => x.type === type)) {
        doc = ok(doc, [
          { op: "add_element", region: ELEMENT_CATALOGUE[type].regions[0], type, settings: SAMPLE_SETTINGS[type] },
        ]).doc
      }
      for (const variant of ELEMENT_CATALOGUE[type].variants) {
        const el = Object.values(doc.regions).flat().find((x) => x.type === type)!
        expect(byId(ok(doc, [{ op: "set_variant", id: el.id, variant }]).doc, el.id)!.variant).toBe(variant)
      }
    }
  })

  it("hides and shows without losing settings", () => {
    const doc = full()
    let next = ok(doc, [{ op: "set_hidden", id: "banner", hidden: true }]).doc
    expect(byId(next, "banner")).toEqual({ ...byId(doc, "banner"), hidden: true })
    next = ok(next, [{ op: "set_hidden", id: "banner", hidden: false }]).doc
    expect(byId(next, "banner")).toEqual(byId(doc, "banner"))
    expect(next).toEqual(doc)
  })

  it("will not hide the page frame", () => {
    const e = refused(full(), [{ op: "set_hidden", id: "site_header", hidden: true }])
    expect(e[0]).toMatchObject({ path: "ops[0].hidden", code: "required_element" })
  })
})

describe("move_element / remove_element", () => {
  it("moves within the region and changes no element", () => {
    const doc = full()
    const order = ids(doc, "home")
    let next = ok(doc, [{ op: "move_element", id: "faq", at: { index: 0 } }]).doc
    expect(ids(next, "home")).toEqual(["faq", ...order.filter((x) => x !== "faq")])
    expect([...next.regions.home].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [...doc.regions.home].sort((a, b) => a.id.localeCompare(b.id))
    )
    next = ok(doc, [{ op: "move_element", id: "hero", at: { after: "faq" } }]).doc
    expect(ids(next, "home").indexOf("hero")).toBe(ids(next, "home").indexOf("faq") + 1)
    next = ok(doc, [{ op: "move_element", id: "newsletter", at: { before: "hero" } }]).doc
    expect(ids(next, "home")[0]).toBe("newsletter")
    next = ok(doc, [{ op: "move_element", id: "hero", at: { index: order.length - 1 } }]).doc
    expect(ids(next, "home")[order.length - 1]).toBe("hero")
  })

  it("refuses a move to nowhere", () => {
    const doc = full()
    expect(refused(doc, [{ op: "move_element", id: "hero", at: { after: "hero" } }])[0].code).toBe("invalid_anchor")
    expect(refused(doc, [{ op: "move_element", id: "hero", at: { after: "site_footer" } }])[0].code).toBe("unknown_id")
    expect(refused(doc, [{ op: "move_element", id: "hero", at: { index: doc.regions.home.length } }])[0].code).toBe("out_of_range")
    expect(refused(doc, [{ op: "move_element", id: "ghost", at: { index: 0 } }])[0].code).toBe("unknown_id")
    expect(refused(doc, [{ op: "move_element", id: "hero" }])[0].path).toBe("ops[0].at")
  })

  it("removes exactly the element named", () => {
    const doc = full()
    const { doc: next, changed_ids } = ok(doc, [{ op: "remove_element", id: "banner" }])
    expect(changed_ids).toEqual(["banner"])
    expect(next.regions.home).toEqual(doc.regions.home.filter((el) => el.id !== "banner"))
    expect(next.regions.header).toEqual(doc.regions.header)
    expect(next.regions.product).toEqual(doc.regions.product)
  })

  it("will not remove the page frame or something that is not there", () => {
    const doc = full()
    for (const id of ["site_header", "site_footer", "product_gallery", "product_info", "cart_contents", "cart_empty_state"]) {
      expect(refused(doc, [{ op: "remove_element", id }])[0]).toMatchObject({ path: "ops[0].id", code: "required_element" })
    }
    expect(refused(doc, [{ op: "remove_element", id: "ghost" }])[0].code).toBe("unknown_id")
    expect(refused(doc, [{ op: "remove_element", id: "banner" }, { op: "remove_element", id: "banner" }])[0]).toMatchObject({
      op_index: 1,
      code: "unknown_id",
    })
  })
})

describe("item operations", () => {
  it("insert_item adds one entry and keeps the others", () => {
    const doc = full()
    const item = { question: "New?", answer: "Yes." }
    const was = byId(doc, "faq")!.settings.items as any[]
    let next = ok(doc, [{ op: "insert_item", id: "faq", key: "items", item }]).doc
    expect(byId(next, "faq")!.settings.items).toEqual([...was, item])
    next = ok(doc, [{ op: "insert_item", id: "faq", key: "items", item, index: 0 }]).doc
    expect(byId(next, "faq")!.settings.items).toEqual([item, ...was])
    expect(byId(next, "faq")!.settings.heading).toBe("Questions")
  })

  it("insert_item starts a list that was not there", () => {
    let doc = full()
    doc = ok(doc, [{ op: "update_settings", id: "faq", unset: ["items"] }]).doc
    doc = ok(doc, [{ op: "insert_item", id: "faq", key: "items", item: { question: "First?" } }]).doc
    expect(byId(doc, "faq")!.settings.items).toEqual([{ question: "First?" }])
  })

  it("update_item changes one entry, shallowly", () => {
    const doc = full()
    const next = ok(doc, [
      { op: "update_item", id: "site_header", key: "links", index: 1, set: { label: "Our story" } },
    ]).doc
    const was = byId(doc, "site_header")!.settings.links as any[]
    expect(byId(next, "site_header")!.settings.links).toEqual([was[0], { ...was[1], label: "Our story" }])
    const cleared = ok(doc, [{ op: "update_item", id: "site_header", key: "links", index: 0, unset: ["children"] }]).doc
    expect((cleared.regions.header[0].settings.links as any[])[0]).toEqual({ label: "Shop", href: "/store" })
  })

  it("remove_item and move_item act on one index", () => {
    const doc = full()
    const was = byId(doc, "faq")!.settings.items as any[]
    expect(byId(ok(doc, [{ op: "remove_item", id: "faq", key: "items", index: 0 }]).doc, "faq")!.settings.items).toEqual([was[1]])
    expect(byId(ok(doc, [{ op: "move_item", id: "faq", key: "items", from: 0, to: 1 }]).doc, "faq")!.settings.items).toEqual([
      was[1],
      was[0],
    ])
  })

  it("refuses: not a list, out of range, bad entry, over the limit, required field removed", () => {
    const doc = full()
    let e = refused(doc, [{ op: "insert_item", id: "faq", key: "heading", item: "x" }])
    expect(e[0]).toMatchObject({ path: "ops[0].key", code: "not_a_list", expected: "one of: items" })
    e = refused(doc, [{ op: "insert_item", id: "banner", key: "items", item: {} }])
    expect(e[0].message).toContain("no list settings")
    e = refused(doc, [{ op: "insert_item", id: "faq", key: "items", item: { question: "x" }, index: 9 }])
    expect(e[0]).toMatchObject({ path: "ops[0].index", code: "out_of_range", expected: "0 to 2" })
    e = refused(doc, [{ op: "insert_item", id: "site_header", key: "links", item: { label: "X", href: "javascript:x" } }])
    expect(e[0]).toMatchObject({ path: "ops[0].item.href", code: "invalid_value" })
    e = refused(doc, [{ op: "insert_item", id: "site_header", key: "links", item: { label: "X", href: "/x", onclick: "y" } }])
    expect(e[0]).toMatchObject({ path: "ops[0].item.onclick", code: "unknown_key" })
    e = refused(doc, [{ op: "insert_item", id: "faq", key: "items" }])
    expect(e[0]).toMatchObject({ path: "ops[0].item" })
    e = refused(doc, [{ op: "update_item", id: "faq", key: "items", index: 2, set: { question: "x" } }])
    expect(e[0]).toMatchObject({ path: "ops[0].index", code: "out_of_range", expected: "0 to 1" })
    e = refused(doc, [{ op: "update_item", id: "site_header", key: "links", index: 0, unset: ["href"] }])
    expect(e[0].path).toBe("regions.header[0].settings.links[0].href")
    e = refused(doc, [{ op: "update_item", id: "site_header", key: "links", index: 0, set: { href: "//evil.example.com" } }])
    expect(e[0].path).toBe("ops[0].set.href")
    e = refused(doc, [{ op: "remove_item", id: "faq", key: "items", index: 5 }])
    expect(e[0].code).toBe("out_of_range")
    e = refused(doc, [{ op: "move_item", id: "faq", key: "items", from: 0, to: 2 }])
    expect(e[0]).toMatchObject({ path: "ops[0].to", code: "out_of_range" })
    const six = Array.from({ length: 5 }, () => ({ op: "insert_item", id: "process_steps", key: "items", item: { title: "Step" } }))
    e = refused(doc, six)
    expect(e[0]).toMatchObject({ op_index: 4, code: "too_big" })
  })
})

describe("set_nav_links", () => {
  it("replaces the menu and nothing else on the header", () => {
    const doc = full()
    const links = [{ label: "Home", href: "/" }, { label: "Shop", href: "/store", children: [{ label: "All", href: "/store" }] }]
    const { doc: next, changed_ids } = ok(doc, [{ op: "set_nav_links", links }])
    expect(changed_ids).toEqual(["site_header"])
    expect(next.regions.header[0]).toEqual({
      ...doc.regions.header[0],
      settings: { ...doc.regions.header[0].settings, links },
    })
    expect(ok(doc, [{ op: "set_nav_links", id: "site_header", links: [] }]).doc.regions.header[0].settings.links).toEqual([])
  })

  it("refuses a bad link with its position, and an id that is not the header", () => {
    const doc = full()
    let e = refused(doc, [{ op: "set_nav_links", links: [{ label: "Ok", href: "/" }, { label: "Bad", href: "javascript:alert(1)" }] }])
    expect(e[0]).toMatchObject({ path: "ops[0].links[1].href", code: "invalid_value" })
    e = refused(doc, [{ op: "set_nav_links", links: [{ label: "Deep", href: "/", children: [{ label: "x", href: "/", children: [] }] }] }])
    expect(e[0]).toMatchObject({ path: "ops[0].links[0].children[0].children", code: "unknown_key" })
    e = refused(doc, [{ op: "set_nav_links", id: "hero", links: [] }])
    expect(e[0]).toMatchObject({ path: "ops[0].id", code: "wrong_type" })
    e = refused(doc, [{ op: "set_nav_links", links: "none" }])
    expect(e[0].path).toBe("ops[0].links")
  })
})

describe("set_brand", () => {
  it("sets and unsets tokens and no element", () => {
    const doc = full()
    const result = ok(doc, [
      {
        op: "set_brand",
        set: { "colors.primary": "#000000", "typography.font_family": "Inter", "radius.button": "999px" },
        unset: ["colors.accent"],
      },
    ])
    expect(result.brand_changed).toBe(true)
    expect(result.changed_ids).toEqual([])
    expect(result.doc.regions).toEqual(doc.regions)
    expect(result.doc.brand.colors).toEqual({ ...doc.brand.colors, primary: "#000000", accent: undefined })
    expect("accent" in result.doc.brand.colors).toBe(false)
    expect(result.doc.brand.typography.font_family).toBe("Inter")
    expect(result.doc.brand.typography.heading_font_family).toBe(doc.brand.typography.heading_font_family)
    expect(result.doc.brand.radius.button).toBe("999px")
    expect(result.doc.brand.identity).toEqual(doc.brand.identity)
  })

  it("refuses unknown tokens and bad values, all at once, with paths", () => {
    const doc = full()
    const e = refused(doc, [
      { op: "set_brand", set: { "colors.primary": "blue", "colors.glow": "#ffffff", "motion.stagger_delay": 9000 } },
    ])
    expect(e.map((x) => [x.path, x.code])).toEqual([
      ["ops[0].set.colors.primary", "invalid_value"],
      ["ops[0].set.colors.glow", "unknown_token"],
      ["ops[0].set.motion.stagger_delay", "too_big"],
    ])
    expect(e[0].got).toBe('"blue"')
    expect(e[1].expected).toContain("colors.primary")
    expect(refused(doc, [{ op: "set_brand", unset: ["colors"] }])[0].code).toBe("unknown_token")
    expect(refused(doc, [{ op: "set_brand" }])[0].code).toBe("empty_change")
    expect(refused(doc, [{ op: "set_brand", set: { "colors.text": "#000000" }, unset: ["colors.text"] }])[0].code).toBe("set_and_unset")
    expect(refused(doc, [{ op: "set_brand", set: { "__proto__.polluted": "x" } }])[0].code).toBe("unknown_token")
  })
})

describe("atomic refusal", () => {
  it("applies nothing when the LAST of several operations is wrong", () => {
    const doc = full()
    const errors = refused(doc, [
      { op: "update_settings", id: "hero", set: { title: "Changed" } },
      { op: "remove_element", id: "banner" },
      { op: "set_brand", set: { "colors.primary": "#000000" } },
      { op: "add_element", region: "home", type: "free_layout", settings: SAMPLE_SETTINGS.free_layout },
      { op: "update_settings", id: "faq", set: { heading: "<script>x</script>" } },
    ])
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ op_index: 4, path: "ops[4].set.heading" })
    expect(byId(doc, "hero")!.settings.title).toBe("Woven slowly")
    expect(byId(doc, "banner")).toBeDefined()
  })

  it("applies the same list once the bad operation is fixed", () => {
    const doc = full()
    const next = ok(doc, [
      { op: "update_settings", id: "hero", set: { title: "Changed" } },
      { op: "remove_element", id: "banner" },
      { op: "update_settings", id: "faq", set: { heading: "Fixed" } },
    ]).doc
    expect(byId(next, "hero")!.settings.title).toBe("Changed")
    expect(byId(next, "banner")).toBeUndefined()
    expect(byId(next, "faq")!.settings.heading).toBe("Fixed")
  })

  it("later operations see earlier ones", () => {
    const doc = full()
    const next = ok(doc, [
      { op: "add_element", region: "home", type: "free_layout", id: "note", settings: SAMPLE_SETTINGS.free_layout },
      { op: "move_element", id: "note", at: { after: "hero" } },
      { op: "set_hidden", id: "note", hidden: true },
    ]).doc
    expect(ids(next, "home")[1]).toBe("note")
    expect(byId(next, "note")!.hidden).toBe(true)
  })

  it("refuses the whole list for a malformed operation before applying any", () => {
    const doc = full()
    let e = refused(doc, [{ op: "update_settings", id: "hero", set: { title: "x" } }, { op: "merge", theme: {} }])
    expect(e[0]).toMatchObject({ op_index: 1, path: "ops[1].op", code: "unknown_op", got: '"merge"' })
    for (const name of OP_NAMES) expect(e[0].expected).toContain(name)
    e = refused(doc, [{ op: "remove_element", id: "banner", force: true }])
    expect(e[0]).toMatchObject({ path: "ops[0].force", code: "unknown_key" })
    e = refused(doc, [{ op: "remove_element" }])
    expect(e[0]).toMatchObject({ path: "ops[0].id", code: "invalid_type", expected: "string", got: "nothing" })
    e = refused(doc, ["remove banner"])
    expect(e[0].code).toBe("unknown_op")
    expect(refused(doc, { op: "remove_element", id: "banner" })[0]).toMatchObject({ path: "ops", code: "invalid_type" })
    expect(refused(doc, Array.from({ length: MAX_OPS_PER_CALL + 1 }, () => ({ op: "remove_element", id: "banner" })))[0].code).toBe("too_big")
    expect(validateOps([{ op: "set_hidden", id: "hero", hidden: "yes" }])[0]).toMatchObject({ path: "ops[0].hidden", expected: "boolean" })
  })

  it("refuses to work on a document that is already invalid", () => {
    const doc: any = full()
    doc.regions.home.push({ id: "hero", type: "banner", settings: {} })
    const result = applyOps(doc, [{ op: "set_hidden", id: "faq", hidden: true }])
    expect(result.doc).toBe(doc)
    expect(result.errors[0].code).toBe("invalid_doc:duplicate_id")
  })

  it("an empty list is a no-op, not an error", () => {
    const doc = full()
    const result = applyOps(doc, [])
    expect(result.errors).toEqual([])
    expect(result.doc).toEqual(doc)
    expect(result.changed_ids).toEqual([])
  })

  it("the result shares nothing with the input or the operations", () => {
    const doc = full()
    const links = [{ label: "Home", href: "/" }]
    const next = ok(doc, [{ op: "set_nav_links", links }]).doc
    links[0].label = "MUTATED"
    links.push({ label: "x", href: "javascript:x" })
    expect(next.regions.header[0].settings.links).toEqual([{ label: "Home", href: "/" }])
    ;(next.regions.home[0].settings as any).title = "MUTATED"
    expect(byId(doc, "hero")!.settings.title).toBe("Woven slowly")
    expect(clone(doc)).toEqual(full())
  })
})
