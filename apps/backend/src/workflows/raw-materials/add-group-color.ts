import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createInventoryItemsWorkflow } from "@medusajs/medusa/core-flows"
import { RAW_MATERIAL_MODULE } from "../../modules/raw_material"
import { buildGroupColorTitle } from "../../modules/raw_material/lib/group-order-helpers"
import { createRawMaterialWorkflow } from "./create-raw-material"

export type AddGroupColorInput = {
  name?: string | null
  color: string
  description?: string | null
  composition?: string | null
  unit_of_measure?: string | null
  material_type_id?: string | null
  specifications?: any
  unit_cost?: number | null
  cost_currency?: string | null
  lead_time_days?: number | null
  minimum_order_quantity?: number | null
  attributes?: Record<string, any> | null
  metadata?: Record<string, any> | null
  media?: any
}

/**
 * Add a colour (a per-colour raw_material + its inventory item) to a group
 * (#817 S3). Shared by `POST /admin/raw-material-groups/:id/colors` and the dye
 * job (#2766), which needs the dyed colour of the fabric it was sent.
 *
 * Shared specs (composition / unit / material type / costs) default from the
 * group when omitted; width/weight/grade are per-colour and never inherited.
 */
export async function addGroupColor(
  container: any,
  groupId: string,
  body: AddGroupColorInput
): Promise<{ inventory_item_id: string; title: string }> {
  const service: any = container.resolve(RAW_MATERIAL_MODULE)
  const group = await service
    .retrieveRawMaterialGroup(groupId, { relations: ["material_type"] })
    .catch(() => null)
  if (!group) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Raw material group with id "${groupId}" not found`)
  }

  // #846 — fold the color into the title/name so sibling colors of a group are
  // distinguishable everywhere (the order-line picker reads the raw-material name).
  const title = buildGroupColorTitle(group.name, body.name, body.color)

  const { result: created } = await createInventoryItemsWorkflow(container).run({
    input: { items: [{ title }] },
  })
  const inventoryItem = ((created as any)?.items || (created as any) || [])[0]
  if (!inventoryItem?.id) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Failed to create inventory item for the color")
  }

  const inherit = <T,>(bodyVal: T | undefined | null, groupVal: T | undefined | null) =>
    bodyVal != null ? bodyVal : groupVal != null ? groupVal : undefined
  const opt = (key: string, value: unknown) =>
    value !== undefined && value !== null && value !== "" ? { [key]: value } : {}

  const rawMaterialData = {
    name: title,
    color: body.color,
    description: body.description ?? "",
    composition: body.composition ?? group.composition ?? "",
    unit_of_measure: body.unit_of_measure ?? group.unit_of_measure ?? "Other",
    ...(body.material_type_id
      ? { material_type_id: body.material_type_id }
      : group.material_type_id
        ? { material_type_id: group.material_type_id }
        : {}),
    ...opt("specifications", inherit(body.specifications, group.specifications)),
    ...opt("unit_cost", inherit(body.unit_cost, group.unit_cost)),
    ...opt("cost_currency", inherit(body.cost_currency, group.cost_currency)),
    ...opt("lead_time_days", inherit(body.lead_time_days, group.lead_time_days)),
    ...opt("minimum_order_quantity", inherit(body.minimum_order_quantity, group.minimum_order_quantity)),
    // Always seed `color` (the built-in axis) and fold in any extra axes.
    attributes: { ...(body.attributes ?? {}), color: body.color },
    ...(body.metadata ? { metadata: body.metadata } : {}),
    ...(body.media ? { media: body.media } : {}),
    group_id: groupId,
  }

  await createRawMaterialWorkflow(container).run({
    input: { inventoryId: inventoryItem.id, rawMaterialData } as any,
  })

  // Seed a zero-stock level at the group's default receiving location so the
  // color shares the same location as its siblings from the start (best-effort).
  if (group.stock_location_id) {
    try {
      const inventoryService: any = container.resolve(Modules.INVENTORY)
      await inventoryService.createInventoryLevels([
        { inventory_item_id: inventoryItem.id, location_id: group.stock_location_id, stocked_quantity: 0, incoming_quantity: 0 },
      ])
    } catch {
      // non-fatal — the color exists; a level can be seeded when it's ordered.
    }
  }
  return { inventory_item_id: inventoryItem.id, title }
}
