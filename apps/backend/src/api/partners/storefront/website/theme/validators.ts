import { z } from "@medusajs/framework/zod"
import { detailBandSchema } from "./detail-band"

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Must be a valid hex color (e.g. #7c3aed)")
  .optional()

const heroFeatureSchema = z.object({
  icon: z.string().optional(),
  title: z.string().min(1),
  description: z.string().optional(),
}).passthrough()

const navigationChildLinkSchema = z.object({
  label: z.string().min(1),
  href: z.string().min(1),
}).passthrough()

// A menu link; `children` render as a one-level drop-down (jyt#2636).
const navigationLinkSchema = z.object({
  label: z.string().min(1),
  href: z.string().min(1),
  children: z.array(navigationChildLinkSchema).max(20).optional(),
}).passthrough()

const socialLinkSchema = z.object({
  platform: z.string().min(1),
  url: z.string().url(),
}).passthrough()

const trustBannerItemSchema = z.object({
  icon: z.string().optional(),
  text: z.string().min(1),
}).passthrough()

const testimonialItemSchema = z.object({
  quote: z.string().min(1),
  author: z.string().min(1),
  role: z.string().optional(),
  avatar_url: z.string().optional(),
}).passthrough()

// More home sections (2026-12-17): how it's made, meet the makers, FAQ,
// lookbook. Every field is optional on purpose: the editor's "+ Add" makes an
// empty card, and a required field there would 400 the WHOLE theme save until
// it was filled. The storefront skips items with nothing to show.
const processStepItemSchema = z.object({
  title: z.string().max(120).optional(),
  description: z.string().max(600).optional(),
  image_url: z.string().optional(),
}).passthrough()

const makerItemSchema = z.object({
  name: z.string().max(120).optional(),
  place: z.string().max(120).optional(),
  craft: z.string().max(120).optional(),
  bio: z.string().max(600).optional(),
  image_url: z.string().optional(),
  link: z.string().optional(),
}).passthrough()

const faqItemSchema = z.object({
  question: z.string().max(300).optional(),
  answer: z.string().max(2000).optional(),
}).passthrough()

const lookbookItemSchema = z.object({
  image_url: z.string().optional(),
  caption: z.string().max(200).optional(),
  link: z.string().optional(),
}).passthrough()

const animationTypeEnum = z.enum([
  "none",
  "fade-up",
  "fade-in",
  "fade-down",
  "slide-left",
  "slide-right",
  "zoom-in",
  "zoom-out",
])

export const websiteThemeSchema = z.object({
  // Named style kit last applied (lib/storefront/theme-kits.ts). Informational.
  kit: z.string().max(64).optional(),
  // Structural layout choices (jyt#2636). Unset = the classic layout.
  layout: z
    .object({
      header: z.enum(["classic", "inline", "stacked", "minimal", "mega", "drawer", "editorial"]).optional(),
    })
    .passthrough()
    .optional(),
  branding: z
    .object({
      logo_url: z.string().optional(),
      store_name: z.string().optional(),
      favicon_url: z.string().optional(),
      tagline: z.string().optional(),
    })
    .passthrough()
    .optional(),
  colors: z
    .object({
      primary: hexColor,
      secondary: hexColor,
      background: hexColor,
      text: hexColor,
      accent: hexColor,
      muted: hexColor,
      border: hexColor,
    })
    .passthrough()
    .optional(),
  typography: z
    .object({
      font_family: z.string().optional(),
      heading_font_family: z.string().optional(),
      base_font_size: z.string().optional(),
      heading_weight: z.string().optional(),
    })
    .passthrough()
    .optional(),
  buttons: z
    .object({
      border_radius: z.string().optional(),
      primary_style: z.enum(["filled", "outline", "underline"]).optional(),
    })
    .passthrough()
    .optional(),
  animations: z
    .object({
      enabled: z.boolean().optional(),
      global_duration: z.enum(["fast", "normal", "slow"]).optional(),
      hero_entrance: animationTypeEnum.optional(),
      section_entrance: z.enum(["none", "fade-up", "stagger"]).optional(),
      stagger_delay: z.number().min(50).max(500).optional(),
    })
    .passthrough()
    .optional(),
  hero: z
    .object({
      layout: z.enum(["center", "left", "right", "split", "editorial", "minimal", "framed"]).optional(),
      animation: animationTypeEnum.optional(),
      bg_animation: z.enum(["none", "ken-burns", "zoom-in", "fade-in", "pan-left", "pan-right"]).optional(),
      badge_text: z.string().optional(),
      title: z.string().optional(),
      subtitle: z.string().optional(),
      description: z.string().optional(),
      background_image_url: z.string().optional(),
      overlay_opacity: z.number().min(0).max(100).optional(),
      cta_text: z.string().optional(),
      cta_link: z.string().optional(),
      secondary_cta_text: z.string().optional(),
      secondary_cta_link: z.string().optional(),
      features: z.array(heroFeatureSchema).optional(),
      min_height: z.string().optional(),
    })
    .passthrough()
    .optional(),
  navigation: z
    .object({
      links: z.array(navigationLinkSchema).optional(),
      show_account_link: z.boolean().optional(),
      show_cart_icon: z.boolean().optional(),
      show_search: z.boolean().optional(),
      sticky: z.boolean().optional(),
      style: z.enum(["transparent", "solid", "bordered"]).optional(),
    })
    .passthrough()
    .optional(),
  footer: z
    .object({
      text: z.string().optional(),
      copyright_text: z.string().optional(),
      social_links: z.array(socialLinkSchema).optional(),
      show_newsletter: z.boolean().optional(),
      newsletter_heading: z.string().optional(),
      newsletter_description: z.string().optional(),
    })
    .passthrough()
    .optional(),
  home_sections: z
    .object({
      show_featured_collections: z.boolean().optional(),
      featured_collection_count: z.number().min(1).max(10).optional(),
      products_per_collection: z.number().min(1).max(12).optional(),
      collection_heading: z.string().optional(),
      empty_state_product_name: z.string().optional(),
      show_categories: z.boolean().optional(),
      category_heading: z.string().optional(),
      sections_order: z
        .array(
          z.enum([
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
          ])
        )
        .optional(),
      trust_banner: z
        .object({
          items: z.array(trustBannerItemSchema).optional(),
          background: hexColor,
          // Optional explicit text colour. Renderer auto-flips text
          // light/dark based on `background` luminance when omitted.
          text_color: hexColor,
        })
        .passthrough()
        .optional(),
      text_with_image: z
        .object({
          title: z.string().optional(),
          description: z.string().optional(),
          image_url: z.string().optional(),
          cta_text: z.string().optional(),
          cta_link: z.string().optional(),
          layout: z.enum(["image-left", "image-right"]).optional(),
        })
        .passthrough()
        .optional(),
      testimonials: z
        .object({
          heading: z.string().optional(),
          items: z.array(testimonialItemSchema).optional(),
        })
        .passthrough()
        .optional(),
      banner: z
        .object({
          title: z.string().optional(),
          description: z.string().optional(),
          background_image_url: z.string().optional(),
          background_color: hexColor,
          // Optional explicit text colour. Renderer auto-flips text
          // light/dark based on `background_color` luminance when
          // omitted.
          text_color: hexColor,
          cta_text: z.string().optional(),
          cta_link: z.string().optional(),
        })
        .passthrough()
        .optional(),
      newsletter: z
        .object({
          heading: z.string().optional(),
          description: z.string().optional(),
          placeholder: z.string().optional(),
          button_text: z.string().optional(),
          success_text: z.string().optional(),
          interest: z.string().optional(),
        })
        .passthrough()
        .optional(),
      process_steps: z
        .object({
          heading: z.string().optional(),
          subheading: z.string().optional(),
          items: z.array(processStepItemSchema).max(6).optional(),
        })
        .passthrough()
        .optional(),
      makers: z
        .object({
          heading: z.string().optional(),
          subheading: z.string().optional(),
          items: z.array(makerItemSchema).max(12).optional(),
        })
        .passthrough()
        .optional(),
      faq: z
        .object({
          heading: z.string().optional(),
          items: z.array(faqItemSchema).max(20).optional(),
        })
        .passthrough()
        .optional(),
      lookbook: z
        .object({
          heading: z.string().optional(),
          subheading: z.string().optional(),
          items: z.array(lookbookItemSchema).max(12).optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough()
    .optional(),
  product_page: z
    .object({
      show_related_products: z.boolean().optional(),
      related_heading: z.string().optional(),
      show_tabs: z.boolean().optional(),
      show_breadcrumbs: z.boolean().optional(),
      show_sku: z.boolean().optional(),
      show_stock_status: z.boolean().optional(),
      image_layout: z.enum(["gallery", "single", "grid"]).optional(),
      // "center" keeps the gallery between the description and the buy box.
      // Left/right push it to an edge, which pulls those two narrow columns
      // together so the description renders beside Add to cart. Center was
      // previously only reachable by omitting the key entirely, which the
      // editor could not do — so every partner who touched this setting got
      // the collapsed layout.
      gallery_position: z.enum(["left", "center", "right"]).optional(),
      description_layout: z.enum(["tabs", "accordion", "stacked"]).optional(),
      // #1364 — the full-width band BELOW the gallery. Distinct from
      // `description_layout`, which only ever chose a container for two
      // hardcoded panels inside the 300px sticky column.
      detail_band: detailBandSchema.optional(),
      cta_text: z.string().optional(),
      sample_product_name: z.string().optional(),
      sample_product_price: z.string().optional(),
    })
    .passthrough()
    .optional(),
  cart: z
    .object({
      heading: z.string().optional(),
      empty_message: z.string().optional(),
      empty_cta_text: z.string().optional(),
      empty_cta_link: z.string().optional(),
      show_sign_in_prompt: z.boolean().optional(),
      checkout_button_text: z.string().optional(),
      show_order_summary: z.boolean().optional(),
      show_free_shipping_bar: z.boolean().optional(),
      free_shipping_threshold: z.string().optional(),
    })
    .passthrough()
    .optional(),
}).passthrough()

export type WebsiteTheme = z.infer<typeof websiteThemeSchema>
