import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import * as fs from "fs"
import * as path from "path"

import {
  SELLER_TERMS_VERSION,
  SUPPLY_TERMS_VERSION,
  termsAcceptance,
  withTermsAccepted,
  withTermsAcceptedFor,
} from "../../apps/backend/src/lib/seller-terms"
import { createInventoryOrderWorkflow } from "../../apps/backend/src/workflows/inventory_orders/create-inventory-orders"

/**
 * Fixture for `partner-orders-one-list.spec.ts` (#2948), which checks the one
 * Orders list and writes the screenshots for the web-jyt guide "Your orders".
 *
 * Seeds a partner that can log in, with:
 *  - a warehouse of its own (partner ↔ stock location link), and an
 *    inventory order JYT sends there: an Incoming delivery row;
 *  - two designs it made that are not ordered yet: Design rows.
 *
 * Run: pnpm --filter @jyt/backend exec medusa exec ../../e2e/helpers/e2e-seed-orders-one-list.ts
 * Writes apps/backend/.e2e-orders-one-list-seed.json for the spec.
 */
const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-orders-one-list-seed.json")
const PASSWORD = "supersecret"
const PHOTO =
  "https://automatic.jaalyantra.com/automatica/kantha-quilt-white-rolled-01M8XKCZTMNQAF45AG5XBV530Z.jpg"

export default async function seedOrdersOneList({ container }: ExecArgs) {
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const partnerModule: any = container.resolve("partner")
  const designService: any = container.resolve("design")
  const authModule: any = container.resolve(Modules.AUTH)
  const stockLocation: any = container.resolve(Modules.STOCK_LOCATION)
  const inventoryService: any = container.resolve(Modules.INVENTORY)
  const stamp = Date.now()

  // ── Partner who can log in (active, verified, email verified, terms done) ──
  const email = `e2e-orders-${stamp}@jyt.test`
  const partner = await partnerModule.createPartners({
    name: "Murshidabad Kantha Collective",
    handle: `e2e-orders-${stamp}`,
    status: "active",
    is_verified: true,
  })
  await partnerModule.updatePartners({
    id: partner.id,
    metadata: withTermsAcceptedFor(
      "supply",
      withTermsAccepted(partner.metadata, termsAcceptance(SELLER_TERMS_VERSION, { "user-agent": "e2e-seed" }, null)),
      termsAcceptance(SUPPLY_TERMS_VERSION, { "user-agent": "e2e-seed" }, null)
    ),
  })
  await partnerModule.createPartnerAdmins({ email, first_name: "Rehana", last_name: "Begum", role: "admin", partner_id: partner.id })
  const reg: any = await authModule.register("emailpass", { body: { email, password: PASSWORD } } as any)
  if (!reg?.success) throw new Error(`orders seed: register failed: ${reg?.error}`)
  const identity: any = await authModule.updateAuthIdentities({ id: reg.authIdentity.id, app_metadata: { partner_id: partner.id } })
  const now = new Date()
  await authModule.createAuthVerifications([
    { auth_identity_id: identity.id, entity_id: email, entity_type: "email", code_provider: "emailpass", requested_at: now, verified_at: now },
  ])

  // ── The partner's warehouse, and an inventory order JYT sends there ──
  const mkLocation = async (name: string) => {
    const r = await stockLocation.createStockLocations({ name })
    return (Array.isArray(r) ? r[0] : r).id as string
  }
  const warehouseId = await mkLocation("Murshidabad workshop")
  const jytId = await mkLocation("JYT Dharamshala")
  await link.create({
    partner: { partner_id: partner.id },
    [Modules.STOCK_LOCATION]: { stock_location_id: warehouseId },
  })
  const yarn = await inventoryService.createInventoryItems({
    title: "Cotton thread, indigo",
    sku: `e2e-orders-thread-${stamp}`,
    requires_shipping: true,
  })
  const yarnId = (Array.isArray(yarn) ? yarn[0] : yarn).id as string
  const { result: inventoryOrder, errors } = await createInventoryOrderWorkflow(container).run({
    input: {
      quantity: 20,
      total_price: 20 * 180,
      currency_code: "inr",
      status: "Shipped",
      expected_delivery_date: new Date(Date.now() + 5 * 864e5),
      order_date: new Date(),
      shipping_address: {},
      stock_location_id: warehouseId,
      from_stock_location_id: jytId,
      is_sample: false,
      order_lines: [{ inventory_item_id: yarnId, quantity: 20, price: 180 }],
    } as any,
    throwOnError: false,
  })
  if (errors?.length) throw new Error(`orders seed: inventory order failed: ${errors[0]?.error?.message}`)
  const inventoryOrderId = (inventoryOrder as any)?.order?.id ?? (inventoryOrder as any)?.id

  // ── Two designs the partner made that are not ordered yet ──
  const designIds: string[] = []
  for (const name of ["White kantha quilt, queen", "Indigo kantha stole"]) {
    const d = await designService.createDesigns({
      name,
      description: "e2e: a design not ordered yet",
      design_type: "Original",
      status: "Conceptual",
      priority: "Medium",
      owner_partner_id: partner.id,
      media_files: [{ id: `mf_${stamp}_${designIds.length}`, url: PHOTO, isThumbnail: true }],
    })
    const id = (Array.isArray(d) ? d[0] : d).id as string
    await link.create({ design: { design_id: id }, partner: { partner_id: partner.id } })
    designIds.push(id)
  }

  fs.writeFileSync(
    SEED_FILE,
    JSON.stringify(
      {
        partnerId: partner.id,
        partnerEmail: email,
        partnerPassword: PASSWORD,
        warehouseId,
        inventoryOrderId,
        designIds,
        designNames: ["White kantha quilt, queen", "Indigo kantha stole"],
      },
      null,
      2
    )
  )
  logger.info(`orders seed: wrote ${SEED_FILE}`)
}
