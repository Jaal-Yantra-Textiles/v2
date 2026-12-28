/**
 * The element catalogue: every kind of block a store can hold.
 *
 * One entry per type: what it is (in words a model can act on), where it may
 * sit, which variants it has, how many a region may hold, and the exact
 * settings it accepts. Settings schemas are STRICT: an unknown key is an
 * error, never silently stored.
 *
 * `legacy` ties each type to today's theme document, so a shell can be read
 * from an old theme and written back as one (see legacy.ts) while the
 * storefront still renders the old shape.
 *
 * Adding a block = adding an entry here plus a component in the storefront,
 * through a normal reviewed change. Nothing a model sends can add one.
 */
import { z } from "zod"

import { freeLayoutSettingsSchema } from "./free-layout"
import {
  ANIMATION_TYPES,
  collectionHandle,
  cssLength,
  hexColor,
  imageUrl,
  link,
  productHandle,
  text,
} from "./safe-values"
import { ShellRegion } from "./types"

export type LegacyBinding = {
  /** The object in the old theme that holds this element's settings. */
  path: string[]
  /** setting key -> old key, where the names differ. */
  rename?: Record<string, string>
  /** Where the variant lives in the old theme. */
  variant?: { path: string[]; key: string }
  /**
   * An on/off switch in the old theme that decides whether the element shows.
   * `default_visible` is what the storefront does when the switch is absent.
   */
  flag?: { path: string[]; key: string; default_visible: boolean }
  /** The element's name in `home_sections.sections_order`. */
  section?: string
  /**
   * The old storefront shows this section only when its settings object
   * exists (even empty). True for the newsletter alone.
   */
  needs_object_to_show?: boolean
}

export type ElementDefinition = {
  type: string
  /** Plain words, written for a model choosing what to add. */
  description: string
  regions: ShellRegion[]
  /** Allowed variants. Empty = the element has one look and takes no variant. */
  variants: readonly string[]
  settings: z.ZodObject<any>
  /** How many of this type one region may hold. */
  max_per_region: number
  /** Part of the page frame: always present, cannot be removed or hidden. */
  required: boolean
  /** null = today's storefront cannot draw it yet. */
  legacy: LegacyBinding | null
}

/* ── list items ──────────────────────────────────────────────────────────── */

const navChildLink = z.strictObject({
  label: text(80, 1),
  href: link(),
})

const navLink = z.strictObject({
  label: text(80, 1),
  href: link(),
  children: z.array(navChildLink).max(20).optional(),
})

const socialLink = z.strictObject({
  platform: text(40, 1),
  url: link(),
})

const heroFeature = z.strictObject({
  icon: text(64).optional(),
  title: text(120, 1),
  description: text(300).optional(),
})

const trustItem = z.strictObject({
  icon: text(64).optional(),
  text: text(160, 1),
})

const testimonialItem = z.strictObject({
  quote: text(1000, 1),
  author: text(120, 1),
  role: text(120).optional(),
  avatar_url: imageUrl().optional(),
})

// Every field optional, as today: the editor's "+ Add" makes an empty card,
// and the storefront skips a card with nothing to show.
const processStepItem = z.strictObject({
  title: text(120).optional(),
  description: text(600).optional(),
  image_url: imageUrl().optional(),
})

const makerItem = z.strictObject({
  name: text(120).optional(),
  place: text(120).optional(),
  craft: text(120).optional(),
  bio: text(600).optional(),
  image_url: imageUrl().optional(),
  link: link().optional(),
})

const faqItem = z.strictObject({
  question: text(300).optional(),
  answer: text(2000).optional(),
})

const lookbookItem = z.strictObject({
  image_url: imageUrl().optional(),
  caption: text(200).optional(),
  link: link().optional(),
})

const metaLine = z.strictObject({ text: text(80, 1) })

const chapterItem = z.strictObject({
  image_url: imageUrl().optional(),
  caption: text(80).optional(),
  link: link().optional(),
})

const thumbnailItem = z.strictObject({
  image_url: imageUrl(),
  alt: text(160).optional(),
  link: link().optional(),
})

/** An IANA time zone name, e.g. Asia/Kolkata. */
export const TIME_ZONE_PATTERN = /^[A-Za-z]+(\/[A-Za-z0-9_+-]+){1,2}$/

export const DETAIL_BLOCK_SOURCES = [
  "spec",
  "spec_fields",
  "colors",
  "attributes",
  "maker",
  "care",
  "shipping",
] as const

const detailBlock = z.strictObject({
  source: z.enum(DETAIL_BLOCK_SOURCES),
  label: text(80, 1).optional(),
  body: text(4000).optional(),
  enabled: z.boolean().optional(),
})

/* ── the catalogue ───────────────────────────────────────────────────────── */

const HOME = ["home_sections"]

/**
 * Where a home or page block sits on the 12-column page grid. Without them a
 * block takes the full width, as before. `column_start` 1-12 is the column it
 * begins at, `column_span` 1-12 how many it covers; a span that would run past
 * column 12 is cut at 12. On a phone every block is full width.
 */
export const GRID_COLUMNS = 12
const gridPlacement = {
  column_start: z.number().int().min(1).max(GRID_COLUMNS).optional(),
  column_span: z.number().int().min(1).max(GRID_COLUMNS).optional(),
}
export const GRID_PLACEMENT_KEYS = Object.keys(gridPlacement)

const define = (d: ElementDefinition): ElementDefinition =>
  d.regions.includes("home") ? { ...d, settings: d.settings.extend(gridPlacement) } : d

const DEFINITIONS: ElementDefinition[] = [
  /* header */
  define({
    type: "site_header",
    description:
      "The bar at the top of every page: logo, menu links, search, account and cart icons. Variants: classic (menu button left, logo centre), inline (logo left, links in the bar with drop-downs), stacked (big centred logo, links underneath), minimal (logo left, icons right), mega (logo left, links in the bar; a link with children opens a wide panel of them with a feature tile; becomes a slide-in menu on phones), drawer (menu button, centred logo, cart; the menu slides in from the side), editorial (no bar: a line of small grey text across the top, `meta_left` and the local time at the left, `meta_right` lines at the far right, search and cart as plain words next to the menu links, and the logo set apart below). mega, drawer and editorial are drawn only on a store whose drawing is shell (elsewhere the classic header shows). `nav_style` sets how menu links look: plain, underline, or marker (underlined with a small dot, filled on the current page). `floating_on_scroll` keeps the menu as a small floating strip while scrolling. `logo_position` offset sets the logo off-centre to the left; `logo_overlap` lets it stay in place over the content while scrolling.",
    regions: ["header"],
    variants: ["classic", "inline", "stacked", "minimal", "mega", "drawer", "editorial"],
    settings: z.strictObject({
      links: z.array(navLink).max(30).optional(),
      show_account_link: z.boolean().optional(),
      show_cart_icon: z.boolean().optional(),
      show_search: z.boolean().optional(),
      sticky: z.boolean().optional(),
      style: z.enum(["transparent", "solid", "bordered"]).optional(),
      meta_left: text(120).optional(),
      show_local_time: z.boolean().optional(),
      time_zone: z.string().max(64).regex(TIME_ZONE_PATTERN, "a time zone name such as Asia/Kolkata").optional(),
      meta_right: z.array(metaLine).max(4).optional(),
      nav_style: z.enum(["plain", "underline", "marker"]).optional(),
      floating_on_scroll: z.boolean().optional(),
      logo_position: z.enum(["left", "center", "offset"]).optional(),
      logo_size: z.enum(["small", "medium", "large"]).optional(),
      logo_overlap: z.boolean().optional(),
    }),
    max_per_region: 1,
    required: true,
    legacy: {
      path: ["navigation"],
      variant: { path: ["layout"], key: "header" },
    },
  }),

  /* footer */
  define({
    type: "site_footer",
    description:
      "The foot of every page: a line about the shop, copyright, social links, up to 12 plain `links` (for example to custom pages) and an optional newsletter sign-up. `style` columns is the usual footer; editorial is one quiet line of small text and underlined links (drawn only on a store whose drawing is shell).",
    regions: ["footer"],
    variants: [],
    settings: z.strictObject({
      text: text(600).optional(),
      copyright_text: text(200).optional(),
      social_links: z.array(socialLink).max(12).optional(),
      show_newsletter: z.boolean().optional(),
      newsletter_heading: text(120).optional(),
      newsletter_description: text(300).optional(),
      style: z.enum(["columns", "editorial"]).optional(),
      links: z.array(navChildLink).max(12).optional(),
    }),
    max_per_region: 1,
    required: true,
    legacy: { path: ["footer"] },
  }),

  /* home */
  define({
    type: "hero",
    description:
      "The big opening banner of the home page: headline, supporting lines, up to two buttons, an optional background photo and a few feature bullets. Variants place the text: center, left, right, or split (text beside the photo); and, drawn only on a store whose drawing is shell: editorial (a very large headline beside a short note, the photo full width below), minimal (text only, centred, two buttons), framed (the photo as a rounded card, text over its lower left).",
    regions: ["home"],
    variants: ["center", "left", "right", "split", "editorial", "minimal", "framed"],
    settings: z.strictObject({
      animation: z.enum(ANIMATION_TYPES).optional(),
      bg_animation: z
        .enum(["none", "ken-burns", "zoom-in", "fade-in", "pan-left", "pan-right"])
        .optional(),
      badge_text: text(80).optional(),
      title: text(160).optional(),
      subtitle: text(240).optional(),
      description: text(600).optional(),
      background_image_url: imageUrl().optional(),
      overlay_opacity: z.number().min(0).max(100).optional(),
      cta_text: text(60).optional(),
      cta_link: link().optional(),
      secondary_cta_text: text(60).optional(),
      secondary_cta_link: link().optional(),
      features: z.array(heroFeature).max(8).optional(),
      min_height: cssLength().optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: {
      path: ["hero"],
      variant: { path: ["hero"], key: "layout" },
      section: "hero",
    },
  }),
  define({
    type: "trust_banner",
    description:
      "A thin strip of short promises with icons, e.g. 'Handwoven', 'Ships in 3 days'.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      items: z.array(trustItem).max(8).optional(),
      background: hexColor().optional(),
      text_color: hexColor().optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: { path: [...HOME, "trust_banner"], section: "trust_banner" },
  }),
  define({
    type: "collections",
    description:
      "Products from the shop's collections, one row per collection. The products come from the catalogue; settings only choose the heading and how many to show.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
      count: z.number().int().min(1).max(10).optional(),
      products_per_collection: z.number().int().min(1).max(12).optional(),
      sample_product_name: text(80).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: {
      path: HOME,
      rename: {
        heading: "collection_heading",
        count: "featured_collection_count",
        sample_product_name: "empty_state_product_name",
        column_start: "collection_column_start",
        column_span: "collection_column_span",
      },
      flag: { path: HOME, key: "show_featured_collections", default_visible: true },
      section: "collections",
    },
  }),
  define({
    type: "text_with_image",
    description:
      "A paragraph with a heading and a button beside one photo. Variants put the photo on the left or the right.",
    regions: ["home"],
    variants: ["image-left", "image-right"],
    settings: z.strictObject({
      title: text(160).optional(),
      description: text(1200).optional(),
      image_url: imageUrl().optional(),
      cta_text: text(60).optional(),
      cta_link: link().optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: {
      path: [...HOME, "text_with_image"],
      variant: { path: [...HOME, "text_with_image"], key: "layout" },
      section: "text_with_image",
    },
  }),
  define({
    type: "categories",
    description:
      "Tiles for the shop's top product categories. The categories come from the catalogue.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: {
      path: HOME,
      rename: {
        column_start: "category_column_start",
        column_span: "category_column_span",
        heading: "category_heading",
      },
      flag: { path: HOME, key: "show_categories", default_visible: false },
      section: "categories",
    },
  }),
  define({
    type: "testimonials",
    description: "Quotes from customers, each with a name and an optional role and photo.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
      items: z.array(testimonialItem).max(24).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: { path: [...HOME, "testimonials"], section: "testimonials" },
  }),
  define({
    type: "banner",
    description:
      "A full-width call-out with a title, a line of text and one button, on a colour or a photo.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      title: text(160).optional(),
      description: text(600).optional(),
      background_image_url: imageUrl().optional(),
      background_color: hexColor().optional(),
      text_color: hexColor().optional(),
      cta_text: text(60).optional(),
      cta_link: link().optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: { path: [...HOME, "banner"], section: "banner" },
  }),
  define({
    type: "newsletter",
    description:
      "An email sign-up box with a heading and a short line. Emails are saved to the store's own sign-up list; set `interest` (e.g. pre_order) to tag them.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
      description: text(300).optional(),
      placeholder: text(80).optional(),
      button_text: text(40).optional(),
      /** Shown in place of the box once the email is saved. */
      success_text: text(160).optional(),
      /** Saved with each sign-up so the store can tell lists apart, e.g. "pre_order". */
      interest: z
        .string()
        .trim()
        .max(40)
        .regex(/^[a-z0-9]+(?:[_-][a-z0-9]+)*$/, "lower-case words joined by _ or -, like pre_order")
        .optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: {
      path: [...HOME, "newsletter"],
      section: "newsletter",
      needs_object_to_show: true,
    },
  }),
  define({
    type: "process_steps",
    description: "How it's made: up to 6 numbered steps, each with a title, text and photo.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
      subheading: text(240).optional(),
      items: z.array(processStepItem).max(6).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: { path: [...HOME, "process_steps"], section: "process_steps" },
  }),
  define({
    type: "makers",
    description:
      "Meet the makers: up to 12 people behind the pieces, with name, place, craft, a short bio and a photo.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
      subheading: text(240).optional(),
      items: z.array(makerItem).max(12).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: { path: [...HOME, "makers"], section: "makers" },
  }),
  define({
    type: "faq",
    description: "Questions that open and close, up to 20.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
      items: z.array(faqItem).max(20).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: { path: [...HOME, "faq"], section: "faq" },
  }),
  define({
    type: "lookbook",
    description: "A photo mosaic, up to 12 photos, each with an optional caption and link.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
      subheading: text(240).optional(),
      items: z.array(lookbookItem).max(12).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: { path: [...HOME, "lookbook"], section: "lookbook" },
  }),
  define({
    type: "featured_products",
    description:
      "A hand-picked row of products. Give `product_handles` to show exactly those products in that order; or `collection_handle` to show a collection; or neither to show the newest. `limit` caps how many. Handles must come from list_storefront_products / list_storefront_collections. Variants set the columns: grid-2, grid-3, grid-4. Drawn only when the store's drawing is shell.",
    regions: ["home"],
    variants: ["grid-2", "grid-3", "grid-4"],
    settings: z.strictObject({
      heading: text(120).optional(),
      subheading: text(240).optional(),
      product_handles: z.array(productHandle()).max(12).optional(),
      collection_handle: collectionHandle().optional(),
      limit: z.number().int().min(1).max(12).optional(),
      cta_text: text(60).optional(),
      cta_link: link().optional(),
    }),
    max_per_region: 4,
    required: false,
    legacy: null,
  }),
  define({
    type: "chapter_strip",
    description:
      "A row of 2-6 stills, each with a short caption under it, numbered like chapters (I, II, III or 1, 2, 3). `active` is the chapter in full colour; with `mute_inactive` the others are washed out until pointed at. Stills only: no video yet. Drawn only when the store's drawing is shell.",
    regions: ["home"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
      numbering: z.enum(["roman", "number", "none"]).optional(),
      active: z.number().int().min(1).max(6).optional(),
      mute_inactive: z.boolean().optional(),
      items: z.array(chapterItem).max(6).optional(),
    }),
    max_per_region: 3,
    required: false,
    legacy: null,
  }),
  define({
    type: "collection_feature",
    description:
      "One collection shown as a single picture with a small label. Variants: label-left (the label and an underlined link to the collection sit in the far left column, the picture starts in the middle of the page), stacked (label above the picture). `collection_handle` must come from list_storefront_collections; `image_url` from list_storefront_media. Drawn only when the store's drawing is shell.",
    regions: ["home"],
    variants: ["label-left", "stacked"],
    settings: z.strictObject({
      label: text(80).optional(),
      title: text(120).optional(),
      collection_handle: collectionHandle().optional(),
      image_url: imageUrl().optional(),
      link_text: text(60).optional(),
    }),
    max_per_region: 4,
    required: false,
    legacy: null,
  }),
  define({
    type: "editorial_feature",
    description:
      "One large picture, a small strip of up to 4 thumbnails under it, and a short note set alone in the far column. Variants: media-left (picture left, note far right), media-right. Images from list_storefront_media. Drawn only when the store's drawing is shell.",
    regions: ["home"],
    variants: ["media-left", "media-right"],
    settings: z.strictObject({
      image_url: imageUrl().optional(),
      image_alt: text(160).optional(),
      thumbnails: z.array(thumbnailItem).max(4).optional(),
      note_title: text(120).optional(),
      note_body: text(1200).optional(),
      cta_text: text(60).optional(),
      cta_link: link().optional(),
    }),
    max_per_region: 4,
    required: false,
    legacy: null,
  }),
  define({
    type: "free_layout",
    description:
      "A custom section built from five safe pieces that nest: stack (a column or row), grid (1-4 columns), text, image, button. Use it only when no ready block fits. At most 4 levels deep and 40 pieces. Drawn only when the store's drawing is shell.",
    regions: ["home"],
    variants: [],
    settings: freeLayoutSettingsSchema,
    max_per_region: 6,
    required: false,
    legacy: null,
  }),

  /* product page */
  define({
    type: "product_gallery",
    description:
      "The product photos. Variants: gallery (main photo with thumbnails), single (one photo), grid (all photos in a grid). `position` puts the photos left, centre or right of the text.",
    regions: ["product"],
    variants: ["gallery", "single", "grid"],
    settings: z.strictObject({
      position: z.enum(["left", "center", "right"]).optional(),
    }),
    max_per_region: 1,
    required: true,
    legacy: {
      path: ["product_page"],
      rename: { position: "gallery_position" },
      variant: { path: ["product_page"], key: "image_layout" },
    },
  }),
  define({
    type: "product_info",
    description:
      "The buy box: name, price, options and the Add to cart button, with switches for breadcrumbs, SKU and stock status.",
    regions: ["product"],
    variants: [],
    settings: z.strictObject({
      show_breadcrumbs: z.boolean().optional(),
      show_sku: z.boolean().optional(),
      show_stock_status: z.boolean().optional(),
      cta_text: text(60).optional(),
      sample_product_name: text(80).optional(),
      sample_product_price: text(32).optional(),
    }),
    max_per_region: 1,
    required: true,
    legacy: { path: ["product_page"] },
  }),
  define({
    type: "product_description",
    description:
      "The two standard panels beside the photos (product information, shipping and returns). Variants choose the container: tabs, accordion or stacked.",
    regions: ["product"],
    variants: ["tabs", "accordion", "stacked"],
    settings: z.strictObject({}),
    max_per_region: 1,
    required: false,
    legacy: {
      path: ["product_page"],
      variant: { path: ["product_page"], key: "description_layout" },
      flag: { path: ["product_page"], key: "show_tabs", default_visible: true },
    },
  }),
  define({
    type: "product_detail_band",
    description:
      "A full-width band under the photos made of up to 8 blocks. Each block names a source the PRODUCT fills in: spec, spec_fields, colors, attributes, maker; or care / shipping, whose `body` is the same copy on every product. A block its product cannot fill is not drawn. Variants arrange the blocks: grid-2, grid-3, rows, tabs, accordion.",
    regions: ["product"],
    variants: ["grid-2", "grid-3", "rows", "tabs", "accordion"],
    settings: z.strictObject({
      heading: text(120).optional(),
      blocks: z.array(detailBlock).max(8).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: {
      path: ["product_page", "detail_band"],
      variant: { path: ["product_page", "detail_band"], key: "layout" },
      flag: {
        path: ["product_page", "detail_band"],
        key: "enabled",
        default_visible: false,
      },
    },
  }),
  define({
    type: "related_products",
    description: "A row of other products at the bottom of the product page.",
    regions: ["product"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: {
      path: ["product_page"],
      rename: { heading: "related_heading" },
      flag: {
        path: ["product_page"],
        key: "show_related_products",
        default_visible: true,
      },
    },
  }),

  /* cart */
  define({
    type: "cart_contents",
    description:
      "The cart: the items, the order summary and the checkout button, with a prompt to sign in.",
    regions: ["cart"],
    variants: [],
    settings: z.strictObject({
      heading: text(120).optional(),
      checkout_button_text: text(60).optional(),
      show_order_summary: z.boolean().optional(),
      show_sign_in_prompt: z.boolean().optional(),
    }),
    max_per_region: 1,
    required: true,
    legacy: { path: ["cart"] },
  }),
  define({
    type: "cart_empty_state",
    description: "What an empty cart says, and the button that leads back to the shop.",
    regions: ["cart"],
    variants: [],
    settings: z.strictObject({
      message: text(300).optional(),
      cta_text: text(60).optional(),
      cta_link: link().optional(),
    }),
    max_per_region: 1,
    required: true,
    legacy: {
      path: ["cart"],
      rename: {
        message: "empty_message",
        cta_text: "empty_cta_text",
        cta_link: "empty_cta_link",
      },
    },
  }),
  define({
    type: "free_shipping_bar",
    description:
      "A progress bar in the cart showing how far the customer is from free shipping. `threshold` is the order amount, written as the shop shows prices.",
    regions: ["cart"],
    variants: [],
    settings: z.strictObject({
      threshold: text(32).optional(),
    }),
    max_per_region: 1,
    required: false,
    legacy: {
      path: ["cart"],
      rename: { threshold: "free_shipping_threshold" },
      flag: { path: ["cart"], key: "show_free_shipping_bar", default_visible: false },
    },
  }),
]

export const ELEMENT_CATALOGUE: Record<string, ElementDefinition> = Object.fromEntries(
  DEFINITIONS.map((d) => [d.type, d])
)

export const ELEMENT_TYPES = DEFINITIONS.map((d) => d.type)

/**
 * May this type sit on a custom page? Every home-page block may; the page
 * frame (header, footer) and the product-page and cart parts may not.
 */
export function allowedOnPages(def: ElementDefinition): boolean {
  return def.regions.includes("home")
}

export const PAGE_ELEMENT_TYPES = DEFINITIONS.filter(allowedOnPages).map((d) => d.type)

export function getElementDefinition(type: unknown): ElementDefinition | undefined {
  return typeof type === "string" && Object.prototype.hasOwnProperty.call(ELEMENT_CATALOGUE, type)
    ? ELEMENT_CATALOGUE[type]
    : undefined
}

/** The setting keys a type accepts. */
export function settingKeys(def: ElementDefinition): string[] {
  return Object.keys(def.settings.shape)
}

/** The settings of a type that are lists (so item operations can target them). */
export function listSettingKeys(def: ElementDefinition): string[] {
  return settingKeys(def).filter((key) => {
    let field: any = def.settings.shape[key]
    if (field instanceof z.ZodOptional) field = field.unwrap()
    return field instanceof z.ZodArray
  })
}

/** The old theme's home section names, in the order the editor lists them. */
export const HOME_SECTION_NAMES = DEFINITIONS.filter((d) => d.legacy?.section).map(
  (d) => d.legacy!.section as string
)

/** What the storefront shows on the home page when no order is stored. */
export const DEFAULT_HOME_SECTIONS_ORDER = ["hero", "collections", "categories"]
