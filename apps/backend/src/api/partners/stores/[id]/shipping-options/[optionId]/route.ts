import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  deleteShippingOptionsWorkflow,
  updateShippingOptionsWorkflow,
} from "@medusajs/medusa/core-flows"
import {
  assertStoreOwnsShippingTarget,
  validatePartnerStoreAccess,
} from "../../../../helpers"
import { PartnerUpdateShippingOptionReq } from "../../validators"
import { assertPartnerMayUseRequestedType } from "../type-scope"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )
  await assertStoreOwnsShippingTarget(
    store,
    { shippingOptionId: req.params.optionId },
    req.scope
  )

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: options } = await query.graph({
    entity: "shipping_options",
    // `prices.price_rules.*` MUST be expanded — the partner-ui's pricing
    // grid uses `price.price_rules` to bucket prices into currency vs
    // region vs conditional columns (see
    // `apps/partner-ui/src/routes/locations/.../edit-shipping-options-pricing-form.tsx`
    // `getDefaultValues`). Without this expansion, every region-scoped
    // price is misread as a currency price, region cells render empty,
    // and saving overwrites the wrong cell.
    fields: ["*", "prices.*", "prices.price_rules.*", "rules.*", "type.*", "shipping_profile.*"],
    filters: { id: req.params.optionId },
  })

  if (!options?.[0]) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Shipping option not found"
    )
  }

  res.json({ shipping_option: options[0] })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )
  await assertStoreOwnsShippingTarget(
    store,
    { shippingOptionId: req.params.optionId },
    req.scope
  )
  // Another partner's shipping option type is never attachable. The update
  // validator drops `type_id` / `type.id` today; checking the raw body keeps
  // that true if the validator ever grows them.
  await assertPartnerMayUseRequestedType(req.scope, req.body as any, partner.id)

  // #1983 — a partner cannot move an option between shipping profiles. The
  // profile is the side of the strict house/partner split, and the server
  // decides it at create time; dropping it here (rather than forcing the
  // partner profile) never re-points an option this route did not create.
  // `type` is dropped too: a nested type object on update can rewrite the
  // option's CURRENT type row, which is usually a shared one ("Standard")
  // used by every partner. partner-ui never sends it; types are edited
  // through /partners/shipping-option-types, which checks ownership.
  const {
    shipping_profile_id: _ignoredProfile,
    type: _ignoredType,
    ...body
  } = PartnerUpdateShippingOptionReq.parse(req.body)

  // Use updateShippingOptionsWorkflow rather than the bare fulfillment
  // service. Shipping option prices live in the pricing module and are
  // linked to the option via a remote price_set link — the fulfillment
  // service has no knowledge of that link, so passing a `prices` field
  // through it returns 200 but silently drops every price. The workflow
  // updates the option AND its linked price_set in one go (same path the
  // standard admin uses).
  await updateShippingOptionsWorkflow(req.scope).run({
    input: [
      {
        id: req.params.optionId,
        ...body,
      } as any,
    ],
  })

  // Refetch with prices so the client gets the full updated shape — the
  // workflow result alone doesn't include the resolved price rows.
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: options } = await query.graph({
    entity: "shipping_options",
    fields: ["*", "prices.*", "prices.price_rules.*", "rules.*", "type.*", "shipping_profile.*"],
    filters: { id: req.params.optionId },
  })

  if (!options?.[0]) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipping option not found")
  }

  res.json({ shipping_option: options[0] })
}

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )
  await assertStoreOwnsShippingTarget(
    store,
    { shippingOptionId: req.params.optionId },
    req.scope
  )

  await deleteShippingOptionsWorkflow(req.scope).run({ input: { ids: [req.params.optionId] } })

  res.json({ id: req.params.optionId, object: "shipping_option", deleted: true })
}
