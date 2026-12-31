import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"

import DesignInventoryLink from "../../../../links/design-inventory-link"
import { metresAfterTakeBack } from "../../../../lib/jyt-material-metres"
import { ORDER_INVENTORY_MODULE } from "../../../../modules/inventory_orders"
import { isLiveLine } from "../../../../modules/inventory_orders/lib/jyt-material"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

const ID = "audit-jyt-fabric-in-piece-metres"
const PAGE = 500

const paramsSchema = z.object({ design_id: z.string().trim().min(1).optional() })

/**
 * Designs whose metres for one piece still hold the total of JYT fabric taken
 * (see lib/jyt-material-metres.ts). Reports only: whether a person has since
 * typed the right figure is not on record for changes made before the marker,
 * so someone who knows the design has to correct it.
 */
export const auditJytFabricInPieceMetresJob: MaintenanceJob = {
  id: ID,
  label: "Find designs whose metres for one piece include a JYT fabric total",
  description:
    "Before 2026-12-30, attaching JYT fabric to a design added the total metres taken to the design's planned quantity, which is meant to be for ONE piece. Lists each design and fabric where that total may still be in the figure: what is on file, the totals taken, and what would be left without them. REPORTS ONLY AND CHANGES NOTHING, even with dry_run=false. Correct a design by saving its planned quantity.",
  params: [{ name: "design_id", type: "string", required: false, description: "Only this design (default: all)" }],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params)
    if (!parsed.success) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
    }
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)

    const lines: any[] = []
    for (let skip = 0; ; skip += PAGE) {
      const page: any[] = await bills.listPurchaseBillMaterials(
        { planned_total_added: null, ...(parsed.data.design_id ? { design_id: parsed.data.design_id } : {}) },
        { take: PAGE, skip, order: { id: "ASC" } }
      )
      lines.push(...page)
      if (page.length < PAGE) break
    }

    const groups = new Map<string, any[]>()
    // A withdrawn or lapsed line has already been taken back out.
    for (const line of lines.filter(isLiveLine)) {
      const key = `${line.design_id}|${line.inventory_item_id}`
      groups.set(key, [...(groups.get(key) ?? []), line])
    }

    const designIds = [...new Set([...groups.values()].map((g) => g[0].design_id))]
    const { data: links } = designIds.length
      ? await query.graph({
          entity: DesignInventoryLink.entryPoint,
          fields: ["design_id", "inventory_item_id", "planned_quantity", "design.name", "inventory_item.title"],
          filters: { design_id: designIds },
        })
      : { data: [] }

    const changes: MaintenanceChange[] = []
    for (const link of links as any[]) {
      const group = groups.get(`${link.design_id}|${link.inventory_item_id}`)
      if (!group || link.planned_quantity == null) continue
      const onFile = Number(link.planned_quantity)
      const left = group.reduce((p: number | null, l) => metresAfterTakeBack(p, { quantity: Number(l.quantity) }), onFile)
      if (left === onFile) continue
      changes.push({
        entity: "design_inventory",
        id: link.design_id,
        field: "planned_quantity",
        before: onFile,
        after: left,
        note:
          `${link.design?.name ?? link.design_id}, ${link.inventory_item?.title ?? link.inventory_item_id}: ${onFile} on file for one piece; ` +
          `taken from JYT in total: ${group.map((l) => Number(l.quantity)).join(" + ")}. ` +
          `${left == null ? "Nothing is left without the totals, so what one piece needs was never given." : `${left} is left without the totals.`} Not changed.`,
      })
    }

    return {
      job_id: ID,
      dry_run,
      applied: false,
      summary: `Reports only. ${changes.length} design material(s) may hold a JYT fabric total in the metres for one piece. Checked ${lines.length} fabric line(s) from before the fix.`,
      changes,
    }
  },
}
