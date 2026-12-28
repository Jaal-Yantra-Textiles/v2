/**
 * `describeCatalogue()`: the catalogue as compact JSON, for a model.
 *
 * This is what goes in the assistant's tool description: what elements exist,
 * what each accepts, which operations change a store. It is GENERATED from the
 * same schemas that validate, so the description cannot drift from the check.
 */
import { z } from "zod"

import { BRAND_TOKENS } from "./brand"
import { describeStyles } from "./styles"
import {
  ELEMENT_CATALOGUE,
  GRID_COLUMNS,
  GRID_PLACEMENT_KEYS,
  PAGE_ELEMENT_TYPES,
  allowedOnPages,
  listSettingKeys,
} from "./catalogue"
import {
  FREE_LAYOUT_MAX_CHILDREN,
  FREE_LAYOUT_MAX_DEPTH,
  FREE_LAYOUT_MAX_NODES,
} from "./free-layout"
import { OP_DESCRIPTIONS, OP_NAMES, OP_SCHEMAS } from "./ops"
import { CSS_LENGTH_RULE, HEX_RULE, IMAGE_RULE, LINK_RULE, TEXT_RULE } from "./safe-values"
import {
  ELEMENT_ID_RULE,
  MAX_ELEMENTS_PER_REGION,
  MAX_OPS_PER_CALL,
  MAX_PAGES,
  PAGE_SLUG_RULE,
  RESERVED_PAGE_SLUGS,
  SHELL_REGIONS,
  SHELL_SCHEMA_VERSION,
  ShellRegion,
} from "./types"

const REGION_DESCRIPTIONS: Record<ShellRegion, string> = {
  header: "The bar at the top of every page.",
  footer: "The foot of every page.",
  home: "The home page: sections shown top to bottom in list order.",
  product: "The product page: its parts. The product itself supplies the content.",
  cart: "The cart page.",
}

/** JSON Schema without the noise a model does not need. */
function compact(node: any): any {
  if (Array.isArray(node)) return node.map(compact)
  if (!node || typeof node !== "object") return node
  const out: Record<string, any> = {}
  for (const key of Object.keys(node)) {
    if (key === "$schema" || key === "additionalProperties") continue
    out[key] = compact(node[key])
  }
  return out
}

const jsonSchema = (schema: z.ZodType): any =>
  compact(z.toJSONSchema(schema, { unrepresentable: "any" }))

export type CatalogueDescription = {
  schema_version: number
  how_it_works: string[]
  value_rules: Record<string, string>
  regions: Record<string, { description: string; max_elements: number }>
  pages: {
    description: string
    max_pages: number
    max_elements: number
    slug_rule: string
    reserved_slugs: string[]
    element_types: string[]
  }
  read_tools: Record<string, { description: string; returns: string }>
  brand_tokens: Record<string, { description: string; value: any }>
  elements: Record<
    string,
    {
      description: string
      regions: string[]
      allowed_on_pages: boolean
      variants: string[]
      max_per_region: number
      required: boolean
      /** Drawn by today's (classic) storefront. Every type is drawn on a store whose drawing is "shell". */
      drawn_by_storefront: boolean
      /** Takes the two grid_placement settings as well as its own. */
      placeable_on_grid: boolean
      list_settings: string[]
      /** The setting names; their exact values come with `settings`, on request. */
      setting_names: string[]
      /** Full JSON schema of the settings: only for the types asked for (`elements`). */
      settings?: any
    }
  >
  grid_placement: { description: string; settings: any }
  operations: Record<string, { description: string; shape: any }>
}

/** The two placement settings are the same on every block: said once, not 17 times. */
function withoutGridPlacement(schema: any): any {
  if (!schema?.properties) return schema
  const properties = { ...schema.properties }
  for (const key of GRID_PLACEMENT_KEYS) delete properties[key]
  return { ...schema, properties }
}

/** At most this many element types' full settings in one answer (keeps every answer small). */
export const MAX_DETAILED_ELEMENTS = 8

export type CatalogueOptions = {
  /**
   * Element types whose full settings schema to include. The overview (every
   * type's description, variants, limits and setting names, the brand, the
   * grid and every operation) always comes; exact setting values only for
   * these, so the answer stays small however the catalogue grows.
   */
  elements?: string[]
}

export function describeCatalogue(options: CatalogueOptions = {}): CatalogueDescription {
  const detailed = new Set(options.elements ?? [])
  const regions: CatalogueDescription["regions"] = {}
  for (const region of SHELL_REGIONS) {
    regions[region] = {
      description: REGION_DESCRIPTIONS[region],
      max_elements: MAX_ELEMENTS_PER_REGION,
    }
  }

  const brand_tokens: CatalogueDescription["brand_tokens"] = {}
  for (const path of Object.keys(BRAND_TOKENS)) {
    brand_tokens[path] = {
      description: BRAND_TOKENS[path].description,
      value: jsonSchema(BRAND_TOKENS[path].schema),
    }
  }

  const elements: CatalogueDescription["elements"] = {}
  for (const def of Object.values(ELEMENT_CATALOGUE)) {
    elements[def.type] = {
      description: def.description,
      regions: [...def.regions],
      allowed_on_pages: allowedOnPages(def),
      variants: [...def.variants],
      max_per_region: def.max_per_region,
      required: def.required,
      drawn_by_storefront: def.legacy !== null,
      placeable_on_grid: allowedOnPages(def),
      list_settings: listSettingKeys(def),
      setting_names: Object.keys(def.settings.shape).filter((k) => !GRID_PLACEMENT_KEYS.includes(k)),
      ...(detailed.has(def.type) ? { settings: withoutGridPlacement(jsonSchema(def.settings)) } : {}),
    }
  }

  const operations: CatalogueDescription["operations"] = {}
  for (const name of OP_NAMES) {
    // Style operations are described with the styles (describeStorefrontStyles),
    // which have their own size budget; the catalogue only points there.
    if ((STYLE_OP_NAMES as readonly string[]).includes(name)) continue
    operations[name] = {
      description: OP_DESCRIPTIONS[name],
      shape: jsonSchema(OP_SCHEMAS[name]),
    }
  }

  return {
    schema_version: SHELL_SCHEMA_VERSION,
    how_it_works: [
      "A store is a shell of regions; each region is an ordered list of elements { id, type, variant?, hidden?, settings }.",
      "Change a store ONLY by sending a list of operations. Every operation names the element it touches by id.",
      `A list of operations is applied all together or not at all (at most ${MAX_OPS_PER_CALL} per call). On refusal you get errors with path, expected and got: fix those and send the whole list again.`,
      "Send data only. There is no way to send HTML, CSS or code; unknown keys are refused.",
      "To change one entry of a list (a FAQ question, a menu link), use the item operations, not update_settings.",
      "Elements marked required are the page frame: they cannot be removed or hidden.",
      "Exact settings of a type: call describe_storefront_shell with `elements` (up to 8 type names) before writing its settings. The overview lists only setting names.",
      "drawn_by_storefront=false: shown only on a store whose drawing is shell (set_drawing, see describe_storefront_styles); on a classic store it is stored, not shown. Never tell the partner it is live unless it is.",
      "Before you write anything, READ the store: get_storefront_shell for what is there now (ids, pages), and the read_tools for its real images, products and collections.",
      "Images are picked, never invented: a setting marked ref=media must be a url that list_storefront_media or list_storefront_products returned for THIS store, copied exactly. Any other image is refused.",
      "Products and collections are picked the same way: a setting marked ref=product or ref=collection must be a handle from list_storefront_products / list_storefront_collections.",
      "Operations in one call run in the order given: add a page before anything that links to it or sits on it. max_per_region counts per list, so each custom page has its own allowance.",
      "Links into the shop are written /store (all products), /collections/<collection handle>, /products/<product handle>.",
      "Deeper styling of every part: describe_storefront_styles.",
      "Custom pages: add_page, then add_element with `page` to fill it. Link to a page as page:<page id> (in the menu, a button, anywhere a link goes); never write its address by hand.",
    ],
    value_rules: {
      text: TEXT_RULE,
      link: LINK_RULE,
      image: IMAGE_RULE,
      colour: HEX_RULE,
      length: CSS_LENGTH_RULE,
      id: ELEMENT_ID_RULE,
      free_layout: `at most ${FREE_LAYOUT_MAX_DEPTH} levels, ${FREE_LAYOUT_MAX_NODES} pieces in all, ${FREE_LAYOUT_MAX_CHILDREN} children per stack or grid`,
    },
    regions,
    pages: {
      description:
        "Custom pages (About, Our story, Size guide), each served at /pages/<slug> with its own ordered list of elements. A page takes the same blocks as the home page.",
      max_pages: MAX_PAGES,
      max_elements: MAX_ELEMENTS_PER_REGION,
      slug_rule: PAGE_SLUG_RULE,
      reserved_slugs: [...RESERVED_PAGE_SLUGS],
      element_types: [...PAGE_ELEMENT_TYPES],
    },
    grid_placement: {
      description: `Every element with placeable_on_grid=true also takes these two settings (set them with update_settings or add_element like any other). The page is ${GRID_COLUMNS} columns wide: column_start is the column the block begins at, column_span how many it covers; without them the block is full width. A span running past column ${GRID_COLUMNS} is cut there. On a phone every block is full width. For an off-centre page. Drawn only when the store's drawing is shell.`,
      settings: {
        column_start: { type: "integer", minimum: 1, maximum: GRID_COLUMNS },
        column_span: { type: "integer", minimum: 1, maximum: GRID_COLUMNS },
      },
    },
    read_tools: {
      get_storefront_shell: {
        description: "The store as it stands: brand, regions, pages, every element with its id and settings, and the version number to send back as based_on.",
        returns: "{ latest_version, published_version, published: { version, doc }, draft: { version, doc } | null }",
      },
      list_storefront_media: {
        description: "Every image this store may use: its media library (logo, banners, story photos) and its product photos. The only source of values for ref=media settings.",
        returns: "[{ url, name?, alt?, width?, height?, source: 'library' | 'product', product_handle? }]",
      },
      list_storefront_products: {
        description: "The store's own published products. The only source of values for ref=product settings.",
        returns: "[{ handle, title, thumbnail?, images: [url], collection_handle? }]",
      },
      describe_storefront_styles: {
        description: "Every style and the set_style / set_drawing operations.",
        returns: "{ tokens, components, operations }",
      },
      list_storefront_collections: {
        description: "The collections this store shows. The only source of values for ref=collection settings.",
        returns: "[{ handle, title, product_count }]",
      },
    },
    brand_tokens,
    elements,
    operations,
  }
}

const STYLE_OP_NAMES = ["set_style", "set_drawing"] as const

/** The styles description plus the two operations that change styles. */
export function describeStorefrontStyles() {
  const operations: Record<string, { description: string; shape: any }> = {}
  for (const name of STYLE_OP_NAMES) {
    operations[name] = { description: OP_DESCRIPTIONS[name], shape: jsonSchema(OP_SCHEMAS[name]) }
  }
  return { ...describeStyles(), operations }
}
