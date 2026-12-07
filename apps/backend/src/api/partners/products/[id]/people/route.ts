import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { notifySellerOfMakerEdit } from "../../../../../lib/maker-products"
import {
  linkProductWithPersonWorkflow,
  unlinkProductFromPersonWorkflow,
} from "../../../../../workflows/products/link-unlink-products-with-people"
import { assertProductAccess } from "../../lib/assert-product-ownership"

/**
 * The people (artisans) credited on a product (#2732). The owner or the
 * product's maker may credit and un-credit THEIR OWN people only — a partner
 * can never attach, or remove, someone from another partner's team.
 *
 * GET    /partners/products/:id/people
 * POST   /partners/products/:id/people   { person_id }
 * DELETE /partners/products/:id/people   { person_id }
 */

const myPeopleIds = async (scope: any, partnerId: string): Promise<Set<string>> => {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "partners", fields: ["id", "people.id"], filters: { id: partnerId } })
  return new Set(((data?.[0]?.people || []) as any[]).map((p) => p?.id).filter(Boolean))
}

const credited = async (scope: any, productId: string, mine: Set<string>) => {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "people.id", "people.first_name", "people.last_name"],
    filters: { id: productId },
  })
  return ((data?.[0]?.people || []) as any[])
    .filter(Boolean)
    .map((p) => ({
      id: p.id,
      name: [p.first_name, p.last_name].filter(Boolean).join(" ") || "Unnamed",
      yours: mine.has(p.id),
    }))
}

const personIdFrom = (req: AuthenticatedMedusaRequest) => {
  const id = String(((req.body as any) || {}).person_id || "").trim()
  if (!id) throw new MedusaError(MedusaError.Types.INVALID_DATA, "person_id is required")
  return id
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner } = await assertProductAccess(req, req.params.id, { allowMaker: true })
  const mine = await myPeopleIds(req.scope, partner.id)
  res.json({ people: await credited(req.scope, req.params.id, mine) })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const productId = req.params.id
  const { partner, via } = await assertProductAccess(req, productId, { allowMaker: true })
  const personId = personIdFrom(req)
  const mine = await myPeopleIds(req.scope, partner.id)
  if (!mine.has(personId)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You can only credit people from your own team.")
  }
  const current = await credited(req.scope, productId, mine)
  if (!current.some((p) => p.id === personId)) {
    await linkProductWithPersonWorkflow(req.scope).run({ input: { productId, personId } })
    if (via === "maker") {
      void notifySellerOfMakerEdit(req.scope, { product_id: productId, maker_partner_id: partner.id, what: "who made it" })
    }
  }
  res.json({ people: await credited(req.scope, productId, mine) })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const productId = req.params.id
  const { partner, via } = await assertProductAccess(req, productId, { allowMaker: true })
  const personId = personIdFrom(req)
  const mine = await myPeopleIds(req.scope, partner.id)
  if (!mine.has(personId)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You can only remove people from your own team.")
  }
  await unlinkProductFromPersonWorkflow(req.scope).run({ input: { productId, personId } })
  if (via === "maker") {
    void notifySellerOfMakerEdit(req.scope, { product_id: productId, maker_partner_id: partner.id, what: "who made it" })
  }
  res.json({ people: await credited(req.scope, productId, mine) })
}
