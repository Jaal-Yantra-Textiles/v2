import { authenticate, validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import * as CampaignQueryConfig from "@medusajs/medusa/api/admin/campaigns/query-config"
import {
  AdminCreateCampaign,
  AdminGetCampaignParams,
  AdminGetCampaignsParams,
  AdminUpdateCampaign,
} from "@medusajs/medusa/api/admin/campaigns/validators"
import * as ClaimQueryConfig from "@medusajs/medusa/api/admin/claims/query-config"
import * as ClaimBodies from "@medusajs/medusa/api/admin/claims/validators"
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
import * as ExchangeQueryConfig from "@medusajs/medusa/api/admin/exchanges/query-config"
import * as ExchangeBodies from "@medusajs/medusa/api/admin/exchanges/validators"
import {
  AdminPostOrderEditsShippingActionReqSchema,
  AdminPostOrderEditsShippingReqSchema,
  AdminPostOrderEditsUpdateItemQuantityReqSchema,
} from "@medusajs/medusa/api/admin/order-edits/validators"
import * as ReturnQueryConfig from "@medusajs/medusa/api/admin/returns/query-config"
import * as ReturnBodies from "@medusajs/medusa/api/admin/returns/validators"
import { createLinkBody } from "@medusajs/medusa/api/utils/validators"

import { PARTNER_CAMPAIGN_FIELDS } from "../../lib/partner-campaigns"
import { DRAFT_ORDER_FIELDS } from "../../lib/partner-draft-orders"
import { RMA_EXTRA_DETAIL, RMA_FIELDS, RmaKind } from "./lib/order-rma"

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

  const RMA_CONFIG: Record<RmaKind, any> = { return: ReturnQueryConfig, claim: ClaimQueryConfig, exchange: ExchangeQueryConfig }
  const oneRma = (kind: RmaKind) => {
    const config = RMA_CONFIG[kind].retrieveTransformQueryConfig
    return validateAndTransformQuery(ReturnBodies.AdminGetReturnParams, {
      ...config,
      defaults: [...config.defaults, ...RMA_EXTRA_DETAIL[kind]],
      allowed: RMA_FIELDS[kind],
    })
  }
  const rmaList = (kind: RmaKind) =>
    validateAndTransformQuery(ReturnBodies.AdminGetOrdersParams, {
      ...RMA_CONFIG[kind].listTransformQueryConfig,
      allowed: RMA_FIELDS[kind],
    })
  // The portal and the MCP tools send these with no body at all, where admin's SDK sends {}.
  const optionalBody = (schema: any) => [
    (req: any, _res: any, next: () => void) => {
      req.body ??= {}
      next()
    },
    body(schema),
  ]
  const noNotification = ReturnBodies.AdminPostReturnsConfirmRequestReqSchema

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

    // Returns, claims and exchanges keep the partner paths they always had
    // (`inbound-items` for admin's `inbound/items`, and so on).
    ...(["return", "claim", "exchange"] as const).flatMap((kind) => {
      const begin = {
        return: ReturnBodies.AdminPostReturnsReqSchema,
        claim: ClaimBodies.AdminPostOrderClaimsReqSchema,
        exchange: ExchangeBodies.AdminPostOrderExchangesReqSchema,
      }[kind]
      return [
        route("GET", `/${kind}s`, rmaList(kind)),
        route("POST", `/${kind}s`, body(begin), oneRma(kind)),
        route("GET", `/${kind}s/:id`, oneRma(kind)),
        route("POST", `/${kind}s/:id/cancel`, ...optionalBody(noNotification)),
        route("POST", `/${kind}s/:id/request/cancel`),
        route("POST", `/${kind}s/:id/${kind === "return" ? "confirm" : "request"}`, ...optionalBody(noNotification), oneRma(kind)),
      ]
    }),
    ...(
      [
        ["return", "items", ReturnBodies.AdminPostReturnsRequestItemsReqSchema, ReturnBodies.AdminPostReturnsRequestItemsActionReqSchema],
        ["return", "shipping", ReturnBodies.AdminPostReturnsShippingReqSchema, ReturnBodies.AdminPostReturnsShippingActionReqSchema],
        ["return", "receive-items", ReturnBodies.AdminPostReceiveReturnItemsReqSchema, ReturnBodies.AdminPostReturnsRequestItemsActionReqSchema],
        ["return", "dismiss-items", ReturnBodies.AdminPostReceiveReturnItemsReqSchema, ReturnBodies.AdminPostReturnsRequestItemsActionReqSchema],
        ["claim", "claim-items", ClaimBodies.AdminPostClaimItemsReqSchema, ClaimBodies.AdminPostClaimsRequestItemsActionReqSchema],
        ["claim", "inbound-items", ClaimBodies.AdminPostClaimsRequestReturnItemsReqSchema, ClaimBodies.AdminPostClaimsRequestItemsActionReqSchema],
        ["claim", "inbound-shipping", ClaimBodies.AdminPostClaimsShippingReqSchema, ClaimBodies.AdminPostClaimsShippingActionReqSchema],
        ["claim", "outbound-items", ClaimBodies.AdminPostClaimsAddItemsReqSchema, ClaimBodies.AdminPostClaimsRequestItemsActionReqSchema],
        ["claim", "outbound-shipping", ClaimBodies.AdminPostClaimsShippingReqSchema, ClaimBodies.AdminPostClaimsShippingActionReqSchema],
        ["exchange", "inbound-items", ExchangeBodies.AdminPostExchangesReturnRequestItemsReqSchema, ExchangeBodies.AdminPostExchangesRequestItemsReturnActionReqSchema],
        ["exchange", "inbound-shipping", ExchangeBodies.AdminPostExchangesShippingReqSchema, ExchangeBodies.AdminPostExchangesShippingActionReqSchema],
        ["exchange", "outbound-items", ExchangeBodies.AdminPostExchangesAddItemsReqSchema, ExchangeBodies.AdminPostExchangesItemsActionReqSchema],
        ["exchange", "outbound-shipping", ExchangeBodies.AdminPostExchangesShippingReqSchema, ExchangeBodies.AdminPostExchangesShippingActionReqSchema],
      ] as Array<[RmaKind, string, any, any]>
    ).flatMap(([kind, part, added, changed]) => [
      route("POST", `/${kind}s/:id/${part}`, body(added), oneRma(kind)),
      route("POST", `/${kind}s/:id/${part}/:actionId`, body(changed), oneRma(kind)),
      route("DELETE", `/${kind}s/:id/${part}/:actionId`, oneRma(kind)),
    ]),
    route("POST", "/returns/:id", ...optionalBody(ReturnBodies.AdminPostReturnsReturnReqSchema), oneRma("return")),
    route("POST", "/returns/:id/request", ...optionalBody(ReturnBodies.AdminPostReturnsReturnReqSchema), oneRma("return")),
    route("POST", "/returns/:id/receive", ...optionalBody(ReturnBodies.AdminPostReceiveReturnsReqSchema), oneRma("return")),
    route("POST", "/returns/:id/receive/confirm", ...optionalBody(noNotification), oneRma("return")),
    route("POST", "/returns/:id/receive/cancel"),
  ]
}
