/**
 * The "free layout" element: a small tree of safe primitives that nests as
 * DATA. It is how a shop gets a section the catalogue has no ready block for,
 * without anyone shipping code: the storefront draws each node with a
 * component we wrote.
 *
 * Five primitives only: stack, grid, text, image, button.
 */
import { z } from "zod"

import { imageUrl, link, text } from "./safe-values"

export const FREE_LAYOUT_MAX_DEPTH = 4
export const FREE_LAYOUT_MAX_NODES = 40
export const FREE_LAYOUT_MAX_CHILDREN = 12

export const FREE_LAYOUT_KINDS = ["stack", "grid", "text", "image", "button"] as const

const GAPS =["none", "sm", "md", "lg"] as const
const ALIGNS = ["start", "center", "end"] as const

export type FreeLayoutNode =
  | {
      kind: "stack"
      direction?: "vertical" | "horizontal"
      gap?: (typeof GAPS)[number]
      align?: (typeof ALIGNS)[number]
      children: FreeLayoutNode[]
    }
  | {
      kind: "grid"
      columns: number
      gap?: (typeof GAPS)[number]
      children: FreeLayoutNode[]
    }
  | {
      kind: "text"
      text: string
      role?: "heading" | "subheading" | "body" | "caption"
      align?: (typeof ALIGNS)[number]
    }
  | {
      kind: "image"
      url: string
      alt?: string
      ratio?: "square" | "portrait" | "landscape" | "wide"
      link?: string
    }
  | {
      kind: "button"
      label: string
      href: string
      style?: "primary" | "secondary" | "link"
    }

export const freeLayoutNodeSchema: z.ZodType<FreeLayoutNode> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("stack"),
      direction: z.enum(["vertical", "horizontal"]).optional(),
      gap: z.enum(GAPS).optional(),
      align: z.enum(ALIGNS).optional(),
      children: z.array(freeLayoutNodeSchema).max(FREE_LAYOUT_MAX_CHILDREN),
    }),
    z.strictObject({
      kind: z.literal("grid"),
      columns: z.number().int().min(1).max(4),
      gap: z.enum(GAPS).optional(),
      children: z.array(freeLayoutNodeSchema).max(FREE_LAYOUT_MAX_CHILDREN),
    }),
    z.strictObject({
      kind: z.literal("text"),
      text: text(2000, 1),
      role: z.enum(["heading", "subheading", "body", "caption"]).optional(),
      align: z.enum(ALIGNS).optional(),
    }),
    z.strictObject({
      kind: z.literal("image"),
      url: imageUrl(),
      alt: text(200).optional(),
      ratio: z.enum(["square", "portrait", "landscape", "wide"]).optional(),
      link: link().optional(),
    }),
    z.strictObject({
      kind: z.literal("button"),
      label: text(80, 1),
      href: link(),
      style: z.enum(["primary", "secondary", "link"]).optional(),
    }),
  ])
)

/**
 * Depth of the tree (a lone leaf is 1) and how many nodes it holds.
 *
 * Runs BEFORE the schema: it stops walking once the tree is clearly over the
 * limits, so a hostile document cannot make the checker do unbounded work or
 * overflow the stack.
 */
export function measureFreeLayout(node: unknown): { depth: number; nodes: number } {
  let nodes = 0
  const walk = (n: any, depth: number): number => {
    nodes++
    if (nodes > FREE_LAYOUT_MAX_NODES * 4 || depth > FREE_LAYOUT_MAX_DEPTH * 4) {
      return depth
    }
    let max = depth
    if (n && typeof n === "object" && Array.isArray(n.children)) {
      for (const child of n.children) max = Math.max(max, walk(child, depth + 1))
    }
    return max
  }
  const depth = walk(node, 1)
  return { depth, nodes }
}

export const freeLayoutSettingsSchema = z.strictObject({
  root: freeLayoutNodeSchema,
  width: z.enum(["contained", "full"]).optional(),
  background: z.enum(["none", "muted", "primary"]).optional(),
})
