import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"

/**
 * A design's material line says how much ONE piece needs (`planned_quantity`).
 * Until 2026-12-30 attaching JYT fabric added the TOTAL metres taken to it, so
 * 1.5 a piece became 31.5 after taking 30 m for 20 pieces.
 *
 * `planned_total_added` on the fabric line says whether its total went in:
 * NULL = attached by the old code, so it did; `false` = it did not, or a
 * person has since stated the figure for one piece. Never defaulted: a server
 * still on the old code while a deploy runs writes NULL, which is right.
 */

const q6 = (n: number) => Math.round(n * 1e6) / 1e6

/**
 * PURE: metres for one piece once this fabric line is taken back.
 *
 * Less than the line's own total: the total cannot be in it (a person typed
 * the figure before we kept track), so it stands. Nothing left: not given.
 */
export const metresAfterTakeBack = (
  planned: number | null,
  line: { quantity: number; planned_total_added?: boolean | null }
): number | null => {
  if (planned == null || line.planned_total_added === false) return planned
  const left = q6(planned - line.quantity)
  if (left < 0) return planned
  return left > 0 ? left : null
}

const billsOf = (container: any): any => container.resolve(ORDER_INVENTORY_MODULE, { allowUnregistered: true })

/** A person stated the metres for one piece, so no old total is in the figure any more. Returns the lines it marked. */
export async function markMetresStated(container: any, designId: string, itemIds: string[]): Promise<string[]> {
  const bills = billsOf(container)
  if (!bills || !itemIds.length) return []
  const lines: any[] = await bills.listPurchaseBillMaterials(
    { design_id: designId, inventory_item_id: itemIds, planned_total_added: null },
    { select: ["id"], take: null }
  )
  if (lines.length) await bills.updatePurchaseBillMaterials(lines.map((l) => ({ id: l.id, planned_total_added: false })))
  return lines.map((l) => l.id as string)
}

export async function undoMetresStated(container: any, lineIds: string[] | null | undefined) {
  if (lineIds?.length) await billsOf(container)?.updatePurchaseBillMaterials(lineIds.map((id) => ({ id, planned_total_added: null })))
}
