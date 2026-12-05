/**
 * @route POST /partners/production-runs/:id/materials
 *
 * The partner (or maker) a run is assigned to adds a material they are using
 * for it — a catalog item (`inventory_item_id`) or a new local material from
 * their own shelf (`material`).
 *
 * Where the line lands, and why:
 *  - It goes on the run's DESIGN bill of materials (if not already there), so
 *    the material is part of what the design is made of.
 *  - If the run was ALLOTTED a fixed list of materials, the item is appended to
 *    that list too — otherwise the consumption gate would refuse it at
 *    completion — and stock is held for it. A run with no allotment stays
 *    unconstrained: adding one line must not suddenly narrow it to that line.
 *
 * The price of a new local material is recorded as pending and counts toward
 * no cost until an admin approves it (lib/partner-local-materials.ts).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  addToDesignBom,
  assertPartnerMayUseItem,
  createPartnerLocalMaterial,
} from "../../../../../lib/partner-local-materials"
import { readRunAllocation, setRunAllocation } from "../../../../../lib/production-run-allocation"
import { syncRunMaterialReservationsSafely } from "../../../../../lib/run-material-reservations"
import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import type ProductionRunService from "../../../../../modules/production_runs/service"
import { resolvePartnerHomeLocation } from "../../../lib/partner-home-location"
import type { PartnerAttachMaterialReq } from "../../../inventory-items/raw-materials/validators"

const CLOSED = new Set(["completed", "cancelled"])

export async function POST(
  req: AuthenticatedMedusaRequest<PartnerAttachMaterialReq> & {
    params: { id: string }
  },
  res: MedusaResponse
) {
  const { partner, location_id } = await resolvePartnerHomeLocation(
    req.auth_context,
    req.scope
  )
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  }

  const { id } = req.params
  const runs: ProductionRunService = req.scope.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(id).catch(() => null)
  if (!run || run.partner_id !== partner.id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${id} not found`)
  }
  if (CLOSED.has(run.status)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This run is ${run.status}; materials can no longer be added`
    )
  }

  const body = req.validatedBody
  let inventoryItemId = body.inventory_item_id
  let created = false
  if (body.material) {
    const made = await createPartnerLocalMaterial(req.scope, {
      partner_id: partner.id,
      location_id,
      material: body.material,
    })
    inventoryItemId = made.inventory_item_id
    created = true
  } else {
    await assertPartnerMayUseItem(req.scope, inventoryItemId!, partner.id)
  }

  let addedToDesign = false
  if (run.design_id) {
    const r = await addToDesignBom(req.scope, {
      design_id: run.design_id,
      inventory_item_id: inventoryItemId!,
      planned_quantity: body.planned_quantity,
      location_id,
      metadata: {
        added_by_partner_id: partner.id,
        production_run_id: id,
        ...(body.note ? { note: body.note } : {}),
      },
    })
    addedToDesign = r.added
  }

  const existing = await readRunAllocation(req.scope, id)
  const alreadyAllotted = existing.some((r) => r.inventory_item_id === inventoryItemId)
  // Append only to an EXISTING allotment. A run without a design has nowhere
  // else to record the line, so it starts an allotment of its own.
  const appendToRun = !alreadyAllotted && (existing.length > 0 || !run.design_id)

  let materialHold: any = null
  if (appendToRun) {
    await setRunAllocation(req.scope, {
      production_run_id: id,
      design_id: run.design_id ?? null,
      materials: [
        ...existing.map((r) => ({
          inventory_item_id: r.inventory_item_id,
          planned_quantity: r.planned_quantity,
          location_id: r.location_id,
          resolved_raw_material_id: r.resolved_raw_material_id,
          note: r.note,
          metadata: r.metadata,
        })),
        {
          inventory_item_id: inventoryItemId!,
          planned_quantity: body.planned_quantity ?? null,
          location_id,
          note: body.note ?? null,
          metadata: { added_by_partner_id: partner.id },
        },
      ],
    })
    materialHold = await syncRunMaterialReservationsSafely(
      req.scope,
      id,
      "partner-add-material"
    )
  }

  const materials = await readRunAllocation(req.scope, id)
  res.status(201).json({
    inventory_item_id: inventoryItemId,
    material_created: created,
    added_to_design: addedToDesign,
    added_to_run: appendToRun,
    materials,
    materials_constrained: materials.length > 0,
    ...(materialHold ? { material_hold: materialHold.summary } : {}),
  })
}
