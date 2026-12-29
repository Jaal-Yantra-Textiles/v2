import { authenticate, validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import * as CampaignQueryConfig from "@medusajs/medusa/api/admin/campaigns/query-config"
import {
  AdminCreateCampaign,
  AdminGetCampaignParams,
  AdminGetCampaignsParams,
  AdminUpdateCampaign,
} from "@medusajs/medusa/api/admin/campaigns/validators"
import * as DraftQueryConfig from "@medusajs/medusa/api/admin/draft-orders/query-config"
import {
  AdminAddDraftOrderItems,
  AdminAddDraftOrderPromotions,
  AdminAddDraftOrderShippingMethod,
  AdminGetDraftOrderParams,
  AdminRemoveDraftOrderPromotions,
  AdminUpdateDraftOrderActionItem,
  AdminUpdateDraftOrderActionShippingMethod,
  AdminUpdateDraftOrderItem,
  AdminUpdateDraftOrderShippingMethod,
} from "@medusajs/medusa/api/admin/draft-orders/validators"
import {
  AdminPostOrderEditsShippingActionReqSchema,
  AdminPostOrderEditsShippingReqSchema,
  AdminPostOrderEditsUpdateItemQuantityReqSchema,
} from "@medusajs/medusa/api/admin/order-edits/validators"
import { createLinkBody } from "@medusajs/medusa/api/utils/validators"

import { PARTNER_CAMPAIGN_FIELDS } from "../../lib/partner-campaigns"
import { DRAFT_ORDER_FIELDS } from "../../lib/partner-draft-orders"

/**
 * Partner routes that mirror a Medusa admin route one for one: the body and
 * query schemas ARE admin's, so an upgrade that changes one changes both.
 *
 * `cors` is passed in because the partner CORS middleware lives in the main
 * middlewares file, which imports this one.
 */
export const partnerAdminParityRoutes = (cors: () => any): any[] => {
  const route = (method: "GET" | "POST" | "DELETE", matcher: string, ...rest: any[]) => ({
    matcher: `/partners${matcher}`,
    method,
    middlewares: [cors(), authenticate("partner", ["session", "bearer"]), ...rest],
  })
  const body = (schema: any) => validateAndTransformBody(schema)

  // `?fields=` is held to a list: admin's open one would reach other tenants through links.
  const oneCampaign = () =>
    validateAndTransformQuery(AdminGetCampaignParams, {
      ...CampaignQueryConfig.retrieveTransformQueryConfig,
      allowed: PARTNER_CAMPAIGN_FIELDS,
    })
  const orderFields = [
    ...new Set([...DraftQueryConfig.defaultAdminOrderFields, ...DRAFT_ORDER_FIELDS].map((f) => f.replace(/^\*|\.\*$/g, ""))),
  ]
  const EDIT = "/draft-orders/:id/edit"

  return [
    route("GET", "/campaigns", validateAndTransformQuery(AdminGetCampaignsParams, {
      ...CampaignQueryConfig.listTransformQueryConfig,
      allowed: PARTNER_CAMPAIGN_FIELDS,
    })),
    route("POST", "/campaigns", body(AdminCreateCampaign), oneCampaign()),
    route("GET", "/campaigns/:id", oneCampaign()),
    route("POST", "/campaigns/:id", body(AdminUpdateCampaign), oneCampaign()),
    route("DELETE", "/campaigns/:id"),
    route("POST", "/campaigns/:id/promotions", body(createLinkBody()), oneCampaign()),

    route("POST", EDIT),
    route("DELETE", EDIT),
    route("POST", `${EDIT}/request`),
    route("POST", `${EDIT}/confirm`),
    route("POST", `${EDIT}/items`, body(AdminAddDraftOrderItems)),
    route("POST", `${EDIT}/items/item/:item_id`, body(AdminUpdateDraftOrderItem)),
    route("POST", `${EDIT}/items/:action_id`, body(AdminUpdateDraftOrderActionItem)),
    route("DELETE", `${EDIT}/items/:action_id`),
    route("POST", `${EDIT}/promotions`, body(AdminAddDraftOrderPromotions)),
    route("DELETE", `${EDIT}/promotions`, body(AdminRemoveDraftOrderPromotions)),
    route("POST", `${EDIT}/shipping-methods`, body(AdminAddDraftOrderShippingMethod)),
    route("POST", `${EDIT}/shipping-methods/method/:method_id`, body(AdminUpdateDraftOrderShippingMethod)),
    route("DELETE", `${EDIT}/shipping-methods/method/:method_id`),
    route("POST", `${EDIT}/shipping-methods/:action_id`, body(AdminUpdateDraftOrderActionShippingMethod)),
    route("DELETE", `${EDIT}/shipping-methods/:action_id`),
    route("POST", "/draft-orders/:id/convert-to-order", validateAndTransformQuery(AdminGetDraftOrderParams, {
      ...DraftQueryConfig.retrieveTransformQueryConfig,
      allowed: orderFields,
    })),

    route("POST", "/order-edits/:id/items/item/:item_id", body(AdminPostOrderEditsUpdateItemQuantityReqSchema)),
    route("POST", "/order-edits/:id/shipping-method", body(AdminPostOrderEditsShippingReqSchema)),
    route("POST", "/order-edits/:id/shipping-method/:action_id", body(AdminPostOrderEditsShippingActionReqSchema)),
    route("DELETE", "/order-edits/:id/shipping-method/:action_id"),
  ]
}
