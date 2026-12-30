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
  mixHex,
  nearestPassing,
  toLegacyTheme,
  toStorefrontShell,
  validateShell,
  validateStyles,
  worstOnGradient,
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
  it("turns the phone's floating bottom menu on and off, and takes nothing but true or false", () => {
    const doc = ok(emptyShell(), [{ op: "set_style", set: { "mobile_menu.bottom_bar": true } }])
    expect(doc.styles!.values).toEqual({ mobile_menu: { bottom_bar: true } })
    refused(doc, [{ op: "set_style", set: { "mobile_menu.bottom_bar": "yes" } }])
    expect(describeStyles().components.mobile_menu.own.bottom_bar).not.toMatch(/Not drawn yet/)
  })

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

describe("styles: gradients", () => {
  const DARK = { "button_primary.gradient_from": "#5b3462", "button_primary.gradient_to": "#2f2233" }

  it("saves a gradient on a button and on the hero as plain settings", () => {
    const doc = ok(emptyShell(), [
      {
        op: "set_style",
        set: {
          ...DARK,
          "button_primary.gradient_direction": "to_right",
          "button_primary.gradient_midpoint": 40,
          "button_primary.text": "#ffffff",
          "hero.gradient_from": "#f7f4ef",
          "hero.gradient_to": "#e9dccb",
          "hero.gradient_direction": "diagonal",
          "hero.text": "#2f2233",
        },
      },
    ])
    expect(doc.styles!.values!.button_primary).toEqual({
      gradient_from: "#5b3462",
      gradient_to: "#2f2233",
      gradient_direction: "to_right",
      gradient_midpoint: 40,
      text: "#ffffff",
    })
    expect(doc.styles!.values!.hero.gradient_direction).toBe("diagonal")
    // the storefront receives them as they are
    expect(toStorefrontShell(doc).styles!.values.hero.gradient_to).toBe("#e9dccb")
  })

  it("takes palette roles for the ends, like any other colour", () => {
    const doc = ok(emptyShell(), [
      { op: "set_style", set: { "palette.primary": "#5b3462", "palette.secondary": "#2f2233", "button_primary.gradient_from": "primary", "button_primary.gradient_to": "secondary" } },
    ])
    expect(doc.styles!.values!.button_primary.gradient_from).toBe("primary")
  })

  it("never takes CSS: a direction, end or midpoint outside the vocabulary is refused", () => {
    const bad: Array<Record<string, unknown>> = [
      { ...DARK, "button_primary.gradient_direction": "45deg" },
      { ...DARK, "button_primary.gradient_direction": "to right; } body { display: none" },
      { "button_primary.gradient_from": "linear-gradient(red, blue)", "button_primary.gradient_to": "#2f2233" },
      { "button_primary.gradient_from": "url(https://evil.example/x.png)", "button_primary.gradient_to": "#2f2233" },
      { "button_primary.gradient_from": "rgb(0,0,0)", "button_primary.gradient_to": "#2f2233" },
      { "button_primary.gradient_from": { from: "#000000" }, "button_primary.gradient_to": "#2f2233" },
      { ...DARK, "button_primary.gradient_midpoint": 5 },
      { ...DARK, "button_primary.gradient_midpoint": 95 },
      { ...DARK, "button_primary.gradient_midpoint": 50.5 },
      { ...DARK, "button_primary.gradient_midpoint": "50%" },
      // not a gradient scope
      { "footer.gradient_from": "#5b3462", "footer.gradient_to": "#2f2233" },
      { ...DARK, "button_primary.gradient": "to_right" },
    ]
    for (const set of bad) refused(emptyShell(), [{ op: "set_style", set }])
  })

  it("refuses half a gradient, and a direction or midpoint with no gradient", () => {
    const [half] = refused(emptyShell(), [{ op: "set_style", set: { "hero.gradient_from": "#f7f4ef" } }])
    expect(half.code).toBe("incomplete_gradient")
    expect(half.path).toBe("styles.values.hero.gradient_to")
    const [other] = refused(emptyShell(), [{ op: "set_style", set: { "button_secondary.gradient_to": "#f7f4ef" } }])
    expect(other.path).toBe("styles.values.button_secondary.gradient_from")
    const [alone] = refused(emptyShell(), [{ op: "set_style", set: { "hero.gradient_direction": "to_right" } }])
    expect(alone.code).toBe("incomplete_gradient")
    // unsetting one end of a saved gradient is refused too; unsetting both is fine
    const saved = ok(emptyShell(), [{ op: "set_style", set: { "hero.gradient_from": "#f7f4ef", "hero.gradient_to": "#e9dccb" } }])
    refused(saved, [{ op: "set_style", unset: ["hero.gradient_to"] }])
    const cleared = ok(saved, [{ op: "set_style", unset: ["hero.gradient_to", "hero.gradient_from"] }])
    expect(cleared.styles?.values?.hero).toBeUndefined()
  })

  it("checks the button label against BOTH ends", () => {
    // white passes on the plum end, fails on the pale end
    const [e] = refused(emptyShell(), [
      { op: "set_style", set: { "button_primary.gradient_from": "#5b3462", "button_primary.gradient_to": "#e9d8ee", "button_primary.text": "#ffffff" } },
    ])
    expect(e.code).toBe("low_contrast")
    expect(e.path).toBe("styles.button_primary.text")
    expect(e.message).toMatch(/gradient #5b3462 to #e9d8ee/)
    // and the other way round
    const [f] = refused(emptyShell(), [
      { op: "set_style", set: { "button_primary.gradient_from": "#e9d8ee", "button_primary.gradient_to": "#5b3462", "button_primary.text": "#ffffff" } },
    ])
    expect(f.code).toBe("low_contrast")
  })

  it("checks the middle too: both ends can pass while the middle does not", () => {
    // mid-grey on black passes, on white passes, on the grey between them it vanishes
    const grey = "#767676"
    expect(contrastRatio(grey, "#ffffff")).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(grey, "#000000")).toBeGreaterThanOrEqual(4.5)
    const worst = worstOnGradient(grey, ["#000000", "#ffffff"])
    expect(worst.ratio).toBeLessThan(1.5)
    const [e] = refused(emptyShell(), [
      { op: "set_style", set: { "hero.gradient_from": "#000000", "hero.gradient_to": "#ffffff", "hero.text": grey } },
    ])
    expect(e.path).toBe("styles.hero.text")
    expect(e.message).toMatch(/No text colour passes on the whole gradient/)
  })

  it("judges a gradient even when it only names untouched roles, and the default label", () => {
    // default palette: primary #7c3aed, accent #f59e0b (amber). The default white label fails on amber.
    const [e] = refused(emptyShell(), [{ op: "set_style", set: { "button_primary.gradient_from": "primary", "button_primary.gradient_to": "accent" } }])
    expect(e.code).toBe("low_contrast")
    expect(e.path).toBe("styles.button_primary.text")
  })

  it("offers a text colour that passes on the whole gradient when one exists", () => {
    const [e] = refused(emptyShell(), [
      { op: "set_style", set: { "hero.gradient_from": "#f7f4ef", "hero.gradient_to": "#e9dccb", "hero.text": "#c9b8a8" } },
    ])
    const suggestion = /passes on the whole gradient is (#[0-9a-f]{6})/.exec(e.message)![1]
    expect(worstOnGradient(suggestion, ["#f7f4ef", "#e9dccb"]).ratio).toBeGreaterThanOrEqual(4.5)
  })

  it("does not judge the label of an outline or underline button against the gradient it does not draw", () => {
    ok(emptyShell(), [
      { op: "set_style", set: { "button_secondary.style": "outline", "button_secondary.gradient_from": "#111827", "button_secondary.gradient_to": "#374151", "button_secondary.text": "#111827" } },
    ])
  })

  it("a later palette change that breaks text on a gradient is refused", () => {
    const doc = ok(emptyShell(), [
      { op: "set_style", set: { "palette.primary": "#5b3462", "button_primary.gradient_from": "primary", "button_primary.gradient_to": "#2f2233" } },
    ])
    refused(doc, [{ op: "set_style", set: { "palette.primary": "#f3e8f5", "palette.on_primary": "#ffffff" } }])
  })

  it("takes three and four colours, and checks the text against every one", () => {
    const doc = ok(emptyShell(), [
      {
        op: "set_style",
        set: { "hero.gradient_from": "#f7f4ef", "hero.gradient_via": "#f3e3d3", "hero.gradient_via_2": "#ead7e6", "hero.gradient_to": "#dfe7ef", "hero.text": "#2f2233" },
      },
    ])
    expect(Object.keys(doc.styles!.values!.hero).sort()).toEqual(["gradient_from", "gradient_to", "gradient_via", "gradient_via_2", "text"])
    // each colour in turn made dark: the dark text fails on that one, wherever it sits
    for (const key of ["gradient_from", "gradient_via", "gradient_via_2", "gradient_to"]) {
      const [e] = refused(doc, [{ op: "set_style", set: { [`hero.${key}`]: "#3a2a40" } }])
      expect(e.code).toBe("low_contrast")
      expect(e.path).toBe("styles.hero.text")
    }
    // the run between two middle colours is checked too
    const [mid] = refused(emptyShell(), [
      { op: "set_style", set: { "hero.gradient_from": "#000000", "hero.gradient_via": "#000000", "hero.gradient_via_2": "#ffffff", "hero.gradient_to": "#ffffff", "hero.text": "#767676" } },
    ])
    expect(mid.message).toMatch(/gradient #000000 to #000000 to #ffffff to #ffffff/)
  })

  it("refuses a fourth colour with no third, a middle colour with no ends, and a midpoint on three colours", () => {
    const ends = { "hero.gradient_from": "#f7f4ef", "hero.gradient_to": "#e9dccb" }
    const [a] = refused(emptyShell(), [{ op: "set_style", set: { ...ends, "hero.gradient_via_2": "#ead7e6" } }])
    expect(a.path).toBe("styles.values.hero.gradient_via")
    const [b] = refused(emptyShell(), [{ op: "set_style", set: { "hero.gradient_via": "#ead7e6" } }])
    expect(b.code).toBe("incomplete_gradient")
    const [c] = refused(emptyShell(), [{ op: "set_style", set: { ...ends, "hero.gradient_via": "#ead7e6", "hero.gradient_midpoint": 40 } }])
    expect(c.path).toBe("styles.values.hero.gradient_midpoint")
  })

  it("mixHex walks from one end to the other", () => {
    expect(mixHex("#000000", "#ffffff", 0)).toBe("#000000")
    expect(mixHex("#000000", "#ffffff", 1)).toBe("#ffffff")
    expect(mixHex("#000000", "#ffffff", 0.5)).toBe("#808080")
  })

  it("is described for a model, and no longer marked not drawn", () => {
    const d = describeStyles()
    expect(d.tokens.button_primary.gradient_from).toMatch(/^colour: /)
    // drawn by the storefront since nextjs-starter-medusa#97: no longer marked
    for (const scope of ["button_primary", "button_secondary"]) {
      for (const key of ["gradient_from", "gradient_via", "gradient_via_2", "gradient_to", "gradient_direction", "gradient_midpoint"]) {
        expect(d.tokens[scope][key]).not.toMatch(/Not drawn yet/)
        expect(d.components.hero.own[key]).not.toMatch(/Not drawn yet/)
      }
    }
    expect(d.tokens.button_primary.gradient_direction).toMatch(/^to_bottom\|to_right\|diagonal: /)
    expect(d.tokens.button_primary.gradient_midpoint).toMatch(/^number 20-80: /)
    expect(d.components.hero.own.gradient_to).toMatch(/^colour: /)
    expect(d.how_it_works.join(" ")).toMatch(/along the whole gradient/)
    expect(JSON.stringify(d).length).toBeLessThan(20_000)
  })
})

describe("styles: heading colour", () => {
  it("saves a heading colour, as a hex or a role", () => {
    const doc = ok(emptyShell(), [{ op: "set_style", set: { "palette.primary": "#0b6e8c", "type.heading_color": "primary" } }])
    expect(doc.styles!.values!.type.heading_color).toBe("primary")
    expect(toStorefrontShell(doc).styles!.values.type.heading_color).toBe("primary")
  })

  it("holds headings to 3:1, the rule for large text: a brand colour passes where body text would not", () => {
    // #2a93c9 on white is 3.4:1: fine for a heading, refused as body text
    expect(contrastRatio("#2a93c9", "#ffffff")).toBeGreaterThanOrEqual(3)
    expect(contrastRatio("#2a93c9", "#ffffff")).toBeLessThan(4.5)
    ok(emptyShell(), [{ op: "set_style", set: { "type.heading_color": "#2a93c9" } }])
    refused(emptyShell(), [{ op: "set_style", set: { "palette.text": "#2a93c9" } }])
  })

  it("refuses a heading colour that vanishes into the page, with a colour that passes at 3:1", () => {
    const [e] = refused(emptyShell(), [{ op: "set_style", set: { "palette.background": "#f7f4ef", "type.heading_color": "#e9dccb" } }])
    expect(e.code).toBe("low_contrast")
    expect(e.path).toBe("styles.type.heading_color")
    expect(e.message).toMatch(/below 3:1/)
    const suggestion = /nearest colour that passes is (#[0-9a-f]{6})/.exec(e.message)![1]
    expect(contrastRatio(suggestion, "#f7f4ef")).toBeGreaterThanOrEqual(3)
  })

  it("a later background change that hides the headings is refused", () => {
    const doc = ok(emptyShell(), [{ op: "set_style", set: { "type.heading_color": "#0b6e8c" } }])
    refused(doc, [{ op: "set_style", set: { "palette.background": "#0f5f78", "palette.text": "#ffffff" } }])
  })

  it("takes no CSS and is described as drawn", () => {
    refused(emptyShell(), [{ op: "set_style", set: { "type.heading_color": "red; } body { display: none" } }])
    refused(emptyShell(), [{ op: "set_style", set: { "type.heading_color": "var(--x)" } }])
    expect(describeStyles().tokens.type.heading_color).not.toMatch(/Not drawn yet/)
  })
})

