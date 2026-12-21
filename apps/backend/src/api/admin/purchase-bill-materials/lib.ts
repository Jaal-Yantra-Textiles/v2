import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * #2990 — names for the admin's JYT material screens: a list of ids is not
 * something a person can act on. Best-effort: a name that cannot be read is
 * shown as its id by the screen, never a failed list.
 */
export async function readMaterialNames(
  container: any,
  ids: { partner_ids?: Array<string | null | undefined>; design_ids?: Array<string | null | undefined>; item_ids?: Array<string | null | undefined> }
): Promise<{ partners: Map<string, string>; designs: Map<string, string>; items: Map<string, string> }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const uniq = (list?: Array<string | null | undefined>) => Array.from(new Set((list ?? []).filter(Boolean))) as string[]
  const read = async (entity: string, list: string[], field: string) => {
    const out = new Map<string, string>()
    if (!list.length) return out
    try {
      const { data } = await query.graph({ entity, fields: ["id", field], filters: { id: list } })
      for (const row of data ?? []) if (row?.[field]) out.set(row.id, row[field])
    } catch {
      /* ids are shown instead */
    }
    return out
  }
  const [partners, designs, items] = await Promise.all([
    read("partners", uniq(ids.partner_ids), "name"),
    read("design", uniq(ids.design_ids), "name"),
    read("inventory_item", uniq(ids.item_ids), "title"),
  ])
  return { partners, designs, items }
}

/** Why a line is waiting for a person, or null. */
export function materialNeedsALook(line: any): "leftover" | "cancel" | "shortfall" | null {
  if (line.status === "active" && line.metadata?.leftover_review) return "leftover"
  if ((line.status === "active" || line.status === "awaiting_payment") && line.metadata?.cancel_review) return "cancel"
  if (line.shortfall_status === "open") return "shortfall"
  return null
}
