/**
 * Titles and behaviour hints for every MCP tool (`tools/list`).
 *
 * Claude and ChatGPT use them to decide when to ask the person first, and both
 * directories refuse a server that leaves one out. They are worked out from the
 * registry row, so a new tool gets them without anyone remembering to.
 *
 * 🔑 A hint is not a permission. The confirm rail in `dispatch.ts` is what
 * stops an unconfirmed call; these only tell a client how careful to be, so
 * when a row is unclear they err on the careful side.
 */
import type { McpToolDef } from "./types"
import { isSensitive } from "./schema"

export type McpToolAnnotations = {
  title: string
  readOnlyHint: boolean
  destructiveHint: boolean
  openWorldHint: boolean
}

/** Words a plain "first letter upper case" would get wrong. */
const WORDS: Record<string, string> = {
  ai: "AI",
  awb: "AWB",
  hs: "HS",
  id: "ID",
  jyt: "JYT",
  payu: "PayU",
  qr: "QR",
  upi: "UPI",
  shiprocket: "Shiprocket",
  stripe: "Stripe",
}

/** "list_missing_hs_codes" → "List missing HS codes". */
export const mcpToolTitle = (name: string): string => {
  const words = name.split("_").map((w) => WORDS[w] ?? w)
  const text = words.join(" ")
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Writes that only ever add something new, and so overwrite nothing. */
const ADDITIVE = /^(create|add|log|start|attach|copy)_/

export const mcpToolAnnotations = (
  def: Pick<McpToolDef, "name" | "method" | "write" | "sensitive" | "dangerous">,
  openWorldTools?: ReadonlySet<string>
): McpToolAnnotations => {
  const writes = !!def.write || def.method === "DELETE"
  return {
    title: mcpToolTitle(def.name),
    readOnlyHint: !writes,
    destructiveHint:
      writes && (isSensitive(def as McpToolDef) || !ADDITIVE.test(def.name)),
    openWorldHint: !!openWorldTools?.has(def.name),
  }
}
