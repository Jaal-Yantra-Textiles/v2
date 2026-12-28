import {
  MAX_STYLE_VALUES,
  ShellDoc,
  applyOps,
  contrastRatio,
  describeCatalogue,
  describeStorefrontStyles,
  describeStyles,
  emptyShell,
  fromLegacyTheme,
  nearestPassing,
  toLegacyTheme,
  toStorefrontShell,
  validateShell,
  validateStyles,
} from "../index"
import { FULL_THEME } from "./shell-fixtures"

const full = (): ShellDoc => fromLegacyTheme(FULL_THEME)

const ok = (doc: ShellDoc, ops: unknown[]) => {
  const result = applyOps(doc, ops)
  expect(result.errors).toEqual([])
  expect(validateShell(result.doc)).toEqual({ ok: true, errors: [] })
  return result.doc
}

const refused = (doc: ShellDoc, ops: unknown[]) => {
  const result = applyOps(doc, ops)
  expect(result.errors.length).toBeGreaterThan(0)
  // Refusal never changes the document.
  expect(result.doc).toBe(doc)
  return result.errors
}

describe("styles: set_style", () => {
  it("saves store-wide tokens and component overrides, addressed scope.key", () => {
    const doc = ok(emptyShell(), [
      {
        op: "set_style",
        set: {
          "palette.background": "#f7f4ef",
          "palette.text": "#1f1a1c",
          "type.h1_size": "4.5rem",
          "shape.radius_button": "0px",
          "header.background": "surface",
          "header.sticky": true,
          "cart.heading": "Your bag",
          "product_gallery.layout": "stack",
          "footer.columns": 3,
        },
      },
    ])
    expect(doc.styles!.values).toEqual({
      palette: { background: "#f7f4ef", text: "#1f1a1c" },
      type: { h1_size: "4.5rem" },
      shape: { radius_button: "0px" },
      header: { background: "surface", sticky: true },
      cart: { heading: "Your bag" },
      product_gallery: { layout: "stack" },
      footer: { columns: 3 },
    })
  })

  it("unset removes a value and leaves no empty scopes or styles behind", () => {
    const one = ok(emptyShell(), [{ op: "set_style", set: { "header.sticky": true } }])
    const back = ok(one, [{ op: "set_style", unset: ["header.sticky"] }])
    expect(back.styles).toBeUndefined()
    expect(validateShell(back).ok).toBe(true)
  })

  it.each([
    ["an unknown scope", { "hero_glow.colour": "#ffffff" }, "unknown_style"],
    ["an unknown key on a real component", { "header.z_index": 9 }, "unknown_style"],
    ["a CSS expression as a colour", { "header.background": "red; background:url(https://evil.test/x)" }, "invalid"],
    ["url() as a colour", { "palette.surface": "url(https://evil.test/a.png)" }, "invalid"],
    ["a named CSS colour", { "palette.surface": "rebeccapurple" }, "invalid"],
    ["a length out of range", { "type.h1_size": "9999px" }, "invalid"],
    ["a negative length", { "shape.radius_card": "-4px" }, "invalid"],
    ["a viewport length where px/rem are asked", { "type.body_size": "2vw" }, "invalid"],
    ["calc()", { "shape.border_width": "calc(1px + 100vw)" }, "invalid"],
    ["HTML in a text style", { "cart.heading": "<img src=x onerror=alert(1)>" }, "invalid"],
    ["a word outside the list", { "image.filter": "blur(20px)" }, "invalid"],
    ["a column count out of range", { "footer.columns": 12 }, "invalid|too_big"],
    ["the prototype key", { "__proto__.polluted": true }, "unknown_style"],
  ])("refuses %s", (_label, set, code) => {
    const errors = refused(emptyShell(), [{ op: "set_style", set }])
    expect(errors[0].code).toMatch(new RegExp(code))
    expect(({} as any).polluted).toBeUndefined()
  })

  it("names the known keys of a real scope when a key is wrong", () => {
    const [e] = refused(emptyShell(), [{ op: "set_style", set: { "header.colour": "#000000" } }])
    expect(e.expected).toMatch(/header\.background/)
  })

  it("refuses a path that is both set and unset, and an empty change", () => {
    expect(
      refused(emptyShell(), [{ op: "set_style", set: { "header.sticky": true }, unset: ["header.sticky"] }])[0].code
    ).toBe("set_and_unset")
    expect(refused(emptyShell(), [{ op: "set_style" }])[0].code).toBe("empty_change")
  })
})

describe("styles: contrast", () => {
  it("refuses unreadable body text with the ratio and a nearer colour that passes", () => {
    const [e] = refused(emptyShell(), [
      { op: "set_style", set: { "palette.background": "#ffffff", "palette.text": "#cccccc" } },
    ])
    expect(e.code).toBe("low_contrast")
    expect(e.path).toBe("styles.palette.text")
    expect(e.got).toMatch(/1\.6\d:1/)
    const suggestion = /nearest colour that passes is (#[0-9a-f]{6})/.exec(e.message)![1]
    expect(contrastRatio(suggestion, "#ffffff")).toBeGreaterThanOrEqual(4.5)
  })

  it("judges the result of the whole call, so a fix in the same call passes", () => {
    const doc = ok(emptyShell(), [
      { op: "set_style", set: { "palette.background": "#1f1a1c" } },
      { op: "set_style", set: { "palette.text": "#f7f4ef" } },
    ])
    expect(doc.styles!.values!.palette).toEqual({ background: "#1f1a1c", text: "#f7f4ef" })
  })

  it("refuses a pale button with white text, following the role it names", () => {
    const [e] = refused(emptyShell(), [{ op: "set_style", set: { "palette.primary": "#e9d8ee" } }])
    expect(e.path).toBe("styles.palette.on_primary")
    const fixed = ok(emptyShell(), [
      { op: "set_style", set: { "palette.primary": "#e9d8ee", "palette.on_primary": "#2f2233" } },
    ])
    expect(fixed.styles!.values!.palette.primary).toBe("#e9d8ee")
  })

  it("refuses unreadable header text on a header background", () => {
    const [e] = refused(emptyShell(), [
      { op: "set_style", set: { "header.background": "#5b3462", "header.text": "#4a2a52" } },
    ])
    expect(e.path).toBe("styles.header.text")
  })

  it("never refuses a store for brand colours it already had before styles", () => {
    const doc = emptyShell()
    doc.brand.colors = { text: "#dddddd", background: "#ffffff" }
    expect(validateShell(doc).ok).toBe(true)
    ok(doc, [{ op: "set_style", set: { "header.sticky": true, "type.h1_size": "48px" } }])
  })

  it("refuses a later brand change that makes styled text unreadable", () => {
    const styled = ok(emptyShell(), [
      { op: "set_style", set: { "header.text": "#ffffff", "header.background": "primary" } },
    ])
    // header.background names `primary`: a pale brand primary now breaks it.
    const errors = refused(styled, [{ op: "set_brand", set: { "colors.primary": "#f3ecf5" } }])
    expect(errors.some((e) => e.code === "low_contrast")).toBe(true)
  })

  it("nearestPassing always returns a colour that passes", () => {
    for (const [fg, bg] of [
      ["#777777", "#ffffff"],
      ["#888888", "#000000"],
      ["#b9779a", "#f7f4ef"],
      ["#ffffff", "#ffff00"],
    ]) {
      expect(contrastRatio(nearestPassing(fg, bg), bg)).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe("styles: drawing switch", () => {
  it("is classic until set, and setting classic again removes it", () => {
    const shell = ok(emptyShell(), [{ op: "set_drawing", drawing: "shell" }])
    expect(shell.styles).toEqual({ drawing: "shell" })
    const back = ok(shell, [{ op: "set_drawing", drawing: "classic" }])
    expect(back.styles).toBeUndefined()
  })

  it("refuses any other drawing", () => {
    refused(emptyShell(), [{ op: "set_drawing", drawing: "react" }])
  })
})

describe("styles: what the storefront receives", () => {
  it("a store without styles gets exactly what it got before", () => {
    const doc = full()
    expect(doc.styles).toBeUndefined()
    expect("styles" in toStorefrontShell(doc)).toBe(false)
  })

  it("a styled store gets its drawing, values and every colour role resolved", () => {
    const doc = full()
    doc.brand.colors = { ...doc.brand.colors, primary: "#5b3462" }
    const styled = ok(doc, [
      { op: "set_style", set: { "palette.background": "#f7f4ef", "palette.text": "#1f1a1c", "header.background": "surface" } },
      { op: "set_drawing", drawing: "shell" },
    ])
    const out = toStorefrontShell(styled).styles!
    expect(out.drawing).toBe("shell")
    expect(out.values.header).toEqual({ background: "surface" })
    // styles first, brand colours second, defaults last
    expect(out.palette.background).toBe("#f7f4ef")
    expect(out.palette.primary).toBe("#5b3462")
    expect(out.palette.sale).toMatch(/^#[0-9a-f]{6}$/)
  })

  it("the old-theme view is untouched by styles (classic stores draw the same)", () => {
    const doc = full()
    const styled = ok(doc, [
      { op: "set_style", set: { "header.sticky": true } },
      { op: "set_drawing", drawing: "shell" },
    ])
    expect(toLegacyTheme(styled)).toEqual(toLegacyTheme(doc))
  })
})

describe("styles: whole-document checks", () => {
  it("refuses unknown keys, a bad drawing and too many values", () => {
    expect(validateStyles({ css: "body{}" })[0].code).toBe("unknown_key")
    expect(validateStyles({ drawing: "react" })[0].code).toBe("invalid_value")
    const many: Record<string, Record<string, unknown>> = {}
    // Every real path at once is under the cap; the cap is checked by count.
    let n = 0
    for (const scope of ["header", "footer", "cart", "nav", "page", "account"]) many[scope] = {}
    while (n <= MAX_STYLE_VALUES) {
      many.header[`k${n}`] = 1
      n++
    }
    const errors = validateStyles({ values: many })
    expect(errors.some((e) => e.code === "too_many")).toBe(true)
  })

  it("a stored document with a bad style is refused by validateShell", () => {
    const doc: any = emptyShell()
    doc.styles = { values: { header: { background: "javascript:alert(1)" } } }
    expect(validateShell(doc).ok).toBe(false)
  })
})

describe("styles: description for a model", () => {
  it("lists every scope and says nothing is drawn yet", () => {
    const d = describeStyles()
    expect(Object.keys(d.tokens)).toEqual(
      expect.arrayContaining(["palette", "type", "space", "shape", "shadow", "button_primary", "link", "image"])
    )
    expect(Object.keys(d.components)).toEqual(
      expect.arrayContaining(["header", "logo", "nav", "footer", "cart", "cart_drawer", "product_gallery", "product_info", "checkout", "empty_state", "loading"])
    )
    expect(d.how_it_works.join(" ")).toMatch(/drawn ONLY on a store whose drawing is 'shell'/)
    expect(d.components.badge.description).toMatch(/Not drawn yet/)
    expect(d.components.product_gallery.own.layout).toMatch(/Not drawn yet/)
    expect(d.components.product_card.own.variant).not.toMatch(/Not drawn yet/)
    // Every setting names its allowed values: a model must not see a bare "value".
    expect(JSON.stringify(d)).not.toMatch(/"value: /)
    expect(d.tokens.type.h1_size).toMatch(/^length 20-160px/)
    expect(d.components.header.own.sticky).toMatch(/^true\|false/)
    expect(JSON.stringify(d).length).toBeLessThan(20_000)
  })

  it("the catalogue points at the styles tool", () => {
    const json = JSON.stringify(describeCatalogue())
    expect(json).toMatch(/describe_storefront_styles/)
  })

  it("the styles description carries the two style operations", () => {
    const d = describeStorefrontStyles()
    expect(Object.keys(d.operations).sort()).toEqual(["set_drawing", "set_style"])
    expect(JSON.stringify(d).length).toBeLessThan(24_000)
  })
})
