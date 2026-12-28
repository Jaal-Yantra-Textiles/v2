import {
  ELEMENT_CATALOGUE,
  ELEMENT_TYPES,
  MAX_PAGES,
  PAGE_ELEMENT_TYPES,
  RESERVED_PAGE_SLUGS,
  SHELL_REGIONS,
  ShellDoc,
  ShellElement,
  allowedOnPages,
  applyOps,
  collectRefs,
  convertLegacyTheme,
  describeCatalogue,
  emptyShell,
  firstVersion,
  fromLegacyTheme,
  legacyGaps,
  nextVersion,
  toLegacyTheme,
  toStorefrontShell,
  validateRefs,
  validateShell,
} from "../index"
import { FULL_THEME, SAMPLE_SETTINGS, prng } from "./shell-fixtures"

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

const ok = (doc: ShellDoc, ops: unknown[]) => {
  const result = applyOps(doc, ops)
  expect(result.errors).toEqual([])
  expect(validateShell(result.doc).errors).toEqual([])
  return result
}
/** Refused: nothing changed, and the caller gets the same document back. */
const bad = (doc: ShellDoc, ops: unknown[]) => {
  const before = clone(doc)
  const result = applyOps(doc, ops)
  expect(result.errors.length).toBeGreaterThan(0)
  expect(result.doc).toBe(doc)
  expect(doc).toEqual(before)
  expect(result.changed_ids).toEqual([])
  return result.errors
}

const ABOUT = { op: "add_page", id: "about", slug: "about-us", title: "About us" }
const withAbout = (): ShellDoc =>
  ok(fromLegacyTheme(FULL_THEME), [
    ABOUT,
    {
      op: "add_element",
      page: "about",
      type: "text_with_image",
      id: "about_story",
      settings: { title: "Our story", image_url: "/media/story.jpg", cta_link: "/store" },
    },
    { op: "add_element", page: "about", type: "faq", id: "about_faq", settings: { heading: "Questions" } },
  ]).doc

describe("custom pages", () => {
  it("adds an empty page, makes an id from the slug when none is given, and changes nothing else", () => {
    const doc = fromLegacyTheme(FULL_THEME)
    const { doc: next, changed_ids } = ok(doc, [{ op: "add_page", slug: "our-story", title: "Our story" }])
    expect(next.pages).toEqual([{ id: "our-story", slug: "our-story", title: "Our story", elements: [] }])
    expect(changed_ids).toEqual(["our-story"])
    expect({ ...next, pages: undefined }).toEqual({ ...doc, pages: undefined })
    // A slug that cannot be an id gets a prefix; a taken id gets a number.
    const more = ok(next, [
      { op: "add_page", slug: "2027-lookbook", title: "Lookbook" },
      { op: "add_page", slug: "hero", title: "Hero stories" },
    ]).doc
    expect(more.pages!.map((p) => p.id)).toEqual(["our-story", "page-2027-lookbook", "hero-2"])
  })

  it("refuses a bad, reserved or taken address, each with the reason", () => {
    const doc = withAbout()
    for (const slug of ["About", "our story", "-x", "x-", "a--b", "é", "", "x".repeat(65), "a/b", "../x"]) {
      expect([slug, bad(doc, [{ op: "add_page", slug, title: "T" }])[0]]).toEqual([
        slug,
        expect.objectContaining({ code: "invalid_slug", path: "ops[0].slug", op_index: 0 }),
      ])
    }
    for (const slug of RESERVED_PAGE_SLUGS) {
      expect([slug, bad(doc, [{ op: "add_page", slug, title: "T" }])[0].code]).toEqual([slug, "reserved_slug"])
    }
    expect(RESERVED_PAGE_SLUGS).toEqual(expect.arrayContaining(["cart", "checkout", "account", "products"]))
    const taken = bad(doc, [{ op: "add_page", slug: "about-us", title: "Again" }])[0]
    expect(taken).toMatchObject({ code: "duplicate_slug", path: "ops[0].slug" })
    expect(taken.message).toContain('page "about"')
  })

  it("refuses HTML in a title, an unknown seo key, and an id an element or page already uses", () => {
    const doc = withAbout()
    expect(bad(doc, [{ op: "add_page", slug: "x", title: "<b>Hi</b>" }])[0]).toMatchObject({
      code: "invalid_text",
      path: "ops[0].title",
    })
    expect(bad(doc, [{ op: "add_page", slug: "x", title: "" }])[0].code).toBe("invalid_text")
    expect(bad(doc, [{ op: "add_page", slug: "x", title: "T", seo: { keywords: "a" } }])[0]).toMatchObject({
      code: "unknown_key",
      path: "ops[0].seo.keywords",
    })
    expect(bad(doc, [{ op: "add_page", slug: "x", title: "T", html: "<p>" }])[0].code).toBe("unknown_key")
    for (const id of ["hero", "about", "about_story"]) {
      expect([id, bad(doc, [{ op: "add_page", id, slug: "x", title: "T" }])[0].code]).toEqual([id, "duplicate_id"])
    }
    // …and an element may not take a page's id either.
    expect(
      bad(doc, [{ op: "add_element", region: "home", type: "free_layout", id: "about", settings: SAMPLE_SETTINGS.free_layout }])[0].code
    ).toBe("duplicate_id")
  })

  it(`holds at most ${MAX_PAGES} pages`, () => {
    let doc = emptyShell()
    doc = ok(
      doc,
      Array.from({ length: MAX_PAGES }, (_, n) => ({ op: "add_page", slug: `p-${n}`, title: `Page ${n}` }))
    ).doc
    expect(doc.pages).toHaveLength(MAX_PAGES)
    expect(bad(doc, [{ op: "add_page", slug: "one-more", title: "T" }])[0].code).toBe("too_many")
  })

  it("puts an element on a page only when told exactly where, and only block types", () => {
    const doc = withAbout()
    expect(doc.pages![0].elements.map((e) => e.id)).toEqual(["about_story", "about_faq"])
    const el = { op: "add_element", type: "banner", settings: { title: "Hi" } }
    expect(bad(doc, [el])[0]).toMatchObject({ code: "invalid_place", got: '"neither"' })
    expect(bad(doc, [{ ...el, region: "home", page: "about" }])[0]).toMatchObject({ code: "invalid_place", got: '"both"' })
    expect(bad(doc, [{ ...el, page: "ghost" }])[0]).toMatchObject({ code: "unknown_page", path: "ops[0].page" })
    for (const type of ELEMENT_TYPES.filter((t) => !PAGE_ELEMENT_TYPES.includes(t))) {
      const errors = bad(doc, [{ op: "add_element", page: "about", type, settings: {} }])
      expect([type, errors[0].code]).toEqual([type, "wrong_region"])
    }
    expect(PAGE_ELEMENT_TYPES).toEqual(ELEMENT_TYPES.filter((t) => ELEMENT_CATALOGUE[t].regions.includes("home")))
    expect(allowedOnPages(ELEMENT_CATALOGUE.site_header)).toBe(false)
    // One of a kind per page, counted per page: the home page's FAQ does not use up the page's.
    expect(bad(doc, [{ op: "add_element", page: "about", type: "faq", settings: {} }])[0].code).toBe("too_many")
    // Placed among the page's own elements only.
    const placed = ok(doc, [{ ...el, page: "about", id: "about_banner", at: { before: "about_faq" } }]).doc
    expect(placed.pages![0].elements.map((e) => e.id)).toEqual(["about_story", "about_banner", "about_faq"])
    expect(bad(doc, [{ ...el, page: "about", at: { after: "hero" } }])[0]).toMatchObject({
      code: "unknown_id",
      message: expect.stringContaining('page "about"'),
    })
  })

  it("lets every element operation reach an element on a page, touching nothing else", () => {
    const doc = withAbout()
    const { doc: next, changed_ids } = ok(doc, [
      { op: "update_settings", id: "about_story", set: { title: "Who we are" } },
      { op: "insert_item", id: "about_faq", key: "items", item: { question: "Where?", answer: "Here." } },
      { op: "move_element", id: "about_faq", at: { index: 0 } },
      { op: "set_hidden", id: "about_story", hidden: true },
    ])
    expect(changed_ids.sort()).toEqual(["about_faq", "about_story"])
    expect(next.regions).toEqual(doc.regions)
    expect(next.brand).toEqual(doc.brand)
    expect(next.pages![0]).toEqual({
      id: "about",
      slug: "about-us",
      title: "About us",
      elements: [
        { id: "about_faq", type: "faq", settings: { heading: "Questions", items: [{ question: "Where?", answer: "Here." }] } },
        {
          id: "about_story",
          type: "text_with_image",
          hidden: true,
          settings: { title: "Who we are", image_url: "/media/story.jpg", cta_link: "/store" },
        },
      ],
    })
    const removed = ok(next, [{ op: "remove_element", id: "about_faq" }]).doc
    expect(removed.pages![0].elements.map((e) => e.id)).toEqual(["about_story"])
    expect(removed.regions).toEqual(doc.regions)
    // A bad value on a page element is refused with the path of what was sent.
    expect(bad(doc, [{ op: "update_settings", id: "about_story", set: { cta_link: "javascript:alert(1)" } }])[0]).toMatchObject({
      path: "ops[0].set.cta_link",
    })
  })

  it("changes only the page fields it names", () => {
    const doc = withAbout()
    const next = ok(doc, [
      { op: "update_page", id: "about", set: { title: "About", seo: { description: "Who we are" } } },
    ]).doc
    expect(next.pages![0]).toEqual({ ...doc.pages![0], title: "About", seo: { description: "Who we are" } })
    expect(ok(next, [{ op: "update_page", id: "about", unset: ["seo"] }]).doc.pages![0]).toEqual({
      ...doc.pages![0],
      title: "About",
    })
    expect(bad(doc, [{ op: "update_page", id: "about", set: { id: "x" } }])[0].code).toBe("unknown_key")
    expect(bad(doc, [{ op: "update_page", id: "about", set: { elements: [] } }])[0].code).toBe("unknown_key")
    expect(bad(doc, [{ op: "update_page", id: "about", unset: ["title"] }])[0].code).toBe("unknown_key")
    expect(bad(doc, [{ op: "update_page", id: "about", set: { slug: "cart" } }])[0]).toMatchObject({
      code: "reserved_slug",
      path: "ops[0].set.slug",
    })
    expect(bad(doc, [{ op: "update_page", id: "about", set: {} }])[0].code).toBe("empty_change")
    expect(bad(doc, [{ op: "update_page", id: "hero", set: { title: "x" } }])[0].code).toBe("unknown_page")
    const two = ok(doc, [{ op: "add_page", id: "care", slug: "care", title: "Care" }]).doc
    expect(bad(two, [{ op: "update_page", id: "care", set: { slug: "about-us" } }])[0]).toMatchObject({
      code: "duplicate_slug",
      path: "ops[0].set.slug",
    })
    // An element operation aimed at a page says so.
    expect(bad(doc, [{ op: "update_settings", id: "about", set: { title: "x" } }])[0].message).toContain("is a page")
  })

  it("moves and removes a page; removing takes exactly that page and its elements", () => {
    let doc = withAbout()
    doc = ok(doc, [
      { op: "add_page", id: "care", slug: "care", title: "Care" },
      { op: "add_element", page: "care", type: "faq", id: "care_faq", settings: {} },
    ]).doc
    const moved = ok(doc, [{ op: "move_page", id: "care", index: 0 }]).doc
    expect(moved.pages!.map((p) => p.id)).toEqual(["care", "about"])
    expect(moved.pages![1]).toEqual(doc.pages![0])
    expect(bad(doc, [{ op: "move_page", id: "care", index: 2 }])[0].code).toBe("out_of_range")

    const { doc: next, changed_ids } = ok(doc, [{ op: "remove_page", id: "about" }])
    expect(next.pages).toEqual([doc.pages![1]])
    expect(changed_ids.sort()).toEqual(["about", "about_faq", "about_story"])
    expect(next.regions).toEqual(doc.regions)
    expect(bad(doc, [{ op: "remove_page", id: "ghost" }])[0].code).toBe("unknown_page")
  })

  it("accepts page:<id> links only to pages that exist, and refuses to strand one", () => {
    const doc = withAbout()
    const linked = ok(doc, [
      { op: "set_nav_links", links: [{ label: "About", href: "page:about", children: [{ label: "Us", href: "page:about" }] }] },
      { op: "update_settings", id: "hero", set: { cta_link: "page:about" } },
    ]).doc
    const ghost = bad(doc, [{ op: "set_nav_links", links: [{ label: "X", href: "page:ghost" }] }])[0]
    expect(ghost).toMatchObject({ code: "unknown_page", path: "regions.header[0].settings.links[0].href" })
    expect(ghost.expected).toContain("about")
    expect(bad(emptyShell(), [{ op: "update_settings", id: "hero", set: { cta_link: "page:about" } }])[0].code).toBe("unknown_page")
    // Not a link scheme anyone can abuse: only a well-formed id follows it.
    for (const href of ["page:", "page:About", "page:a b", "page://x", "page:javascript:alert(1)"]) {
      expect([href, bad(doc, [{ op: "update_settings", id: "hero", set: { cta_link: href } }]).length > 0]).toEqual([href, true])
    }
    // Removing a page that is still linked is refused whole…
    const stranded = bad(linked, [{ op: "remove_page", id: "about" }])
    expect(stranded.map((e) => e.code)).toEqual(["unknown_page", "unknown_page", "unknown_page"])
    // …and accepted when the same call repoints the links.
    const cleaned = ok(linked, [
      { op: "set_nav_links", links: [] },
      { op: "update_settings", id: "hero", set: { cta_link: "/store" } },
      { op: "remove_page", id: "about" },
    ]).doc
    expect(cleaned.pages).toEqual([])
  })

  it("is refused whole when one page operation among good ones is wrong", () => {
    const doc = withAbout()
    bad(doc, [
      { op: "update_page", id: "about", set: { title: "Changed" } },
      { op: "add_page", slug: "new-one", title: "New" },
      { op: "add_page", slug: "checkout", title: "Nope" },
    ])
    expect(doc.pages![0].title).toBe("About us")
  })

  it("validateShell refuses a hand-made bad page", () => {
    const doc = withAbout()
    const codes = (change: (d: any) => void) => {
      const copy: any = clone(doc)
      change(copy)
      return validateShell(copy).errors.map((e) => e.code)
    }
    expect(codes((d) => (d.pages[0].html = "<p>"))).toEqual(["unknown_key"])
    expect(codes((d) => (d.pages[0].slug = "cart"))).toEqual(["reserved_slug"])
    expect(codes((d) => d.pages.push({ ...d.pages[0], id: "other" }))).toEqual(
      expect.arrayContaining(["duplicate_slug", "duplicate_id"])
    )
    expect(codes((d) => (d.pages[0].id = "hero"))).toEqual(["duplicate_id"])
    expect(codes((d) => d.pages[0].elements.push({ id: "h2", type: "site_header", settings: {} }))).toEqual(["wrong_region"])
    expect(codes((d) => (d.pages[0].elements = "x"))).toEqual(["invalid_type"])
    expect(codes((d) => (d.pages = Array.from({ length: MAX_PAGES + 1 }, (_, n) => ({ id: `p${n}`, slug: `p${n}`, title: "T", elements: [] }))))).toEqual(["too_big"])
    expect(codes((d) => (d.pages = {}))).toEqual(["invalid_type"])
  })
})

describe("the old-theme view and the storefront view of pages", () => {
  const doc = ok(withAbout(), [
    { op: "add_page", id: "secret", slug: "secret", title: "Secret", hidden: true },
    { op: "add_element", page: "secret", type: "faq", id: "secret_faq", settings: {} },
    { op: "set_nav_links", links: [{ label: "About", href: "page:about" }, { label: "Secret", href: "page:secret" }, { label: "Shop", href: "/store" }] },
    { op: "update_settings", id: "about_story", set: { cta_link: "page:about" } },
    { op: "set_hidden", id: "about_faq", hidden: true },
    { op: "add_element", region: "home", type: "featured_products", id: "picks", at: { after: "hero" }, settings: SAMPLE_SETTINGS.featured_products },
  ]).doc

  it("writes page links into the old theme as real addresses, and a hidden page's link as home", () => {
    const theme = toLegacyTheme(doc)
    expect(theme.navigation.links).toEqual([
      { label: "About", href: "/pages/about-us" },
      { label: "Secret", href: "/" },
      { label: "Shop", href: "/store" },
    ])
    expect(JSON.stringify(theme)).not.toContain("page:")
    // The document itself still holds the page id, not the address.
    expect(doc.regions.header[0].settings.links).toEqual(expect.arrayContaining([{ label: "About", href: "page:about" }]))
    // A renamed address follows.
    const renamed = ok(doc, [{ op: "update_page", id: "about", set: { slug: "our-house" } }]).doc
    expect(toLegacyTheme(renamed).navigation.links[0].href).toBe("/pages/our-house")
  })

  it("gives a shell-aware storefront the visible home list and visible pages only", () => {
    const view = toStorefrontShell(doc)
    expect(view.home.map((e) => e.id)).toEqual(doc.regions.home.filter((e) => !e.hidden).map((e) => e.id))
    expect(view.home.map((e) => e.id)).toContain("picks")
    expect(view.pages).toEqual([
      {
        id: "about",
        slug: "about-us",
        title: "About us",
        elements: [
          {
            id: "about_story",
            type: "text_with_image",
            settings: { title: "Our story", image_url: "/media/story.jpg", cta_link: "/pages/about-us" },
            // The same settings where the old components look for them.
            legacy_theme: {
              home_sections: {
                text_with_image: { title: "Our story", image_url: "/media/story.jpg", cta_link: "/pages/about-us" },
              },
            },
          },
        ],
      },
    ])
    // Each element's old-theme piece is exactly what the whole-theme view writes for it.
    const whole = toLegacyTheme(doc)
    const hero = view.home.find((e) => e.id === "hero")!
    expect(hero.legacy_theme.hero).toEqual(whole.hero)
    expect(view.home.find((e) => e.id === "picks")!.legacy_theme).toEqual({})
    expect(JSON.stringify(view)).not.toContain("secret")
  })

  it("says which parts today's storefront cannot draw", () => {
    expect(legacyGaps(doc).map((g) => [g.id, g.type])).toEqual([
      ["picks", "featured_products"],
      ["about", "page"],
    ])
  })

  it("never reads the storefront view back in as part of the old theme", () => {
    const theme = { ...toLegacyTheme(doc), shell: toStorefrontShell(doc) }
    const { doc: back, notes } = convertLegacyTheme(theme)
    expect(back.legacy_extras?.shell).toBeUndefined()
    expect(back.pages).toBeUndefined()
    expect(notes).toEqual([])
    expect(toLegacyTheme(back)).toEqual(toLegacyTheme(doc))
  })
})

describe("references to the store's real media and catalogue", () => {
  const doc = ok(withAbout(), [
    { op: "set_brand", set: { "identity.logo_url": "/media/logo.png", "identity.favicon_url": "/media/fav.png" } },
    { op: "update_settings", id: "hero", set: { background_image_url: "https://cdn.example.com/hero.jpg" } },
    { op: "add_element", region: "home", type: "featured_products", id: "picks", settings: SAMPLE_SETTINGS.featured_products },
    { op: "add_element", page: "about", type: "free_layout", id: "about_free", settings: SAMPLE_SETTINGS.free_layout },
    { op: "add_element", page: "about", type: "featured_products", id: "about_picks", settings: { product_handles: ["indigo-stole"] } },
  ]).doc

  it("finds every image, product and collection the document points at, with its path", () => {
    const refs = collectRefs(doc)
    const of = (kind: string) => refs.filter((r) => r.kind === kind).map((r) => `${r.path}=${r.value}`)
    expect(of("media")).toEqual(
      expect.arrayContaining([
        "brand.identity.logo_url=/media/logo.png",
        "brand.identity.favicon_url=/media/fav.png",
        `regions.home[${doc.regions.home.findIndex((e) => e.id === "hero")}].settings.background_image_url=https://cdn.example.com/hero.jpg`,
        "pages[0].elements[0].settings.image_url=/media/story.jpg",
      ])
    )
    const home = doc.regions.home.findIndex((e) => e.id === "picks")
    expect(of("product")).toEqual([
      `regions.home[${home}].settings.product_handles[0]=indigo-stole`,
      `regions.home[${home}].settings.product_handles[1]=madder-shawl`,
      "pages[0].elements[3].settings.product_handles[0]=indigo-stole",
    ])
    expect(of("collection")).toEqual([`regions.home[${home}].settings.collection_handle=autumn`])
    // Every path really leads to that value.
    for (const ref of refs) {
      let at: any = doc
      for (const key of ref.segments) at = at[key as any]
      expect([ref.path, at]).toEqual([ref.path, ref.value])
    }
  })

  it("finds the image inside a free layout, however deep, and not its text", () => {
    const refs = collectRefs(doc).filter((r) => r.path.startsWith("pages[0].elements[2]"))
    const images: string[] = []
    const visit = (node: any) => {
      if (node?.kind === "image") images.push(node.url)
      for (const child of node?.children ?? []) visit(child)
    }
    visit((SAMPLE_SETTINGS.free_layout as any).root)
    expect(images.length).toBeGreaterThan(0)
    expect(refs.filter((r) => r.kind === "media").map((r) => r.value)).toEqual(images)
  })

  it("knows every image setting of every element: none can slip past the check", () => {
    // Independent count: string leaves of each sample whose key names an image.
    const isImageKey = (key: string, type: string, holder: any) =>
      /(^|_)image_url$|^avatar_url$/.test(key) || (type === "free_layout" && key === "url" && holder.kind === "image")
    for (const type of ELEMENT_TYPES) {
      const expected: string[] = []
      const visit = (value: any) => {
        if (Array.isArray(value)) return value.forEach(visit)
        if (!value || typeof value !== "object") return
        for (const key of Object.keys(value)) {
          if (typeof value[key] === "string" && isImageKey(key, type, value)) expected.push(value[key])
          else visit(value[key])
        }
      }
      visit(SAMPLE_SETTINGS[type])
      const probe: any = { regions: { [ELEMENT_CATALOGUE[type].regions[0]]: [{ id: "x", type, settings: SAMPLE_SETTINGS[type] }] } }
      const found = collectRefs(probe).filter((r) => r.kind === "media").map((r) => r.value)
      expect([type, found.sort()]).toEqual([type, expected.sort()])
    }
  })

  it("refuses an image, product or collection the store does not have, naming the place and the tool to call", () => {
    const known = {
      media: ["/media/logo.png", "/media/fav.png", "/media/story.jpg", "https://cdn.example.com/hero.jpg"],
      products: ["indigo-stole", "madder-shawl"],
      collections: ["autumn"],
    }
    // Everything the fixture theme and free-layout sample use is "in the store" for this test.
    const all = collectRefs(doc)
    const everything = {
      media: all.filter((r) => r.kind === "media").map((r) => r.value),
      products: known.products,
      collections: known.collections,
    }
    expect(validateRefs(doc, everything)).toEqual([])

    const foreign = ok(doc, [
      { op: "update_settings", id: "hero", set: { background_image_url: "https://images.example.org/stock-photo.jpg" } },
      { op: "update_settings", id: "about_picks", set: { product_handles: ["indigo-stole", "made-up-product"] } },
      { op: "update_settings", id: "picks", set: { collection_handle: "no-such-collection" } },
      { op: "set_brand", set: { "identity.logo_url": "/media/invented-logo.png" } },
    ]).doc
    const errors = validateRefs(foreign, everything)
    expect(errors.map((e) => [e.code, e.path, e.got])).toEqual([
      ["unknown_media", "brand.identity.logo_url", '"/media/invented-logo.png"'],
      ["unknown_media", expect.stringMatching(/^regions\.home\[\d+\]\.settings\.background_image_url$/), '"https://images.example.org/stock-photo.jpg"'],
      ["unknown_collection", expect.stringMatching(/settings\.collection_handle$/), '"no-such-collection"'],
      ["unknown_product", "pages[0].elements[3].settings.product_handles[1]", '"made-up-product"'],
    ])
    expect(errors[0].message).toContain("list_storefront_media")
    expect(errors[3].message).toContain("list_storefront_products")
    expect(errors[2].message).toContain("list_storefront_collections")

    // A kind the caller gives no list for is not checked; an empty list refuses all of that kind.
    expect(validateRefs(foreign, { products: known.products }).map((e) => e.code)).toEqual(["unknown_product"])
    expect(validateRefs(doc, { media: [] }).length).toBe(everything.media.length)
    // Near misses are misses: a different host, a query string, a different case.
    const near = validateRefs(doc, { media: everything.media.map((u) => (u === "/media/logo.png" ? "/media/Logo.png" : u)) })
    expect(near.map((e) => e.path)).toEqual(["brand.identity.logo_url"])
  })

  it("does not judge again what was already in the store before the change", () => {
    const before = ok(doc, [
      { op: "update_settings", id: "hero", set: { background_image_url: "https://old-host.example.com/legacy.jpg" } },
    ]).doc
    const after = ok(before, [
      { op: "update_settings", id: "hero", set: { title: "New title" } },
      { op: "set_brand", set: { "identity.logo_url": "/media/invented-logo.png" } },
    ]).doc
    const media = collectRefs(doc).filter((r) => r.kind === "media").map((r) => r.value)
    // Without the earlier document, both are refused…
    expect(validateRefs(after, { media }).map((e) => e.got)).toEqual([
      '"/media/invented-logo.png"',
      '"https://old-host.example.com/legacy.jpg"',
    ])
    // …with it, only what the change added.
    expect(validateRefs(after, { media }, { already_in: before }).map((e) => e.got)).toEqual(['"/media/invented-logo.png"'])
    // The same foreign URL used for a DIFFERENT kind is still new.
    expect(validateRefs(after, { media, products: [] }, { already_in: emptyShell() }).length).toBeGreaterThan(1)
  })

  it("is part of saving a version: a change that adds a foreign image makes no version", () => {
    const first = firstVersion(doc, { author: "admin", now: "2026-01-01T00:00:00.000Z" })
    if (!first.ok) throw new Error("fixture")
    const known = { media: ["/media/new-hero.jpg"], products: ["indigo-stole"], collections: [] }
    const save = (ops: unknown[]) =>
      nextVersion(first.version, { based_on: 1, ops, author: "assistant", now: "2026-01-02T00:00:00.000Z", known })
    const refused = save([
      { op: "update_settings", id: "hero", set: { title: "Fine" } },
      { op: "update_settings", id: "hero", set: { background_image_url: "https://images.example.org/stock.jpg" } },
    ])
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.errors.map((e) => e.code)).toEqual(["unknown_media"])
    // What the store already showed is left alone; a real image is accepted.
    const accepted = save([{ op: "update_settings", id: "hero", set: { background_image_url: "/media/new-hero.jpg" } }])
    expect(accepted.ok).toBe(true)
  })

  it("refuses a handle that is not shaped like one", () => {
    const base = fromLegacyTheme(FULL_THEME)
    for (const handle of ["Indigo Stole", "a/b", "<b>", "../x", "", "x".repeat(201)]) {
      const errors = bad(base, [
        { op: "add_element", region: "home", type: "featured_products", settings: { product_handles: [handle] } },
      ])
      expect([handle, errors[0].path]).toEqual([handle, "ops[0].settings.product_handles[0]"])
    }
  })
})

describe("describeCatalogue: pages, picking and reading", () => {
  const described = describeCatalogue({ elements: ["hero", "featured_products"] })

  it("marks every reference setting so a model knows to pick, not invent", () => {
    expect(described.elements.hero.settings.properties.background_image_url.ref).toBe("media")
    expect(described.elements.hero.settings.properties.cta_link.ref).toBe("link")
    expect(described.elements.featured_products.settings.properties.product_handles.items.ref).toBe("product")
    expect(described.elements.featured_products.settings.properties.collection_handle.ref).toBe("collection")
    expect(described.brand_tokens["identity.logo_url"].value.ref).toBe("media")
    expect(described.elements.featured_products.drawn_by_storefront).toBe(false)
  })

  it("describes pages and the read tools, from the same constants as the checks", () => {
    expect(described.pages.max_pages).toBe(MAX_PAGES)
    expect(described.pages.reserved_slugs).toEqual([...RESERVED_PAGE_SLUGS])
    expect(described.pages.element_types).toEqual(PAGE_ELEMENT_TYPES)
    for (const type of ELEMENT_TYPES) {
      expect([type, described.elements[type].allowed_on_pages]).toEqual([type, PAGE_ELEMENT_TYPES.includes(type)])
    }
    expect(Object.keys(described.read_tools)).toEqual([
      "get_storefront_shell",
      "list_storefront_media",
      "list_storefront_products",
      "describe_storefront_styles",
      "list_storefront_collections",
    ])
    expect(described.how_it_works.join(" ")).toMatch(/never invented/)
    expect(described.operations.add_element.shape.properties.page).toBeDefined()
  })
})

/* ── seeded run: page operations mixed with element operations ───────────── */

const everyElement = (doc: ShellDoc): Array<{ list: string; el: ShellElement }> => [
  ...SHELL_REGIONS.flatMap((r) => doc.regions[r].map((el) => ({ list: `region:${r}`, el }))),
  ...(doc.pages ?? []).flatMap((p) => p.elements.map((el) => ({ list: `page:${p.id}`, el }))),
]

describe("random page operations (seeded)", () => {
  it("1500 sequences keep every promise", () => {
    const SLUGS = ["about", "our-story", "care", "size-guide", "press", "cart", "Bad Slug", "stockists"]
    const accepted: Record<string, number> = {}
    const refused: Record<string, number> = {}
    let calls = 0

    for (let seed = 1; seed <= 1500; seed++) {
      const r = prng(seed * 104729)
      let doc = fromLegacyTheme(seed % 3 === 0 ? FULL_THEME : {})
      // Most stores in the run start with pages, so page operations have something to hit.
      if (seed % 4 !== 0) {
        doc = applyOps(doc, [
          { op: "add_page", id: "press", slug: "press", title: "Press" },
          { op: "add_page", id: "care", slug: "care", title: "Care" },
          { op: "add_element", page: "care", type: "faq", id: "care_faq", settings: {} },
        ]).doc
      }

      for (let call = 0; call < 6; call++) {
        const label = `seed ${seed} call ${call}`
        const pages = doc.pages ?? []
        const pageIds = pages.map((p) => p.id)
        const onPages = pages.flatMap((p) => p.elements)
        const anyPage = () => (pageIds.length && r.chance(0.92) ? r.pick(pageIds) : r.pick(["ghost", "hero"]))
        const make = (): any => {
          switch (r.pick(["add_page", "add_page", "update_page", "update_page", "move_page", "remove_page", "add_on_page", "add_on_page", "update_el", "move_el", "remove_el", "link"])) {
            case "add_page": {
              const op: any = { op: "add_page", slug: r.pick(SLUGS), title: r.chance(0.95) ? "A page" : "<i>x</i>" }
              if (r.chance(0.3)) op.id = r.chance(0.85) ? `p${r.int(100000)}` : r.pick(["hero", ...pageIds, "x"])
              if (r.chance(0.2)) op.hidden = r.chance(0.5)
              if (r.chance(0.2)) op.index = r.int(pages.length + 2)
              return op
            }
            case "update_page": {
              const set: any = {}
              if (r.chance(0.9)) set.title = "Renamed"
              if (r.chance(0.15)) set.slug = r.pick(SLUGS)
              if (r.chance(0.2)) set.hidden = r.chance(0.5)
              if (r.chance(0.05)) set.elements = []
              return { op: "update_page", id: anyPage(), set }
            }
            case "move_page":
              return { op: "move_page", id: anyPage(), index: r.int(pages.length + (r.chance(0.1) ? 2 : 0) || 1) }
            case "remove_page":
              return { op: "remove_page", id: anyPage() }
            case "add_on_page": {
              const type = r.chance(0.9) ? r.pick(PAGE_ELEMENT_TYPES) : r.pick(ELEMENT_TYPES)
              const op: any = { op: "add_element", page: anyPage(), type, settings: clone(SAMPLE_SETTINGS[type]) }
              if (r.chance(0.3)) op.id = `e${r.int(100000)}`
              if (r.chance(0.05)) op.region = "home"
              return op
            }
            case "update_el": {
              const el = onPages.length && r.chance(0.8) ? r.pick(onPages) : r.pick(everyElement(doc)).el
              return { op: "set_hidden", id: el.id, hidden: r.chance(0.5) }
            }
            case "move_el": {
              const el = onPages.length && r.chance(0.8) ? r.pick(onPages) : r.pick(everyElement(doc)).el
              return { op: "move_element", id: el.id, at: { index: 0 } }
            }
            case "remove_el": {
              const el = onPages.length && r.chance(0.9) ? r.pick(onPages) : r.pick(everyElement(doc)).el
              return { op: "remove_element", id: el.id }
            }
            default:
              return { op: "update_settings", id: "hero", set: { cta_link: `page:${anyPage()}` } }
          }
        }
        const ops = Array.from({ length: 1 + r.int(3) }, make)
        const sent = JSON.stringify(ops)
        const before = clone(doc)
        const result = applyOps(doc, ops)
        calls++

        expect([label, doc]).toEqual([label, before])
        expect([label, JSON.stringify(ops)]).toEqual([label, sent])
        expect([label, validateShell(result.doc).errors]).toEqual([label, []])

        if (result.errors.length) {
          expect(result.doc).toBe(doc)
          expect(result.changed_ids).toEqual([])
          for (const e of result.errors) refused[e.code] = (refused[e.code] ?? 0) + 1
          continue
        }
        const after = result.doc

        // One namespace: no id is used twice across elements and pages.
        const ids = [...everyElement(after).map((x) => x.el.id), ...(after.pages ?? []).map((p) => p.id)]
        expect([label, new Set(ids).size]).toEqual([label, ids.length])
        // No two pages share an address.
        const slugs = (after.pages ?? []).map((p) => p.slug)
        expect([label, new Set(slugs).size]).toEqual([label, slugs.length])

        const named = new Set<string>(ops.map((o: any) => o.id).filter(Boolean))
        const removedPages = new Set(ops.filter((o: any) => o.op === "remove_page").map((o: any) => o.id))
        const wasIn = new Map(everyElement(before).map((x) => [x.el.id, x]))
        const isIn = new Map(everyElement(after).map((x) => [x.el.id, x]))
        for (const [id, was] of wasIn) {
          const now = isIn.get(id)
          const pageGone = was.list.startsWith("page:") && removedPages.has(was.list.slice(5))
          if (named.has(id) || pageGone) continue
          // An element nobody named is exactly as it was, in the list it was in.
          expect([label, id, now]).toEqual([label, id, was])
        }
        // An element never moves from one list to another.
        for (const [id, now] of isIn) {
          const was = wasIn.get(id)
          // (An id freed by a remove in the same call may be made again elsewhere.)
          if (was && !named.has(id)) expect([label, id, now.list]).toEqual([label, id, was.list])
        }
        // A page nobody named keeps its own fields.
        for (const page of before.pages ?? []) {
          if (named.has(page.id)) continue
          const now = (after.pages ?? []).find((p) => p.id === page.id)
          expect([label, page.id, now && { ...now, elements: 0 }]).toEqual([label, page.id, { ...page, elements: 0 }])
        }
        expect([label, after.brand]).toEqual([label, before.brand])

        for (const op of ops) {
          const key = op.op === "add_element" ? "add_element(page)" : op.op
          accepted[key] = (accepted[key] ?? 0) + 1
        }
        doc = after
      }
    }

    expect(calls).toBe(9000)
    for (const name of ["add_page", "update_page", "move_page", "remove_page", "add_element(page)", "remove_element", "move_element"]) {
      expect([name, (accepted[name] ?? 0) > 100]).toEqual([name, true])
    }
    for (const code of ["invalid_slug", "reserved_slug", "duplicate_slug", "duplicate_id", "unknown_page", "wrong_region", "invalid_place", "too_many", "unknown_key", "invalid_text"]) {
      expect([code, (refused[code] ?? 0) > 0]).toEqual([code, true])
    }
  })
})
