/**
 * Shared test data for the storefront shell. Everything here is invented:
 * no real shop, partner or customer.
 */

/** Small seeded PRNG (mulberry32): the same seed always gives the same run. */
export function prng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (n: number) => Math.floor(next() * n)
  const pick = <T>(list: ReadonlyArray<T>): T => list[int(list.length)]
  const chance = (p: number) => next() < p
  const shuffle = <T>(list: ReadonlyArray<T>): T[] => {
    const out = [...list]
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(i + 1)
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }
  const subset = <T>(list: ReadonlyArray<T>, p = 0.5): T[] => list.filter(() => chance(p))
  return { next, int, pick, chance, shuffle, subset }
}

export type Rng = ReturnType<typeof prng>

const IMG = "https://cdn.example.com/photos/one.jpg"

/** A complete, valid settings object for every element type. */
export const SAMPLE_SETTINGS: Record<string, Record<string, any>> = {
  site_header: {
    meta_left: "The hills",
    show_local_time: true,
    time_zone: "Asia/Kolkata",
    meta_right: [{ text: "12 Mall Road" }],
    nav_style: "marker",
    floating_on_scroll: true,
    logo_position: "offset",
    logo_size: "large",
    logo_overlap: true,
    links: [
      { label: "Shop", href: "/store", children: [{ label: "Shawls", href: "/collections/shawls" }] },
      { label: "About", href: "/pages/about" },
    ],
    show_account_link: true,
    show_cart_icon: true,
    show_search: false,
    sticky: true,
    style: "solid",
  },
  site_footer: {
    text: "Handwoven in the hills.",
    copyright_text: "Example Weaves",
    social_links: [{ platform: "instagram", url: "https://instagram.com/example" }],
    show_newsletter: true,
    newsletter_heading: "Letters from the loom",
    newsletter_description: "Once a month.",
    style: "editorial",
    links: [{ label: "About", href: "/pages/about" }],
  },
  hero: {
    animation: "fade-in",
    bg_animation: "ken-burns",
    badge_text: "New season",
    title: "Woven slowly",
    subtitle: "Shawls and stoles",
    description: "Made by hand, one at a time.",
    background_image_url: IMG,
    overlay_opacity: 40,
    cta_text: "Shop now",
    cta_link: "/store",
    secondary_cta_text: "Our story",
    secondary_cta_link: "/pages/about",
    features: [{ icon: "leaf", title: "Natural dyes", description: "Plant based." }],
    min_height: "60vh",
  },
  trust_banner: {
    items: [{ icon: "truck", text: "Ships in 3 days" }, { text: "Handwoven" }],
    background: "#112233",
    text_color: "#ffffff",
  },
  collections: {
    heading: "Our collections",
    count: 3,
    products_per_collection: 4,
    sample_product_name: "Sample shawl",
  },
  text_with_image: {
    title: "The workshop",
    description: "Six looms and a dye room.",
    image_url: IMG,
    cta_text: "Read more",
    cta_link: "/pages/workshop",
  },
  categories: { heading: "Shop by type" },
  testimonials: {
    heading: "Kind words",
    items: [{ quote: "Lovely.", author: "A customer", role: "Buyer", avatar_url: IMG }],
  },
  banner: {
    title: "Winter sale",
    description: "Until the snow melts.",
    background_image_url: IMG,
    background_color: "#223344",
    text_color: "#ffffff",
    cta_text: "See the sale",
    cta_link: "/collections/sale",
  },
  newsletter: {
    heading: "Stay in touch",
    description: "No spam.",
    placeholder: "you@example.com",
    button_text: "Join",
    success_text: "We will write when pre-orders open.",
    interest: "pre_order",
  },
  process_steps: {
    heading: "How it is made",
    subheading: "Four weeks, four hands",
    items: [{ title: "Spin", description: "By hand.", image_url: IMG }, { title: "Weave" }],
  },
  makers: {
    heading: "Meet the makers",
    subheading: "The people behind the pieces",
    items: [
      { name: "A weaver", place: "A village", craft: "Weaving", bio: "Thirty years.", image_url: IMG, link: "/pages/makers" },
    ],
  },
  faq: {
    heading: "Questions",
    items: [{ question: "How long?", answer: "Two weeks." }, { question: "Returns?", answer: "Yes." }],
  },
  lookbook: {
    heading: "Lookbook",
    subheading: "Autumn",
    items: [{ image_url: IMG, caption: "On the hill", link: "/collections/autumn" }],
  },
  featured_products: {
    heading: "Picked for you",
    subheading: "Three from the loom",
    product_handles: ["indigo-stole", "madder-shawl"],
    collection_handle: "autumn",
    limit: 6,
    cta_text: "See all",
    cta_link: "/store",
  },
  chapter_strip: {
    heading: "How it is made",
    numbering: "roman",
    active: 1,
    mute_inactive: true,
    items: [{ image_url: "https://cdn.example.com/still.jpg", caption: "Intro", link: "/store" }],
  },
  collection_feature: {
    label: "Featured collection",
    title: "The winter weave",
    collection_handle: "winter",
    image_url: "https://cdn.example.com/collection.jpg",
    link_text: "See it",
  },
  editorial_feature: {
    image_url: "https://cdn.example.com/film.jpg",
    image_alt: "A weaver",
    thumbnails: [{ image_url: "https://cdn.example.com/t1.jpg", alt: "One", link: "/store" }],
    note_title: "Winter",
    note_body: "A short note.",
    cta_text: "Read",
    cta_link: "/store",
  },
  free_layout: {
    width: "contained",
    background: "muted",
    root: {
      kind: "stack",
      direction: "vertical",
      gap: "md",
      align: "center",
      children: [
        { kind: "text", text: "A note from us", role: "heading", align: "center" },
        {
          kind: "grid",
          columns: 2,
          gap: "sm",
          children: [
            { kind: "image", url: IMG, alt: "Loom", ratio: "square", link: "/store" },
            { kind: "button", label: "Visit", href: "/store", style: "primary" },
          ],
        },
      ],
    },
  },
  product_gallery: { position: "center" },
  product_info: {
    show_breadcrumbs: true,
    show_sku: false,
    show_stock_status: true,
    cta_text: "Add to bag",
    sample_product_name: "Sample shawl",
    sample_product_price: "2,400",
  },
  product_description: {},
  product_detail_band: {
    heading: "The details",
    blocks: [{ source: "spec" }, { source: "care", label: "Care", body: "Dry clean.", enabled: true }],
  },
  related_products: { heading: "You may also like" },
  cart_contents: {
    heading: "Your bag",
    checkout_button_text: "Check out",
    show_order_summary: true,
    show_sign_in_prompt: true,
  },
  cart_empty_state: { message: "Nothing here yet.", cta_text: "Start shopping", cta_link: "/store" },
  free_shipping_bar: { threshold: "5000" },
}

/** Home blocks can all be placed on the page grid; every sample sets it. */
export const HOME_SAMPLE_TYPES = [
  "hero", "trust_banner", "collections", "text_with_image", "categories", "testimonials",
  "banner", "newsletter", "process_steps", "makers", "faq", "lookbook", "featured_products",
  "chapter_strip", "collection_feature", "editorial_feature", "free_layout",
]
for (const type of HOME_SAMPLE_TYPES) {
  Object.assign(SAMPLE_SETTINGS[type], { column_start: 2, column_span: 6 })
}

/**
 * A theme that uses every setting today's theme has, written the way the shell
 * writes one back (switches explicit). It must survive theme -> shell -> theme
 * unchanged.
 */
export const FULL_THEME: Record<string, any> = {
  kit: "heritage",
  layout: { header: "stacked" },
  branding: {
    logo_url: "https://cdn.example.com/logo.png",
    store_name: "Example Weaves",
    favicon_url: "/favicon.ico",
    tagline: "Handwoven in the hills",
  },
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
    font_family: "Lato",
    heading_font_family: "Cormorant Garamond",
    base_font_size: "16px",
    heading_weight: "600",
    letter_case: "uppercase",
    heading_scale: "text",
    link_style: "underline",
  },
  buttons: { border_radius: "0px", primary_style: "filled", image_radius: "0px" },
  animations: {
    enabled: true,
    global_duration: "normal",
    hero_entrance: "fade-up",
    section_entrance: "stagger",
    stagger_delay: 120,
  },
  hero: { layout: "split", ...SAMPLE_SETTINGS.hero },
  navigation: { ...SAMPLE_SETTINGS.site_header },
  footer: { ...SAMPLE_SETTINGS.site_footer },
  home_sections: {
    show_featured_collections: true,
    featured_collection_count: 3,
    products_per_collection: 4,
    collection_heading: "Our collections",
    empty_state_product_name: "Sample shawl",
    collection_column_start: 2,
    collection_column_span: 6,
    category_column_start: 2,
    category_column_span: 6,
    show_categories: true,
    category_heading: "Shop by type",
    sections_order: [
      "hero",
      "trust_banner",
      "collections",
      "text_with_image",
      "categories",
      "testimonials",
      "banner",
      "process_steps",
      "makers",
      "faq",
      "lookbook",
      "newsletter",
    ],
    trust_banner: { ...SAMPLE_SETTINGS.trust_banner },
    text_with_image: { layout: "image-left", ...SAMPLE_SETTINGS.text_with_image },
    testimonials: { ...SAMPLE_SETTINGS.testimonials },
    banner: { ...SAMPLE_SETTINGS.banner },
    newsletter: { ...SAMPLE_SETTINGS.newsletter },
    process_steps: { ...SAMPLE_SETTINGS.process_steps },
    makers: { ...SAMPLE_SETTINGS.makers },
    faq: { ...SAMPLE_SETTINGS.faq },
    lookbook: { ...SAMPLE_SETTINGS.lookbook },
  },
  product_page: {
    show_related_products: true,
    related_heading: "You may also like",
    show_tabs: true,
    show_breadcrumbs: true,
    show_sku: false,
    show_stock_status: true,
    image_layout: "gallery",
    gallery_position: "center",
    description_layout: "accordion",
    detail_band: {
      enabled: true,
      layout: "grid-2",
      heading: "The details",
      blocks: [{ source: "spec" }, { source: "care", label: "Care", body: "Dry clean.", enabled: true }],
    },
    cta_text: "Add to bag",
    sample_product_name: "Sample shawl",
    sample_product_price: "2,400",
  },
  cart: {
    heading: "Your bag",
    empty_message: "Nothing here yet.",
    empty_cta_text: "Start shopping",
    empty_cta_link: "/store",
    show_sign_in_prompt: true,
    checkout_button_text: "Check out",
    show_order_summary: true,
    show_free_shipping_bar: true,
    free_shipping_threshold: "5000",
  },
}

/** What the shell writes for a store that never set these: today's defaults, said out loud. */
export const EXPLICIT_DEFAULTS = {
  home_sections: {
    sections_order: ["hero", "collections", "categories"],
    show_featured_collections: true,
    show_categories: false,
  },
  product_page: { show_tabs: true, show_related_products: true },
}

export const HOME_SECTIONS = [
  "hero",
  "trust_banner",
  "collections",
  "text_with_image",
  "categories",
  "testimonials",
  "banner",
  "newsletter",
  "process_steps",
  "makers",
  "faq",
  "lookbook",
]

const tri = (r: Rng): boolean | undefined => (r.chance(0.34) ? undefined : r.chance(0.5))

const partial = (r: Rng, source: Record<string, any>, p = 0.5): Record<string, any> => {
  const out: Record<string, any> = {}
  for (const key of Object.keys(source)) if (r.chance(p)) out[key] = source[key]
  return out
}

const put = (target: Record<string, any>, key: string, value: any) => {
  if (value !== undefined) target[key] = value
}

/**
 * A random theme whose VALUES are all valid but whose shape is as loose as
 * real stored themes: keys present or absent at random, switches set, unset
 * or contradicting the order, empty objects, a missing section order.
 */
export function randomLegacyTheme(r: Rng): Record<string, any> {
  const t: Record<string, any> = {}
  const section = (key: string, source: Record<string, any>, p = 0.6) => {
    if (!r.chance(p)) return
    const value = partial(r, source)
    // Sometimes keep an empty object: stored themes have them.
    if (Object.keys(value).length || r.chance(0.3)) t[key] = value
  }
  if (r.chance(0.3)) t.kit = "heritage"
  if (r.chance(0.4)) t.layout = { header: r.pick(["classic", "inline", "stacked", "minimal"]) }
  section("branding", FULL_THEME.branding)
  section("colors", FULL_THEME.colors)
  section("typography", FULL_THEME.typography)
  section("buttons", FULL_THEME.buttons)
  section("animations", FULL_THEME.animations)
  section("hero", FULL_THEME.hero)
  section("navigation", FULL_THEME.navigation)
  section("footer", FULL_THEME.footer)

  if (r.chance(0.85)) {
    const hs: Record<string, any> = {}
    put(hs, "show_featured_collections", tri(r))
    put(hs, "show_categories", tri(r))
    for (const key of [
      "featured_collection_count",
      "products_per_collection",
      "collection_heading",
      "empty_state_product_name",
      "category_heading",
    ]) {
      if (r.chance(0.4)) hs[key] = (FULL_THEME.home_sections as any)[key]
    }
    if (r.chance(0.7)) hs.sections_order = r.shuffle(r.subset(HOME_SECTIONS, 0.6))
    for (const key of HOME_SECTIONS) {
      if (key === "hero" || key === "collections" || key === "categories") continue
      if (!r.chance(0.5)) continue
      const value = partial(r, (FULL_THEME.home_sections as any)[key])
      if (Object.keys(value).length || r.chance(0.4)) hs[key] = value
    }
    t.home_sections = hs
  }

  if (r.chance(0.7)) {
    const pp = partial(r, FULL_THEME.product_page, 0.4)
    delete pp.show_tabs
    delete pp.show_related_products
    put(pp, "show_tabs", tri(r))
    put(pp, "show_related_products", tri(r))
    if (pp.detail_band) {
      pp.detail_band = partial(r, FULL_THEME.product_page.detail_band)
      delete pp.detail_band.enabled
      put(pp.detail_band, "enabled", tri(r))
    }
    t.product_page = pp
  }
  if (r.chance(0.7)) {
    const c = partial(r, FULL_THEME.cart, 0.4)
    delete c.show_free_shipping_bar
    put(c, "show_free_shipping_bar", tri(r))
    t.cart = c
  }
  return t
}
