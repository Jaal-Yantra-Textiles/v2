import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import {
  logWorkflowPhases,
  partnerStoreLocationIds,
  validatePartnerOwnsEntities,
  validatePartnerStoreAccess,
} from "../../../helpers"
import listStoreProductsWorkflow from "../../../../../workflows/partner/list-store-products"
import { createPartnerProductWorkflow } from "../../../../../workflows/partner/create-partner-product"
import { productBodyEntityIds } from "./body-entity-ids"
import { linkedOptionProblems, linkedOptionsInBody } from "./linked-options"
import { initialStockInBody } from "./initial-stock"
import { foreignKitItemIds, kitItemIdsInBody } from "./kit-items"
import { resolvePartnerHomeLocation } from "../../../lib/partner-home-location"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )

  // Auth is all this route contributes — the listing (and its response shape)
  // belongs to the workflow so the admin inspection mirror runs the same code
  // rather than a second copy of it (#843).
  const { result } = await listStoreProductsWorkflow(req.scope).run({
    input: {
      partnerId: partner.id,
      storeId: store.id,
    },
  })

  res.json(result)
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const t0 = Date.now()

  const { partner, store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )

  // Validate both ends: a collection or category named in the body must be
  // one of this partner's, or a partner could file their product into JYT's
  // or another partner's collection. `type_id` is global by design.
  const { collectionIds, categoryIds } = productBodyEntityIds(
    req.body as Record<string, any>
  )
  if (collectionIds.length) {
    await validatePartnerOwnsEntities(
      req.auth_context,
      "product_collections",
      collectionIds,
      req.scope,
      req.params.id
    )
  }
  if (categoryIds.length) {
    await validatePartnerOwnsEntities(
      req.auth_context,
      "product_categories",
      categoryIds,
      req.scope,
      req.params.id
    )
  }

  // A shared option (Colour, Size…) linked by id: core would link whatever it
  // is given, so the partner rules are checked here first.
  const linked = linkedOptionsInBody(req.body as Record<string, any>)
  if (linked.length) {
    const productService: any = req.scope.resolve(Modules.PRODUCT)
    const rows = await productService.listProductOptions(
      { id: linked.map((l) => l.id) },
      { relations: ["values"] }
    )
    const problems = linkedOptionProblems(linked, rows ?? [], partner.id)
    if (problems.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, problems.join(" "))
    }
  }

  // Kit items must be the partner's own stock (see kit-items.ts).
  const kitItemIds = kitItemIdsInBody(req.body as Record<string, any>)
  if (kitItemIds.length) {
    const inventoryService: any = req.scope.resolve(Modules.INVENTORY)
    const levels = await inventoryService.listInventoryLevels(
      { inventory_item_id: kitItemIds },
      { select: ["inventory_item_id", "location_id"] }
    )
    const locationIds = await partnerStoreLocationIds(store, req.scope)
    const { location_id: homeLocationId } = await resolvePartnerHomeLocation(
      req.auth_context,
      req.scope
    )
    if (homeLocationId) {
      locationIds.add(homeLocationId)
    }
    const foreign = foreignKitItemIds(kitItemIds, levels ?? [], locationIds)
    if (foreign.length) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Stock item ${foreign.join(", ")} is not in your warehouse. Pick a kit item from your own stock.`
      )
    }
  }

  // Stock typed at create (#2992): checked and its warehouse resolved BEFORE
  // anything is created, then written inside the workflow (undone with it).
  const stockIn = initialStockInBody(req.body as Record<string, any>)
  if (stockIn.problems.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      stockIn.problems.join(" ")
    )
  }
  let initialStock: { locationId: string; entries: typeof stockIn.entries } | null =
    null
  if (stockIn.entries.length) {
    // The partner's own warehouse only: this store's default location, else
    // their home warehouse. Never a location picked from the body.
    const locationId =
      store.default_location_id ||
      (await resolvePartnerHomeLocation(req.auth_context, req.scope))
        .location_id
    if (!locationId) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "You have no warehouse yet, so stock cannot be saved. Leave stock at 0, or add a warehouse first, then add stock from the product page."
      )
    }
    initialStock = { locationId, entries: stockIn.entries }
  }

  // Everything past auth — sales-channel injection, the #859 artisan proposal
  // gate, inventory-level seeding and the FX fanout — lives in
  // `create-partner-product` so this route and the legacy
  // `POST /partners/products` cannot drift apart again (#1380).
  const { result } = await createPartnerProductWorkflow(req.scope).run({
    input: {
      partnerId: partner.id,
      storeId: store.id,
      // `stock_quantity` stripped: core createProducts does not know it.
      product: stockIn.body,
      // This route has always tolerated a store with no default sales channel.
      requireSalesChannel: false,
      initialStock,
    },
  })

  logWorkflowPhases(
    logger,
    "partners/stores/products",
    req.get("x-request-id") || "-",
    Date.now() - t0,
    result.phases
  )

  res.status(201).json({ product: result.product })
}
