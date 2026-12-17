/**
 * Named style kits for partner storefronts (jyt#2636). A kit is a complete
 * LOOK: header layout, colours, fonts, button shape, nav style, hero layout.
 * Applying one overwrites only those style keys and stamps `kit`; the shop's
 * own words, photos, links and sections are left alone, so a partner can
 * switch kits freely.
 *
 * Fonts are Google Fonts names; the storefront loads them by name.
 */
export type ThemeKit = {
  id: string
  name: string
  description: string
  /** What the kit writes into the theme (merged one level deep). */
  theme: Record<string, any>
}

export const THEME_KITS: ThemeKit[] = [
  {
    id: "heritage",
    name: "Heritage Handloom",
    description:
      "Warm, unbleached tones and a classic serif. Big centred name with the menu underneath. Suits weavers, handloom and craft houses.",
    theme: {
      layout: { header: "stacked" },
      colors: {
        primary: "#8B3A1E",
        secondary: "#5C4033",
        background: "#FBF7F0",
        text: "#2B211B",
        accent: "#C08A2E",
        muted: "#EFE6D8",
        border: "#E2D6C3",
      },
      typography: {
        heading_font_family: "Cormorant Garamond",
        font_family: "Lato",
        heading_weight: "600",
      },
      buttons: { border_radius: "0px", primary_style: "filled" },
      navigation: { style: "solid" },
      hero: { layout: "center" },
    },
  },
  {
    id: "atelier",
    name: "Atelier Minimal",
    description:
      "Black, white and lots of space. Small logo left, quiet outline buttons. Lets the photos do the talking.",
    theme: {
      layout: { header: "minimal" },
      colors: {
        primary: "#111111",
        secondary: "#3F3F46",
        background: "#FFFFFF",
        text: "#111111",
        accent: "#9A8F84",
        muted: "#F5F5F4",
        border: "#E7E5E4",
      },
      typography: {
        heading_font_family: "Instrument Serif",
        font_family: "Inter",
        heading_weight: "400",
      },
      buttons: { border_radius: "0px", primary_style: "outline" },
      navigation: { style: "bordered" },
      hero: { layout: "left" },
    },
  },
  {
    id: "editorial",
    name: "Editorial",
    description:
      "Magazine feel: indigo and terracotta, a bold display serif and rounded buttons. Menu links in the bar with drop-downs.",
    theme: {
      layout: { header: "inline" },
      colors: {
        primary: "#1F3A5F",
        secondary: "#2F4858",
        background: "#F7F5F2",
        text: "#14181F",
        accent: "#E2725B",
        muted: "#ECE9E4",
        border: "#D9D4CC",
      },
      typography: {
        heading_font_family: "Playfair Display",
        font_family: "DM Sans",
        heading_weight: "700",
      },
      buttons: { border_radius: "999px", primary_style: "filled" },
      navigation: { style: "solid" },
      hero: { layout: "split" },
    },
  },
  {
    id: "soft-linen",
    name: "Soft Linen",
    description:
      "Gentle and calm: warm linen, dusty clay and sage, a soft serif. Centred name with the menu underneath. Suits shawls, quilts and slow, handmade pieces.",
    theme: {
      layout: { header: "stacked" },
      colors: {
        primary: "#8A5C4B",
        secondary: "#647259",
        background: "#F8F4EE",
        text: "#3A332D",
        accent: "#C7A585",
        muted: "#EFE8DE",
        border: "#E5DCCF",
      },
      typography: {
        heading_font_family: "Cormorant Garamond",
        font_family: "Nunito Sans",
        heading_weight: "500",
      },
      buttons: { border_radius: "6px", primary_style: "filled" },
      // A transparent bar lost the stacked menu against the linen
      // background; a thin border keeps it readable (jyt#2636).
      navigation: { style: "bordered" },
      hero: { layout: "center" },
    },
  },
]

export function findThemeKit(id: string): ThemeKit | undefined {
  return THEME_KITS.find((k) => k.id === id)
}

/** The patch to merge into a theme to apply `kit` (stamps the kit id). */
export function themeKitPatch(kit: ThemeKit): Record<string, any> {
  return { ...kit.theme, kit: kit.id }
}

/** Public list shape: no internals beyond what a picker shows. */
export function listThemeKits() {
  return THEME_KITS.map((k) => ({
    id: k.id,
    name: k.name,
    description: k.description,
    header_layout: k.theme.layout?.header,
    colors: k.theme.colors,
    fonts: {
      heading: k.theme.typography?.heading_font_family,
      body: k.theme.typography?.font_family,
    },
  }))
}
