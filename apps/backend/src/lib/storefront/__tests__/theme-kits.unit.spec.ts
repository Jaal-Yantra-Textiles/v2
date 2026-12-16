import { websiteThemeSchema } from "../../../api/partners/storefront/website/theme/validators"
import { deepMergeTheme } from "../../../api/partners/storefront/website/theme/merge-theme"
import {
  THEME_KITS,
  findThemeKit,
  listThemeKits,
  themeKitPatch,
} from "../theme-kits"

/**
 * The kit routes write the merged theme straight through the update workflow,
 * WITHOUT the PUT's body validation. So the schema check has to live here:
 * a kit that the theme PUT would refuse must never reach a partner's shop.
 */
describe("theme kits (jyt#2636)", () => {
  // A partner's shop with their own words, photos, links and sections.
  const ownShop = {
    branding: { store_name: "Kamla Weaves", logo_url: "https://x/logo.png" },
    hero: { title: "Handwoven in Bhagalpur", subtitle: "Since 1962", layout: "left" },
    navigation: {
      style: "transparent",
      sticky: false,
      links: [
        {
          label: "Sarees",
          href: "/categories/sarees",
          children: [{ label: "Silk", href: "/categories/silk" }],
        },
        { label: "About", href: "/about" },
      ],
    },
    colors: { primary: "#000000", background: "#ffffff" },
    footer: { copyright_text: "© Kamla" },
  }

  it("has unique ids", () => {
    const ids = THEME_KITS.map((k) => k.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.length).toBeGreaterThan(0)
  })

  it.each(THEME_KITS.map((k) => [k.id, k] as const))(
    "kit %s passes the theme schema, alone and applied to a shop",
    (_id, kit) => {
      const alone = websiteThemeSchema.safeParse(themeKitPatch(kit))
      expect(alone.error?.issues).toBeUndefined()
      expect(alone.success).toBe(true)

      const applied = deepMergeTheme(ownShop, themeKitPatch(kit))
      const parsed = websiteThemeSchema.safeParse(applied)
      expect(parsed.error?.issues).toBeUndefined()
      expect(parsed.success).toBe(true)
    }
  )

  it.each(THEME_KITS.map((k) => [k.id, k] as const))(
    "kit %s keeps the shop's words, photos and links",
    (_id, kit) => {
      const t = deepMergeTheme(ownShop, themeKitPatch(kit))

      expect(t.kit).toBe(kit.id)
      expect(t.layout.header).toBe(kit.theme.layout.header)
      expect(t.colors.primary).toBe(kit.theme.colors.primary)

      expect(t.branding).toEqual(ownShop.branding)
      expect(t.hero.title).toBe("Handwoven in Bhagalpur")
      expect(t.hero.subtitle).toBe("Since 1962")
      expect(t.navigation.links).toEqual(ownShop.navigation.links)
      expect(t.navigation.sticky).toBe(false)
      expect(t.footer).toEqual(ownShop.footer)
    }
  )

  it("switching kits leaves nothing of the previous kit's look", () => {
    // Every kit must set the same style keys, else a switch leaves a stray
    // colour or font from the kit before it.
    const keysOf = (k: (typeof THEME_KITS)[number]) =>
      Object.fromEntries(
        Object.entries(k.theme).map(([section, v]) => [
          section,
          Object.keys(v as object).sort(),
        ])
      )
    const first = keysOf(THEME_KITS[0])
    for (const kit of THEME_KITS.slice(1)) {
      expect(keysOf(kit)).toEqual(first)
    }

    const [a, b] = THEME_KITS
    const twice = deepMergeTheme(
      deepMergeTheme(ownShop, themeKitPatch(a)),
      themeKitPatch(b)
    )
    const once = deepMergeTheme(ownShop, themeKitPatch(b))
    expect(twice).toEqual(once)
  })

  it("finds kits by id and lists a picker shape", () => {
    expect(findThemeKit("heritage")?.name).toBe("Heritage Handloom")
    expect(findThemeKit("nope")).toBeUndefined()

    const list = listThemeKits()
    expect(list.map((k) => k.id)).toEqual(THEME_KITS.map((k) => k.id))
    for (const k of list) {
      expect(k.header_layout).toBeTruthy()
      expect(k.fonts.heading).toBeTruthy()
      expect(k).not.toHaveProperty("theme")
    }
  })
})
