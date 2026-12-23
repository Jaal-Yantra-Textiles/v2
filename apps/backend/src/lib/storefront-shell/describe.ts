/**
 * `describeCatalogue()`: the catalogue as compact JSON, for a model.
 *
 * This is what goes in the assistant's tool description: what elements exist,
 * what each accepts, which operations change a store. It is GENERATED from the
 * same schemas that validate, so the description cannot drift from the check.
 */
import { z } from "zod"

import { BRAND_TOKENS } from "./brand"
import { ELEMENT_CATALOGUE, listSettingKeys } from "./catalogue"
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
  brand_tokens: Record<string, { description: string; value: any }>
  elements: Record<
    string,
    {
      description: string
      regions: string[]
      variants: string[]
      max_per_region: number
      required: boolean
      drawn_by_storefront: boolean
      list_settings: string[]
      settings: any
    }
  >
  operations: Record<string, { description: string; shape: any }>
}

export function describeCatalogue(): CatalogueDescription {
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
      variants: [...def.variants],
      max_per_region: def.max_per_region,
      required: def.required,
      drawn_by_storefront: def.legacy !== null,
      list_settings: listSettingKeys(def),
      settings: jsonSchema(def.settings),
    }
  }

  const operations: CatalogueDescription["operations"] = {}
  for (const name of OP_NAMES) {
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
      "Elements with drawn_by_storefront=false are stored but not shown yet: never tell the partner they are live.",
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
    brand_tokens,
    elements,
    operations,
  }
}
