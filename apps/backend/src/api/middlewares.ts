import { randomUUID } from "node:crypto";
import {
  defineMiddlewares,
  MedusaErrorHandlerFunction,
  validateAndTransformBody,
  validateAndTransformQuery,
  authenticate,
  applyLocale,
  MedusaRequest,
  MedusaResponse,
  MedusaNextFunction,
  allowFields,
  getAuthContextFromJwtToken,
} from "@medusajs/framework/http";
import jwt from "jsonwebtoken";
import multer from "multer";
import os from "os";
import path from "path";
import { ConfigModule } from "@medusajs/framework/types";
import { parseCorsOrigins, ContainerRegistrationKeys } from "@medusajs/framework/utils";
import cors from "cors";
import { enforceAccess } from "../lib/access/guard";
import { AccessAssignmentBodySchema, AccessRoleBodySchema } from "./admin/access/validators";
import { z } from "@medusajs/framework/zod";
import {
  PartnerMediaAttach,
  PartnerMediaCreate,
  PartnerMediaDetach,
  PartnerMediaFolderCreate,
  PartnerMediaFolderUpdate,
  PartnerMediaMove,
  PartnerMediaUpdate,
} from "./partners/media/validators";
import {
  PartnerInventoryItemCreate,
  PartnerInventoryItemUpdate,
  PartnerLevelAdjust,
  PartnerLocationLevelCreate,
  PartnerLocationLevelsBatch,
  PartnerLocationLevelUpdate,
  PartnerReservationCreate,
  PartnerReservationUpdate,
  PartnerStockLocationUpdate,
} from "./partners/inventory/validators";
import {
  CreatePartnerProviderSchema,
  PartnerProviderActionSchema,
  UpdatePartnerProviderSchema,
} from "./partners/providers/validators";
import { SocialSignInCodeSchema, StartSocialSignInSchema } from "./store/custom/auth/social/validators";
import { keepSocialSessionInItsStore } from "../lib/social-sign-in/session-scope";
import {
  PreviewPartnerEmailTemplateSchema,
  ResetPartnerEmailTemplateSchema,
  UpdatePartnerEmailTemplateSchema,
} from "./partners/email-templates/validators";
import { personSchema, listPersonsQuerySchema, UpdatePersonSchema, ReadPersonQuerySchema } from "./admin/persons/validators";
import { listEmailEditorProductsQuerySchema } from "./admin/email-editor/products/validators";
import { AdminConfirmHandmadeShawlReq } from "./admin/products/[id]/handmade-shawl/validators";
import { AdminMarkJytSellerReq } from "./admin/orders/[id]/jyt-seller/validators";
import { PartnerSaysHandmadeReq } from "./partners/products/[id]/handmade-shawl/validators";
import { issueOrderTaxInvoiceSchema } from "./admin/orders/[id]/tax-invoices/validators";
import { sendOrderRefundEmailSchema } from "./admin/orders/[id]/refund-email/validators";
import {
  scheduleLabelBookingSchema,
  cancelScheduledLabelBookingSchema,
} from "./admin/orders/[id]/scheduled-label-bookings/validators";
import { applyOrderCreditSchema } from "./admin/orders/[id]/apply-credit/validators";
import {
  RESERVED_REFERENCE_MESSAGE,
  adminGiveStoreCreditSchema,
  partnerGiveStoreCreditSchema,
  partnerOrderCreditLineSchema,
  partnerStoreCreditSettingsSchema,
  storeApplyCreditSchema,
  voidStoreCreditSchema,
} from "../lib/store-credit/validators";
import { isReservedCreditLineReference } from "../lib/store-credit/rules";
import { sendTaxInvoiceSchema } from "./admin/tax-invoices/[id]/send/validators";
import { OpsMaintenanceRunSchema, OpsMaintenanceRunsQuerySchema, OpsMaintenanceBatchSchema, OpsMaintenanceBatchesQuerySchema } from "./admin/ops/maintenance-jobs/validators";
import { AdminPostLocationOwnershipReq } from "./admin/location-ownership/validators";
import { AdminUpdateTextileAnalysisSchema } from "./admin/textile-analyses/validators";
import { getPersonResourceDefinition } from "./admin/persons/resources/registry";
import { AdminGetOrdersOrderParams } from "@medusajs/medusa/api/admin/orders/validators";
import { retrieveTransformQueryConfig as retrieveOrderTransformQueryConfig } from "@medusajs/medusa/api/admin/orders/query-config";
import {
  CreateUcpCheckoutSessionSchema,
  UpdateUcpCheckoutSessionSchema,
  CompleteUcpCheckoutSessionSchema,
  CatalogSearchSchema,
  CatalogLookupSchema,
} from "./ucp/validators";
import { resolveStorefrontUrl } from "./ucp/lib/context";
import {
  isMcpMachinePrincipal,
  loadMcpScopeLevel,
  mcpPrincipalFromRequest,
  mcpScopeAllows,
  MCP_SCOPE_EXEMPT_ADMIN_PATHS,
} from "../lib/mcp-scope";
import { adminRouteTier } from "./admin/mcp/lib/route-tier";
import { mcpOauthTokenIdFromRequest } from "../lib/mcp-oauth";
import {
  partnerOauthMayNotUse,
  verifyPartnerOauthClaims,
} from "../lib/mcp-oauth-partner";
import {
  addTeamMemberSchema,
  changeTeamMemberSchema,
} from "./partners/admins/validators";
import {
  enforceStaffNotSuspended,
  refuseSwitchedOffPartnerLogin,
  refuseSwitchedOffSignIn,
} from "../lib/access-guards";
import {
  identityHasTwoStep,
  isPhoneAppRequest,
  needsTwoStepLookup,
  TWO_STEP_APP_MESSAGE,
  TWO_STEP_REQUIRED_CODE,
  TWO_STEP_REQUIRED_MESSAGE,
} from "../lib/auth/partner-two-step";
import {
  recordPartnerSignInFromResponse,
  trackPartnerActivity,
} from "../lib/partner-presence/record";
import { MCP_OAUTH_MODULE } from "../modules/mcp_oauth";
import type McpOauthService from "../modules/mcp_oauth/service";
import { GET as oauthProtectedResourceDoc } from "./well-known/oauth-protected-resource/route";
import { GET as oauthAuthorizationServerDoc } from "./well-known/oauth-authorization-server/route";
import { GET as openaiAppsChallenge } from "./well-known/openai-apps-challenge/route";

// Helper function to wrap Zod schemas for compatibility with validateAndTransformBody.
// Historically this wrapped with z.preprocess((obj) => obj, schema) — under Zod v3
// that returned a ZodEffects that still allowed Medusa's API loader to call
// .partial() through. Zod v4 returns a ZodPipe instead, which has no .partial(),
// so the wrap broke route registration ("Cannot read properties of undefined
// (reading 'partial')"). The preprocess was a no-op anyway — passing the schema
// through verbatim keeps every call site working and lets Medusa's loader
// access .partial / .extend / etc. on the underlying ZodObject.
const wrapSchema = <T extends z.ZodType>(schema: T) => schema as any;

/**
 * A store route that re-declares its query config must also declare `allowed`:
 * since Medusa 2.21 a store route strips every field not on the list, and no
 * list means nothing is allowed. Core's list plus our own defaults, so a
 * default can never be the thing that gets stripped.
 */
const storeAllowed = (core: string[] | undefined, defaults: string[]): string[] =>
  [...new Set([...(core ?? []), ...defaults])];

/**
 * Like `wrapSchema`, but for a body whose top level is deliberately open.
 *
 * `zodValidator` calls `.strict()` on any schema that exposes it, which
 * overrides `.passthrough()` and rejects every unlisted key. Wrapping in
 * `z.preprocess` produces a schema with no `.strict` method, so the schema's own
 * looseness survives. Use ONLY where the payload is genuinely open-ended — a
 * closed payload should stay strict and reject typos.
 */
const wrapLooseSchema = <T extends z.ZodType>(schema: T) =>
  z.preprocess((obj) => obj, schema) as any;

/**
 * HTTP status for a MedusaError `type`, mirroring the framework's own handler
 * (`@medusajs/framework/dist/http/middlewares/error-handler.js`).
 *
 * This map exists because the custom `errorHandler` at the bottom of this file
 * has to re-implement the mapping: it returns a `{ message }`-only body that
 * clients already depend on, so it cannot simply delegate to the framework
 * handler (which returns `{ code, type, message }`).
 *
 * It previously had exactly two branches — `not_found` → 404, EVERYTHING else
 * → 400 — which meant no partner or admin endpoint could ever answer 401, 403,
 * 409, 422 or 500. An expired session was indistinguishable from a malformed
 * body, so client interceptors that key off 401 were dead code, and database
 * faults were reported as client errors and never tripped 5xx alerting (#1202).
 *
 * DELIBERATE DIVERGENCE — unmapped types keep today's 400 rather than the
 * framework's 500. The unmapped set is `unexpected_state`, `invalid_argument`
 * and `unknown_modules`, and there are ~157 throw sites across src (99 under
 * api/ alone). The framework calls those server faults and 500s them; that is
 * defensible, but flipping 157 endpoints to 5xx in the same change that fixes
 * auth statuses would bury the real fix under an alerting flood, and some of
 * those sites are genuinely client-caused. Keeping 400 makes this change
 * strictly "wrong statuses become right", with nothing else moving.
 *
 * Re-classifying `unexpected_state` / `invalid_argument` is worth doing on its
 * own, site by site, and is tracked separately — do NOT do it by changing this
 * default.
 *
 * One more divergence: `payment_requires_more_error` → 422. The framework has
 * no case for it and would 500; 422 is the semantically right answer and there
 * are currently zero throw sites, so this is a no-op that avoids a future trap.
 */
const MEDUSA_ERROR_STATUS: Record<string, number> = {
  not_found: 404,
  invalid_data: 400,
  not_allowed: 400,
  unauthorized: 401,
  forbidden: 403,
  conflict: 409,
  duplicate_error: 422,
  payment_authorization_error: 422,
  payment_requires_more_error: 422,
  database_error: 500,
};

const medusaErrorStatus = (type: string | undefined): number =>
  (type && MEDUSA_ERROR_STATUS[type]) || 400;

const buildPersonResourceValidator =
  (type: "create" | "update") =>
    (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
      const resourceKey = req.params?.resource;

      if (!resourceKey) {
        return next();
      }

      const definition = getPersonResourceDefinition(resourceKey);

      if (!definition) {
        return next();
      }

      const schema = definition.validators?.[type];

      if (!schema) {
        return next();
      }

      return validateAndTransformBody(wrapSchema(schema))(req, res, next);
    };

const validatePersonResourceCreate = buildPersonResourceValidator("create");
const validatePersonResourceUpdate = buildPersonResourceValidator("update");

import { personTypeSchema, updatePersonTypeSchema } from "./admin/persontypes/validators";
import { addressSchema } from "./admin/persons/[id]/addresses/validators";
import { contactSchema } from "./admin/persons/[id]/contacts/validators";
import { tagSchema, deleteTagSchema } from "./admin/persons/[id]/tags/validators";
import { rawMaterialSchema, UpdateRawMaterialSchema } from "./admin/inventory-items/[id]/rawmaterials/validators";
import { splitInventorySchema } from "./admin/inventory-items/[id]/split/validators";
import { CreateMaterialTypeSchema, ReadRawMaterialCategoriesSchema } from "./admin/categories/rawmaterials/validators";
import { AttachDesignCustomerSchema, AttachDesignInventoryOrderSchema, CreateDesignLLMSchema, designSchema, LinkDesignPartnerSchema, ReadDesignsQuerySchema, RelinkDesignProductSchema, UpdateDesignSchema } from "./admin/designs/validators";
import { DesignBriefSchema, UpdateDesignBriefSchema } from "./admin/designs/[id]/brief/validators";
import { SegmentImageSchema } from "./admin/designs/[id]/segment/validators";
import { DepthImageSchema } from "./partners/designs/[designId]/segment/depth/validators";
import { ReviseDesignSchema as PartnerReviseDesignSchema } from "./partners/designs/[designId]/revise/validators";
import { taskTemplateSchema, updateTaskTemplateSchema } from "./admin/task-templates/validators";
import { AdminPostDesignTasksReq } from "./admin/designs/[id]/tasks/validators";
import { AdminPutDesignTaskReq } from "./admin/designs/[id]/tasks/[taskId]/validators";
import {
  AdminApproveProductionRunReq,
  AdminAssignProductionRunPartnerReq,
  AdminRedispatchParkedRunsReq,
  AdminRunApprovalsReq,
  AdminCreateProductionRunReq,
  AdminCancelProductionRunReq,
  AdminResumeDispatchProductionRunReq,
  AdminSendProductionRunToProductionReq,
  AdminStartDispatchProductionRunReq,
  AdminFinishProductionRunReq,
} from "./admin/production-runs/validators";
import { AdminUpdateProductionRunPolicySchema } from "./admin/production-run-policy/validators";
import {
  websiteSchema,
  updateWebsiteSchema,
} from "./admin/websites/validators";
import {
  updatePageSchema,
  postPagesSchema,
} from "./admin/websites/[id]/pages/validators";
import { createBlocksSchema, ReadBlocksQuerySchema, updateBlockSchema } from "./admin/websites/[id]/pages/[pageId]/blocks/validators";
import { AdminPostDesignInventoryReq, AdminDeleteDesignInventoryReq, AdminPatchDesignInventoryLinkReq } from "./admin/designs/[id]/inventory/validators";
import { AdminPostConsumptionLogReq, AdminPostCommitConsumptionReq, AdminPatchConsumptionLogReq } from "./admin/designs/[id]/consumption-logs/validators";
import { AdminPostRunConsumptionLogReq, AdminPostRunCommitConsumptionReq } from "./admin/production-runs/[id]/consumption-logs/validators";
import { SetProfitShareSchema, RecordSaleSchema, RecordSettlementSchema } from "../workflows/production-runs/lib/profit-share-store";
import { AdminAttachSubmissionDocumentsReq } from "./admin/payment-submissions/[id]/documents/validators";
import { AdminPostDesignInquiryReq, AdminPostDesignInquiryPreviewReq, AdminPostCloseDesignInquiryReq } from "./admin/designs/[id]/inquiries/validators";
import { AdminCreateEnergyRateReq, AdminUpdateEnergyRateReq } from "./admin/energy-rates/validators";
import { AdminCarrierQuoteReq, AdminSaveCarrierRateCardsReq } from "./admin/carrier-rate-cards/validators";
import { partnerSchema, partnerUpdateSchema } from "./partners/validators";
import { investorSchema, investorUpdateSchema, capTableSchema, capTableUpdateSchema, shareClassSchema, stakeSchema, fundingRoundSchema, pipelineSchema, callForSharesSchema, paymentSchema, documentSchema, companySchema, companyUpdateSchema, investorAdminSchema } from "./investors/validators";
import { partnerPeopleSchema } from "./partners/[id]/validators";
import {
  confirmPartnerTwoStepSchema,
  setPartnerMePinSchema,
  updatePartnerMeSchema,
} from "./partners/me/validators";
import {
  adminOnboardingProfileUpdateSchema,
  onboardingProfileUpdateSchema,
} from "./partners/onboarding-profile/validators";
import { partnerTermsAcceptSchema } from "./partners/terms/validators";
import { partnerUpdateOrderLinesSchema, partnerAddOrderChargeSchema } from "./partners/inventory-orders/change-schemas";
import { registerDeviceTokenSchema, unregisterDeviceTokenSchema } from "./partners/device-tokens/validators";
import { partnerReceiveIncomingSchema } from "./partners/incoming-deliveries/validators";
import { partnerCreatePurchaseSchema, partnerListPurchasesQuerySchema } from "./partners/purchases/validators";
import { partnerCreatePurchaseBillSchema } from "./partners/purchase-bills/validators";
import { recordQualityCheckSchema } from "./admin/inventory-orders/[id]/quality-checks/validators";
import { replaceProducerPurchaseSchema } from "./admin/inventory-orders/[id]/replacements/validators";
import { returnPurchaseMoneySchema } from "./admin/inventory-orders/[id]/return-to-producer/validators";
import { recordBillRefundSchema } from "./admin/purchase-bills/[id]/refunds/validators";
import { adminCancelBillLinkSchema, adminInspectionReportSchema,
  adminEstimateJobCheckSchema, adminSampleFaultDecisionSchema, adminWaiveBillStepSchema } from "./admin/estimate-jobs/validators";
import { adminMaterialLeftoverSchema, adminMaterialQualityFailureSchema, adminMaterialSettleCutSchema } from "./admin/material-earmarks/validators";
import { AdminCreateDyeJobReq, AdminCreateDyeJobDraftReq, AdminDyeJobCheckReq, AdminDyeJobSettleReq, AdminSendDyeJobReq } from "./admin/dye-jobs/validators";
import { partnerEstimateJobCheckSchema, partnerSampleFaultReplySchema } from "./partners/estimate-jobs/validators";
import { partnerRecordRunQualityFailureSchema } from "./partners/production-runs/[id]/quality-failures/validators";
import {
  adminRecordRunQualityFailureSchema,
  adminResolveRunQualityFailureSchema,
} from "./admin/production-runs/[id]/quality-failures/validators";
import { adminCancelPartnerCreditSchema } from "./admin/partners/[id]/credits/[creditId]/cancel/validators";
import { partnerCreateMaterialAskSchema } from "./partners/purchases/jyt-asks/validators";
import { adminMaterialAskSchema } from "./admin/purchase-bill-materials/asks/validators";
import { partnerAttachJytMaterialSchema, partnerJytMaterialMakerSchema } from "./partners/designs/[designId]/jyt-materials/validators";
import { partnerReceiveIncomingMaterialSchema } from "./partners/incoming-materials/validators";
import { setLayoutConfigurationSchema } from "./partners/layouts/validators";
import { AdminGetPartnersParamsSchema } from "./admin/persons/partner/validators";
import { createInventoryOrdersSchema, listInventoryOrdersQuerySchema, ReadSingleInventoryOrderQuerySchema, updateInventoryOrdersSchema, updateInventoryOrderLinesSchema, createInventoryOrderChargeSchema, updateInventoryOrderChargeSchema, assignInventoryOrderPartnerSchema, rejectInventoryOrderChangeSchema, reviseProposedNewLineSchema } from "./admin/inventory-orders/validators";
import { createRawMaterialGroupSchema, updateRawMaterialGroupSchema, listRawMaterialGroupsQuerySchema, addGroupColorSchema, addGroupColorFullSchema, linkGroupColorsSchema, createGroupOrderSchema, readGroupQuerySchema } from "./admin/raw-material-groups/validators";
import { pinDesignGroupSchema, updateDesignGroupSchema } from "./admin/designs/[id]/material-groups/validators";
// Import already defined above
import { SendBlogSubscriptionSchema } from "./admin/websites/[id]/pages/[pageId]/subs/route";
import { subscriptionSchema } from "./web/website/[domain]/validators";
import { signupRateLimitMiddleware, websiteSignupSchema } from "../lib/website-signups";
import { websiteThemeSchema } from "./partners/storefront/website/theme/validators";
// `null` in a theme PUT = remove that key (RFC 7386); stripped for validation, restored in the route.
import { stripThemeNulls } from "./partners/storefront/website/theme/merge-theme";
import { ThemeChatSchema } from "./partners/storefront/website/theme/chat/validators";
import {
  applyShellOpsSchema,
  publishShellSchema,
  restoreShellSchema,
} from "./partners/storefront/shell/validators";
import {
  adminApplyShellOpsSchema,
  adminImportShellMediaSchema,
  adminPublishShellSchema,
  adminRestoreShellSchema,
  adminUploadShellMediaBytesSchema,
} from "./admin/partners/[id]/storefront/shell/validators";
import { adminUpdatePageBlockSchema } from "./admin/partners/[id]/storefront/pages/validators";
import { PartnerAssistantChatSchema } from "./partners/assistant/chat/validators";
import { PartnerAssistantSummarizeSchema } from "./partners/assistant/summarize/validators";
import { CreateConversationSchema as PartnerCreateConversationSchema, UpdateConversationSchema as PartnerUpdateConversationSchema } from "./partners/assistant/conversations/validators";
import { CreateConversationSchema as AdminAssistantCreateConversationSchema, UpdateConversationSchema as AdminAssistantUpdateConversationSchema } from "./admin/assistant/conversations/validators";
import { CreateDesignConversationSchema, UpdateDesignConversationSchema, DeleteDesignConversationSchema } from "./store/custom/design-assistant/conversations/validators";
import { PickDesignCanvasSchema } from "./store/custom/design-assistant/pick/validators";
import {
  analyzeRateLimitMiddleware,
  chatRateLimitMiddleware,
  emailOtpSendRateLimitMiddleware,
  socialStartRateLimitMiddleware,
  referencesRateLimitMiddleware,
} from "../lib/design-access/rate-limits";
import { BulkHsCodesSchema } from "./admin/customs/hs-codes/validators";
import { BulkUpdateProductsSchema } from "./admin/products/bulk-update/validators";
import { BulkProductSpecReq } from "./admin/products/spec-bulk/validators";
import { SetVariantPricesSchema } from "./admin/products/[id]/variants/[variant_id]/prices/validators";
import {
  CreateExportLutSchema,
  SetRegisteredAddressSchema,
  UpdateExportLutSchema,
} from "./admin/platform-tax-identities/validators";
import { CreatePlatformCostConfigSchema } from "./admin/platform-cost-config/validators";
import { ChangeOrderItemDesignSchema } from "./admin/designs/orders/[lineItemId]/design/validators";
import { SendDesignOrderSchema } from "./admin/designs/orders/[lineItemId]/send/validators";
import { ChangeOrderDesignsSchema } from "./admin/orders/[id]/design-changes/validators"
import { createPlanSchema, updatePlanSchema, createSubscriptionSchema } from "./admin/partner-plans/validators";
import { subscribeSchema as partnerSubscribeSchema } from "./partners/subscription/validators";
import { AdminPostInventoryOrderTasksReq } from "./admin/inventory-orders/[id]/tasks/validators";
import { createStoreSchema } from "./admin/stores/validators";
import { UpdateInventoryOrderTask } from "./admin/inventory-orders/[id]/tasks/[taskId]/validators";
import { TestBlogEmailSchema } from "./admin/websites/[id]/pages/[pageId]/subs/test/route";
import { listSocialPlatformsQuerySchema, SocialPlatformSchema, UpdateSocialPlatformSchema, ConnectWhatsAppSchema } from "./admin/social-platforms/validators";
import { CreateDeploymentAccountSchema, UpdateDeploymentAccountSchema, ListDeploymentAccountsQuerySchema } from "./admin/deployment-accounts/validators";
import { StoreAiSearchSchema } from "./store/ai/search/validators";
import { StoreShippingEstimateSchema } from "./store/shipping-estimate/validators";
import { StoreDeliveryCheckSchema } from "./store/delivery-check/validators";
import { StoreAiChatSchema } from "./store/ai/chat/validators";
import { StoreGenerateAiImageReqSchema } from "./store/ai/imagegen/validators";
import { StoreTryOnReqSchema } from "./store/ai/tryon/validators";
import { AccessFeeConfirmSchema } from "./store/ai/accessfee/validators";
import { listSocialPostsQuerySchema, SocialPostSchema, UpdateSocialPostSchema } from "./admin/social-posts/validators";
import { ConfirmBody } from "./admin/persons/geocode-addresses/[transaction_id]/confirm/validators";
import { listPublicPersonsQuerySchema } from "./web/persons/validators";
import { personContactRequestSchema } from "./web/persons/[id]/contact/validators";
import { LinkDesignValidator, UnlinkDesignValidator } from "./admin/products/[id]/linkDesign/validators";
import { sendToPartnerSchema } from "./admin/inventory-orders/[id]/send-to-partner/validators";
import { receiveInventoryOrderSchema } from "./admin/inventory-orders/[id]/receive/validators";
import { resolveShortfallSchema } from "./admin/inventory-orders/[id]/shortfalls/[shortfallId]/resolve/validators";
import { bookMaterialTransferCourierSchema, cancelMaterialTransferSchema, createMaterialTransferSchema, receiveMaterialTransferSchema } from "./admin/inventory-transfers/validators";
import { EmailTemplateQueryParams, EmailTemplateSchema, UpdateEmailTemplateSchema } from "./admin/email-templates/validators";
import { CreateAgreementSchema, UpdateAgreementSchema } from "./admin/agreements/validators";
import { AdminImageExtractionReq } from "./admin/ai/image-extraction/validators";
import { AdminIdExtractionReq } from "./admin/people/id-extraction/validators";
import { PartnerIdExtractionReq } from "./partners/people/id-extraction/validators";
import {
  PartnerIdExtractionBatchReq,
  PartnerIdExtractionBatchApproveReq,
} from "./partners/people/id-extraction/batch/validators";
import { AdminSendPersonAgreementReq } from "./admin/persons/[id]/agreements/validators";
import { folderSchema, uploadMediaSchema } from "./admin/medias/validator";
import { createHangTagBrandSchema, updateHangTagBrandSchema } from "./admin/hang-tag-settings/validators";
import { ExtractFeaturesRequestSchema } from "./admin/medias/extract-features/validators";
import { ExtractFolderFeaturesRequestSchema } from "./admin/medias/folder/[id]/extract-features/validators";
import {
  AdminCreateFormSchema,
  AdminListFormResponsesQuerySchema,
  AdminFormResponsesBatchSchema,
  AdminListFormsQuerySchema,
  AdminSetFormFieldsSchema,
  AdminUpdateFormSchema,
} from "./admin/forms/validators";
// Payments: schemas
import { PaymentSchema, ListPaymentsQuerySchema, UpdatePaymentSchema, PaymentSettlesSchema, PaymentRecordsAgainstSchema } from "./admin/payments/validators";
import { CreatePaymentAndLinkSchema } from "./admin/payments/link/validators";
import {
  CreateWorkNoteSchema,
  ListWorkNotesQuerySchema,
  UpdateWorkNoteSchema,
} from "./admin/work-notes/validators";
import { CreatePartnerCreditSchema } from "./admin/partners/[id]/credits/validators";
import { GrantPartnerBillingOfferSchema } from "./admin/partners/[id]/billing-offers/validators";
import { AdminClaudeBudgetSchema } from "./admin/ai/claude/validators"
import { AdminOrderCashHolderSchema } from "./admin/orders/[id]/cash-holder/validators"
import {
  AdminPartnerAiAssistantSchema,
  AdminPartnerClaudeKeySchema,
} from "./admin/partners/[id]/ai-assistant/validators"
import { AdminResetPartnerTwoStepSchema } from "./admin/partners/[id]/two-step/reset/validators";
import { ApplyPartnerCreditSchema } from "./admin/partners/[id]/credits/[creditId]/apply/validators";
import { ListPaymentsByPersonQuerySchema } from "./admin/payments/persons/[id]/validators";
import { ListPaymentsByPartnerQuerySchema } from "./admin/payments/partners/[id]/validators";
import { ListPaymentMethodsByPersonQuerySchema, CreatePaymentMethodForPersonSchema } from "./admin/payments/persons/[id]/methods/validators";
import { ListPaymentMethodsByPartnerQuerySchema, CreatePaymentMethodForPartnerSchema } from "./admin/payments/partners/[id]/methods/validators";
import {
  ReportingQuerySchema,
  CreatePaymentReportSchema,
  ListPaymentReportsQuerySchema,
  UpdatePaymentReportSchema,
} from "./admin/payment_reports/validators";
import {
  CreatePaymentSubmissionSchema,
  ListPaymentSubmissionsQuerySchema,
  SubmitPaymentSubmissionSchema as PartnerSubmitPaymentSubmissionSchema,
} from "./partners/payment-submissions/validators";
import {
  AdminListPaymentSubmissionsQuerySchema,
  AdminPayableRunsQuerySchema,
  AdminPartnersOwedQuerySchema,
  AdminApprovalCheckQuerySchema,
  AdminReviewPaymentSubmissionSchema,
  CreateAdminPaymentSubmissionSchema,
  SubmitPaymentSubmissionSchema as AdminSubmitPaymentSubmissionSchema,
  UpdatePaymentSubmissionItemSchema,
  UpdatePaymentSubmissionSchema,
} from "./admin/payment-submissions/validators";
import {
  ListReconciliationsQuerySchema,
  CreateReconciliationSchema,
  UpdateReconciliationSchema,
  SettleReconciliationSchema,
} from "./admin/payment_reports/reconciliation/validators";
import { AdminRagSearchQuery } from "./admin/ai/rag/search/validators";
import { AdminAiChatResolveReq, AdminAiChatResolveQuery } from "./admin/ai/chat/resolve/validators";
import { ListConversationsQuerySchema, ListMessagesQuerySchema, SendMessageSchema, CreateConversationSchema, RequestPartnerPhotosSchema } from "./admin/messaging/validators";
import { AdminAiChatReq } from "./admin/ai/chat/chat/validators";
import { AdminAssistantChatSchema } from "./admin/assistant/chat/validators";
import { AdminAssistantSummarizeSchema } from "./admin/assistant/summarize/validators";
import { AdminAssistantVisionSchema } from "./admin/assistant/vision/validators";
import { AdminPostDesignTaskAssignReq } from "./admin/designs/[id]/tasks/[taskId]/assign/validators";
import { AdminPostPartnerTaskAssignReq } from "./admin/partners/[id]/tasks/[taskId]/assign/validators";
import { AdminCreatePartnerTaskReq, AdminUpdatePartnerTaskReq } from "./admin/partners/[id]/tasks/validators";
import {
  AdminListPartnerCapabilitiesQuery,
  AdminCreatePartnerCapabilityReq,
  AdminUpdatePartnerCapabilityReq,
  AdminScanPartnerWebsiteReq,
  AdminCommitPartnerCapabilityScanReq,
  AdminAddPartnerCapabilityKnowledgeReq,
} from "./admin/partners/[id]/capabilities/validators";
import {
  AdminCreateCapabilityRateReq,
  AdminUpdateCapabilityRateReq,
  AdminListCapabilityRatesQuery,
} from "./admin/partners/[id]/capability-rates/validators";
import {
  AdminSearchCapabilitiesQuery,
  AdminPreviewRecipeQuery,
} from "./admin/capabilities/validators";
import {
  ListPaymentsByPartnerQuerySchema as PartnerListPaymentsByPartnerQuerySchema,
  ListPaymentMethodsByPartnerQuerySchema as PartnerListPaymentMethodsByPartnerQuerySchema,
  CreatePaymentMethodForPartnerSchema as PartnerCreatePaymentMethodForPartnerSchema,
  UpdatePaymentMethodForPartnerSchema as PartnerUpdatePaymentMethodForPartnerSchema,
} from "./partners/[id]/payments/validators";
import { ReviseDesignSchema } from "./admin/designs/[id]/revise/validators";
import { CancelPartnerAssignmentSchema } from "./admin/designs/[id]/cancel-partner-assignment/validators";
import { AdminCreateDesignProductionRunSchema } from "./admin/designs/[id]/production-runs/validators";
import { AdminRecreateProductionRunSchema } from "./admin/designs/recreate-production-run/validators";
import { listDesignsQuerySchema, PartnerCreateDesignReq, PartnerUpdateDesignReq } from "./partners/designs/validators";
import { ownCourierSchema } from "../lib/own-courier";
import { countInSchema, listProductionRunsQuerySchema } from "./partners/production-runs/validators";
import { PartnerPostDesignInventoryReq, PartnerPatchDesignInventoryLinkReq, PartnerDeleteDesignInventoryReq } from "./partners/designs/[designId]/inventory/validators";
import { PartnerCreateProductionRunReq } from "./partners/designs/[designId]/production-runs/validators";
import { PartnerPostConsumptionLogReq } from "./partners/designs/[designId]/consumption-logs/validators";
import { PartnerPostDesignTasksReq } from "./partners/designs/[designId]/tasks/validators";
import { DesignBriefSchema as PartnerDesignBriefSchema, UpdateDesignBriefSchema as PartnerUpdateDesignBriefSchema } from "./partners/designs/[designId]/brief/validators";
import { SavePartnerMoodboardSchema } from "./partners/designs/[designId]/moodboard/validators";
import { AdminCreateDesignerInviteSchema } from "./admin/designs/[id]/designer-invites/validators";
import { AdminCreateDesignPreviewLinkSchema } from "./admin/design-preview-links/validators";
import { AdminClubAlbumReviewPhotosSchema, AdminCreateAlbumReviewLinkSchema, AdminDraftAlbumProductsSchema } from "./admin/medias/folders/[folderId]/review-links/validators";
import { PartnerSaveAlbumReviewCardSchema } from "./partners/album-reviews/[token]/validators";
import { PartnerOrderLinkCancelSchema, PartnerOrderLinkShipSchema } from "./partners/order-links/validators";
import { partnerOrderLinkPriceRateLimit, partnerOrderLinkShipRateLimit } from "../lib/partner-order-link";
import { AdminMoveMediaIntoFolderSchema } from "./admin/medias/folders/[folderId]/move-in/validators";
import { AcceptDesignerInviteSchema } from "./partners/designer-invites/[token]/accept/validators";
import { PartnerPostProductionRunConsumptionLogReq } from "./partners/production-runs/[id]/consumption-logs/validators";
import { listPartnersQuerySchema, PostPartnerSchema } from "./admin/partners/validators";
import { AdminBroadcastNotificationSchema } from "./admin/partners/notifications/broadcast/validators";
import { ListIdentitiesQuerySchema } from "./admin/users/identities/validators";
import { ListInventoryItemRawMaterialsQuerySchema } from "./admin/inventory-items/raw-materials/validators";
import {
  PartnerAttachMaterialReq,
  PartnerPostLocalMaterialReq,
} from "./partners/inventory-items/raw-materials/validators";
import { courierCostSchema } from "./admin/production-runs/[id]/transfers/validators";
import { AdminSetMaterialSupplyReq, AdminDecidePartnerPriceReq, AdminSetMaterialWeavingReq } from "./admin/inventory-items/[id]/rawmaterials/validators";
import { ListInventoryCatalogQuerySchema } from "./admin/inventory-items/catalog/validators";
import { BulkImportSchema } from "./admin/inventory-items/bulk-import/validators";
import { partnerAdminParityRoutes } from "./partners/admin-parity-middlewares";
import { refreshLinkAfterCancelRoutes } from "../lib/payments/refresh-link-after-cancel";
import { PartnerCreateStoreReq } from "./partners/stores/validators";
import { CreatePartnerWarehouseReq } from "./partners/warehouses/validators";
import { PartnerCreateProductReq, PartnerArtisanProductDetailReq, PartnerProductSpecReq, PartnerStoreCreateProductReq, PartnerQuickCreateProductReq } from "./partners/products/validators";
import { PartnerCreatePriceListReq, PartnerUpdatePriceListReq } from "./partners/price-lists/validators";
import { PartnerCreateProductTagReq } from "./partners/product-tags/validators";
import {
  AdminCreatePromotion,
  AdminCreatePromotionRule,
  AdminGetPromotionParams,
  AdminGetPromotionRuleParams,
  AdminGetPromotionRuleTypeParams,
  AdminGetPromotionsParams,
  AdminGetPromotionsRuleValueParams,
  AdminUpdatePromotion,
  AdminUpdatePromotionRule,
} from "@medusajs/medusa/api/admin/promotions/validators";
import * as PromotionQueryConfig from "@medusajs/medusa/api/admin/promotions/query-config";
import { createBatchBody } from "@medusajs/medusa/api/utils/validators";
import { UpdatePartnerCouponSettings } from "./partners/coupon-settings/route";
import { AdjustQuoteReq, MintDesignVariantReq, PartnerMintQuoteReq, QuoteReadinessReq } from "./partners/quotes/validators";
import {
  PartnerCreateDraftOrderReq,
  PartnerEditDraftItemsReq,
  PartnerOrderMoneyActionReq,
  PartnerUpdateDraftOrderReq,
} from "./partners/draft-orders/validators";
import { AdminCreateQuoteEnquiryReq, AdminEnquiryPaymentLinkReq, AdminUpdateQuoteEnquiryReq } from "./admin/quote-enquiries/validators";
import { PriceAskShape } from "./store/b2b/quotes/[token]/price-ask/validators";
import { AdminAnswerPriceAskReq, AdminAskShopReq, AdminRevisePriceAskReq } from "./admin/price-asks/validators";
import { StoreBuyingRequestDeposit, StoreBuyingRequestFile, StoreCreateBuyingRequest } from "./store/b2b/buying-requests/validators";
import { AdminB2bRequestSettingsReq } from "./admin/partners/[id]/b2b-request-settings/validators";
import { PartnerB2bRequestSettings } from "./partners/b2b-request-settings/validators";
import { PartnerAcceptEnquiryQuoteReq, PartnerUpdateEnquiryReq } from "./partners/enquiries/validators";
import { adminDecideMakerFabricSchema, adminListMakerFabricsQuerySchema } from "./admin/maker-fabrics/validators";
import { PartnerOfferFabricReq, PartnerPostInquiryAnswersReq, PartnerPostInquirySubmitReq, PartnerListInquiriesQuery, PartnerPostCapabilitySampleReq, PartnerListCapabilitySamplesQuery } from "./partners/inquiries/validators";
import { PartnerCreateCapabilityRateReq, PartnerUpdateCapabilityRateReq, PartnerListCapabilityRatesQuery, PartnerUpdateCapabilitySampleReq, PartnerCapabilitySettingsReq } from "./partners/capabilities/validators";
import { PartnerSearchMakersQuery } from "./partners/makers/validators";
import { PartnerAcceptEstimateReq, PartnerAddDesignSizeReq, PartnerAmendEstimateRequestReq, PartnerCancelEstimateRequestReq, PartnerCreateEstimateRequestBatchReq, PartnerCreateEstimateRequestReq, PartnerDecideSampleReq, PartnerInspectionPriceReq,
  PartnerSetInspectionReq,
  PartnerPickSampleFabricReq, StaffCreateEstimateRequestReq, StaffSetPatternFeeReq } from "./partners/designs/[designId]/estimate-requests/validators";
import {
  AdminCreateQuoteDraftReq,
  AdminMintQuoteDraftReq,
  AdminMintQuoteReq,
  AdminQuoteReadinessReq,
  AdminUpdateQuoteDraftReq,
} from "./admin/quotes/validators";
import {
  AdminCreateQuoteBriefReq,
  AdminMakeBriefQuoteReq,
  AdminOpenQuoteBriefReq,
  AdminPostQuoteBriefUpdateReq,
  AdminAddQuoteBriefChoiceReq,
  AdminAddQuoteBriefPartReq,
  AdminUpdateQuoteBriefPartReq,
  AdminAddQuoteBriefStepReq,
  AdminUpdateQuoteBriefOptionReq,
  AdminUpdateQuoteBriefStepReq,
  AdminAddQuoteBriefQuestionReq,
  AdminUpdateQuoteBriefQuestionReq,
  AdminUpdateQuoteBriefChoiceReq,
  AdminUpdateQuoteBriefReq,
  StoreBriefFileReq,
  StoreSubmitQuoteBriefReq,
} from "./admin/quote-briefs/validators";
import { BATCH_VARIANT_FIELDS } from "../workflows/partner/batch-partner-variants";
import { StoreMadeToSpecReq } from "./store/carts/[id]/made-to-spec/validators";
import { StoreMadeToOrderTermsReq } from "./store/carts/[id]/made-to-order-terms/validators";
import { AdminResolveDeliveryClaimReq } from "./admin/delivery-claims/[id]/validators";
import { AdminOrderReferenceReq } from "./admin/orders/[id]/source/validators";
import {
  PartnerCreateRegionReq,
  PartnerUpdateRegionReq,
  PartnerUpdateLocationReq,
  PartnerCreateFulfillmentSetReq,
  PartnerUpdateFulfillmentProvidersReq,
  PartnerCreateShippingOptionReq,
  PartnerUpdateShippingOptionReq,
  PartnerUpdateStoreReq,
  PartnerCreateSalesChannelReq,
  PartnerUpdateSalesChannelReq,
  PartnerCreateTaxRegionReq,
  PartnerUpdateTaxRegionReq,
} from "./partners/stores/[id]/validators";
// Reuse admin's region list + retrieve validators and query-config so
// partner inherits admin's full filter / pagination semantics (no
// max-limit cap, operator-map filters, $and/$or) without copy+drift.
// PR #271 (FX bug sweep) accidentally deleted these imports + the
// validateAndTransformQuery wiring on the 4 region routes, which
// regressed every partner regions GET to 500 (`req.queryConfig`
// undefined → handler fell through to `fields: []` → query.graph
// returned sparse rows → `.map(r => r.id)` choked).
import {
  AdminGetRegionsParams,
  AdminGetRegionParams,
} from "@medusajs/medusa/api/admin/regions/validators";
import {
  listTransformQueryConfig as partnerRegionListTransformQueryConfig,
  retrieveTransformQueryConfig as partnerRegionRetrieveTransformQueryConfig,
} from "@medusajs/medusa/api/admin/regions/query-config";
import { AdminGetPaymentProvidersParams } from "@medusajs/medusa/api/admin/payments/validators";
import { listTransformPaymentProvidersQueryConfig } from "@medusajs/medusa/api/admin/payments/query-config";
import * as storeCollectionQueryConfig from "@medusajs/medusa/api/store/collections/query-config";
import * as storeCategoryQueryConfig from "@medusajs/medusa/api/store/product-categories/query-config";
import { WorkMessageReplySchema, WorkMessageSchema } from "./partners/work-messages/validators";
import { ProductionRunRemindersSchema } from "./admin/production-runs/[id]/reminders/validators";
import { ProductionRunNotifyCustomerSchema } from "./admin/production-runs/[id]/notify-customer/validators";
import { ProductionRunSendToSchema } from "./admin/production-runs/[id]/send-to/validators";
import { setPersonSubscriptionSchema } from "./admin/persons/[id]/subscription/validators";
import { PartnerBatchVariantInventoryItemsSchema } from "./partners/stores/[id]/products/[productId]/variants/inventory-items/batch/validators";
import {
  listInboundEmailsQuerySchema,
  extractInboundEmailSchema,
  executeInboundEmailSchema,
  linkInboundEmailInventoryOrderSchema,
  setInboundMailboxesSchema,
  createInboundMailboxSchema,
  syncInboundEmailsSchema,
  testConnectionSchema,
} from "./admin/inbound-emails/validators";
import { LinkPersonValidator, UnlinkPersonValidator } from "./admin/products/[id]/linkPerson/validators";
import { GenerateDescriptionValidator } from "./admin/products/[id]/generateDescription/validators";
import { PublishSocialPostSchema } from "./admin/social-posts/[id]/publish/validators";
import { GetAccountsSchema } from "./admin/socials/accounts/validators";
import { FeedbackSchema, UpdateFeedbackSchema } from "./admin/feedbacks/validators";
import { AnalyticsEventQuerySchema } from "./admin/analytics-events/validators";
import { AdminNotificationsQueryParams } from "./admin/notifications/validators";
import {
  CreatePublishingCampaignSchema,
  UpdatePublishingCampaignSchema,
  ListPublishingCampaignsQuerySchema,
  RetryItemSchema,
} from "./admin/publishing-campaigns/validators";
import {
  ListLeadsQuerySchema,
  UpdateLeadSchema,
  SyncLeadsSchema,
  SyncAdAccountsSchema,
  ListCampaignsQuerySchema,
  SyncCampaignsSchema,
  SyncInsightsSchema,
  MetaAdsOverviewQuerySchema,
  CreateRemoteAdSchema,
} from "./admin/meta-ads/validators";
import { webSubmitFormResponseSchema, webVerifyFormResponseSchema } from "./web/website/[domain]/forms/[handle]/validators";
import { WebSaveTourItinerarySchema } from "./web/tour-visits/[token]/validators";
import { LinkDesignsToCustomerSchema } from "./admin/customers/[id]/designs/validators";
import {
  CreateDesignDraftOrderSchema,
  CreateDesignOrderSchema,
} from "./admin/customers/[id]/design-order/validators";
import { listAbandonedCartsQuerySchema } from "./admin/abandoned-carts/validators";
import {
  CreatePersonPropertySchema,
  UpdatePersonPropertySchema,
} from "./admin/person-properties/validators";
import {
  CreateCrmCompanySchema,
  UpdateCrmCompanySchema,
} from "./admin/crm/companies/validators";
import {
  CreateCrmPersonSchema,
  UpdateCrmPersonSchema,
} from "./admin/crm/people/validators";
import {
  CreateCrmOpportunitySchema,
  UpdateCrmOpportunitySchema,
} from "./admin/crm/opportunities/validators";
import {
  CreateCrmNoteSchema,
  UpdateCrmNoteSchema,
} from "./admin/crm/notes/validators";
import {
  CreateCrmTaskSchema,
  UpdateCrmTaskSchema,
} from "./admin/crm/tasks/validators";
import {
  CreateCrmActivitySchema,
  UpdateCrmActivitySchema,
} from "./admin/crm/activities/validators";
import { VerifyWeaverSchema } from "./web/census/verify/validators";
import { listOnlyQuotedDelivery, refuseQuoteCartEditOnRoute } from "../lib/quotes/quote-cart"
import { dropshipShippingOptionsFilter } from "../lib/dropship-checkout-options";
import { adminFulfilCarrierGuard } from "../lib/admin-fulfil-carrier-guard";
import { ADMIN_CORE_ORDER_WRITE_ROUTES, refuseWorkOrder } from "../lib/work-orders/admin-work-order-guard";
import { middlewaresForThisInstance, storeInstanceRouteGuard } from "../lib/instance-profile"
import { DeliveryAddressSchema } from "../lib/partner-delivery-address"
import { partnerAdminApiProxy } from "../lib/instance-admin-pass-through"
import { requireJytLink, requireSignedLinkBody } from "../lib/jyt-link"
import { noteLinkCall } from "../lib/jyt-link-server"
import { LinkServerReportSchema } from "./link/server/validators"
import { LinkServerUpdateSchema } from "../lib/dedicated-server-update"
import {
  LinkProductionAcceptSchema,
  LinkProductionCheckSchema,
  LinkProductionDesignSchema,
  LinkProductionEmptySchema,
  LinkProductionEstimateRequestSchema,
  LinkProductionReceiveSchema,
  LinkProductionSendToSchema,
  LinkTaskTemplateCreateSchema,
  LinkTaskTemplateUpdateSchema,
} from "./link/production/validators"
import { AdminAddRunStepsReq } from "./admin/production-runs/[id]/add-steps/validators"
import {
  PartnerCreateTaskTemplateReq,
  PartnerUpdateTaskTemplateReq,
} from "./partners/task-templates/validators"
import {
  LinkMakerOrderCancelSchema,
  LinkMakerOrderReturnSchema,
  LinkMakerOrderSchema,
} from "./link/maker-orders/validators"
import { AdminMakerOrderActionSchema } from "./admin/partners/[id]/link-maker-orders/validators"
import { AdminLinkJytBroughtSchema, AdminLinkSellerPayoutSchema } from "./admin/partners/[id]/link-payments/validators"
import { LinkDepositTopupSchema } from "./link/deposit/validators"
import { LinkReferralClaimSchema } from "./link/referrals/validators"
import { LinkListingsPushSchema, LinkListingsWithdrawSchema } from "./link/listings/validators"
import { LinkNetworkStatusSchema } from "./link/network/validators"
import { PartnerJytNetworkSchema } from "./partners/jyt-network/validators"
import { LinkStockReceivedSchema } from "./link/stock-orders/validators"
import { AdminLinkReferralCreateSchema } from "./admin/partners/[id]/link-referrals/validators"
import { PartnerBalanceTopupSchema } from "./partners/jyt-balance/validators"
import { PartnerStockOrderQuoteSchema, PartnerStockOrderSchema } from "./partners/maker-stock-orders/validators"
import { AdminLinkCreditLimitSchema, AdminLinkDepositEntrySchema } from "./admin/partners/[id]/link-deposit/validators"
import {
  AdminMakerAgreementCreateSchema,
  AdminMakerAgreementUpdateSchema,
} from "./admin/partners/[id]/link-maker-items/validators"
import { LinkBookSchema, LinkCancelSchema, LinkPickupSchema, LinkRatesSchema } from "./link/shipping/validators"
import { LinkPayuRefundSchema, LinkPayuSessionSchema, LinkPayuVerifySchema } from "./link/payu/validators"

/**
 * In-process per-IP rate limiter for public token-resolution routes.
 * Lives in node memory — no Redis dep — so it doesn't coordinate across
 * multiple instances. For prod scale, swap for a Redis-backed limiter
 * (e.g. rate-limiter-flexible). For our current single-instance Railway
 * deploy this is enough to stop a runaway client without adding deps.
 *
 * Default: 60 req / 60s / IP. Configurable via env if you need to tune.
 */
const createRateLimitMiddleware = (
  options: { windowMs?: number; max?: number; key?: string } = {}
) => {
  const windowMs = options.windowMs ?? 60_000
  const max = options.max ?? 60
  const buckets = new Map<string, { resetAt: number; count: number }>()

  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const ip =
      ((req.headers["x-forwarded-for"] as string) || "")
        .split(",")[0]
        ?.trim() ||
      req.socket?.remoteAddress ||
      "unknown"
    const bucketKey = `${options.key || "default"}:${ip}`
    const now = Date.now()
    const bucket = buckets.get(bucketKey)

    if (!bucket || bucket.resetAt < now) {
      buckets.set(bucketKey, { resetAt: now + windowMs, count: 1 })
      return next()
    }

    bucket.count += 1
    if (bucket.count > max) {
      res.setHeader(
        "Retry-After",
        Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)).toString()
      )
      res.status(429).json({
        message: "Too many requests — please slow down and try again shortly.",
      })
      return
    }
    next()
  }
}

// Every partner storefront we provision lives at <handle>.{ROOT_DOMAIN}
// (see src/api/admin/partners/[id]/storefront/provision/route.ts). Building
// the wildcard regex from that same env var means every new partner is
// CORS-allowed automatically — no Railway env-var update per provisioning.
// Match: https://anything.<root> with no further sub-subdomains so we
// don't accidentally whitelist evil.cicilabel.com.attacker.com.
function rootDomainOrigins(): RegExp[] {
  const root = (process.env.ROOT_DOMAIN || "").trim()
  if (!root) return []
  // Escape dots in the root for regex literal use.
  const escaped = root.replace(/\./g, "\\.")
  // Single-label subdomain match; supports both http (local) and https (prod).
  return [new RegExp(`^https?:\\/\\/[a-z0-9-]+\\.${escaped}$`, "i")]
}

// Cache of allowed origins derived from the websites + website_domain
// tables. A partner can register custom aliases (shop.partnername.com)
// in the admin and they need to be CORS-allowed without an env-var edit.
//
// Refreshed lazily every CORS_DOMAIN_CACHE_TTL_MS — newly-added aliases
// take at most one TTL before they're honored (per server instance).
const CORS_DOMAIN_CACHE_TTL_MS = 60_000
let corsDomainCache: { set: Set<string>; expiresAt: number } | null = null

async function loadAllowedOriginsFromDb(scope: any): Promise<Set<string>> {
  const set = new Set<string>()
  try {
    const query = scope.resolve(ContainerRegistrationKeys.QUERY) as any
    const [websites, domains] = await Promise.all([
      query
        .graph({ entity: "websites", fields: ["domain"], pagination: { take: 1000 } })
        .then((r: any) => r?.data || []),
      query
        .graph({ entity: "website_domain", fields: ["domain"], pagination: { take: 5000 } })
        .then((r: any) => r?.data || [])
        // website_domain may not be queryable in every env shape; fall
        // through to just websites if it errors.
        .catch(() => []),
    ])
    for (const w of websites) {
      const d = String((w as any)?.domain || "").trim().toLowerCase()
      if (!d) continue
      set.add(`https://${d}`)
      set.add(`http://${d}`)
    }
    for (const w of domains) {
      const d = String((w as any)?.domain || "").trim().toLowerCase()
      if (!d) continue
      set.add(`https://${d}`)
      set.add(`http://${d}`)
    }
  } catch {
    // Surface as an empty cache for this refresh cycle — env-list +
    // ROOT_DOMAIN regex still apply, so a transient DB blip doesn't
    // suddenly lock partner storefronts out.
  }
  return set
}

async function getAllowedOriginsFromDb(scope: any): Promise<Set<string>> {
  const now = Date.now()
  if (corsDomainCache && now < corsDomainCache.expiresAt) {
    return corsDomainCache.set
  }
  try {
    const set = await loadAllowedOriginsFromDb(scope)
    corsDomainCache = { set, expiresAt: now + CORS_DOMAIN_CACHE_TTL_MS }
    return set
  } catch {
    // On failure, keep whatever cache we have (even if stale) rather
    // than dropping all partner origins.
    return corsDomainCache?.set ?? new Set<string>()
  }
}

// An env list can carry whitespace a human never sees: prod's PARTNER_CORS
// was stored in SSM with a trailing newline, so its LAST origin
// (invest.jaalyantra.com) never matched and every investor preflight fell
// through to auth as a 401. Medusa's parser does not trim; we do.
const parseEnvCorsOrigins = (value: string | undefined) =>
  parseCorsOrigins(
    (value ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean)
      .join(",")
  )

// Three-layer origin resolver used by both /web and /partners CORS:
//   1. exact / regex matches from the *_CORS env var
//   2. *.ROOT_DOMAIN regex (auto-provisioned partner subdomains)
//   3. exact match against any registered website primary domain or alias
function buildOriginAllowList(
  envOrigins: (string | RegExp)[],
  dbAllowed: Set<string>,
  rootRegexes: RegExp[]
) {
  return (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
    // No origin header (curl, same-origin server-to-server, beacon
    // navigations) — let it through; the route still authenticates.
    if (!origin) return cb(null, true)
    const normalized = origin.toLowerCase()

    for (const allowed of envOrigins) {
      if (typeof allowed === "string") {
        if (allowed.toLowerCase() === normalized) return cb(null, true)
      } else if (allowed instanceof RegExp) {
        if (allowed.test(origin)) return cb(null, true)
      }
    }
    for (const re of rootRegexes) {
      if (re.test(origin)) return cb(null, true)
    }
    if (dbAllowed.has(normalized)) return cb(null, true)

    return cb(null, false)
  }
}

// Utility function to create CORS middleware with configurable options
/**
 * Populate `auth_context` when the request carries a customer session/bearer,
 * and let a guest through untouched. For public routes whose access rule is
 * "a capability token OR the owning customer" (#2543 design chat).
 */
const optionalCustomer = authenticate("customer", ["session", "bearer"], {
  allowUnauthenticated: true,
})

const createCorsMiddleware = (corsOptions?: cors.CorsOptions) => {
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    req.scope.resolve<ConfigModule>("configModule")

    const envOrigins = parseEnvCorsOrigins(process.env.WEB_CORS)
    const rootRegexes = rootDomainOrigins()
    const dbAllowed = await getAllowedOriginsFromDb(req.scope)

    const defaultOptions: cors.CorsOptions = {
      origin: buildOriginAllowList(envOrigins, dbAllowed, rootRegexes),
      credentials: true,
    }

    const options = { ...defaultOptions, ...corsOptions }
    return cors(options)(req, res, next)
  }
}

const createCorsPartnerMiddleware = (corsOptions?: cors.CorsOptions) => {
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    req.scope.resolve<ConfigModule>("configModule")

    const partnerOrigins =
      process.env.PARTNER_CORS ||
      process.env.AUTH_CORS ||
      process.env.ADMIN_CORS ||
      process.env.WEB_CORS ||
      ""

    const envOrigins = parseEnvCorsOrigins(partnerOrigins)
    const rootRegexes = rootDomainOrigins()
    const dbAllowed = await getAllowedOriginsFromDb(req.scope)

    const defaultOptions: cors.CorsOptions = {
      origin: buildOriginAllowList(envOrigins, dbAllowed, rootRegexes),
      credentials: true,
    }
    const options = { ...defaultOptions, ...corsOptions }
    return cors(options)(req, res, next)
  }
}

// Configure multer for small/CSV uploads (memory) - safe small limit
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })

// Configure disk-based multer for large media uploads to avoid OOM
const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const unique = Date.now() + "-" + Math.round(Math.random() * 1e9)
      // preserve original extension if present
      const ext = path.extname(file.originalname)
      cb(null, `${unique}${ext}`)
    },
  }),
  // Allow large files; adjust if you want a cap (e.g., 2GB)
  limits: { fileSize: 2 * 1024 * 1024 * 1024 },
})

// Only apply multer when request is multipart/form-data, and gracefully handle empty/invalid forms
const maybeMulterArray = (field: string) => {
  return (req: any, res: any, next: any) => {
    const ct = String(req.headers["content-type"] || "").toLowerCase()
    if (!ct.startsWith("multipart/form-data")) {
      // Not multipart -> treat as no files
      req.files = []
      return next()
    }
    // Use multer directly so we can intercept Busboy errors
    const handler = upload.array(field)
    handler(req, res, (err?: any) => {
      if (err) {
        const msg = String(err?.message || "")
        if (msg.includes("Unexpected end of form")) {
          // Treat malformed/empty multipart bodies as no files
          req.files = []
          return next()
        }
        return next(err)
      }
      return next()
    })
  }
}

// Only apply disk-based multer for media (large) uploads
const maybeMediaMulterArray = (field: string) => {
  return (req: any, res: any, next: any) => {
    const ct = String(req.headers["content-type"] || "").toLowerCase()
    if (!ct.startsWith("multipart/form-data")) {
      req.files = []
      return next()
    }
    const handler = mediaUpload.array(field)
    handler(req, res, (err?: any) => {
      if (err) {
        const msg = String(err?.message || "")
        if (msg.includes("Unexpected end of form")) {
          req.files = []
          return next()
        }
        return next(err)
      }
      return next()
    })
  }
}

// Adapter function to make multer middleware compatible with Medusa's middleware signature
const adaptMulter = (multerMiddleware: any) => {
  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    // Call multer middleware and capture the next function
    return multerMiddleware(req as any, res as any, (err: any) => {
      // Log after multer has processed the request
      // Continue the middleware chain
      next(err);
    });
  };
};

// Category filter middleware — replicates Medusa's applyCategoryFilters
const applyCategoryFilters = (req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) => {
  if (!req.filterableFields) {
    (req as any).filterableFields = {}
  }
  req.filterableFields = {
    ...req.filterableFields,
    is_active: true,
    is_internal: false,
  }
  next()
}

/**
 * Enforce a machine credential's MCP scope on ordinary `/admin/*` mutations
 * (#1306 Track C).
 *
 * Without this the scope would be theatre: a Medusa secret API key authenticates
 * every admin route, so a token scoped to `read` on the MCP surface could simply
 * POST the wrapped route directly. Enforcing at the HTTP layer makes the scope
 * real and, because the MCP dispatcher reaches routes over the same loopback
 * HTTP path, gives one unbypassable choke point rather than two that can drift.
 *
 * Applies to MACHINE principals only (api-key / OAuth). A human admin holds a
 * dashboard session and can do anything through the UI, so restricting their raw
 * HTTP writes would restrict nothing while risking locking a real person out;
 * their scope row still narrows the MCP tool surface.
 *
 * Absent a scope row this is a pass-through, so the behaviour of every existing
 * key is unchanged until someone writes one.
 */
const enforceMcpScopeOnAdminWrites = async (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const method = (req.method || "GET").toUpperCase()
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return next()
  }

  // `req.path` is relative to the matched mount, so read the full path.
  const path = (req.originalUrl || "").split("?")[0].replace(/\/+$/, "")
  if (MCP_SCOPE_EXEMPT_ADMIN_PATHS.includes(path)) {
    return next()
  }

  const principal = mcpPrincipalFromRequest(req)
  if (!principal || !isMcpMachinePrincipal(principal)) {
    return next()
  }

  try {
    const granted = await loadMcpScopeLevel(req.scope, principal)
    if (!granted) {
      return next()
    }
    // Per-ROUTE, not merely "is this a write" (#1306). Asking only the latter
    // would let a `write`-scoped credential POST /admin/orders/:id/shipping-label
    // — a route its MCP tool surface refuses — and spend money at a carrier
    // through the route the tool just wraps.
    const required = adminRouteTier(method, path)
    if (mcpScopeAllows(granted, required)) {
      return next()
    }
    return res.status(403).json({
      message:
        `This credential is scoped to '${granted}' and this route requires ` +
        `'${required}'. Scope is set per credential in mcp_access_scope; widen ` +
        `it via POST /admin/mcp/scopes as an admin user.`,
    })
  } catch {
    // Fail CLOSED. `loadMcpScopeLevel` already returns null (→ pass through)
    // when the module simply isn't registered, so reaching here means the
    // module is present and the read failed — and a permission check that
    // cannot read the permission must not grant it. Affects machine
    // credentials only; human admin traffic never reaches this branch.
    return res.status(503).json({
      message:
        "Could not read this credential's MCP scope; refusing the write rather than assuming it is permitted. Retry shortly.",
    })
  }
}

/**
 * Refuse a revoked OAuth authorization on every `/admin/*` request (#1306
 * Track B).
 *
 * An access token minted by the OAuth front door is a real Medusa user JWT, so
 * it verifies on its signature alone and would otherwise keep working for the
 * remainder of its hour no matter what the admin did in the settings UI. This
 * is the only thing standing between "revoked" and "revoked in an hour".
 *
 * Ordered before `enforceMcpScopeOnAdminWrites` and — unlike that guard —
 * applied to READS too. A revoked credential must not read either; scoping is
 * about what a live credential may do, revocation is about whether it is live
 * at all.
 *
 * Costs nothing for ordinary traffic: without the `mcp_oauth` claim it returns
 * on the first line. Dashboard sessions and API keys never reach the lookup.
 */
const enforceMcpOauthRevocation = async (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const tokenId = mcpOauthTokenIdFromRequest(req);
  if (!tokenId) {
    return next();
  }
  try {
    const oauth = req.scope.resolve(MCP_OAUTH_MODULE) as McpOauthService;
    const row = await oauth.getToken(tokenId);
    if (!row || row.revoked_at) {
      // A claim pointing at a row that no longer exists authorizes nothing —
      // treat a missing row exactly like a revoked one.
      return res.status(401).json({
        message:
          "This OAuth authorization has been revoked. Re-authorize the client to obtain a new token.",
      });
    }
    return next();
  } catch {
    // Fail CLOSED, same reasoning as the scope guard below: a check that
    // cannot read the permission must not grant it. Only affects requests that
    // actually carry the claim.
    return res.status(503).json({
      message:
        "Could not verify this token's revocation status; refusing the request rather than assuming it is valid. Retry shortly.",
    });
  }
};

/**
 * Hold an OAuth-issued PARTNER token to its authorization on every
 * `/partners/*` request (#2937).
 *
 * A partner access token from the OAuth front door is a real partner JWT, so
 * `authenticate("partner")` accepts it on its signature alone for the rest of
 * its hour. This is what makes "Disconnect" mean now, on the routes the MCP
 * tools call and on a direct call alike.
 *
 * Unlike the admin guard above it cannot read `req.auth_context`: partner
 * routes are authenticated per route, after this runs. So it verifies the
 * bearer itself, with the framework's own function. A bearer that does not
 * verify as a partner token is left alone — `authenticate` will refuse it —
 * and so is one without the `mcp_oauth` claim, so an ordinary partner sign-in
 * costs one JWT verify and no database read.
 *
 * It also keeps a connected app off the handful of routes that mint
 * credentials or change how people sign in (`partnerOauthMayNotUse`).
 */
const enforcePartnerOauthToken = async (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const header = req.headers.authorization;
  if (!header || !/^bearer\s/i.test(header)) {
    return next();
  }
  const { projectConfig } = req.scope.resolve(
    ContainerRegistrationKeys.CONFIG_MODULE
  ) as any;
  const http = projectConfig?.http ?? {};
  const claims = getAuthContextFromJwtToken(
    header,
    http.jwtSecret,
    ["bearer"],
    ["partner"],
    http.jwtPublicKey,
    http.jwtVerifyOptions ?? http.jwtOptions
  ) as any;
  if (!claims?.mcp_oauth) {
    return next();
  }
  const verdict = await verifyPartnerOauthClaims(req.scope, claims);
  if (!verdict.ok) {
    return res.status(verdict.status).json({ message: verdict.message });
  }
  const path = (req.originalUrl || "").split("?")[0];
  if (partnerOauthMayNotUse(req.method || "GET", path)) {
    return res.status(403).json({
      message:
        "A connected app cannot use this. Sign in to the partner app to do it yourself.",
    });
  }
  return next();
};

/**
 * `/partners/*` paths that need no login: the link's own token is the
 * permission. A stale sign-in left in the browser must not break them, so the
 * two-step guard leaves them alone. The first two apply the rule themselves.
 */
const TWO_STEP_GUARD_SKIPS = [
  "/partners/wa-auth",
  "/partners/auth/refresh",
  "/partners/designer-invites",
  "/partners/album-reviews",
  "/partners/design-previews",
  "/partners/order-links",
];

/**
 * The partner claims behind a request that has not met `authenticate` yet, in
 * the order `authenticate` would read them: cookie session, then bearer.
 * Verified here with the framework's own function; null when there are none
 * or they do not verify (left for `authenticate` to refuse).
 */
const partnerClaimsBeforeAuthenticate = (req: MedusaRequest): any => {
  const sessionContext = (req as any).session?.auth_context;
  if (sessionContext?.actor_type === "partner") {
    return sessionContext;
  }
  const header = req.headers.authorization;
  if (!header || !/^bearer\s/i.test(header)) {
    return null;
  }
  const { projectConfig } = req.scope.resolve(
    ContainerRegistrationKeys.CONFIG_MODULE
  ) as any;
  const http = projectConfig?.http ?? {};
  return getAuthContextFromJwtToken(
    header,
    http.jwtSecret,
    ["bearer"],
    ["partner"],
    http.jwtPublicKey,
    http.jwtVerifyOptions ?? http.jwtOptions
  );
};

/**
 * Refuse a PARTNER login that its owner has switched off, on every
 * `/partners/*` request, whichever door minted the session and however long
 * its token still has to run. Rules and cost: `lib/partner-actor.ts` (one
 * indexed read per signed-in request).
 *
 * The link-token pages are left alone for the same reason the two-step guard
 * leaves them: a stale sign-in in the browser must not break a page that
 * needs no sign-in. `/partners/auth/refresh` and `/partners/wa-auth` apply
 * the rule themselves.
 */
const enforcePartnerLoginActive = async (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  if ((req.method || "GET").toUpperCase() === "OPTIONS") {
    return next();
  }
  const path = (req.originalUrl || "").split("?")[0].replace(/\/+$/, "");
  if (TWO_STEP_GUARD_SKIPS.some((p) => path === p || path.startsWith(`${p}/`))) {
    return next();
  }
  return refuseSwitchedOffPartnerLogin(req, res, next, partnerClaimsBeforeAuthenticate(req));
};

/**
 * Refuse a PARTNER session that still owes its second step.
 *
 * The framework's `authenticate` already refuses a token that says
 * `mfa_enabled` without a completed challenge. That is not enough here: this
 * codebase mints partner tokens of its own (WhatsApp link, designer invite,
 * refresh), and a token from before two-step was turned on says nothing about
 * it. So for a partner session with no finished second step on record, this
 * asks the database whether that sign-in has an authenticator app on, and
 * answers 401 if it does.
 *
 * Runs ahead of each route's own `authenticate`, so it verifies the session
 * itself, in the order `authenticate` would: cookie session, then bearer. A
 * token that does not verify is left for `authenticate` to refuse.
 *
 * Cost: one indexed read of `auth_mfa_factor` per partner request whose token
 * has no finished second step. Tokens that do have one, OAuth-issued tokens
 * and non-partner traffic return before any read.
 */
const enforcePartnerTwoStep = async (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const path = (req.originalUrl || "").split("?")[0].replace(/\/+$/, "");
  if (TWO_STEP_GUARD_SKIPS.some((p) => path === p || path.startsWith(`${p}/`))) {
    return next();
  }
  const claims: any = partnerClaimsBeforeAuthenticate(req);
  if (!needsTwoStepLookup(claims)) {
    return next();
  }
  if (await identityHasTwoStep(req.scope, claims.auth_identity_id)) {
    return res
      .status(401)
      .json({ message: TWO_STEP_REQUIRED_MESSAGE, code: TWO_STEP_REQUIRED_CODE });
  }
  return next();
};

/**
 * Tell the PHONE APPS plainly when two-step sign-in stops them.
 *
 * A password (or phone PIN) on an account with two-step on is answered with
 * HTTP 200, `mfa_required` and a token that opens nothing. The shipped apps
 * read that as a sign-in, open, and are thrown back to the login screen by the
 * first 401 with no reason given. They cannot ask for a code yet, so for a
 * request from an app this turns that answer into a 403 whose message both
 * apps already show on the login screen as it is.
 *
 * Nothing is weakened: no usable session was ever in that answer. The website
 * and the OAuth sign-in pages are browsers and pass through untouched.
 */
const explainTwoStepToPhoneApps = (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  if (!isPhoneAppRequest(req.headers as any)) {
    return next();
  }
  const json = res.json.bind(res);
  (res as any).json = (body: any) => {
    if (body && typeof body === "object" && body.mfa_required === true) {
      res.status(403);
      return json({ message: TWO_STEP_APP_MESSAGE, code: TWO_STEP_REQUIRED_CODE });
    }
    return json(body);
  };
  return next();
};

/**
 * Keep OAuth-issued tokens off the sign-in routes (#2937).
 *
 * `/auth/*` is where a token becomes a session cookie, a fresh token, or a
 * change to someone's second factor. An OAuth access token is a narrow,
 * revocable credential for an MCP client; none of those routes are its
 * business, and several would turn it into something that outlives a revoke.
 *
 * Decodes without verifying on purpose: a forged token is refused by the
 * route's own `authenticate` anyway, and refusing a token that merely CLAIMS
 * to be OAuth-issued can only ever narrow access.
 */
const refuseOauthTokenOnAuthRoutes = (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const header = req.headers.authorization;
  const match = header ? /^bearer\s+(\S+)/i.exec(header) : null;
  if (!match) {
    return next();
  }
  let claims: any = null;
  try {
    claims = jwt.decode(match[1]);
  } catch {
    claims = null;
  }
  if (claims && typeof claims === "object" && claims.mcp_oauth) {
    return res.status(403).json({
      message:
        "An OAuth-issued token cannot be used on sign-in routes. Sign in with your password.",
    });
  }
  return next();
};

/** Public, credential-free endpoints — safe to allow any origin. */
const publicCors = cors({ origin: "*", credentials: false });

export default defineMiddlewares({
  routes: middlewaresForThisInstance([
    // #343: on a partner's store instance (JYT_INSTANCE_PROFILE=store), the
    // JYT network's routes (designs, runs, makers, quotes, JYT billing…)
    // answer 404 "not part of this store". Global (no method) and first, so
    // it runs ahead of auth. A no-op on JYT itself.
    { matcher: "/partners*", middlewares: [storeInstanceRouteGuard] },
    { matcher: "/admin*", middlewares: [storeInstanceRouteGuard] },
    // #3063: a dedicated instance's partner reaches the admin API here.
    { matcher: "/partners/admin-api*", middlewares: [partnerAdminApiProxy] },
    /**
     * #343 the JYT link: a partner's dedicated instance calls JYT server to
     * server. Its own root, so neither the partner chain (CORS + partner auth)
     * nor the admin session applies; the bearer link token is the credential
     * and the partner comes from it, never from the body. 404 on an instance.
     */
    { matcher: "/link*", middlewares: [requireJytLink, noteLinkCall] },
    // The version a store says it runs decides what its partner is told, so
    // the token is bound to the body.
    {
      matcher: "/link/server",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkServerReportSchema))],
    },
    {
      matcher: "/link/server/update",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkServerUpdateSchema))],
    },
    {
      matcher: "/link/shipping/rates",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkRatesSchema))],
    },
    {
      matcher: "/link/shipping/book",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkBookSchema))],
    },
    {
      matcher: "/link/shipping/cancel",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkCancelSchema))],
    },
    {
      matcher: "/link/shipping/pickup",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkPickupSchema))],
    },
    {
      matcher: "/link/payu/session",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkPayuSessionSchema))],
    },
    {
      matcher: "/link/payu/verify",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkPayuVerifySchema))],
    },
    {
      matcher: "/link/payu/refund",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkPayuRefundSchema))],
    },
    // #3062 a delivered stock order, taken in by the seller's server.
    {
      matcher: "/link/stock-orders/received",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkStockReceivedSchema))],
    },
    // #3062 the `ref` a paid sale arrived with: it can cost the seller the
    // commission, so the token is bound to the body.
    // #3090 a store's network switches decide whether JYT sends it buyers.
    {
      matcher: "/link/network",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkNetworkStatusSchema))],
    },
    // #3090 products a dedicated store shares: the body decides what JYT shows
    // under that seller's name, so the token is bound to it.
    {
      matcher: "/link/listings",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkListingsPushSchema))],
    },
    {
      matcher: "/link/listings/withdraw",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkListingsWithdrawSchema))],
    },
    {
      matcher: "/link/referrals/claim",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkReferralClaimSchema))],
    },
    // #3062 slice 4 — production over the link. Every write decides money or
    // goods (a bill, a maker's job, where pieces go), so each POST is bound to
    // its body before it is validated. Reads are GET and carry no body.
    ...([
      ["/link/production/designs", LinkProductionDesignSchema],
      ["/link/production/estimate-requests", LinkProductionEstimateRequestSchema],
      ["/link/production/estimate-requests/:requestId/accept", LinkProductionAcceptSchema],
      ["/link/production/estimate-requests/:requestId/withdraw", LinkProductionEmptySchema],
      ["/link/production/bills/:billId/pay", LinkProductionEmptySchema],
      ["/link/production/jobs/:jobId/quality-check", LinkProductionCheckSchema],
      ["/link/production/runs/:runId/send-to", LinkProductionSendToSchema],
      ["/link/production/runs/:runId/transfers/:transferId/receive", LinkProductionReceiveSchema],
      ["/link/production/task-templates", LinkTaskTemplateCreateSchema],
      ["/link/production/task-templates/:id", LinkTaskTemplateUpdateSchema],
      ["/link/production/task-templates/:id/delete", LinkProductionEmptySchema],
    ] as Array<[string, any]>).map(([matcher, schema]) => ({
      matcher,
      method: "POST" as const,
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(schema))],
    })),
    // #3062 maker orders: the body decides goods and money, so the token must
    // be bound to it (requireSignedLinkBody) before it is even validated.
    {
      matcher: "/link/maker-orders",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkMakerOrderSchema))],
    },
    {
      matcher: "/link/maker-orders/cancel",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkMakerOrderCancelSchema))],
    },
    {
      matcher: "/link/maker-orders/return",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkMakerOrderReturnSchema))],
    },
    {
      matcher: "/link/deposit/topup",
      method: "POST",
      middlewares: [requireSignedLinkBody, validateAndTransformBody(wrapSchema(LinkDepositTopupSchema))],
    },
    {
      // #343, on a dedicated instance: JYT's signed nudge that PayU said
      // something about a link txnid. The notice is the credential; the route
      // verifies with JYT before marking anything paid.
      matcher: "/hooks/jyt-link/payu",
      method: "POST",
      middlewares: [],
    },
    {
      // #2745: once a drop-ship option is in play, list only the options that
      // can actually ship the cart's items (core lists all, fails at payment).
      matcher: "/store/shipping-options",
      method: "GET",
      middlewares: [dropshipShippingOptionsFilter(), listOnlyQuotedDelivery],
    },
    {
      // #2608: the pieces of an accepted quote stay. Adding and changing are
      // refused in the core workflows; removing one has no hook there.
      matcher: "/store/carts/:id/line-items/:line_id",
      method: "DELETE",
      middlewares: [refuseQuoteCartEditOnRoute],
    },
    /**
     * Medusa 2.21 — every Store API route now returns ONLY fields on its
     * `allowed` list and SILENTLY strips the rest (a 200 with the data gone).
     * These re-expose exactly what our storefronts already request and nothing
     * more; each is our own module link, which core's lists cannot know about.
     *
     * 🔴 GLOBAL on purpose — no `method` / `methods`. The allowlist is read by
     * core's `validateAndTransformQuery`, which runs before any method-scoped
     * middleware; a method-scoped `allowFields` never takes effect.
     *
     * Measured on 2.21.1 against the fields the apps request (2026-09-25):
     *   /store/products        storefront lib/data/products.ts:74 (listProducts
     *                          default) → designs.*, artisan_product_detail.*;
     *                          storefront-starter lib/data/products.ts:66 →
     *                          artisan_detail.*
     *   /store/customers/me    storefront lib/data/customer.ts:56 → *orders
     * ⚠️ `designs.tasks.*` is served publicly today and stays so here; whether
     * a storefront should see a design's tasks at all is a separate decision.
     */
    ...["/store/products", "/store/products/:id"].map((matcher) => ({
      matcher,
      middlewares: [
        allowFields(
          "artisan_product_detail",
          "artisan_product_detail.*",
          "artisan_detail",
          "artisan_detail.*",
          "designs",
          "designs.*",
          "designs.partners",
          "designs.partners.*",
          "designs.tasks",
          "designs.tasks.*",
          "designs.inventory_items",
          "designs.inventory_items.raw_materials",
          "designs.inventory_items.raw_materials.*",
          "designs.inventory_items.raw_materials.material_type",
          "designs.inventory_items.raw_materials.material_type.*"
        ),
      ],
    })),
    {
      matcher: "/store/customers/me",
      middlewares: [allowFields("orders", "orders.*")],
    },
    // OAuth revocation check (#1306 Track B). Method-less on purpose, exactly
    // like the scope guard below — a "global" entry is concatenated ahead of
    // every /admin/* handler — and registered FIRST so a revoked credential is
    // rejected before anything asks what it is allowed to do.
    {
      matcher: "/admin/*",
      middlewares: [enforceMcpOauthRevocation],
    },
    // A suspended staff user is refused at once, whatever session or token
    // they still hold. Same method-less shape as its neighbours.
    {
      matcher: "/admin/*",
      middlewares: [enforceStaffNotSuspended],
    },
    // JYT's own roles and permissions: the one guard for every /admin/* route.
    // Method-less like its neighbours, so it runs ahead of every handler
    // (Medusa's own routes too) and after the framework's admin sign-in check.
    // `ACCESS_ENFORCE=off|watch|on`, default watch: see src/lib/access/guard.ts.
    {
      matcher: "/admin/*",
      middlewares: [enforceAccess],
    },
    {
      matcher: "/admin/access/roles",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AccessRoleBodySchema))],
    },
    {
      matcher: "/admin/access/roles/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AccessRoleBodySchema))],
    },
    {
      matcher: "/admin/access/assignments",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AccessAssignmentBodySchema))],
    },
    // Per-credential scope guard (#1306 Track C).
    //
    // No `method`/`methods` key on purpose: Medusa's routes sorter buckets a
    // method-less entry as "global", and globals are concatenated ahead of
    // wildcard/regex/static/params, so this registers as `app.use()` before
    // every `/admin/*` route handler. It also runs after the framework's own
    // admin auth middleware (applied in the loader before user middlewares),
    // which is what makes `req.auth_context` available here.
    {
      matcher: "/admin/*",
      middlewares: [enforceMcpScopeOnAdminWrites],
    },

    // =====================================================
    // OAuth 2.1 front door for the Admin MCP (#1306 Track B)
    // =====================================================

    // Discovery documents. Medusa's file-based router ignores directories
    // starting with ".", so the handlers in src/api/well-known/* are registered
    // here — the /.well-known/ucp precedent further down. The wildcard variants
    // exist because MCP clients probe the path-suffixed form
    // (/.well-known/oauth-protected-resource/mcp/admin); this server protects
    // exactly one resource, so both forms answer identically.
    {
      matcher: "/.well-known/oauth-protected-resource",
      method: "GET",
      middlewares: [publicCors, oauthProtectedResourceDoc as any],
    },
    {
      matcher: "/.well-known/oauth-protected-resource/*",
      method: "GET",
      middlewares: [publicCors, oauthProtectedResourceDoc as any],
    },
    {
      matcher: "/.well-known/oauth-authorization-server",
      method: "GET",
      middlewares: [publicCors, oauthAuthorizationServerDoc as any],
    },
    {
      matcher: "/.well-known/oauth-authorization-server/*",
      method: "GET",
      middlewares: [publicCors, oauthAuthorizationServerDoc as any],
    },
    {
      // OpenAI's proof of who owns this host (plugin submission).
      matcher: "/.well-known/openai-apps-challenge",
      method: "GET",
      middlewares: [publicCors, openaiAppsChallenge as any],
    },

    // Open CORS on the machine-facing endpoints. None of them read cookies, and
    // all three are reached from clients whose origin we cannot know ahead of
    // time.
    //
    // No body parser here: Medusa's own stack already applies
    // `express.urlencoded({ extended: true })` to every route
    // (`framework/dist/http/middlewares/bodyparser.js`), so the form encoding
    // RFC 6749 specifies for the token endpoint is parsed before any of this
    // runs. Adding a second parser does not merely duplicate work — it HANGS
    // the request, because the stream is already consumed and the `end` event
    // it waits for has long since fired.
    {
      matcher: "/oauth/token",
      method: "POST",
      middlewares: [publicCors],
    },
    {
      matcher: "/oauth/revoke",
      method: "POST",
      middlewares: [publicCors],
    },
    {
      matcher: "/oauth/register",
      method: "POST",
      middlewares: [publicCors],
    },

    // The consent step. `/oauth/*` is otherwise unauthenticated — this is the
    // one endpoint that must know which admin is approving, and it gets that
    // from the bearer the consent page just obtained via
    // POST /auth/user/emailpass.
    {
      matcher: "/oauth/authorize/consent",
      method: "POST",
      middlewares: [authenticate("user", ["bearer", "session"])],
    },

    // The OAuth-facing MCP mount authenticates itself (it has to, in order to
    // emit the RFC 9728 challenge on 401), so no `authenticate` here — only
    // CORS, for browser-based clients.
    {
      matcher: "/mcp/admin",
      middlewares: [publicCors],
    },

    // =====================================================
    // Partner MCP over OAuth (#2937)
    // =====================================================

    // Method-less = global, so it runs ahead of every /partners route's own
    // `authenticate`. `/partners*` (not `/partners/*`) so the bare `/partners`
    // route is covered too.
    {
      matcher: "/partners*",
      middlewares: [enforcePartnerOauthToken],
    },
    // Two-step sign-in: a partner session that still owes its code opens
    // nothing, whichever door minted it.
    {
      matcher: "/partners*",
      middlewares: [enforcePartnerTwoStep],
    },
    // Last seen: once a `/partners/*` answer has gone out, note that this
    // login used the app (at most one write per login per 10 minutes).
    {
      matcher: "/partners*",
      middlewares: [trackPartnerActivity],
    },
    // Last sign-in: every door that hands a partner a session. Each answers
    // with `{ token }`; the middleware reads that answer and records a real
    // sign-in only (not a "now enter your code" answer). The 30-day refresh is
    // NOT here on purpose: renewing a session is not signing in.
    {
      matcher: "/auth/partner/:auth_provider",
      method: "POST",
      middlewares: [recordPartnerSignInFromResponse],
    },
    {
      matcher: "/auth/partner/:auth_provider/callback",
      middlewares: [recordPartnerSignInFromResponse],
    },
    {
      matcher: "/auth/mfa/challenges/:id/verify",
      method: "POST",
      middlewares: [recordPartnerSignInFromResponse],
    },
    {
      matcher: "/partners/wa-auth",
      method: "GET",
      middlewares: [recordPartnerSignInFromResponse],
    },
    {
      matcher: "/partners/designer-invites/:token/accept",
      method: "POST",
      middlewares: [recordPartnerSignInFromResponse],
    },
    // A switched-off partner login is not handed a token. Registered after the
    // entries above so it reads the answer first and no sign-in is recorded.
    {
      matcher: "/auth/partner/:auth_provider",
      method: "POST",
      middlewares: [refuseSwitchedOffSignIn],
    },
    {
      matcher: "/auth/partner/:auth_provider/callback",
      middlewares: [refuseSwitchedOffSignIn],
    },
    {
      matcher: "/auth/mfa/challenges/:id/verify",
      method: "POST",
      middlewares: [refuseSwitchedOffSignIn],
    },
    {
      matcher: "/auth/token/refresh",
      method: "POST",
      middlewares: [refuseSwitchedOffSignIn],
    },
    {
      matcher: "/partners/designer-invites/:token/accept",
      method: "POST",
      middlewares: [refuseSwitchedOffSignIn],
    },
    // The phone apps cannot ask for the code yet: say so on their login screen.
    {
      matcher: "/auth/partner/:auth_provider",
      method: "POST",
      middlewares: [explainTwoStepToPhoneApps],
    },
    // Admin and partner OAuth tokens alike: no sign-in routes.
    {
      matcher: "/auth/*",
      middlewares: [refuseOauthTokenOnAuthRoutes],
    },
    // The consent page's two calls. Bearer only: the page holds the token the
    // partner just signed in for, and a cookie would be ambient authority.
    {
      matcher: "/oauth/authorize/partner",
      method: "GET",
      middlewares: [authenticate("partner", ["bearer"])],
    },
    {
      matcher: "/oauth/authorize/partner-consent",
      method: "POST",
      middlewares: [authenticate("partner", ["bearer"])],
    },
    // Like /mcp/admin: authenticates itself so it can send the challenge.
    {
      matcher: "/mcp/partner",
      middlewares: [publicCors],
    },
    // Settings → Connected apps in the partner app.
    {
      matcher: "/partners/connected-apps",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/connected-apps/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // ─── Store collection & category validation (replicate framework middleware) ───
    {
      matcher: "/store/collections",
      method: "GET",
      middlewares: [
        validateAndTransformQuery(
          z.object({
            q: z.string().optional(),
            id: z.union([z.string(), z.array(z.string())]).optional(),
            title: z.union([z.string(), z.array(z.string())]).optional(),
            handle: z.union([z.string(), z.array(z.string())]).optional(),
            fields: z.string().optional(),
            offset: z.preprocess(Number, z.number().int().nonnegative()).optional(),
            limit: z.preprocess(Number, z.number().int().positive()).optional(),
            order: z.string().optional(),
          }) as any,
          {
            defaults: ["id", "title", "handle", "created_at", "updated_at"],
            // Medusa 2.21: a store route with no `allowed` list strips EVERY field,
            // so queryConfig.fields came back [] and each collection as null.
            allowed: storeAllowed(
              storeCollectionQueryConfig.listTransformQueryConfig.allowed,
              ["id", "title", "handle", "created_at", "updated_at"]
            ),
            defaultLimit: 10,
            isList: true,
          }
        ),
      ],
    },
    {
      matcher: "/store/product-categories",
      method: "GET",
      middlewares: [
        validateAndTransformQuery(
          z.object({
            q: z.string().optional(),
            id: z.union([z.string(), z.array(z.string())]).optional(),
            name: z.union([z.string(), z.array(z.string())]).optional(),
            handle: z.union([z.string(), z.array(z.string())]).optional(),
            parent_category_id: z.union([z.string(), z.array(z.string())]).optional(),
            include_ancestors_tree: z.string().optional(),
            include_descendants_tree: z.string().optional(),
            fields: z.string().optional(),
            offset: z.preprocess(Number, z.number().int().nonnegative()).optional(),
            limit: z.preprocess(Number, z.number().int().positive()).optional(),
            order: z.string().optional(),
          }) as any,
          {
            defaults: [
              "id", "name", "description", "handle", "rank",
              "parent_category_id", "created_at", "updated_at", "metadata",
              "parent_category.*", "category_children.*",
            ],
            allowed: storeAllowed(
              storeCategoryQueryConfig.listProductCategoryConfig.allowed,
              [
                "id", "name", "description", "handle", "rank",
                "parent_category_id", "created_at", "updated_at", "metadata",
                "parent_category.*", "category_children.*",
              ]
            ),
            defaultLimit: 50,
            isList: true,
          }
        ),
        applyCategoryFilters,
      ],
    },
    // CORS middleware for public web routes
    {
      matcher: "/web/*",
      middlewares: [createCorsMiddleware()],
    },
    // Analytics batch-ingest (#344): preserve the raw request body so the HMAC
    // signature can be verified against the EXACT bytes the edge worker signed.
    // Without this, the route falls back to JSON.stringify(req.body), whose
    // key-order/whitespace won't match the worker's serialization → 401s.
    // CORS still applies via the /web/* entry above (matchers compose).
    {
      matcher: "/web/analytics/ingest-batch",
      method: "POST",
      middlewares: [],
      bodyParser: { preserveRawBody: true }, // req.rawBody = Buffer for HMAC, req.body = parsed JSON
    },
    // Webhooks (no authentication required)
    {
      matcher: "/webhooks/social/facebook",
      method: "GET",
      middlewares: [], // Verification endpoint
    },
    {
      matcher: "/webhooks/social/facebook",
      method: "POST",
      middlewares: [],
      bodyParser: false, // Disable default JSON body parser for this route
    },
    {
      matcher: "/webhooks/social/whatsapp",
      method: "GET",
      middlewares: [], // Meta verification endpoint
    },
    {
      matcher: "/webhooks/social/whatsapp",
      method: "POST",
      middlewares: [],
      bodyParser: { preserveRawBody: true }, // req.rawBody = Buffer for HMAC, req.body = parsed JSON
    },
    {
      matcher: "/webhooks/inbound-email/resend",
      method: "POST",
      middlewares: [],
      bodyParser: false, // Need raw body for Svix signature verification
    },
    {
      // Resend delivery events (bounce/complaint) → auto-suppress. Svix-signed,
      // so the raw body is required for verification.
      matcher: "/webhooks/resend/email-events",
      method: "POST",
      middlewares: [],
      bodyParser: false,
    },
    {
      // Mailjet Event API (bounce/blocked/spam/unsub) → auto-suppress. Gated by
      // MAILJET_WEBHOOK_SECRET (?token=), JSON body parsed normally.
      matcher: "/webhooks/mailjet/events",
      method: "POST",
      middlewares: [],
    },
    {
      // Kit (kit.com) events (bounce/complain/unsubscribe/click) for the mass
      // blog/newsletter lane → suppress + engagement ledger. Gated by
      // KIT_WEBHOOK_SECRET (?token=), event kind in ?event=, JSON body parsed.
      matcher: "/webhooks/kit",
      method: "POST",
      middlewares: [],
    },
    {
      /**
       * Delhivery EPOD push — the sibling of the tracking route. A base64
       * proof-of-delivery document is orders of magnitude larger than a status
       * ping; Medusa's default JSON limit would 413 it and Delhivery would drop
       * the push (they retry on a timeout, not on a 4xx). 10mb covers a
       * multi-page scanned delivery sheet.
       */
      matcher: "/webhooks/shipping/epod",
      method: "POST",
      middlewares: [],
      bodyParser: { sizeLimit: "10mb" },
    },
    {
      // Carrier tracking pushes (Shiprocket #888, Delhivery). Gated by
      // SHIPPING_WEBHOOK_SECRET (custom header configured with the carrier;
      // neither signs). Raw body kept: Delhivery's pushes were not read as
      // JSON and every one was dropped (see track/push-body.ts).
      matcher: "/webhooks/shipping/track",
      method: "POST",
      middlewares: [],
      bodyParser: { preserveRawBody: true },
    },
    {
      // PayU posts application/x-www-form-urlencoded; preserve the raw body so
      // the route can parse it (and the reverse-hash uses the exact fields).
      matcher: "/webhooks/payu/link",
      method: "POST",
      middlewares: [],
      bodyParser: { preserveRawBody: true },
    },
    {
      // A partner's OWN PayU account (partner store on JYT, or an instance).
      // Same form-encoded body as the link webhook.
      matcher: "/webhooks/payu/partner",
      method: "POST",
      middlewares: [],
      bodyParser: { preserveRawBody: true },
    },
    {
      // Stripe Connect account events (JYT platform account). Raw body is
      // required to verify the Stripe signature against STRIPE_CONNECT_WEBHOOK_SECRET.
      matcher: "/webhooks/stripe/connect",
      method: "POST",
      middlewares: [],
      bodyParser: { preserveRawBody: true },
    },
    {
      // Etsy order webhooks (medusa-plugin-etsy-sync). Raw body is required to
      // verify the Svix HMAC-SHA256 signature against ETSY_WEBHOOK_SECRET.
      matcher: "/webhooks/etsy",
      method: "POST",
      middlewares: [],
      bodyParser: { preserveRawBody: true },
    },
    {
      matcher: "/webhooks/meta-ads/leadgen",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/webhooks/meta-ads/leadgen",
      method: "POST",
      middlewares: [],
    },
    // WhatsApp deep-link auth — no partner auth required (token IS the auth)
    // Must be before the /partners* catch-all
    {
      matcher: "/partners/wa-auth",
      method: "GET",
      middlewares: [],
    },
    // Partner session refresh — PUBLIC on purpose: the bearer may be EXPIRED
    // (up to 30 days), and `authenticate("partner", …)` would reject it before
    // the handler runs. The route verifies the signature itself.
    // 🔴 Never add authenticate() here or a wildcard that matches it.
    {
      matcher: "/partners/auth/refresh",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/partners*",
      middlewares: [
        createCorsPartnerMiddleware(),
      ],
    },
    // A switched-off partner login is refused on every /partners request.
    // Method-less = global, so it still runs ahead of each route's own
    // `authenticate`; placed AFTER the CORS entry above so the portal can
    // read the 401 and end the session.
    {
      matcher: "/partners*",
      middlewares: [enforcePartnerLoginActive],
    },
    // Apply locale resolution for partner GET routes (reads x-medusa-locale header or ?locale= param)
    {
      matcher: "/partners*",
      method: "GET",
      middlewares: [applyLocale],
    },
    {
      matcher: "/partners/whatsapp-verify",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/details",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/me",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #343 global sign-on: where this partner's shop lives, plus a pass.
      matcher: "/partners/me/instance",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/me/delivery-address",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/me/delivery-address",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(DeliveryAddressSchema)),
      ],
    },
    {
      matcher: "/partners/me/delivery-address/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(DeliveryAddressSchema)),
      ],
    },
    {
      matcher: "/partners/me/instance/status",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #343 global sign-on, on a dedicated instance: JYT's pass in, this
      // instance's own token out. Public: the pass is the credential.
      matcher: "/partners/sso/exchange",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        validateAndTransformBody(wrapSchema(z.object({ pass: z.string().min(1).max(8192) }))),
      ],
    },
    {
      matcher: "/partners/me",
      method: "PATCH",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(updatePartnerMeSchema)),
      ],
    },
    {
      matcher: "/partners/me/pin",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // Two-step sign-in status for Settings → Security.
      matcher: "/partners/me/two-step",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // Two-step sign-in: the code that finishes turning it on.
      matcher: "/partners/me/two-step/confirm",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(confirmPartnerTwoStepSchema)),
      ],
    },
    {
      // Phone login PIN (#2320)
      matcher: "/partners/me/pin",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(setPartnerMePinSchema)),
      ],
    },
    {
      matcher: "/partners/admins",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/admins",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(addTeamMemberSchema)),
      ],
    },
    {
      matcher: "/partners/admins/:adminId",
      method: "PATCH",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(changeTeamMemberSchema)),
      ],
    },

    {
      matcher: "/partners/update",
      method: "PUT",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerUpdateSchema)),
      ],
    },

    {
      matcher: "/partners/terms/accept",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerTermsAcceptSchema)),
      ],
    },
    {
      matcher: "/partners/onboarding-profile",
      method: "PUT",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(onboardingProfileUpdateSchema)),
      ],
    },
    {
      matcher: "/partners/onboarding-profile",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },

    // Partner LayoutComposer persistence (#338). List across zones, plus
    // per-zone read / upsert / reset. The static `configurations` matcher must
    // stay above the `:zone` one so it isn't shadowed by the dynamic param.
    {
      matcher: "/partners/layouts/configurations",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/layouts/:zone/configuration",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/layouts/:zone/configuration",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(setLayoutConfigurationSchema)),
      ],
    },
    {
      matcher: "/partners/layouts/:zone/configuration",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },

    {
      matcher: "/partners",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"], { allowUnregistered: true, }),
        validateAndTransformBody(wrapSchema(partnerSchema)),
      ],
    },

    // ─── Investor routes ───────────────────────────────────────────
    {
      matcher: "/investors*",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"], { allowUnregistered: true }),
      ],
    },
    {
      matcher: "/investors*",
      method: "GET",
      middlewares: [applyLocale],
    },
    {
      matcher: "/investors",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"], { allowUnregistered: true }),
        validateAndTransformBody(wrapSchema(investorSchema)),
      ],
    },
    // Admin invite route (main Medusa admin). Auth is auto-applied to /admin/*.
    {
      matcher: "/admin/investors",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(investorSchema))],
    },
    {
      matcher: "/admin/companies",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(companySchema))],
    },
    {
      matcher: "/admin/companies/:id/investors",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(investorSchema))],
    },
    {
      matcher: "/investors/me",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/investors/me",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(investorUpdateSchema)),
      ],
    },
    {
      // #969 follow-up — the investor's SAFEs / convertible notes with value.
      matcher: "/investors/me/convertibles",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/investors/cap-tables",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(capTableSchema)),
      ],
    },
    {
      matcher: "/investors/cap-tables/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(capTableUpdateSchema)),
      ],
    },
    {
      matcher: "/investors/cap-tables/:id/share-classes",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(shareClassSchema)),
      ],
    },
    {
      matcher: "/investors/cap-tables/:id/stakes",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(stakeSchema)),
      ],
    },
    {
      matcher: "/investors/cap-tables/:id/funding-rounds",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(fundingRoundSchema)),
      ],
    },
    {
      matcher: "/investors/cap-tables/:id/calls-for-shares",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(callForSharesSchema)),
      ],
    },
    {
      matcher: "/investors/stakes/:id/payments",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(paymentSchema)),
      ],
    },
    {
      matcher: "/investors/cap-tables/:id/documents",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(documentSchema)),
      ],
    },
    {
      matcher: "/investors/pipeline",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(pipelineSchema)),
      ],
    },
    {
      matcher: "/investors/companies",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(companySchema)),
      ],
    },
    {
      matcher: "/investors/companies/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(companyUpdateSchema)),
      ],
    },
    {
      matcher: "/investors/admins",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/investors/admins",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("investor", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(investorAdminSchema)),
      ],
    },

    {
      matcher: "/partners/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerPeopleSchema)),
      ],
    },
    {
      matcher: "/partners/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/tasks",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/tasks/:taskId/accept",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/tasks/:taskId/finish",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Assigned Tasks routes (standalone tasks)
    {
      matcher: "/partners/assigned-tasks",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/assigned-tasks/:taskId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/assigned-tasks/:taskId/accept",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/assigned-tasks/:taskId/finish",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },

    {
      matcher: "/partners/assigned-tasks/:taskId/comments",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/assigned-tasks/:taskId/comments",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/assigned-tasks/:taskId/subtasks",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/assigned-tasks/:taskId/subtasks/:subtaskId/complete",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Person Types
    {
      matcher: "/partners/person-types",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // The balance activation (#1451 follow-on). No body validator: the order
    // comes from the path and the partner from the session, so there is nothing
    // to validate and nothing to spoof.
    {
      matcher: "/partners/orders/:id/request-balance",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // The balance card's read, and the buyer's verdict on a sample. Both
    // validate ownership in the handler; the sample route its own zod.
    {
      matcher: "/partners/orders/:id/balance",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/sample-approval",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // 🔴 A partner route 401s until it is named HERE — auth is per-route, and
    // neither tsc nor a green suite says a word about the omission.
    {
      matcher: "/partners/people/id-extraction",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerIdExtractionReq)),
      ],
    },
    /**
     * Batch ID extraction (#1816). Every one of these 401s until it is named
     * here — including the GETs.
     *
     * ⚠️ The batch matcher must come BEFORE `/partners/people/id-extraction`
     * would match it as a prefix; Medusa matches these in order.
     */
    {
      matcher: "/partners/people/id-extraction/batch",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerIdExtractionBatchReq)),
      ],
    },
    {
      matcher: "/partners/people/id-extraction/batch",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/people/id-extraction/batch/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/people/id-extraction/batch/:id/confirm",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/people/id-extraction/batch/:id/retry",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/people/id-extraction/batch/:id/approve",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerIdExtractionBatchApproveReq)),
      ],
    },
    {
      matcher: "/partners/person-types",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Available person types listing for partners
    {
      matcher: "/partners/persontypes",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/currencies",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ['session', 'bearer'])
      ]
    },
    /**
     * Warehouse without a storefront (#2061). Authenticated like every other
     * partner route — the handler's own partner check fails closed, but relying
     * on that alone would leave the route unauthenticated at the layer where
     * every neighbour is protected.
     */
    {
      matcher: "/partners/warehouses",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(CreatePartnerWarehouseReq)),
      ],
    },
    {
      matcher: "/partners/warehouses",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateStoreReq)),
      ],
    },
    {
      matcher: "/partners/stores",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // The partner's whole catalogue (every store). Bound explicitly: without
      // a route here the request fell through to `/partners/:id` (id =
      // "products") and answered "Partner not found" to the partner MCP.
      matcher: "/partners/products",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // One product of the calling partner, whichever store sells it.
      matcher: "/partners/products/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/products",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateProductReq)),
      ],
    },
    {
      // #859 S2 (#861): an artisan re-submits a rejected product for review.
      matcher: "/partners/products/:id/resubmit",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2732 "Ship for a seller": a supplier's drop-ship shipments + label.
      matcher: "/partners/dropship-shipments*",
      // DELETE: #3062, a maker cancels a label they booked.
      method: ["GET", "POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2732: products this partner makes, listed on other stores.
      matcher: "/partners/maker-products",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2732: credit the people who made a product (owner or maker).
      matcher: "/partners/products/:id/people",
      method: ["GET", "POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #3062: on a dedicated instance, a product made and shipped by a JYT maker.
      matcher: "/partners/products/:id/maker-item",
      method: ["GET", "POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #3062: on a dedicated instance, how the maker's part of an order is going.
      matcher: "/partners/orders/:id/maker-shipping",
      method: ["GET", "POST"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #3062: the buyer returned what a JYT maker shipped.
      matcher: "/partners/orders/:id/maker-shipping/return",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2745: drop-ship a product from a supplier partner (read / switch on / off).
      matcher: "/partners/products/:id/dropship",
      method: ["GET", "POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2935: may other partners buy this product (owner's per-product switch).
      matcher: "/partners/products/:id/open-to-partners",
      method: ["GET", "POST"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #859: private shareable review link for an artisan's unpublished product.
      matcher: "/partners/products/:id/preview-link",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/products/:id/handmade-shawl",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/products/:id/handmade-shawl",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerSaysHandmadeReq)),
      ],
    },
    {
      // #859 S3 (#862): read the artisan made-to-order/maker-story detail.
      matcher: "/partners/products/:id/artisan-detail",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #859 S3 (#862): upsert the artisan made-to-order/maker-story detail.
      matcher: "/partners/products/:id/artisan-detail",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerArtisanProductDetailReq)),
      ],
    },
    {
      // #1342: the weaving-technique catalog the spec picker is built from.
      // Static segment, so it must not be shadowed by /partners/products/:id.
      matcher: "/partners/products/spec-catalog",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #1342: read the partner-authored production spec for a product.
      matcher: "/partners/products/:id/spec",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #1342: upsert the production spec (weave, params, palette, fields).
      matcher: "/partners/products/:id/spec",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerProductSpecReq)),
      ],
    },

    {
      matcher: "/partners/stores/:id/products",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Payment Providers (discovery for the region form).
    //
    // The route existed with no middleware entry at all: `authenticate` never
    // ran, so `req.auth_context` was empty and validatePartnerStoreAccess
    // answered 400 "No partner associated with this account" to every caller.
    // It also read `req.queryConfig`, which nothing populated. Mirrors admin's
    // `/admin/payments/payment-providers` wiring.
    {
      matcher: "/partners/stores/:id/payment-providers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(
          wrapSchema(AdminGetPaymentProvidersParams),
          listTransformPaymentProvidersQueryConfig
        ),
      ],
    },
    // Partner Store Regions
    {
      matcher: "/partners/stores/:id/regions",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(
          wrapSchema(AdminGetRegionsParams),
          partnerRegionListTransformQueryConfig
        ),
      ],
    },
    {
      matcher: "/partners/stores/:id/regions",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateRegionReq)),
        validateAndTransformQuery(
          wrapSchema(AdminGetRegionParams),
          partnerRegionRetrieveTransformQueryConfig
        ),
      ],
    },
    {
      matcher: "/partners/stores/:id/regions/:regionId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(
          wrapSchema(AdminGetRegionParams),
          partnerRegionRetrieveTransformQueryConfig
        ),
      ],
    },
    {
      matcher: "/partners/stores/:id/regions/:regionId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateRegionReq)),
        validateAndTransformQuery(
          wrapSchema(AdminGetRegionParams),
          partnerRegionRetrieveTransformQueryConfig
        ),
      ],
    },
    {
      matcher: "/partners/stores/:id/regions/:regionId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Locations
    {
      matcher: "/partners/stores/:id/locations",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/locations",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/locations/:locationId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/locations/:locationId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateLocationReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/locations/:locationId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/locations/:locationId/sales-channels",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/locations/:locationId/fulfillment-sets",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateFulfillmentSetReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/locations/:locationId/fulfillment-providers",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateFulfillmentProvidersReq)),
      ],
    },
    // Partner Store Fulfillment Sets
    {
      matcher: "/partners/stores/:id/fulfillment-sets/:fulfillmentSetId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/fulfillment-sets/:fulfillmentSetId/service-zones",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/fulfillment-sets/:fulfillmentSetId/service-zones/:serviceZoneId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/fulfillment-sets/:fulfillmentSetId/service-zones/:serviceZoneId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/fulfillment-sets/:fulfillmentSetId/service-zones/:serviceZoneId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Product Variants
    {
      matcher: "/partners/stores/:id/product-variants",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Shipping Options
    {
      matcher: "/partners/stores/:id/shipping-options",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/shipping-options",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateShippingOptionReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/shipping-options/:optionId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/shipping-options/:optionId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateShippingOptionReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/shipping-options/:optionId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Shipping Profiles
    {
      matcher: "/partners/shipping-profiles",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/shipping-profiles",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Shipping Option Types
    {
      matcher: "/partners/shipping-option-types",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/shipping-option-types",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/shipping-option-types/:id",
      method: ["GET", "POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Fulfillment Providers
    {
      matcher: "/partners/fulfillment-providers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/fulfillment-providers/:providerId/options",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Product Categories
    {
      matcher: "/partners/product-categories",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-categories",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-categories/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-categories/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-categories/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-categories/:id/products",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Product Collections, Types, Tags
    {
      matcher: "/partners/product-collections",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-collections",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-collections/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-collections/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-collections/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-collections/:id/products",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-types",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-types",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-types/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-types/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-types/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-tags",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/product-tags",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateProductTagReq)),
      ],
    },
    // Partner Discover Products
    {
      matcher: "/partners/discover/products",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/discover/products/:id/copy",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Inventory Items
    {
      matcher: "/partners/inventory-items",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // A partner's LOCAL material (price recorded as pending) — 2026-12-05.
      matcher: "/partners/inventory-items/raw-materials",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPostLocalMaterialReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/materials",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerAttachMaterialReq)),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/materials",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerAttachMaterialReq)),
      ],
    },
    {
      matcher: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId/supply",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminSetMaterialSupplyReq))],
    },
    {
      matcher: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId/partner-price",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminDecidePartnerPriceReq))],
    },
    {
      matcher: "/admin/production-runs/:id/transfers/:transferId/courier-cost",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(courierCostSchema))],
    },
    {
      matcher: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId/weaving",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminSetMaterialWeavingReq))],
    },
    {
      // Raw-material catalog picker for the design BOM (roadmap #6).
      matcher: "/partners/inventory-items/raw-materials",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-items",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-items/batch-levels",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-items/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-items/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-items/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-items/:id/levels",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-items/:id/levels/batch",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-items/:id/levels/:locationId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-items/:id/levels/:locationId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Payment Providers
    // #3062 the partner's prepaid balance with JYT. Served by JYT for every
    // partner; "jyt-balance" is deliberately not a shop route.
    {
      matcher: "/partners/jyt-balance",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/jyt-balance/topup",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerBalanceTopupSchema)),
      ],
    },
    // #3062 a seller buys stock from a maker they have an agreement with. Served by JYT.
    {
      matcher: "/partners/maker-stock-orders",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/maker-stock-orders",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerStockOrderSchema)),
      ],
    },
    // What it would cost, before buying. Reads only.
    {
      matcher: "/partners/maker-stock-orders/quote",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(PartnerStockOrderQuoteSchema), {}),
      ],
    },
    {
      matcher: "/partners/maker-stock-orders/:id/cancel",
      method: "POST",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    // PayU's browser form post after a top-up: no sign-in, the route asks PayU itself.
    { matcher: "/partners/jyt-balance/topup/return", method: "POST", middlewares: [] },
    {
      matcher: "/partners/payment-providers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Payment Config (per-partner credentials)
    {
      matcher: "/partners/payment-config",
      method: ["GET", "POST"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // JYT Stripe Connect onboarding (must precede the /:configId matcher so
    // "stripe-connect" isn't treated as a config id).
    {
      matcher: "/partners/payment-config/stripe-connect",
      method: ["GET", "POST"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/payment-config/:configId",
      method: ["GET", "POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // #343 — Settings → Dedicated server: provider status, served by the
    // partner's instance (`{ dedicated: false }` on JYT).
    {
      matcher: "/partners/dedicated/status",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // #343 — Settings → Providers: the partner's own account per category
    // (email first), or JYT's default.
    {
      matcher: "/partners/providers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/providers",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(CreatePartnerProviderSchema)),
      ],
    },
    {
      matcher: "/partners/providers/:id/default",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerProviderActionSchema)),
      ],
    },
    {
      matcher: "/partners/providers/:id/test",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerProviderActionSchema)),
      ],
    },
    {
      matcher: "/partners/providers/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(UpdatePartnerProviderSchema)),
      ],
    },
    {
      matcher: "/partners/providers/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Settings → Emails: the partner's own wording for their shop's emails
    // (shared JYT and a dedicated store alike).
    {
      matcher: "/partners/email-templates",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/email-templates/:key",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/email-templates/:key",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(UpdatePartnerEmailTemplateSchema)),
      ],
    },
    {
      matcher: "/partners/email-templates/:key/preview",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PreviewPartnerEmailTemplateSchema)),
      ],
    },
    {
      matcher: "/partners/email-templates/:key/test",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PreviewPartnerEmailTemplateSchema)),
      ],
    },
    {
      matcher: "/partners/email-templates/:key/reset",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(ResetPartnerEmailTemplateSchema)),
      ],
    },
    // Partner Return Reasons
    {
      matcher: "/partners/return-reasons",
      method: ["GET", "POST"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/return-reasons/:id",
      method: ["GET", "POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Refund Reasons
    {
      matcher: "/partners/refund-reasons",
      method: ["GET", "POST"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/refund-reasons/:id",
      method: ["GET", "POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Tax Providers
    {
      matcher: "/partners/tax-providers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Tax Rates
    {
      matcher: "/partners/tax-rates",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/tax-rates",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/tax-rates/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/tax-rates/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/tax-rates/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Storefront
    {
      matcher: "/partners/storefront",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/provision",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/redeploy",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Storefront Domain
    {
      matcher: "/partners/storefront/domain",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/domain",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/domain",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/domain/verify",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Storefront Website
    {
      matcher: "/partners/storefront/website",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/website",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Storefront Website Analytics
    {
      matcher: "/partners/storefront/website/analytics",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/website/analytics",
      method: "PUT",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Notifications (in-app bell)
    {
      matcher: "/partners/notifications",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/notifications/unread",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/notifications/read",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Storefront Pages
    {
      matcher: "/partners/storefront/pages",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/pages",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(postPagesSchema)),
      ],
    },
    {
      matcher: "/partners/storefront/pages/:pageId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/pages/:pageId",
      method: "PUT",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(updatePageSchema)),
      ],
    },
    {
      matcher: "/partners/storefront/pages/:pageId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Storefront Blocks
    {
      matcher: "/partners/storefront/pages/:pageId/blocks",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/pages/:pageId/blocks",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(createBlocksSchema)),
      ],
    },
    {
      matcher: "/partners/storefront/pages/:pageId/blocks/:blockId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/pages/:pageId/blocks/:blockId",
      method: "PUT",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(updateBlockSchema)),
      ],
    },
    {
      matcher: "/partners/storefront/pages/:pageId/blocks/:blockId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Storefront Seed Pages
    {
      matcher: "/partners/storefront/seed-pages",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Storefront Website Theme
    {
      matcher: "/partners/storefront/website/theme",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/website/theme",
      method: "PUT",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        stripThemeNulls,
        validateAndTransformBody(websiteThemeSchema),
      ],
    },
    // Partner store shell (#3033): the store as blocks, changed through checked
    // operations, saved as versions. Every route is scoped to the caller's own
    // website by getPartnerWebsite; none takes a website id.
    {
      matcher: "/partners/storefront/shell",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/shell/catalogue",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/shell/styles",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/shell/ops",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(applyShellOpsSchema)),
      ],
    },
    {
      matcher: "/partners/storefront/shell/publish",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(publishShellSchema)),
      ],
    },
    {
      matcher: "/partners/storefront/signups",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/shell/versions",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/shell/versions/:version",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/shell/versions/:version/restore",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(restoreShellSchema)),
      ],
    },
    {
      matcher: "/partners/storefront/shell/products",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/shell/collections",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/shell/media",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/shell/media",
      method: "POST",
      bodyParser: false,
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        adaptMulter(mediaUpload.array("files")),
      ],
    },
    // Partner Storefront style kits (jyt#2636)
    {
      matcher: "/partners/storefront/website/theme/kits",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/website/theme/kits/:kit",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Storefront Website Theme Chat (#339)
    {
      matcher: "/partners/storefront/website/theme/chat",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(ThemeChatSchema)),
      ],
    },
    // Partner Portal Assistant — streaming chat (drives the Partner API via the
    // MCP tool registry: onboarding, persona, layout, reads).
    {
      matcher: "/partners/assistant/chat",
      method: "POST",
      // Same 100kb Express default as the admin assistant — see the note there.
      bodyParser: { sizeLimit: "5mb" },
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerAssistantChatSchema)),
      ],
    },
    // Partner assistant photo attachments. Multipart, so bodyParser is OFF and
    // multer owns the body — Medusa already parses urlencoded on every route
    // and a second parser on a stream whose `end` has fired hangs the request.
    // Disk-backed (mediaUpload) rather than memory: a partner attaching several
    // phone photos at once is tens of MB and memory storage OOMs the worker.
    {
      matcher: "/partners/assistant/attachments",
      method: "POST",
      bodyParser: false,
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        adaptMulter(mediaUpload.array("files")),
      ],
    },
    // Capability-sample photographs (#1543). Same multipart shape and the same
    // reasons: bodyParser OFF because multer owns the body (Medusa already
    // parses urlencoded on every route, and a second parser on a stream whose
    // `end` has fired HANGS the request), and disk-backed because a weaver
    // attaching four phone photos at once is tens of MB.
    {
      matcher: "/partners/capabilities/uploads",
      method: "POST",
      bodyParser: false,
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        adaptMulter(mediaUpload.array("files")),
      ],
    },
    // Partner assistant context compaction — the client calls this when the
    // chat approaches the model's context window; the route returns a short
    // summary the client stores in place of the older turns.
    {
      matcher: "/partners/assistant/summarize",
      method: "POST",
      bodyParser: { sizeLimit: "5mb" },
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerAssistantSummarizeSchema)),
      ],
    },
    // Partner MCP — JSON-RPC endpoint exposing the Partner API as tools. Body is
    // JSON-RPC (validated by the MCP transport), so no body validator here.
    {
      matcher: "/partners/mcp",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner assistant conversation history (#338 item 2) — server-persisted
    // chat threads, partner-scoped. Collection then single-resource.
    {
      matcher: "/partners/assistant/conversations",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/assistant/conversations",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateConversationSchema)),
      ],
    },
    {
      matcher: "/partners/assistant/conversations/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/assistant/conversations/:id",
      method: "PATCH",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateConversationSchema)),
      ],
    },
    {
      matcher: "/partners/assistant/conversations/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Admin assistant conversation history (#1092) — server-persisted chat
    // threads, user-scoped. /admin/* is admin-authenticated globally, so only
    // the write bodies need validation.
    {
      matcher: "/admin/assistant/conversations",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminAssistantCreateConversationSchema)),
      ],
    },
    {
      matcher: "/admin/assistant/conversations/:id",
      method: "PATCH",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminAssistantUpdateConversationSchema)),
      ],
    },
    // Design-studio email sign-in (#2543 phase 2). The `email-otp` auth
    // provider issues/verifies codes; code SENDS are capped per email and per
    // IP here (429 + Retry-After) — numbers in lib/design-access/rate-limits.ts.
    // `/register` runs the same provider path, so it is capped too.
    {
      matcher: "/auth/customer/email-otp",
      method: "POST",
      middlewares: [emailOtpSendRateLimitMiddleware],
    },
    {
      matcher: "/auth/customer/email-otp/register",
      method: "POST",
      middlewares: [emailOtpSendRateLimitMiddleware],
    },
    {
      // The signed-in buyer's open studio design (or a new one) + its token,
      // for photos attached before the chat made a design (#2543 phase 2).
      matcher: "/store/custom/design-assistant/designs",
      method: "POST",
      middlewares: [createCorsMiddleware(), authenticate("customer", ["session", "bearer"])],
    },
    // Scoped store credit (2026-12-23): a signed-in customer sees their
    // credit and uses it on their own cart. No query config: the responses
    // are built by hand, so the store field allowlist has nothing to strip.
    {
      matcher: "/store/credits",
      method: "GET",
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    {
      matcher: "/store/carts/:id/credits",
      method: "GET",
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    {
      matcher: "/store/carts/:id/credits",
      method: "POST",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(storeApplyCreditSchema)),
      ],
    },
    {
      matcher: "/store/carts/:id/credits",
      method: "DELETE",
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    // Google and Facebook sign-in in stores (lib/social-sign-in). The first
    // entry has no method on purpose: it then runs ahead of every /store
    // route, and keeps such a session in the store it was opened in.
    {
      matcher: "/store/*",
      middlewares: [keepSocialSessionInItsStore],
    },
    {
      matcher: "/store/custom/auth/social/start",
      method: "POST",
      middlewares: [
        socialStartRateLimitMiddleware,
        validateAndTransformBody(wrapSchema(StartSocialSignInSchema)),
      ],
    },
    {
      matcher: "/store/custom/auth/social/exchange",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SocialSignInCodeSchema))],
    },
    {
      matcher: "/store/custom/auth/social/confirm",
      method: "POST",
      middlewares: [
        authenticate("customer", ["session", "bearer"], { allowUnregistered: true }),
        validateAndTransformBody(wrapSchema(SocialSignInCodeSchema)),
      ],
    },
    {
      // Meta posts a form; keep the raw body in case it is not parsed.
      matcher: "/social-sign-in/facebook/data-deletion",
      method: "POST",
      middlewares: [],
      bodyParser: { preserveRawBody: true, sizeLimit: "32kb" },
    },
    {
      // Attach/create the customer for the verified email + adopt guest
      // studio designs. Takes the actorless token a first sign-in returns.
      matcher: "/store/custom/auth/email-otp/complete",
      method: "POST",
      middlewares: [
        authenticate("customer", ["session", "bearer"], { allowUnregistered: true }),
      ],
    },
    // Storefront design-assistant (chat design editor). Public — guest makers
    // — but NOT email-scoped (#2543): every design-scoped call needs the
    // design's access token (x-design-token) or a signed-in customer linked
    // to the design, and conversations need their conversation token
    // (x-conversation-token) or the signed-in customer. `optionalCustomer`
    // only POPULATES auth_context when a session/bearer is present; it never
    // rejects a guest.
    {
      matcher: "/store/custom/design-assistant/conversations",
      method: "GET",
      middlewares: [createCorsMiddleware(), optionalCustomer],
    },
    {
      matcher: "/store/custom/design-assistant/conversations",
      method: "POST",
      middlewares: [
        createCorsMiddleware(),
        optionalCustomer,
        validateAndTransformBody(wrapSchema(CreateDesignConversationSchema)),
      ],
    },
    {
      matcher: "/store/custom/design-assistant/conversations/:id",
      method: "GET",
      middlewares: [createCorsMiddleware(), optionalCustomer],
    },
    {
      matcher: "/store/custom/design-assistant/conversations/:id",
      method: "PATCH",
      middlewares: [
        createCorsMiddleware(),
        optionalCustomer,
        validateAndTransformBody(wrapSchema(UpdateDesignConversationSchema)),
      ],
    },
    {
      matcher: "/store/custom/design-assistant/conversations/:id",
      method: "DELETE",
      middlewares: [
        createCorsMiddleware(),
        optionalCustomer,
        validateAndTransformBody(wrapSchema(DeleteDesignConversationSchema)),
      ],
    },
    {
      // Deterministic canvas pick (scene panel "Build on this") — reuses the
      // chat flow's set_active_canvas write without a model turn.
      matcher: "/store/custom/design-assistant/pick",
      method: "POST",
      middlewares: [
        createCorsMiddleware(),
        optionalCustomer,
        validateAndTransformBody(wrapSchema(PickDesignCanvasSchema)),
      ],
    },
    {
      /**
       * Reference photos → a design. Multipart, so `bodyParser: false` and
       * multer, exactly like the partner design-media upload.
       *
       * 🔴 Public on purpose. The client used to presign to S3 itself, and
       * that endpoint is customer-authenticated — in a flow whose makers are
       * guests with an email. Every attached photo silently degraded to a
       * session-local preview and never existed server-side.
       *
       * Rate-limited per IP (#2543): every file is an upload + a vision call.
       */
      matcher: "/store/custom/design-assistant/references",
      method: "POST",
      bodyParser: false,
      middlewares: [
        createCorsMiddleware(),
        referencesRateLimitMiddleware,
        optionalCustomer,
        maybeMulterArray("files"),
      ],
    },
    {
      // One vision call per request — rate-limited per IP (#2543).
      matcher: "/store/custom/design-assistant/references/analyze",
      method: "POST",
      middlewares: [createCorsMiddleware(), analyzeRateLimitMiddleware],
    },
    {
      // The board read. Public like the rest of the assistant's store mount;
      // the design token / customer session decides access (#2543). The
      // board panel previously read through the CUSTOMER-authenticated
      // `/store/custom/designs/:id`, which 401s for every guest.
      //
      // ⚠️ A route file without a matcher entry is not a route.
      matcher: "/store/custom/design-assistant/designs/:id",
      method: "GET",
      middlewares: [createCorsMiddleware(), optionalCustomer],
    },
    // Customs HS/HSN codes — bulk gap scan + bulk fill. /admin/* is
    // admin-authenticated globally, so only the write body needs validation.
    // The GET still needs its matcher registered: a route file without one is
    // not a route.
    {
      matcher: "/admin/customs/hs-codes/missing",
      method: "GET",
      middlewares: [],
    },
    // Export IGST / LUT (#1216). What a label would declare today, and the CRUD
    // for the LUTs that decide it. Same rule as above — every one of these needs
    // a matcher registered or the route file is inert.
    {
      matcher: "/admin/customs/export-igst-status",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/platform-tax-identities",
      method: "GET",
      middlewares: [],
    },
    {
      // Send a design order to its own buyer (or preview what would be sent).
      matcher: "/admin/designs/orders/:lineItemId/send",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SendDesignOrderSchema))],
    },
    {
      // #1918 — attach / replace / detach the design behind an ORDER line item.
      // `design_id: null` detaches; omitting the field is rejected by the route.
      matcher: "/admin/designs/orders/:lineItemId/design",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(ChangeOrderItemDesignSchema)),
      ],
    },
    {
      // #1918 — the same change for EVERY line at once, as one change and one
      // email. Mirrors Medusa's order edit, where actions accumulate on one
      // change and a single event is emitted when it is applied.
      matcher: "/admin/orders/:id/design-changes",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(ChangeOrderDesignsSchema)),
      ],
    },
    {
      matcher: "/admin/platform-cost-config",
      method: "GET",
      middlewares: [],
    },
    {
      // #1939 — an INSERT, not an update: the table is effective-dated so a
      // price already quoted stays explicable under the policy it was quoted
      // under. There is deliberately no PATCH.
      matcher: "/admin/platform-cost-config",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(CreatePlatformCostConfigSchema)),
      ],
    },
    {
      // #2532 — the seller address on GST tax invoices.
      matcher: "/admin/platform-tax-identities/:id/registered-address",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SetRegisteredAddressSchema))],
    },
    {
      matcher: "/admin/platform-tax-identities/:id/export-luts",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/platform-tax-identities/:id/export-luts",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateExportLutSchema))],
    },
    {
      matcher: "/admin/platform-tax-identities/:id/export-luts/:lutId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateExportLutSchema))],
    },
    {
      matcher: "/admin/platform-tax-identities/:id/export-luts/:lutId",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/customs/hs-codes",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(BulkHsCodesSchema))],
    },
    // Set some of a variant's prices and keep the rest (#1966).
    {
      matcher: "/admin/products/:id/variants/:variant_id/prices",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SetVariantPricesSchema))],
    },
    // Bulk product / variant / inventory editing. The one path that can turn
    // inventory tracking ON for an existing variant — core only ever turns it
    // off. Partner mirror below is store- and location-scoped.
    {
      matcher: "/admin/products/bulk-update",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(BulkUpdateProductsSchema)),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/bulk-update",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(BulkUpdateProductsSchema)),
      ],
    },
    // Bulk production-spec write. One weave, one param set and one palette
    // across a whole run is the normal case; doing it product-by-product is
    // twenty confirmations for one decision. Same validator on both surfaces —
    // the partner route additionally ownership-checks every id in the handler.
    {
      matcher: "/admin/products/spec-bulk",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(BulkProductSpecReq))],
    },
    {
      matcher: "/partners/products/spec-bulk",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(BulkProductSpecReq)),
      ],
    },
    // Partner mirrors. These carry their own CORS + partner auth, and the POST
    // additionally re-checks every id against the store's catalogue inside the
    // handler (store access alone doesn't scope arbitrary ids in a body).
    {
      matcher: "/partners/stores/:id/customs/hs-codes/missing",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/customs/hs-codes",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(BulkHsCodesSchema)),
      ],
    },
    // Partner Subscription
    {
      matcher: "/partners/billing",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/subscription",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/subscription",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerSubscribeSchema)),
      ],
    },
    {
      matcher: "/partners/subscription",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // PayU subscription callback (unauthenticated — called by PayU)
    {
      matcher: "/partners/subscription/payu/complete",
      method: "POST",
      middlewares: [],
    },
    // Partner Price Preferences
    {
      matcher: "/partners/price-preferences",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/price-preferences",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/price-preferences/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/price-preferences/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/price-preferences/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner API Keys
    {
      matcher: "/partners/api-keys",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/api-keys",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/api-keys/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/api-keys/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/api-keys/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/api-keys/:id/revoke",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/api-keys/:id/sales-channels",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Detail
    {
      matcher: "/partners/stores/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateStoreReq)),
      ],
    },
    // Partner Store FX-meta detach (DELETE /partners/stores/:id/prices/:priceId/fx-meta)
    {
      matcher: "/partners/stores/:id/prices/:priceId/fx-meta",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Sales Channels
    {
      matcher: "/partners/stores/:id/sales-channels",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/sales-channels",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateSalesChannelReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/sales-channels/:channelId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/sales-channels/:channelId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateSalesChannelReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/sales-channels/:channelId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Second route shipped without a middleware entry (see payment-providers
    // above): unauthenticated, so validatePartnerStoreAccess rejected every
    // caller with 400 "No partner associated with this account". The handler
    // reads `req.body` directly, so no body validator here — matching how the
    // route is written rather than inventing a schema for it.
    {
      matcher: "/partners/stores/:id/sales-channels/:channelId/products/batch",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Tax Regions
    {
      matcher: "/partners/stores/:id/tax-regions",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/tax-regions",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateTaxRegionReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/tax-regions/:taxRegionId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/tax-regions/:taxRegionId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateTaxRegionReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/tax-regions/:taxRegionId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Products
    {
      matcher: "/partners/stores/:id/products",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        // #1380 step 1 — this partner-facing route had no body validation at all.
        validateAndTransformBody(wrapLooseSchema(PartnerStoreCreateProductReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/quick",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerQuickCreateProductReq)),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Product Variants
    {
      matcher: "/partners/stores/:id/products/:productId/variants",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId/variants",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId/variants/batch",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        // #1370 — core's admin batch route wires `req.queryConfig.fields` into
        // `refetchBatchVariants`, so a caller can shrink the response. This
        // route hard-coded the list, and the enrichment it pays for is the
        // phase that ran 377ms-6002ms (15977ms at its worst). `defaults` is
        // exactly what the route used to hard-code, so nothing changes for a
        // caller that sends no `?fields=`.
        validateAndTransformQuery(
          z.object({ fields: z.string().optional() }) as any,
          { defaults: BATCH_VARIANT_FIELDS }
        ),
      ],
    },
    {
      // Edit an existing variant's inventory kit. partner-ui's "Manage
      // inventory items" form posted here long before the route existed.
      matcher: "/partners/stores/:id/products/:productId/variants/inventory-items/batch",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerBatchVariantInventoryItemsSchema)),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId/variants/:variantId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId/variants/:variantId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId/variants/:variantId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner variant images batch — add/remove image associations for a variant
    {
      matcher: "/partners/stores/:id/products/:productId/variants/:variantId/images/batch",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Store Product Options
    {
      matcher: "/partners/stores/:id/products/:productId/options",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId/options/:optionId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/stores/:id/products/:productId/options/:optionId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Production Runs APIs
    {
      matcher: "/partners/production-runs",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(listProductionRunsQuerySchema), {}),
      ],
    },
    {
      matcher: "/partners/production-runs/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // Roadmap #6 Phase 5 — partner run cost-summary (admin parity)
      matcher: "/partners/production-runs/:id/cost-summary",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // The maker's size sheet for their own run (PDF). Without this matcher the
    // route would have no signed-in partner and answer 401 to everyone.
    {
      matcher: "/partners/production-runs/:id/size-sheet",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/accept",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/start",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/finish",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/complete",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/decline",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // #891 goods movement — a route file is NOT a route until it has a matcher
    // here; without one `authenticate` never runs and the handler refuses every
    // caller including the owner (that was #1204). Body validation stays in the
    // handler (its own zod schema) rather than `validateAndTransformBody`, so
    // this matcher only has to establish CORS + partner auth.
    {
      matcher: "/partners/production-runs/:id/transfers",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/transfers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // The producer of a maker's run: where the finished pieces go, and the
    // receipt when they arrive (the shared producer ↔ maker flow's last hop).
    // The handlers parse their own bodies.
    ...(["GET", "POST"] as const).map((method) => ({
      matcher: "/partners/production-runs/:id/send-to",
      method,
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    })),
    {
      matcher: "/partners/production-runs/:id/transfers/:transferId/receive",
      method: "POST",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    // The maker's own courier on a parcel, and the producer counting in a
    // sample that came without one.
    {
      matcher: "/partners/production-runs/:id/transfers/:transferId/courier",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(ownCourierSchema)),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/count-in",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(countInSchema)),
      ],
    },
    // Founder, 2026-12-28 — the producer asks for transit insurance on a job
    // (off by default). The handler parses its own body.
    ...(["GET", "POST"] as const).map((method) => ({
      matcher: "/partners/production-runs/:id/transit-insurance",
      method,
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    })),
    // Founder 2026-12-28 — the producer sees pieces lost in transit and chooses
    // credit or a replacement. The choose handler parses its own body.
    {
      matcher: "/partners/transit-losses",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/transit-losses/:id/choose",
      method: "POST",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    // Founder 2026-12-28 — the producer moves a stalled maker's job to another maker.
    {
      matcher: "/partners/production-runs/:id/swap-maker",
      method: "POST",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    // #3109 gap — the producer asks JYT to replace a stalled maker.
    {
      matcher: "/partners/production-runs/:id/request-replacement",
      method: "POST",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    // #3109 gap — the maker or the producer cancels a hop that never got booked.
    {
      matcher: "/partners/production-runs/:id/transfers/:transferId",
      method: "DELETE",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    // #2935 — stages of a producer's quote job: view, hand the pieces on, receive.
    {
      matcher: "/partners/production-runs/:id/stage",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/stage/handover",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/stage/receive",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/stage/receive-material",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // #2935 S3 — a producer lends design material to a maker's job.
    {
      matcher: "/partners/designs/:designId/material-handoffs",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/profit-share",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/profit-share/sales",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(RecordSaleSchema)),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/consumption-logs",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPostProductionRunConsumptionLogReq)),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/consumption-logs",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/media",
      method: "POST",
      bodyParser: false,
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        maybeMulterArray("files"),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/media/attach",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Reservations APIs
    {
      matcher: "/partners/reservations",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/reservations",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/reservations/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/reservations/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/reservations/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Inventory Orders APIs
    {
      // #2286 — inventory orders delivered TO this partner's warehouse.
      matcher: "/partners/incoming-deliveries",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2286 — the receiving partner confirms what arrived.
      matcher: "/partners/incoming-deliveries/:orderId/receive",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerReceiveIncomingSchema)),
      ],
    },
    {
      // #2732 — a producer's own material purchases (they are the buyer).
      matcher: "/partners/purchases",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(partnerListPurchasesQuerySchema), {}),
      ],
    },
    {
      // #2732 S1 — a producer orders materials from another partner.
      matcher: "/partners/purchases",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerCreatePurchaseSchema)),
      ],
    },
    {
      // Drop-ship maker directory: makers a seller can have ship for them.
      matcher: "/partners/dropship-makers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2732 — who a producer can buy from, and whether they may buy at all.
      matcher: "/partners/purchases/suppliers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2732 — the material catalogue across suppliers (photos, price, seller).
      matcher: "/partners/purchases/materials",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/purchases/suppliers/:id/materials",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/purchases/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2732 S1b — put purchases on one bill and get its payment link.
      matcher: "/partners/purchase-bills",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerCreatePurchaseBillSchema)),
      ],
    },
    {
      matcher: "/partners/purchase-bills/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/purchase-bills/:id/pay",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2990 — what JYT itself offers this producer in "Buy materials".
      matcher: "/partners/purchases/jyt-materials",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // Ask JYT for fabric it cannot give right now. Holds and bills nothing.
      matcher: "/partners/purchases/jyt-asks",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/purchases/jyt-asks",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerCreateMaterialAskSchema)),
      ],
    },
    {
      matcher: "/partners/purchases/jyt-asks/:askId/close",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2990 — JYT materials attached to a design.
      matcher: "/partners/designs/:designId/jyt-materials",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2990 — attach JYT's material: design line + hold + bill line.
      matcher: "/partners/designs/:designId/jyt-materials",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerAttachJytMaterialSchema)),
      ],
    },
    {
      // #2990 — take a JYT material back before it is cut.
      matcher: "/partners/designs/:designId/jyt-materials/:lineId",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2990 — name the maker the fabric goes to.
      matcher: "/partners/designs/:designId/jyt-materials/:lineId/maker",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerJytMaterialMakerSchema)),
      ],
    },
    // A producer and a maker writing to each other about their shared work.
    {
      matcher: "/partners/work-messages",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/work-messages",
      method: "POST",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(WorkMessageSchema))],
    },
    {
      matcher: "/partners/work-messages/:id/reply",
      method: "POST",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(WorkMessageReplySchema))],
    },
    {
      // #3041 slice 2 — everything waiting on this partner ("Waiting on you").
      matcher: "/partners/asks",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2990 — JYT fabric on its way to this maker.
      matcher: "/partners/incoming-materials",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2990 — the maker's incoming check: count + photo.
      matcher: "/partners/incoming-materials/:lineId/receive",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerReceiveIncomingMaterialSchema)),
      ],
    },
    // #3095 — the maker reports a quality problem on their own completed run.
    {
      matcher: "/partners/production-runs/:id/quality-failures",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/production-runs/:id/quality-failures",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerRecordRunQualityFailureSchema)),
      ],
    },
    {
      // The maker answers about a sample the producer failed.
      matcher: "/partners/estimate-jobs/:jobId/fault-reply",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerSampleFaultReplySchema)),
      ],
    },
    {
      // #2753 QC — the producer passes or fails a maker's finished work.
      matcher: "/partners/estimate-jobs/:jobId/quality-check",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerEstimateJobCheckSchema)),
      ],
    },
    {
      matcher: "/partners/inventory-orders",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(listInventoryOrdersQuerySchema), {}),
      ],
    },
    {
      matcher: "/partners/inventory-orders/:orderId",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #1752 — partner proposes line edits/removals (staged, never applied).
      matcher: "/partners/inventory-orders/:orderId/order-lines",
      method: "PUT",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerUpdateOrderLinesSchema)),
      ],
    },
    {
      // #1752 — partner proposes a `tax` charge (staged, never applied).
      matcher: "/partners/inventory-orders/:orderId/charges",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerAddOrderChargeSchema)),
      ],
    },
    {
      // The partner reads back what was APPLIED — the route was write-only, so
      // an approved tax was invisible to the supplier who proposed it.
      matcher: "/partners/inventory-orders/:orderId/charges",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory-orders/:orderId/start",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-orders/:orderId/complete",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-orders/:orderId/submit-payment",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #790 — partner marks an order Ready for Delivery. Without this
      // matcher authenticate("partner") never runs, req.auth_context is
      // undefined, and the route's own guard returns 401.
      matcher: "/partners/inventory-orders/:orderId/ready-for-delivery",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #790 — partner creates a carrier shipment for the order.
      matcher: "/partners/inventory-orders/:orderId/shipment",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #2618: label + pickup (#2614) shipped without this, so every call was
      // a 401 and the mobile apps signed the partner out.
      matcher: "/partners/inventory-orders/:orderId/shipments/:shipmentId/label",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-orders/:orderId/shipments/:shipmentId/pickup",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/inventory-orders/:orderId/india-post-price",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/production-runs/:id/india-post-price",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // The courier list on "Create shipment" (#2694) shipped without a
      // matcher: authenticate("partner") never ran, the route answered 401,
      // and the mobile apps signed the partner out (same defect as #2618).
      // Guarded by partner-routes-authenticated.unit.spec.ts.
      matcher: "/partners/inventory-orders/:orderId/shipment-carriers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // Same gap: these read req.auth_context but had no matcher, so every
      // call was a 401.
      matcher: "/partners/:id/fees",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/shipping-profiles/:id",
      method: ["GET", "POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/storefront/dns",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      /**
       * The printable proforma for an assigned order. GET still needs the
       * matcher or `req.auth_context` is undefined and the ownership check
       * cannot run (the partner-route auth gotcha) — which would turn an
       * authenticated document into an open one.
       */
      matcher: "/partners/inventory-orders/:orderId/invoice",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #641-inv — partner lists Shiprocket courier rates for the order (so it
      // can pick a courier before creating the shipment). GET still needs the
      // matcher or req.auth_context is undefined (partner-route auth gotcha).
      matcher: "/partners/inventory-orders/:orderId/shiprocket-rates",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner device-token registration — the push leg of the partner
    // notification system (apps register APNs/FCM tokens here).
    {
      matcher: "/partners/device-tokens",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(
          wrapSchema(registerDeviceTokenSchema)
        ),
      ],
    },
    {
      matcher: "/partners/device-tokens",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(
          wrapSchema(unregisterDeviceTokenSchema)
        ),
      ],
    },
    // Partner Payments APIs
    {
      matcher: "/partners/:id/payments",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(PartnerListPaymentsByPartnerQuerySchema), {}),
      ],
    },
    {
      matcher: "/partners/:id/payments/methods",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(PartnerListPaymentMethodsByPartnerQuerySchema), {}),
      ],
    },
    {
      matcher: "/partners/:id/payments/methods",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreatePaymentMethodForPartnerSchema)),
      ],
    },
    {
      matcher: "/partners/:id/payments/methods/:methodId",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/:id/payments/methods/:methodId",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdatePaymentMethodForPartnerSchema)),
      ],
    },
    {
      matcher: "/partners/:id/payments/methods/:methodId",
      method: "DELETE",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Admin Abandoned Carts (read-only, backed by native Cart Module)
    {
      matcher: "/admin/abandoned-carts",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listAbandonedCartsQuerySchema), {})],
    },
    // Admin Payments and Payment Methods
    // Payments root
    {
      matcher: "/admin/payments",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListPaymentsQuerySchema), {})],
    },
    {
      matcher: "/admin/payments",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(PaymentSchema))],
    },

    {
      /**
       * 🔴 MUST precede `/admin/payments/:id` below (#1710). Matching is
       * prefix-based and `UpdatePaymentSchema` is `.strict()`, so the update
       * entry would otherwise claim this path and reject
       * `payment_submission_id` as an unrecognised field — a 400 that reads
       * like a bad request rather than a mis-ordered route.
       */
      matcher: "/admin/payments/:id/settles",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(PaymentSettlesSchema))],
    },
    {
      matcher: "/admin/payments/:id/settles",
      method: "DELETE",
      middlewares: [],
    },
    /**
     * #1737 — the mirror of `/settles`, one entity over. Same ordering rule:
     * this MUST precede `/admin/payments/:id`, whose `.strict()` update schema
     * would otherwise claim the path and reject `inventory_order_id`.
     */
    {
      matcher: "/admin/payments/:id/records-against",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(PaymentRecordsAgainstSchema)),
      ],
    },
    {
      matcher: "/admin/payments/:id/records-against",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/payments/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdatePaymentSchema))],
    },
    // #2625 S2 — notes on the Pending work board
    {
      matcher: "/admin/work-notes",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListWorkNotesQuerySchema), {})],
    },
    {
      matcher: "/admin/work-notes",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateWorkNoteSchema))],
    },
    {
      matcher: "/admin/work-notes/:ref",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateWorkNoteSchema))],
    },
    // Create payment and link to persons/partners
    {
      matcher: "/admin/payments/link",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreatePaymentAndLinkSchema))],
    },
    // Payments by person
    {
      matcher: "/admin/payments/persons/:id",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListPaymentsByPersonQuerySchema), {})],
    },
    // Payments by partner
    {
      matcher: "/admin/payments/partners/:id",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListPaymentsByPartnerQuerySchema), {})],
    },
    // Payment methods for person
    {
      matcher: "/admin/payments/persons/:id/methods",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListPaymentMethodsByPersonQuerySchema), {})],
    },
    {
      matcher: "/admin/payments/persons/:id/methods",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreatePaymentMethodForPersonSchema))],
    },
    // Payment methods for partner
    {
      matcher: "/admin/payments/partners/:id/methods",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListPaymentMethodsByPartnerQuerySchema), {})],
    },
    {
      matcher: "/admin/payments/partners/:id/methods",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreatePaymentMethodForPartnerSchema))],
    },

    // ── Partner Plans ──────────────────────────────────────────────────────
    {
      matcher: "/admin/partner-plans",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(createPlanSchema))],
    },
    {
      matcher: "/admin/partner-plans/:id",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(updatePlanSchema))],
    },
    // ── Partner Subscriptions (Admin) ────────────────────────────────────
    {
      matcher: "/admin/partner-subscriptions",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(createSubscriptionSchema))],
    },

    // ── Payment Reports ──────────────────────────────────────────────────────
    // Static sub-routes MUST come before /:id to avoid shadowing
    {
      matcher: "/admin/payment_reports/summary",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ReportingQuerySchema), {})],
    },
    {
      matcher: "/admin/payment_reports/by-partner",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ReportingQuerySchema), {})],
    },
    {
      matcher: "/admin/payment_reports/by-person",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ReportingQuerySchema), {})],
    },
    {
      matcher: "/admin/payment_reports",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListPaymentReportsQuerySchema), {})],
    },
    {
      matcher: "/admin/payment_reports",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreatePaymentReportSchema))],
    },
    {
      matcher: "/admin/payment_reports/:id",
      method: "PATCH",
      middlewares: [validateAndTransformBody(wrapSchema(UpdatePaymentReportSchema))],
    },
    {
      matcher: "/admin/payment_reports/:id",
      method: "DELETE",
      middlewares: [],
    },

    // ── Payment Reconciliation ──────────────────────────────────────────────
    {
      matcher: "/admin/payment_reports/reconciliation/:id/settle",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SettleReconciliationSchema))],
    },
    {
      matcher: "/admin/payment_reports/reconciliation/:id",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/payment_reports/reconciliation/:id",
      method: "PATCH",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateReconciliationSchema))],
    },
    {
      matcher: "/admin/payment_reports/reconciliation",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListReconciliationsQuerySchema), {})],
    },
    {
      matcher: "/admin/payment_reports/reconciliation",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateReconciliationSchema))],
    },

    // ── Payment Submissions (Admin) ─────────────────────────────────────────
    {
      // Must be declared before "/admin/payment-submissions/:id" — a literal
      // segment and a param segment both match this path, and the first entry
      // that matches is the one whose validation runs.
      matcher: "/admin/payment-submissions/payable-runs",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminPayableRunsQuerySchema), {})],
    },
    {
      // Goods, as opposed to work (#1612). Declared before the ":id" entries
      // for the same reason `payable-runs` is: first matching entry wins, and
      // "payable-inventory-orders" also matches ":id".
      matcher: "/admin/payment-submissions/payable-inventory-orders",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminPayableRunsQuerySchema), {})],
    },
    {
      // #2732 — drop-ship orders a supplier shipped and is owed for. Before
      // the ":id" entries: first match wins. Query is read raw (partner_id,
      // include_paid), so no validator claims it.
      matcher: "/admin/payment-submissions/payable-dropship",
      method: "GET",
      middlewares: [],
    },
    {
      // Sellers' shares of sales on their own stores. Before the ":id"
      // entries; query read raw.
      matcher: "/admin/payment-submissions/settleable-store-sales",
      method: "GET",
      middlewares: [],
    },
    {
      // "Who to pay" (#2480). Before the ":id" entries: first match wins.
      matcher: "/admin/payment-submissions/partners-owed",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminPartnersOwedQuerySchema), {})],
    },
    {
      matcher: "/admin/payment-submissions/:id/review",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminReviewPaymentSubmissionSchema))],
    },
    {
      matcher: "/admin/payment-submissions/:id/approval-check",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminApprovalCheckQuerySchema), {})],
    },
    {
      // Draft -> Pending, in place (#1604). Declared before the ":id" entries
      // for the same reason `payable-runs` is: first matching entry wins.
      matcher: "/admin/payment-submissions/:id/submit",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminSubmitPaymentSubmissionSchema))],
    },
    {
      matcher: "/admin/payment-submissions/:id/items/:itemId",
      method: "PATCH",
      middlewares: [validateAndTransformBody(wrapSchema(UpdatePaymentSubmissionItemSchema))],
    },
    {
      // Attachments, at ANY status — the bank receipt proving a payout happened
      // only exists after the money moves, when every other write is refused.
      // Declared before the ":id" entries: first matching entry wins.
      matcher: "/admin/payment-submissions/:id/documents",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAttachSubmissionDocumentsReq))],
    },
    {
      matcher: "/admin/payment-submissions/:id",
      method: "DELETE",
      middlewares: [],
    },
    {
      // Correcting the SENTENCE describing a payout, never its money (#1611).
      matcher: "/admin/payment-submissions/:id",
      method: "PATCH",
      middlewares: [
        validateAndTransformBody(wrapSchema(UpdatePaymentSubmissionSchema)),
      ],
    },
    {
      matcher: "/admin/payment-submissions/:id",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/payment-submissions",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminListPaymentSubmissionsQuerySchema), {})],
    },
    {
      matcher: "/admin/payment-submissions",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateAdminPaymentSubmissionSchema))],
    },

    // ── Manual-carrier booking (India Post): admin uploads the label PDF ────
    {
      matcher: "/admin/courier-bookings/:id/confirm",
      method: "POST",
      middlewares: [maybeMulterArray("files")],
    },
    {
      matcher: "/admin/inventory-orders/:id/shipments/:shipmentId/manual-booking",
      method: "POST",
      middlewares: [maybeMulterArray("files")],
    },
    // ── Payment Submissions (Partner) ───────────────────────────────────────
    {
      matcher: "/partners/payment-submissions/:submissionId/documents",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        maybeMulterArray("files"),
      ],
    },
    {
      /**
       * 🔴 A partner route with no entry here has no `auth_context` at all —
       * the `/partners*` wildcard supplies CORS and locale only. It 401s on
       * every request while looking perfectly correct in the route file.
       */
      matcher: "/partners/payment-submissions/:submissionId/submit",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerSubmitPaymentSubmissionSchema)),
      ],
    },
    {
      matcher: "/partners/payment-submissions/:submissionId",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    /**
     * ⚠️ Must precede the `/partners/payment-submissions` GET entry below.
     * Matching is prefix-based, so the list route's query validator would
     * otherwise claim this path and reject it on an unknown query shape.
     *
     * 🔑 The `/partners*` wildcard only supplies CORS and locale —
     * `authenticate("partner", …)` is registered per route. A partner route
     * with no entry here has no `auth_context` at all, so it 401s on every
     * request while looking perfectly correct in the route file.
     */
    {
      matcher: "/partners/payment-submissions/payable-runs",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      /**
       * #1710 — the goods half of what a partner may bill for. Same placement
       * rule as `payable-runs` above: before the list entry, whose query
       * validator would otherwise claim this path.
       */
      matcher: "/partners/payment-submissions/payable-inventory-orders",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // Partner Credits (#1712) — read-only. Auth is PER-ROUTE here: without this
    // entry the route 401s, and both tsc and a green suite stay silent about it.
    {
      matcher: "/partners/credits",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/payment-submissions",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(ListPaymentSubmissionsQuerySchema), {}),
      ],
    },
    {
      matcher: "/partners/payment-submissions",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(CreatePaymentSubmissionSchema)),
      ],
    },

    // Payment and its methods
    {
      matcher: "/admin/persons",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(personSchema))],
    },
    {
      matcher: "/admin/persons/:id",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/persons",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listPersonsQuerySchema), {})],
    },
    {
      matcher: "/admin/persons/:id",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ReadPersonQuerySchema), {})],
    },
    {
      matcher: "/admin/persons/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdatePersonSchema))],
    },
    // Pause/resume the daily partner reminders on one production run.
    {
      matcher: "/admin/production-runs/:id/reminders",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(ProductionRunRemindersSchema))],
    },
    // Where a finished run's goods are sent (a location or a customer).
    {
      matcher: "/admin/production-runs/:id/send-to",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(ProductionRunSendToSchema))],
    },
    // Queue the "Production complete" email to the design's customer.
    {
      matcher: "/admin/production-runs/:id/notify-customer",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(ProductionRunNotifyCustomerSchema))],
    },
    // The newsletter switch on a person (admin-added people were never mailed).
    {
      matcher: "/admin/persons/:id/subscription",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(setPersonSubscriptionSchema))],
    },
    // person_property CRUD (module-service backed; swappable Postgres/Hyperbee DAL)
    {
      matcher: "/admin/person-properties",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreatePersonPropertySchema))],
    },
    // Weaver edits upsert, addressed by census_id. Registered BEFORE the `:id`
    // matcher below: matching is prefix-based, so `:id` would otherwise claim
    // this two-segment path.
    {
      matcher: "/admin/person-properties/by-census/:census_id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdatePersonPropertySchema))],
    },
    {
      matcher: "/admin/person-properties/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdatePersonPropertySchema))],
    },
    // crm CRUD (Hyperbee-only module-service backed)
    {
      matcher: "/admin/crm/companies",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateCrmCompanySchema))],
    },
    {
      matcher: "/admin/crm/companies/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateCrmCompanySchema))],
    },
    {
      matcher: "/admin/crm/people",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateCrmPersonSchema))],
    },
    {
      matcher: "/admin/crm/people/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateCrmPersonSchema))],
    },
    {
      matcher: "/admin/crm/activities",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateCrmActivitySchema))],
    },
    {
      matcher: "/admin/crm/activities/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateCrmActivitySchema))],
    },
    {
      matcher: "/admin/crm/opportunities",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateCrmOpportunitySchema))],
    },
    {
      matcher: "/admin/crm/opportunities/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateCrmOpportunitySchema))],
    },
    {
      matcher: "/admin/crm/notes",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateCrmNoteSchema))],
    },
    {
      matcher: "/admin/crm/notes/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateCrmNoteSchema))],
    },
    {
      matcher: "/admin/crm/tasks",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateCrmTaskSchema))],
    },
    {
      matcher: "/admin/crm/tasks/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateCrmTaskSchema))],
    },
    // #1038 weaver verify against the census public core
    {
      matcher: "/web/census/verify",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(VerifyWeaverSchema))],
    },
    {
      matcher: "/admin/persons/:id/resources/:resource",
      method: "POST",
      middlewares: [validatePersonResourceCreate],
    },
    {
      matcher: "/admin/persons/:id/resources/:resource/:resourceId",
      method: "PATCH",
      middlewares: [validatePersonResourceUpdate],
    },
    {
      matcher: "/admin/persons/:id/addresses",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(addressSchema))],
    },
    {
      matcher: "/admin/persons/:id/addresses/:addressId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(addressSchema))],
    },
    // Contact routes
    {
      matcher: "/admin/persons/:id/contacts",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(contactSchema))],
    },
    {
      matcher: "/admin/persons/:id/contacts/:contactId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(contactSchema))],
    },
    // Tag routes
    {
      matcher: "/admin/persons/:id/tags",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(tagSchema))],
    },
    {
      matcher: "/admin/persons/:id/tags",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(tagSchema))],
    },
    {
      matcher: "/admin/persons/:id/tags",
      method: "DELETE",
      middlewares: [validateAndTransformQuery(wrapSchema(deleteTagSchema), {})],
    },
    // Person Import routes
    {
      matcher: "/admin/persons/import",
      method: "POST",
      middlewares: [adaptMulter(upload.single("file"))],
    },
    {
      matcher: "/admin/persons/import/:transaction_id/confirm",
      method: "POST",
      middlewares: [],
    },
    // Media routes
    {
      matcher: "/admin/medias",
      method: "POST",
      middlewares: [maybeMulterArray("files"), validateAndTransformBody(wrapSchema(uploadMediaSchema))],
    },
    // AI Image Extraction endpoint (JSON body with image_url)
    {
      matcher: "/admin/ai/image-extraction",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminImageExtractionReq))],
    },
    // ID card → person (vision extraction). Sibling of the image-extraction
    // endpoint above; separate validator because the payload and the retention
    // policy are different — see lib/people/id-card.ts.
    {
      matcher: "/admin/people/id-extraction",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminIdExtractionReq))],
    },
    // Inventory-nested alias of the image-extraction endpoint (#770) — the
    // canonical "Import From Image" path under the Inventory resource. Same
    // validation as the legacy /admin/ai/image-extraction matcher above.
    {
      matcher: "/admin/inventory-items/import-from-image",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminImageExtractionReq))],
    },
    // AI Chat endpoints (BM25 + LLM hybrid)
    {
      matcher: "/admin/ai/chat/chat",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAiChatReq))],
    },

    // Admin MCP — JSON-RPC endpoint exposing the Admin API as tools (#1092).
    // Body is JSON-RPC (validated by the MCP transport), so no body validator
    // here. All /admin/* routes are admin-user authenticated by Medusa.
    {
      matcher: "/admin/mcp",
      method: "POST",
      // upload_partner_storefront_media carries a picture in its arguments;
      // the 100kb default would refuse all but the smallest logo.
      bodyParser: { sizeLimit: "8mb" },
      middlewares: [],
    },
    // Admin agentic assistant — streaming tool-caller over the Admin MCP registry.
    //
    // The body carries up to 60 UI messages INCLUDING their tool parts, and a
    // Data Plumbing job's `changes` array alone can be tens of kB. Medusa passes
    // `sizeLimit` straight to express.json(), so leaving it unset means the
    // Express default of 100kb — which a thread that has run a maintenance job
    // blows through, and the operator sees an intermittent "Payload too large".
    // The route discards tool parts before modelling anyway (see the normalise
    // step in the handler); it just has to be able to RECEIVE them first.
    {
      matcher: "/admin/assistant/chat",
      method: "POST",
      bodyParser: { sizeLimit: "5mb" },
      middlewares: [validateAndTransformBody(wrapSchema(AdminAssistantChatSchema))],
    },
    // Admin assistant context compaction — the client calls this when the thread
    // approaches the model's context window; the route returns a short summary
    // the client stores in place of the older turns.
    {
      matcher: "/admin/assistant/summarize",
      method: "POST",
      // Compaction is handed the very thread that grew too big to continue —
      // the one request guaranteed to be large. Same 100kb default trap.
      bodyParser: { sizeLimit: "5mb" },
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminAssistantSummarizeSchema)),
      ],
    },
    // Admin assistant on-demand image reading. Attaching a photo never sends
    // pixels anywhere; this is the explicit "actually look at it" call.
    {
      matcher: "/admin/assistant/vision",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminAssistantVisionSchema)),
      ],
    },

    {
      matcher: "/admin/ai/rag/search",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminRagSearchQuery), {})],
    },

    // AI Chat Query Resolution endpoints
    {
      matcher: "/admin/ai/chat/resolve",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAiChatResolveReq))],
    },
    {
      matcher: "/admin/ai/chat/resolve",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminAiChatResolveQuery), {})],
    },

    // Admin Feedback routes
    {
      matcher: "/admin/feedbacks",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(FeedbackSchema))],
    },

    // Folder-scoped media uploads
    {
      matcher: "/admin/medias/folder/:id/upload",
      method: "POST",
      middlewares: [maybeMulterArray("files")],
    },
    // Legacy upload path kept for backward compatibility
    {
      matcher: "/admin/medias/:id/upload",
      method: "POST",
      middlewares: [maybeMulterArray("files")],
    },

    {
      matcher: "/admin/medias/existdir",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(folderSchema))],
    },
    // Folder creation endpoint
    {
      matcher: "/admin/medias/folder",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(folderSchema))],
    },
    // Textile Product Feature Extraction endpoints
    {
      matcher: "/admin/medias/extract-features",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(ExtractFeaturesRequestSchema))],
    },
    {
      matcher: "/admin/medias/extract-features/:transaction_id/confirm",
      method: "POST",
      middlewares: [],
    },
    // Folder-wide (rate-limited) textile feature extraction endpoints
    {
      matcher: "/admin/medias/folder/:id/extract-features",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(ExtractFolderFeaturesRequestSchema))],
    },
    {
      matcher: "/admin/medias/folder/:id/extract-features/:transaction_id/confirm",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/medias/folder/:id/extract-features/status",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/medias/folder/:id/extract-features/retry",
      method: "POST",
      middlewares: [],
    },
    // Person Types
    {
      matcher: "/admin/persontypes",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(personTypeSchema))],
    },
    {
      matcher: "/admin/persontypes/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(updatePersonTypeSchema))],
    },
    {
      matcher: "/admin/persontypes/:id",
      method: "DELETE",
      middlewares: [],
    },
    // Hang tag settings
    {
      matcher: "/admin/hang-tag-settings",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/hang-tag-settings",
      method: "PUT",
      middlewares: [],
    },
    // White-label brand profiles (#2541)
    {
      matcher: "/admin/hang-tag-settings/brands",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(createHangTagBrandSchema))],
    },
    {
      matcher: "/admin/hang-tag-settings/brands/:id",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(updateHangTagBrandSchema))],
    },

    // Inventory Split
    {
      matcher: "/admin/inventory-items/:id/split",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(splitInventorySchema))],
    },

    // Inventory Associations

    {
      matcher: "/admin/inventory-items/:id/rawmaterials",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(rawMaterialSchema))],
    },
    {
      matcher: "/admin/inventory-items/:id/rawmaterials/:rawMaterialId",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateRawMaterialSchema))],
    },
    // Inventory orders
    {
      matcher: "/admin/inventory-orders",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(createInventoryOrdersSchema))],
    },
    {
      matcher: "/admin/inventory-orders",
      method: 'GET',
      middlewares: [validateAndTransformQuery(wrapSchema(listInventoryOrdersQuerySchema), {})]
    },
    {
      matcher: "/admin/inventory-orders/:id/assign-partner",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(assignInventoryOrderPartnerSchema)),
      ],
    },
    /**
     * #1737 — amounts on an order that are not goods.
     *
     * ⚠️ Registered BEFORE `/admin/inventory-orders/:id`: matching is
     * prefix-based, and the `:id` GET carries a query validator that would
     * otherwise claim this path. Same trap as `/settles` and
     * `/records-against` on the payments side.
     */
    /**
     * #2315 — correct or remove ONE charge. MUST precede the `/charges` POST:
     * matching is prefix-based, and the create schema (which requires `type`)
     * would otherwise claim this path and reject an amount-only edit.
     */
    {
      matcher: "/admin/inventory-orders/:id/charges/:chargeId",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(updateInventoryOrderChargeSchema)),
      ],
    },
    {
      matcher: "/admin/inventory-orders/:id/charges/:chargeId",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/inventory-orders/:id/charges",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(createInventoryOrderChargeSchema)),
      ],
    },
    {
      matcher: "/admin/inventory-orders/:id/charges",
      method: "GET",
      middlewares: [],
    },
    {
      // The admin mirror of the partner proforma — same gatherer, same bytes.
      matcher: "/admin/inventory-orders/:id/invoice",
      method: "GET",
      middlewares: [],
    },
    // #2305 Medusa's own order write routes refuse a work order: they change
    // the order alone and leave its runs / inventory order open.
    ...ADMIN_CORE_ORDER_WRITE_ROUTES.map((r) => ({
      matcher: r.matcher,
      method: "POST" as const,
      middlewares: [refuseWorkOrder(r.orderIdFrom)],
    })),
    // #2403 a partner order's fulfilment must not book a carrier by surprise
    // (Neelkala #5026: the store option booked Delhivery under an admin DTDC booking).
    {
      matcher: "/admin/orders/:id/fulfillments",
      method: "POST",
      middlewares: [adminFulfilCarrierGuard()],
    },
    // #2532 GST tax invoices for orders.
    {
      matcher: "/admin/orders/:id/tax-invoices",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/orders/:id/tax-invoices",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(issueOrderTaxInvoiceSchema))],
    },
    // Staff say JYT is the seller of a partner store's order.
    {
      matcher: "/admin/orders/:id/jyt-seller",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminMarkJytSellerReq))],
    },
    // Handmade shawl = GST 5% at any price. Staff set it; a partner only tells us.
    {
      matcher: "/admin/products/:id/handmade-shawl",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminConfirmHandmadeShawlReq))],
    },
    // Our own shipping label (courier's AWB barcode): POST stores it, takes no body.
    {
      matcher: "/admin/orders/:id/fulfillments/:fulfillmentId/branded-label",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(z.object({}).passthrough()))],
    },
    // #2900 book the courier at a set date/time (one-shot visual flow).
    {
      matcher: "/admin/orders/:id/scheduled-label-bookings",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(scheduleLabelBookingSchema))],
    },
    {
      matcher: "/admin/orders/:id/scheduled-label-bookings/:bookingId/cancel",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(cancelScheduledLabelBookingSchema))],
    },
    // #2645 refund email: amount defaults to the latest refund; dry_run/preview render only.
    {
      matcher: "/admin/orders/:id/refund-email",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(sendOrderRefundEmailSchema))],
    },
    // #5022 apply credit: credit line + schedule balance + buyer email; preview changes nothing.
    {
      matcher: "/admin/orders/:id/apply-credit",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(applyOrderCreditSchema))],
    },
    // Scoped store credit (2026-12-23): give network or partner credit to a
    // customer by email; preview writes nothing and returns the email.
    {
      // Medusa's own route. Its validator takes any `reference`; the ones the
      // loyalty plugin acts on are for checkout alone (lib/store-credit/rules).
      matcher: "/admin/orders/:id/credit-lines",
      method: "POST",
      middlewares: [
        (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
          if (isReservedCreditLineReference((req.body as any)?.reference)) {
            return res.status(400).json({ type: "invalid_data", message: RESERVED_REFERENCE_MESSAGE })
          }
          return next()
        },
      ],
    },
    {
      matcher: "/admin/store-credits",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminGiveStoreCreditSchema))],
    },
    {
      matcher: "/admin/store-credits/:id/void",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(voidStoreCreditSchema))],
    },
    {
      matcher: "/admin/tax-invoices/:id/pdf",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/tax-invoices/:id/send",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(sendTaxInvoiceSchema))],
    },
    /**
     * #1752 — a partner's proposed revision (line edits + tax) awaiting approval.
     *
     * ⚠️ Registered BEFORE `/admin/inventory-orders/:id` for the same reason as
     * `/charges` above: matching is prefix-based and the `:id` matchers carry
     * validators that would otherwise claim these paths.
     */
    {
      matcher: "/admin/inventory-orders/:id/changes",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/inventory-orders/:id/changes/:changeId/approve",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/inventory-orders/:id/changes/:changeId/reject",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(rejectInventoryOrderChangeSchema)),
      ],
    },
    {
      // #2659 — rename or drop ONE partner-proposed new item before approval.
      matcher: "/admin/inventory-orders/:id/changes/:changeId/new-lines/:key",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(reviseProposedNewLineSchema)),
      ],
    },
    {
      matcher: "/admin/inventory-orders/:id",
      method: 'GET',
      middlewares: [validateAndTransformQuery(wrapSchema(ReadSingleInventoryOrderQuerySchema), {})]
    },
    {
      matcher: "/admin/inventory-orders/:id",
      method: 'PUT',
      middlewares: [validateAndTransformBody(wrapSchema(updateInventoryOrdersSchema))],
    },
    {
      matcher: "/admin/inventory-orders/:id/tasks",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostInventoryOrderTasksReq))],
    },
    {
      matcher: "/admin/inventory-orders/:id/tasks/:taskId",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(UpdateInventoryOrderTask))],
    },
    /**
     * #2115 — the admin receipt. Registered BEFORE `/admin/inventory-orders/:id`
     * would be a concern for a GET, but this is a POST on a deeper path; kept
     * beside its siblings for the same prefix-matching reason as `/charges`.
     */
    {
      matcher: "/admin/inventory-orders/:id/receive",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(receiveInventoryOrderSchema))],
    },
    {
      // #2732 S1c — our quality check on a producer's purchase.
      matcher: "/admin/inventory-orders/:id/quality-checks",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(recordQualityCheckSchema))],
    },
    // #2732 S1c-b — replace a failed producer purchase, or return its money.
    {
      matcher: "/admin/inventory-orders/:id/replacements",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(replaceProducerPurchaseSchema))],
    },
    {
      matcher: "/admin/inventory-orders/:id/return-to-producer",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(returnPurchaseMoneySchema))],
    },
    {
      matcher: "/admin/purchase-bills/:id/refunds",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(recordBillRefundSchema))],
    },
    // #2766 — dye jobs: send fabric to a dyer, check the dyed fabric, retry a swap.
    {
      matcher: "/admin/dye-jobs",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateDyeJobReq))],
    },
    {
      matcher: "/admin/dye-jobs/drafts",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateDyeJobDraftReq))],
    },
    {
      matcher: "/admin/dye-jobs/:id/send",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminSendDyeJobReq))],
    },
    {
      matcher: "/admin/dye-jobs/:id/check",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminDyeJobCheckReq))],
    },
    {
      matcher: "/admin/dye-jobs/:id/settle",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminDyeJobSettleReq))],
    },
    // #2990 — bad JYT fabric found after the maker's count; a finished run's leftover.
    {
      matcher: "/admin/purchase-bill-materials/:id/quality-failure",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminMaterialQualityFailureSchema))],
    },
    {
      matcher: "/admin/purchase-bill-materials/leftover",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminMaterialLeftoverSchema))],
    },
    // A producer's question about fabric: answer it, or close it.
    {
      matcher: "/admin/purchase-bill-materials/asks/:askId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminMaterialAskSchema))],
    },
    // #2990 — cancelled work with part-cut JYT fabric: the producer pays for the cut metres only.
    {
      matcher: "/admin/purchase-bill-materials/:id/settle-cut",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminMaterialSettleCutSchema))],
    },
    // #2753 QC — JYT decides a maker job's check; switch off an unpaid bill link.
    // #3095 — run quality failures, rework, and settling them.
    {
      matcher: "/admin/production-runs/:id/quality-failures",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminRecordRunQualityFailureSchema))],
    },
    {
      matcher: "/admin/production-runs/:id/quality-failures/:failureId/resolve",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminResolveRunQualityFailureSchema))],
    },
    {
      matcher: "/admin/partners/:id/b2b-request-settings",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminB2bRequestSettingsReq))],
    },
    {
      matcher: "/admin/partners/:id/credits/:creditId/cancel",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminCancelPartnerCreditSchema))],
    },
    {
      matcher: "/admin/estimate-jobs/:jobId/fault-decision",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminSampleFaultDecisionSchema))],
    },
    {
      matcher: "/admin/estimate-jobs/:jobId/inspection",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminInspectionReportSchema))],
    },
    {
      matcher: "/admin/estimate-jobs/:jobId/quality-check",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminEstimateJobCheckSchema))],
    },
    {
      matcher: "/admin/purchase-bills/:id/cancel-link",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminCancelBillLinkSchema))],
    },
    // Founder 2026-12-23 — let a producer's bill step go without money (recorded as waived).
    {
      matcher: "/admin/purchase-bills/:id/waive",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminWaiveBillStepSchema))],
    },
    // #2289 S3 — close a short delivery with what was done about it.
    {
      matcher: "/admin/inventory-orders/:id/shortfalls/:shortfallId/resolve",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(resolveShortfallSchema))],
    },
    {
      matcher: "/admin/inventory-transfers",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(createMaterialTransferSchema))],
    },
    {
      matcher: "/admin/inventory-transfers/:id/receive",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(receiveMaterialTransferSchema))],
    },
    {
      matcher: "/admin/inventory-transfers/:id/cancel",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(cancelMaterialTransferSchema))],
    },
    {
      matcher: "/admin/inventory-transfers/:id/book-courier",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(bookMaterialTransferCourierSchema))],
    },
    {
      matcher: "/admin/inventory-orders/:id/send-to-partner",
      method: 'POST',
      middlewares: [validateAndTransformBody(wrapSchema(sendToPartnerSchema))],
    },
    {
      matcher: "/admin/inventory-orders/:id/order-lines",
      method: 'PUT',
      middlewares: [validateAndTransformBody(wrapSchema(updateInventoryOrderLinesSchema))],
    },
    // Raw-material groups (#817 S3)
    {
      matcher: "/admin/raw-material-groups",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(createRawMaterialGroupSchema))],
    },
    {
      matcher: "/admin/raw-material-groups",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listRawMaterialGroupsQuerySchema), {})],
    },
    {
      matcher: "/admin/raw-material-groups/:id",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(readGroupQuerySchema), {})],
    },
    {
      matcher: "/admin/raw-material-groups/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(updateRawMaterialGroupSchema))],
    },
    {
      matcher: "/admin/raw-material-groups/:id/colors",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(addGroupColorSchema))],
    },
    {
      matcher: "/admin/raw-material-groups/:id/colors/full",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(addGroupColorFullSchema))],
    },
    {
      matcher: "/admin/raw-material-groups/:id/colors/link",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(linkGroupColorsSchema))],
    },
    {
      matcher: "/admin/raw-material-groups/:id/orders",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(createGroupOrderSchema))],
    },
    // Inbound Emails routes
    {
      matcher: "/admin/inbound-emails",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listInboundEmailsQuerySchema), {})],
    },
    {
      matcher: "/admin/inbound-emails/sync",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(syncInboundEmailsSchema))],
    },
    // Static sub-routes must come before /:id to prevent dynamic segment shadowing in prod
    {
      matcher: "/admin/inbound-emails/test-connection",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(testConnectionSchema))],
    },
    {
      matcher: "/admin/inbound-emails/actions",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/inbound-emails/folders",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/inbound-emails/mailboxes",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(setInboundMailboxesSchema))],
    },
    {
      matcher: "/admin/inbound-emails/mailboxes/create",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(createInboundMailboxSchema))],
    },
    {
      matcher: "/admin/inbound-emails/setup-resend-webhook",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/inbound-emails/:id/extract",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(extractInboundEmailSchema))],
    },
    {
      matcher: "/admin/inbound-emails/:id/execute",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(executeInboundEmailSchema))],
    },
    {
      matcher: "/admin/inbound-emails/:id/link-inventory-order",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(linkInboundEmailInventoryOrderSchema))],
    },
    // Admin Partners routes
    {
      matcher: "/admin/partners/notifications/broadcast",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminBroadcastNotificationSchema))],
    },
    {
      matcher: "/admin/partners",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listPartnersQuerySchema), {})],
    },
    {
      matcher: "/admin/partners/:id",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listPartnersQuerySchema), {})],
    },
    {
      matcher: "/admin/partners/:id",
      method: "PUT",
      middlewares: [],
    },
    // Admin twin of the partner theme editor (#2061) — same schema.
    {
      matcher: "/admin/partners/:id/storefront/website/theme",
      method: "PUT",
      middlewares: [stripThemeNulls, validateAndTransformBody(websiteThemeSchema)],
    },
    // Staff twin of the partner store shell (#3033): same ops core, author 'admin'.
    {
      matcher: "/admin/partners/:id/storefront/shell/media",
      method: "POST",
      bodyParser: false,
      middlewares: [adaptMulter(mediaUpload.array("files"))],
    },
    {
      matcher: "/admin/partners/:id/storefront/shell/media/import",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminImportShellMediaSchema))],
    },
    {
      // A picture as base64 in JSON: 5 MB of picture is about 7 MB of text.
      matcher: "/admin/partners/:id/storefront/shell/media/bytes",
      method: "POST",
      bodyParser: { sizeLimit: "8mb" },
      middlewares: [validateAndTransformBody(wrapSchema(adminUploadShellMediaBytesSchema))],
    },
    {
      matcher: "/admin/partners/:id/storefront/pages/:pageId/blocks/:blockId",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(adminUpdatePageBlockSchema))],
    },
    {
      matcher: "/admin/partners/:id/storefront/shell/ops",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminApplyShellOpsSchema))],
    },
    {
      matcher: "/admin/partners/:id/storefront/shell/publish",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminPublishShellSchema))],
    },
    {
      matcher: "/admin/partners/:id/storefront/shell/versions/:version/restore",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminRestoreShellSchema))],
    },
    {
      matcher: "/admin/partners",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(PostPartnerSchema))],
    },
    // Admin Partner Credits (#1712) — money the partner already holds that no
    // payout consumed. GET carries no body; POST is validated.
    {
      matcher: "/admin/partners/:id/billing-offers",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(GrantPartnerBillingOfferSchema)),
      ],
    },
    // #3062 an instance partner's deposit with JYT for maker orders.
    {
      matcher: "/admin/partners/:id/link-deposit",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminLinkDepositEntrySchema))],
    },
    {
      matcher: "/admin/partners/:id/link-deposit/credit-limit",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminLinkCreditLimitSchema))],
    },
    // #3062 maker agreements for a seller on a dedicated instance.
    {
      matcher: "/admin/partners/:id/link-maker-items",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminMakerAgreementCreateSchema))],
    },
    {
      matcher: "/admin/partners/:id/link-maker-items/:itemId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminMakerAgreementUpdateSchema))],
    },
    // #3062 a JYT referral code for a dedicated store.
    {
      matcher: "/admin/partners/:id/link-referrals",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminLinkReferralCreateSchema))],
    },
    // #3062 which of those sales JYT brought (they pay commission).
    {
      matcher: "/admin/partners/:id/link-payments/mark",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminLinkJytBroughtSchema))],
    },
    // #3062 the rest of a buyer payment JYT collected, paid on to the seller.
    {
      matcher: "/admin/partners/:id/link-payments/payout",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminLinkSellerPayoutSchema))],
    },
    // #3062 staff act on a maker order (for a silent maker, or to close a return).
    {
      matcher: "/admin/partners/:id/link-maker-orders/:orderId/act",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminMakerOrderActionSchema))],
    },
    {
      matcher: "/admin/partners/:id/credits",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/credits",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(CreatePartnerCreditSchema)),
      ],
    },
    // Applying a credit to a payout (#1712) — the deliberate act the model was
    // built around. Never inferred by a fold; always a human naming the payout.
    {
      matcher: "/admin/partners/:id/credits/:creditId/apply",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(ApplyPartnerCreditSchema)),
      ],
    },
    // Admin Partner Subscription
    {
      matcher: "/admin/partners/:id/subscription",
      method: ["GET", "POST", "DELETE"],
      middlewares: [],
    },
    // Admin Partner Storefront Provisioning
    {
      matcher: "/admin/partners/:id/storefront",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/storefront",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/storefront/provision",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/storefront/redeploy",
      method: "POST",
      middlewares: [],
    },
    // Admin Partner Storefront Domain (mirror of /partners/storefront/domain)
    {
      matcher: "/admin/partners/:id/storefront/domain",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/storefront/domain",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/storefront/domain",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/storefront/domain/verify",
      method: "POST",
      middlewares: [],
    },
    // Admin Partner Disable — take the storefront domains down and set status
    // inactive, without deleting the partner or its products/orders.
    {
      matcher: "/admin/partners/:id/disable",
      method: "POST",
      middlewares: [],
    },
    // Admin Partner Admins routes
    {
      matcher: "/admin/partners/:id/admins",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/admins",
      method: "POST",
      middlewares: [],
    },
    // Admin Partner Tasks routes
    {
      matcher: "/admin/partners/:id/tasks",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/tasks",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreatePartnerTaskReq))],
    },
    {
      matcher: "/admin/partners/:id/tasks/:taskId",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/tasks/:taskId",
      method: "PATCH",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdatePartnerTaskReq))],
    },
    {
      matcher: "/admin/partners/:id/tasks/:taskId/assign",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostPartnerTaskAssignReq))],
    },
    // Admin partner person types
    {
      matcher: "/admin/partners/:id/person-types",
      method: "GET",
    },
    {
      matcher: "/admin/partners/:id/person-types",
      method: "POST",
    },
    // Admin partner WhatsApp verification
    {
      matcher: "/admin/partners/:id/whatsapp-verify",
      method: "POST",
    },
    {
      matcher: "/admin/partners/:id/whatsapp-verify",
      method: "DELETE",
    },
    // Admin partner email verification bypass
    {
      matcher: "/admin/partners/:id/bypass-email-verification",
      method: "POST",
    },
    // Two-step sign-in reset for a team member who lost phone AND recovery codes.
    // Claude for the partner assistant: JYT's monthly limits, who has it, and a
    // partner's own key saved by staff.
    {
      matcher: "/admin/ai/claude",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminClaudeBudgetSchema))],
    },
    {
      matcher: "/admin/partners/:id/ai-assistant",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPartnerAiAssistantSchema))],
    },
    {
      matcher: "/admin/orders/:id/cash-holder",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminOrderCashHolderSchema))],
    },
    {
      matcher: "/admin/partners/:id/ai-assistant/key",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPartnerClaudeKeySchema))],
    },
    {
      matcher: "/admin/partners/:id/two-step/reset",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminResetPartnerTwoStepSchema))],
    },
    // Admin Partner Capabilities (#1531) — the partner's capability library,
    // surfaced for an operator. POST is validated; DELETE carries no body.
    {
      matcher: "/admin/partners/:id/capabilities",
      method: "GET",
      middlewares: [
        validateAndTransformQuery(wrapSchema(AdminListPartnerCapabilitiesQuery), {}),
      ],
    },
    {
      matcher: "/admin/partners/:id/capabilities",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminCreatePartnerCapabilityReq)),
      ],
    },
    // Website scan (#2249): scan proposes and stores; commit files by key.
    // Registered before `:sampleId` purely for readability — the methods differ.
    {
      matcher: "/admin/partners/:id/capabilities/scan",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminScanPartnerWebsiteReq)),
      ],
    },
    {
      matcher: "/admin/partners/:id/capabilities/scans/:scanId/commit",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminCommitPartnerCapabilityScanReq)),
      ],
    },
    {
      matcher: "/admin/partners/:id/capabilities/knowledge",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminAddPartnerCapabilityKnowledgeReq)),
      ],
    },
    {
      matcher: "/admin/partners/:id/capabilities/:sampleId",
      method: "DELETE",
    },
    {
      matcher: "/admin/partners/:id/capabilities/:sampleId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdatePartnerCapabilityReq))],
    },
    // #2596 — rate estimates per technique, and search/recipes across partners.
    {
      matcher: "/admin/partners/:id/capability-rates",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminListCapabilityRatesQuery), {})],
    },
    {
      matcher: "/admin/partners/:id/capability-rates",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateCapabilityRateReq))],
    },
    {
      matcher: "/admin/partners/:id/capability-rates/:rateId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateCapabilityRateReq))],
    },
    {
      matcher: "/admin/capabilities/search",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminSearchCapabilitiesQuery), {})],
    },
    {
      matcher: "/admin/capabilities/recipe",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminPreviewRecipeQuery), {})],
    },
    // Admin Partner Onboarding Profile — the upsert behind the admin-assistant
    // filing of questionnaire answers a partner gave outside the wizard. Same
    // answers as the partner's own PUT, plus the agreed commission, which only
    // staff set.
    {
      matcher: "/admin/partners/:id/onboarding-profile",
      method: "PUT",
      middlewares: [
        validateAndTransformBody(wrapSchema(adminOnboardingProfileUpdateSchema)),
      ],
    },
    {
      matcher: "/admin/persons/partner",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminGetPartnersParamsSchema), {})],
    },
    {
      matcher: "/admin/designs",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(designSchema))],
    },
    {
      // Which stock locations are ours — gates every consumption deduction.
      matcher: "/admin/location-ownership",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminPostLocationOwnershipReq)),
      ],
    },
    {
      // #457 admin data-plumbing / ops maintenance jobs
      matcher: "/admin/ops/maintenance-jobs/:id/run",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(OpsMaintenanceRunSchema))],
    },
    {
      // #457 ops maintenance-jobs audit-log history
      matcher: "/admin/ops/maintenance-jobs/runs",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(OpsMaintenanceRunsQuerySchema), {})],
    },
    {
      // #508 ops maintenance-jobs batch run (Data Plumbing v2)
      matcher: "/admin/ops/maintenance-jobs/batches",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(OpsMaintenanceBatchSchema))],
    },
    {
      // #508 ops maintenance-jobs batch-run history index (Data Plumbing v2)
      matcher: "/admin/ops/maintenance-jobs/batches",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(OpsMaintenanceBatchesQuerySchema), {})],
    },
    // NOTE: /admin/* routes already get Medusa's default admin auth
    // (session + bearer + api-key). Re-registering authenticate() with only
    // ["session","bearer"] NARROWS that and silently breaks API-key access —
    // don't add it back. (Removed from 11 admin matchers, 2026-06-12.)
    {
      matcher: "/admin/designs/:id/cancel-partner-assignment",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(CancelPartnerAssignmentSchema)),
      ],
    },
    /**
     * #1817 — the same two, for designs with NO customer link.
     *
     * 🔴 Registered BEFORE `/admin/designs/:id`, like every other static
     * segment under `/admin/designs`: a static path landing after the
     * parameterised one is matched as an id called "draft-order", and the body
     * arrives unvalidated.
     */
    {
      matcher: "/admin/designs/draft-order",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(CreateDesignDraftOrderSchema)),
      ],
    },
    {
      matcher: "/admin/designs/draft-order/preview",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(CreateDesignOrderSchema)),
      ],
    },
    {
      matcher: "/admin/designs/:id",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateDesignSchema))],
    },

    {
      matcher: "/admin/designs/:id",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ReadDesignsQuerySchema), {})],
    },

    {
      matcher: "/admin/designs/:id",
      method: "DELETE",
      middlewares: [],
    },

    // #604 slice B — design brief sub-resource (concept/persona/competitors/
    // price_point/design_budget). GET reads, POST replaces, PUT patches.
    {
      matcher: "/admin/designs/:id/brief",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(DesignBriefSchema))],
    },
    {
      matcher: "/admin/designs/:id/brief",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateDesignBriefSchema))],
    },

    // Designer-invite (#1113 S1): admin mints a scoped invite link for a design.
    {
      matcher: "/admin/designs/:id/designer-invites",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateDesignerInviteSchema))],
    },

    // Design preview link (#2500): a read-only, no-login link to a bundle's
    // (or one design's) moodboards. The page is GET /partners/design-previews/:token.
    {
      matcher: "/admin/design-preview-links",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateDesignPreviewLinkSchema))],
    },

    // Album review links (#2909): ask a partner, per photo in a media folder,
    // mill-spun or hand-spun and the ₹ price ranges. The partner's page is the
    // PUBLIC token route below (no session: opened from WhatsApp).
    {
      matcher: "/admin/medias/folders/:folderId/review-links",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateAlbumReviewLinkSchema))],
    },
    {
      matcher: "/admin/medias/folders/:folderId/review-links/:linkId/draft-products",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminDraftAlbumProductsSchema))],
    },
    {
      matcher: "/admin/medias/folders/:folderId/review-links/:linkId/groups",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminClubAlbumReviewPhotosSchema))],
    },
    {
      matcher: "/partners/album-reviews/:token/cards",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(PartnerSaveAlbumReviewCardSchema))],
    },
    // The no-sign-in order link in a partner's order email: PUBLIC, the token
    // is the permission. GET reads; the three actions are POST only.
    {
      matcher: "/partners/order-links/:token/cancel",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(PartnerOrderLinkCancelSchema))],
    },
    {
      // Books a courier on JYT's account from a page with no sign-in: slowed
      // BEFORE the body is read or the token looked up.
      matcher: "/partners/order-links/:token/ship",
      method: "POST",
      middlewares: [partnerOrderLinkShipRateLimit, validateAndTransformBody(wrapSchema(PartnerOrderLinkShipSchema))],
    },
    // Each of these asks a courier for a price: slowed too.
    { matcher: "/partners/order-links/:token/shipment-rates", method: "GET", middlewares: [partnerOrderLinkPriceRateLimit] },
    { matcher: "/partners/order-links/:token/india-post-price", method: "GET", middlewares: [partnerOrderLinkPriceRateLimit] },
    // Move media files into a folder (only the folder link changes).
    {
      matcher: "/admin/medias/folders/:folderId/move-in",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminMoveMediaIntoFolderSchema))],
    },

    // Inventory linkin on designs

    /*
     * #2111 — whose design this is, and what material it waits for.
     *
     * Both are MCP write tools, and the route-validator coverage guard requires
     * every one of those to be bound to a validator or written down as knowingly
     * unbound. Binding is the better half of that choice: it is what lets the
     * guard check the tool's advertised body params against what the route will
     * actually accept, so a stray field cannot be advertised into a 400.
     */
    {
      matcher: "/admin/designs/:id/customer",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AttachDesignCustomerSchema))],
    },
    {
      // #2477 part 2 — re-point a design at an existing product.
      matcher: "/admin/designs/:id/products/relink",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(RelinkDesignProductSchema))],
    },
    {
      matcher: "/admin/designs/:id/inventory-orders",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AttachDesignInventoryOrderSchema)),
      ],
    },

    {
      matcher: "/admin/designs/:id/inventory",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostDesignInventoryReq))],
    },

    {
      matcher: "/admin/designs/:id/inventory/delink",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminDeleteDesignInventoryReq))],
    },
    // The PATCH read `req.validatedBody ?? req.body` with nothing registered,
    // so its schema never ran.
    {
      matcher: "/admin/designs/:id/inventory/:inventoryLinkId",
      method: "PATCH",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPatchDesignInventoryLinkReq))],
    },

    // Raw-material groups pinned to a design (#817 S4)
    {
      matcher: "/admin/designs/:id/material-groups",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(pinDesignGroupSchema))],
    },
    {
      matcher: "/admin/designs/:id/material-groups/:groupId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(updateDesignGroupSchema))],
    },

    // Consumption logs on Designs

    {
      /**
       * Fabrics searchable by what a vision model saw. A route file without a
       * matcher entry is not a route — and this one is the only reader of a
       * module whose whole justification is being queryable.
       */
      matcher: "/admin/textile-analyses",
      method: "GET",
      middlewares: [],
    },
    {
      // Single row, hydrated with its media file, for the edit modal.
      matcher: "/admin/textile-analyses/:id",
      method: "GET",
      middlewares: [],
    },
    {
      // Correct one analysis. Until this, the only writer was the extractor —
      // a misread garment / pattern / weight could not be fixed by a human.
      matcher: "/admin/textile-analyses/:id",
      method: "PATCH",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminUpdateTextileAnalysisSchema)),
      ],
    },
    {
      matcher: "/admin/designs/:id/consumption-logs",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostConsumptionLogReq))],
    },
    {
      /**
       * Correct one consumption log. There was no edit path at all — the
       * figure that decides stock deduction AND design cost could only ever be
       * added to, so a `per_piece` basis recorded where `total` was meant
       * stayed wrong by a multiple. Refuses a log already applied to stock.
       */
      matcher: "/admin/designs/:id/consumption-logs/:logId",
      method: "PATCH",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPatchConsumptionLogReq))],
    },
    {
      // Retire a duplicate. Same applied-to-stock refusal, same audit row.
      matcher: "/admin/designs/:id/consumption-logs/:logId",
      method: "DELETE",
      middlewares: [],
    },

    // #1531 — spec-driven capability inquiries.
    {
      matcher: "/admin/designs/:id/inquiries",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostDesignInquiryReq))],
    },

    {
      matcher: "/admin/designs/:id/inquiries/preview",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostDesignInquiryPreviewReq))],
    },

    {
      matcher: "/admin/designs/:id/inquiries/:inquiryId/close",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostCloseDesignInquiryReq))],
    },

    {
      matcher: "/admin/designs/:id/consumption-logs/commit",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostCommitConsumptionReq))],
    },

    // Consumption logs on production RUNS — the only capture path available to
    // a product-only run, which has no design to hang a log off (#1112/#938).

    {
      matcher: "/admin/production-runs/:id/consumption-logs",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostRunConsumptionLogReq))],
    },

    // #2322 — profit share on partner runs made with our material.
    {
      matcher: "/admin/production-runs/:id/profit-share",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SetProfitShareSchema))],
    },
    {
      matcher: "/admin/production-runs/:id/profit-share/sales",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(RecordSaleSchema))],
    },
    {
      matcher: "/admin/production-runs/:id/profit-share/settlements",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(RecordSettlementSchema))],
    },
    {
      matcher: "/admin/production-runs/:id/consumption-logs/commit",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostRunCommitConsumptionReq))],
    },

    // Energy rates

    {
      matcher: "/admin/energy-rates",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateEnergyRateReq))],
    },
    {
      matcher: "/admin/energy-rates/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateEnergyRateReq))],
    },
    // #2949 — carriers' contracted rate cards.
    {
      matcher: "/admin/carrier-rate-cards",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminSaveCarrierRateCardsReq))],
    },
    {
      matcher: "/admin/carrier-rate-cards/quote",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCarrierQuoteReq))],
    },

    //Task on Designs

    {
      matcher: "/admin/designs/:id/tasks",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostDesignTasksReq))],
    },
    // Must add queryParams stuff here
    {
      matcher: "/admin/designs/:id/tasks/:taskId",
      method: "GET",
      middlewares: [],
    },

    {
      matcher: "/admin/designs/:id/tasks/:taskId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPutDesignTaskReq))],
    },

    {
      matcher: "/admin/designs/:id/tasks/:taskId/assign",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostDesignTaskAssignReq))],
    },

    {
      matcher: "/admin/designs/auto",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateDesignLLMSchema))],
    },

    // Customer notification for designs
    {
      matcher: "/admin/designs/:id/notify-customer",
      method: "POST",
      middlewares: [],
    },

    // Media folder linking on designs
    {
      matcher: "/admin/designs/:id/link-media-folder",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/designs/:id/link-media-folder",
      method: "DELETE",
      middlewares: [],
    },

    // Image segmentation on designs (fal.ai BiRefNet)
    {
      matcher: "/admin/designs/:id/segment",
      method: "POST",
      bodyParser: { sizeLimit: "20mb" },
      middlewares: [validateAndTransformBody(wrapSchema(SegmentImageSchema))],
    },
    // Depth + normal map generation (fal.ai MiDaS)
    {
      matcher: "/admin/designs/:id/segment/depth",
      method: "POST",
      bodyParser: { sizeLimit: "20mb" },
      middlewares: [],
    },
    // Image proxy for external CDNs (avoids CORS)
    {
      matcher: "/admin/image-proxy",
      method: "GET",
      middlewares: [],
    },

    // Link designs to customer + convert to draft order
    // (default admin auth applies — see note at /admin/designs/:id)
    {
      matcher: "/admin/customers/:id/designs",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(LinkDesignsToCustomerSchema)),
      ],
    },
    {
      matcher: "/admin/customers/:id/designs",
      method: "DELETE",
      middlewares: [
        validateAndTransformBody(wrapSchema(LinkDesignsToCustomerSchema)),
      ],
    },
    {
      matcher: "/admin/customers/:id/design-order",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(CreateDesignOrderSchema)),
      ],
    },
    {
      matcher: "/admin/customers/:id/design-order/preview",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(CreateDesignOrderSchema)),
      ],
    },

    // PayU payment (called by storefront after redirect)
    {
      matcher: "/store/payu/complete",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/store/payu/refresh",
      method: "POST",
      middlewares: [],
    },
    // Store AI access fee endpoints
    {
      matcher: "/store/ai/accessfee",
      method: "POST",
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    {
      // A customer cancels their own unpaid, unshipped order (self-cancel.ts).
      matcher: "/store/orders/:id/cancel",
      method: "POST",
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    {
      matcher: "/store/ai/accessfee/confirm",
      method: "POST",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(AccessFeeConfirmSchema)),
      ],
    },

    // Public freight estimate for a bulk quantity (#1389). Scoped to a store
    // by the publishable key's sales channel — which IDENTIFIES the storefront
    // but does not protect the route: the key ships in the browser bundle. The
    // route is built to be cheap to hammer (manual options cost no carrier
    // call; calculated rates are cached per lane) rather than hard to reach.
    {
      matcher: "/store/shipping-estimate",
      method: "GET",
      middlewares: [
        validateAndTransformQuery(wrapSchema(StoreShippingEstimateSchema), {}),
      ],
    },
    {
      // Storefront delivery check — read-only carrier lookups, never a 500.
      matcher: "/store/delivery-check",
      method: "GET",
      middlewares: [
        validateAndTransformQuery(wrapSchema(StoreDeliveryCheckSchema), {}),
      ],
    },

    // Store AI endpoints
    {
      matcher: "/store/ai/search",
      method: "GET",
      // Public — no customer auth. Discovery should work for anonymous
      // visitors. GET with query-string params so the call is idempotent
      // and matches the SDK's `client.fetch(..., { query })` convention.
      middlewares: [
        validateAndTransformQuery(wrapSchema(StoreAiSearchSchema), {}),
      ],
    },
    {
      matcher: "/store/ai/chat",
      method: "POST",
      // Public — same reasoning as /store/ai/search. visitor_id in the
      // body is the join key; we don't gate on a customer session.
      //
      // #2543: rate-limited per visitor id + per IP (every turn is a paid
      // model call; numbers in lib/design-access/rate-limits.ts), and an
      // OPTIONAL customer session so a signed-in maker can reach the designs
      // linked to them. The limiter reads `visitor_id` from the parsed body,
      // so it runs after validation.
      middlewares: [
        validateAndTransformBody(wrapSchema(StoreAiChatSchema)),
        chatRateLimitMiddleware,
        optionalCustomer,
      ],
    },
    {
      matcher: "/store/ai/imagegen",
      method: "POST",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(StoreGenerateAiImageReqSchema)),
      ],
    },
    {
      matcher: "/store/ai/tryon",
      method: "POST",
      bodyParser: { sizeLimit: "20mb" },
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(StoreTryOnReqSchema)),
      ],
    },
    // Store upload presign — authenticated customers can get presigned URLs for design layer images
    {
      matcher: "/store/uploads/presign",
      method: "POST",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
      ],
    },
    // Store design create — allow larger bodies for thumbnail data URLs
    {
      matcher: "/store/custom/designs",
      method: "POST",
      bodyParser: { sizeLimit: "5mb" },
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
      ],
    },
    // Store design update
    {
      matcher: "/store/custom/designs/:id",
      method: "PUT",
      bodyParser: { sizeLimit: "5mb" },
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
      ],
    },
    // Store design endpoints - cost estimation and checkout
    {
      matcher: "/store/custom/designs/:id/estimate",
      method: "GET",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/store/custom/designs/:id/checkout",
      method: "POST",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
      ],
    },
    {
      // #1349: add a made-to-order line item, validated against the partner's
      // published production spec. Deliberately NOT customer-authenticated —
      // a guest cart is a cart, and requiring a login to configure a piece
      // would put the sign-up wall before the thing that motivates it.
      matcher: "/store/carts/:id/made-to-spec",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(StoreMadeToSpecReq))],
    },
    {
      // #2732: the buyer's "made to order, no change of mind" tick. Guest
      // carts too, like made-to-spec.
      matcher: "/store/carts/:id/made-to-order-terms",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(StoreMadeToOrderTermsReq))],
    },
    {
      // #2732: a buyer's damage / mismatch report with photos, within 7 days
      // of delivery. No login (the order id is the capability; the email must
      // match the order). Multipart: fields + photos[].
      matcher: "/store/orders/:id/delivery-claims",
      method: "POST",
      bodyParser: false,
      middlewares: [adaptMulter(upload.array("photos", 5))],
    },
    {
      matcher: "/admin/delivery-claims/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminResolveDeliveryClaimReq))],
    },
    {
      // #2732: record who referred a buyer (order.metadata.acquisition.reference).
      matcher: "/admin/orders/:id/source",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminOrderReferenceReq))],
    },
    // Task-Templates
    {
      matcher: "/admin/task-templates",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(taskTemplateSchema))],
    },
    {
      matcher: "/admin/task-templates/:id",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(updateTaskTemplateSchema))],
    },

    {
      matcher: "/admin/production-runs",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateProductionRunReq))],
    },
    {
      matcher: "/admin/production-runs/:id/approve",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminApproveProductionRunReq))],
    },
    {
      // Founder 2026-12-28 — steps for a run already with its maker.
      matcher: "/admin/production-runs/:id/add-steps",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAddRunStepsReq))],
    },
    {
      matcher: "/admin/production-runs/:id/send-to-production",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminSendProductionRunToProductionReq))],
    },
    {
      matcher: "/admin/production-runs/:id/cancel",
      method: "POST",
      // Admin routes get auth automatically via Medusa's admin route
      // loader — explicit authenticate("user", …) here only narrowed the
      // accepted auth modes to session + bearer, which blocked sk_*
      // (secret key) tooling like backfill scripts and the prod
      // operator CLI. Other production-run POST routes don't restrict
      // and accept sk_, so this one was the odd one out.
      middlewares: [validateAndTransformBody(wrapSchema(AdminCancelProductionRunReq))],
    },
    {
      matcher: "/admin/production-runs/:id/start-dispatch",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminStartDispatchProductionRunReq))],
    },
    {
      matcher: "/admin/production-runs/:id/resume-dispatch",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminResumeDispatchProductionRunReq))],
    },
    {
      matcher: "/admin/production-runs/:id/assign-partner",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAssignProductionRunPartnerReq))],
    },
    {
      matcher: "/admin/production-runs/:id/accept",
      method: "POST",
    },
    {
      matcher: "/admin/production-runs/:id/start",
      method: "POST",
    },
    {
      matcher: "/admin/production-runs/:id/finish",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminFinishProductionRunReq))],
    },
    {
      // Re-send parked runs to the partner they came from (batch).
      matcher: "/admin/production-runs/redispatch-parked",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminRedispatchParkedRunsReq))],
    },
    {
      /**
       * #1805 — review what completed runs produced, in bulk.
       *
       * A static segment beside `redispatch-parked`. Nothing shadows it: every
       * parameterised production-run matcher carries a second segment, so none
       * of them can read "approvals" as an id.
       */
      matcher: "/admin/production-runs/approvals",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminRunApprovalsReq))],
    },

    {
      matcher: "/admin/production-run-policy",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/production-run-policy",
      method: "PUT",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminUpdateProductionRunPolicySchema)),
      ],
    },

    // Website routes
    {
      matcher: "/admin/websites",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(websiteSchema))],
    },
    {
      matcher: "/admin/websites/:id",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(updateWebsiteSchema))],
    },
    {
      matcher: "/admin/websites/:id",
      method: "DELETE",
      middlewares: [],
    },
    // Website Pages routes
    {
      matcher: "/admin/websites/:id/pages",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(postPagesSchema))],
    },
    {
      matcher: "/admin/websites/:id/pages/:pageId",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(updatePageSchema))],
    },

    {
      matcher: "/admin/websites/:id/pages/:pageId/blocks",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(createBlocksSchema))],
    },

    {
      matcher: "/admin/websites/:id/pages/:pageId/blocks",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ReadBlocksQuerySchema), {})],
    },

    {
      matcher: "/admin/email-editor/products",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listEmailEditorProductsQuerySchema), {})],
    },

    {
      matcher: "/admin/websites/:id/pages/:pageId/blocks/:blockId",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(updateBlockSchema))],
    },

    {
      matcher: "/admin/websites/:id/pages/:pageId/blocks/:blockId",
      method: "DELETE",
      middlewares: [],
    },

    {
      matcher: "/admin/websites/:id/pages/:pageId",
      method: "DELETE",
      middlewares: [],
    },

    {
      matcher: "/admin/websites/:id/pages/:pageId/subs/:workflowId/confirm",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/websites/:id/pages/:pageId/subs",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SendBlogSubscriptionSchema))],
    },
    {
      matcher: "/admin/websites/:id/pages/:pageId/subs/test",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(TestBlogEmailSchema))],
    },
    {
      matcher: "/web/health",
      method: "GET",
      middlewares: [createCorsMiddleware()],
    },
    {
      matcher: "/web/website/:domain",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/web/website/:domain/subscribe",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(subscriptionSchema))],
    },
    {
      // A store's own sign-up box. Rate-limited per IP here; the per-store
      // ceiling is in the route, after the address resolves to a website.
      matcher: "/web/website/:domain/signup",
      method: "POST",
      middlewares: [
        signupRateLimitMiddleware,
        validateAndTransformBody(wrapSchema(websiteSignupSchema)),
      ],
    },
    {
      // Public unsubscribe — GET resolves the (masked) target for the confirm
      // page; POST performs the opt-out. Both validated inline in the route.
      matcher: "/web/website/:domain/unsubscribe",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/web/website/:domain/unsubscribe",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/web/website/:domain/forms/:handle",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(webSubmitFormResponseSchema))],
    },
    {
      matcher: "/web/website/:domain/forms/:handle/verify",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(webVerifyFormResponseSchema))],
    },
    {
      matcher: "/web/website/:domain/forms/:handle/schema",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/web/tour-visits/:token",
      method: "GET",
      middlewares: [createRateLimitMiddleware({ key: "tour-visit", max: 60 })],
    },
    {
      matcher: "/web/tour-visits/:token",
      method: "PATCH",
      middlewares: [
        createRateLimitMiddleware({ key: "tour-visit-write", max: 30 }),
        validateAndTransformBody(wrapSchema(WebSaveTourItinerarySchema)),
      ],
    },
    {
      matcher: "/web/guide-visits/:token",
      method: "GET",
      middlewares: [createRateLimitMiddleware({ key: "guide-visit", max: 120 })],
    },
    {
      // Public AWB tracking page backend. Per-IP limit stops AWB enumeration
      // and keeps a refresh-happy client from becoming carrier API calls (the
      // live answer is also cached 10 min per AWB in lib/public-tracking.ts).
      matcher: "/web/shipments/track/:awb",
      method: "GET",
      middlewares: [createRateLimitMiddleware({ key: "public-track", max: 60 })],
    },
    {
      matcher: "/web/tour-visits/:token/share",
      method: "POST",
      middlewares: [createRateLimitMiddleware({ key: "share-mint", max: 10 })],
    },
    {
      matcher: "/web/tour-visits/:token/share/:share_token",
      method: "DELETE",
      middlewares: [createRateLimitMiddleware({ key: "share-revoke", max: 30 })],
    },

    // Raw Materials Categories API
    {
      matcher: "/admin/categories/rawmaterials",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ReadRawMaterialCategoriesSchema), {})],
    },
    {
      matcher: "/admin/categories/rawmaterials",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateMaterialTypeSchema))],
    },

    {
      matcher: "/admin/inventory-items/raw-materials",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListInventoryItemRawMaterialsQuerySchema), {})],
    },

    // #1662 — the whole pickable catalog, not just raw-material-linked items.
    {
      matcher: "/admin/inventory-items/catalog",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListInventoryCatalogQuerySchema), {})],
    },

    // Bulk Import Inventory
    {
      matcher: "/admin/inventory-items/bulk-import",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(BulkImportSchema))],
    },

    {
      matcher: "/admin/social-platforms",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SocialPlatformSchema))],
    },

    {
      matcher: "/admin/social-platforms/whatsapp/connect",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(ConnectWhatsAppSchema))],
    },

    {
      matcher: "/admin/social-posts",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SocialPostSchema))],
    },

    {
      matcher: "/admin/social-posts/:socialPostId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateSocialPostSchema))],
    },

    {
      matcher: "/admin/social-platforms/:socialPlatformId",
      method: ["POST", "PUT"],
      middlewares: [validateAndTransformBody(wrapSchema(UpdateSocialPlatformSchema))],
    },

    {
      matcher: "/admin/social-platforms",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listSocialPlatformsQuerySchema), {})],
    },

    // ── Deployment accounts (rotatable storefront hosting accounts, #884 S4) ──
    {
      matcher: "/admin/deployment-accounts",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateDeploymentAccountSchema))],
    },
    {
      matcher: "/admin/deployment-accounts",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListDeploymentAccountsQuerySchema), {})],
    },
    {
      matcher: "/admin/deployment-accounts/:id",
      method: ["POST", "PUT"],
      middlewares: [validateAndTransformBody(wrapSchema(UpdateDeploymentAccountSchema))],
    },
    {
      matcher: "/admin/social-posts",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listSocialPostsQuerySchema), {})],
    },
    {
      matcher: "/admin/social-posts/:id/publish",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(PublishSocialPostSchema))],
    },
    {
      matcher: "/admin/socials/accounts",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(GetAccountsSchema), {})],
    },
    // Publishing Campaigns routes
    {
      matcher: "/admin/publishing-campaigns",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListPublishingCampaignsQuerySchema), {})],
    },
    {
      matcher: "/admin/publishing-campaigns",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreatePublishingCampaignSchema))],
    },
    {
      matcher: "/admin/publishing-campaigns/:id",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/publishing-campaigns/:id",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(UpdatePublishingCampaignSchema))],
    },
    {
      matcher: "/admin/publishing-campaigns/:id",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/publishing-campaigns/:id/start",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/publishing-campaigns/:id/pause",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/publishing-campaigns/:id/cancel",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/publishing-campaigns/:id/preview",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/publishing-campaigns/:id/retry-item",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(RetryItemSchema))],
    },
    {
      matcher: "/admin/publishing-campaigns/:id/retry-all",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/users/:id/suspend",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/persons/:id/geocode-addresses",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/persons/geocode-addresses/:transaction_id/confirm",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(ConfirmBody))],
    },
    {
      matcher: "/web/persons",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(listPublicPersonsQuerySchema), {})],
    },
    {
      matcher: "/web/persons/:id/contact",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(personContactRequestSchema))],
    },
    {
      matcher: "/admin/products/:id/hang-tag",
      method: "GET",
      middlewares: [],
    },
    {
      // #1346: the admin mirror of the partner production-spec write. Shares
      // the partner request schema deliberately — two copies of the shape a
      // spec may take is one edit from the surfaces disagreeing about what a
      // valid spec is, and the workflow behind both is already the single
      // place that knows the weave ranges.
      matcher: "/admin/products/:id/spec",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(PartnerProductSpecReq)),
      ],
    },
    {
      matcher: "/admin/products/:id/linkDesign",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkDesignValidator))],
    },
    {
      matcher: "/admin/products/:id/unlinkDesign",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UnlinkDesignValidator))],
    },
    // People and Design Link
    {
      matcher: "/admin/products/:id/linkPerson",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkPersonValidator))],
    },
    {
      matcher: "/admin/products/:id/unlinkPerson",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UnlinkPersonValidator))],
    },
    {
      matcher: "/admin/products/:id/generateDescription",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(GenerateDescriptionValidator))],
    },
    // Store management APIs

    {
      matcher: "/admin/stores",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(createStoreSchema))],
    },
    // Store disable/enable — flip the store's default sales channel `is_disabled`.
    {
      matcher: "/admin/stores/:id/disable",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/stores/:id/enable",
      method: "POST",
      middlewares: [],
    },
    // Email Templates 
    {
      matcher: "/admin/email-templates",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(EmailTemplateSchema))],
    },
    {
      matcher: "/admin/email-templates",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(EmailTemplateQueryParams), {})],
    },
    // Notifications (custom listing endpoint to avoid overriding core /admin/notifications)
    {
      matcher: "/admin/notifications/custom",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminNotificationsQueryParams), {})],
    },
    {
      matcher: "/admin/email-templates/:id",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(EmailTemplateQueryParams), {})],
    },
    {
      matcher: "/admin/email-templates/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateEmailTemplateSchema))],
    },
    {
      matcher: "/admin/agreements",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateAgreementSchema))],
    },
    {
      matcher: "/admin/agreements/:id",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/agreements/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateAgreementSchema))],
    },
    // Forms
    {
      matcher: "/admin/forms",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateFormSchema))],
    },
    {
      matcher: "/admin/forms",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AdminListFormsQuerySchema), {})],
    },
    {
      matcher: "/admin/forms/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateFormSchema))],
    },
    {
      matcher: "/admin/forms/:id",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/forms/:id/fields",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminSetFormFieldsSchema))],
    },
    {
      matcher: "/admin/forms/:id/responses",
      method: "GET",
      middlewares: [
        validateAndTransformQuery(wrapSchema(AdminListFormResponsesQuerySchema), {}),
      ],
    },
    {
      matcher: "/admin/forms/:id/responses/delete",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminFormResponsesBatchSchema))],
    },
    {
      matcher: "/admin/forms/:id/responses/restore",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminFormResponsesBatchSchema))],
    },
    {
      matcher: "/admin/forms/:id/responses/:response_id",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/forms/:id/import-tour-bookings",
      method: "POST",
      bodyParser: false,
      middlewares: [maybeMulterArray("file")],
    },
    {
      matcher: "/admin/persons/:id/agreements/send",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminSendPersonAgreementReq))],
    },
    {
      matcher: "/admin/designs/:id/partner",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(LinkDesignPartnerSchema))],
    },
    {
      matcher: "/admin/designs/:id/production-runs",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminCreateDesignProductionRunSchema)),
      ],
    },
    {
      matcher: "/admin/designs/recreate-production-run",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminRecreateProductionRunSchema)),
      ],
    },
    // Design components (bundling)
    {
      matcher: "/admin/designs/:id/components",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/designs/:id/components",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/designs/:id/components/:componentId",
      method: "PATCH",
      middlewares: [],
    },
    {
      matcher: "/admin/designs/:id/components/:componentId",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/designs/:id/used-in",
      method: "GET",
      middlewares: [],
    },
    // Design revisions
    {
      matcher: "/admin/designs/:id/revise",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(ReviseDesignSchema))],
    },
    {
      matcher: "/admin/designs/:id/revisions",
      method: "GET",
      middlewares: [],
    },
    // Designer-invite accept (#1113 S1) — PUBLIC (token IS the auth, like
    // /partners/wa-auth). CORS is inherited from the /partners* catch-all; no
    // partner session yet, so only body validation runs here.
    {
      matcher: "/partners/designer-invites/:token/accept",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AcceptDesignerInviteSchema))],
    },

    /**
     * #1531 slice 2 — the partner's half of a design inquiry.
     *
     * 🔴 Every one of these authenticates and then re-derives the partner from
     * the auth context inside the handler. `partner_id` is in NO schema below:
     * a partner able to name the partner they answer as could answer as a
     * competitor, and these are competing bids on one design.
     */
    {
      matcher: "/partners/inquiries",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(PartnerListInquiriesQuery), {}),
      ],
    },
    {
      matcher: "/partners/inquiries/:inquiryId",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inquiries/:inquiryId/answers",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPostInquiryAnswersReq)),
      ],
    },
    {
      matcher: "/partners/inquiries/:inquiryId/submit",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPostInquirySubmitReq)),
      ],
    },
    // Founder 2026-12-31 — a maker offers a fabric of their own; JYT verifies it first.
    {
      matcher: "/partners/inquiries/:inquiryId/fabric-offer",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerOfferFabricReq))],
    },
    {
      matcher: "/partners/inquiries/:inquiryId/fabric-offer",
      method: "DELETE",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/admin/maker-fabrics",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(adminListMakerFabricsQuerySchema), {})],
    },
    {
      matcher: "/admin/maker-fabrics/:id/decision",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(adminDecideMakerFabricSchema))],
    },
    // #2753 S2c — a producer asks makers to price their design.
    {
      matcher: "/partners/designs/:designId/estimate-requests",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateEstimateRequestReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/estimate-requests",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // What one piece costs (founder 2026-12-30).
    {
      matcher: "/partners/designs/:designId/cost-plan",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // One size added to a design; nothing already there is replaced.
    {
      matcher: "/partners/designs/:designId/sizes",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerAddDesignSizeReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/estimate-requests/:requestId/courier-estimate",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/designs/:designId/plan",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    // One price for the finished design: fabric and making (founder 2026-12-29).
    {
      matcher: "/partners/designs/:designId/finished-price",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // #2947 — several stages sent together from one form. NOT under
    // /estimate-requests/…: the `:requestId` matcher below would also match it
    // and run the amend validator on this body.
    {
      matcher: "/partners/designs/:designId/estimate-request-batch",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateEstimateRequestBatchReq)),
      ],
    },
    // #2947 — fill in what a sent request left out (before any maker prices it).
    {
      matcher: "/partners/designs/:designId/estimate-requests/:requestId",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerAmendEstimateRequestReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/estimate-requests/:requestId/accept",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerAcceptEstimateReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/estimate-requests/:requestId/cancel",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCancelEstimateRequestReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/estimate-requests/:requestId/sample-decision",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerDecideSampleReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/estimate-requests/:requestId/fabric",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPickSampleFabricReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/estimate-requests/:requestId/inspection",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/designs/:designId/estimate-requests/:requestId/inspection",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerSetInspectionReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/inspection-price",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerInspectionPriceReq)),
      ],
    },
    // JYT staff send a producer's request for them.
    {
      matcher: "/admin/partners/:id/designs/:designId/estimate-requests",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(StaffCreateEstimateRequestReq))],
    },
    {
      matcher: "/admin/partners/:id/designs/:designId/estimate-requests/:requestId/pattern-fee",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(StaffSetPatternFeeReq))],
    },
    {
      matcher: "/partners/designs/:designId/estimate-requests/:requestId/withdraw",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },

    // The durable capability library the wizard's photo step deposits into.
    {
      matcher: "/partners/capabilities",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(PartnerListCapabilitySamplesQuery), {}),
      ],
    },
    {
      matcher: "/partners/capabilities",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPostCapabilitySampleReq)),
      ],
    },
    // #2753 S2b — a producer finds a maker (producer plan; opt-in makers only).
    // Recipes: ordered chains of partner MCP tool calls an assistant follows.
    // Static reads, the same for every partner.
    {
      matcher: "/partners/recipes",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/recipes/:name",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/makers",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(PartnerSearchMakersQuery), {}),
      ],
    },
    {
      matcher: "/partners/makers/:makerId",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // #2753 S2a — a maker keeps their own rate card + samples + opt-in.
    {
      matcher: "/partners/capabilities/rates",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(PartnerListCapabilityRatesQuery), {}),
      ],
    },
    {
      matcher: "/partners/capabilities/rates",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateCapabilityRateReq)),
      ],
    },
    {
      matcher: "/partners/capabilities/rates/:rateId",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateCapabilityRateReq)),
      ],
    },
    {
      matcher: "/partners/capabilities/rates/:rateId",
      method: "DELETE",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/capabilities/samples/:sampleId",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateCapabilitySampleReq)),
      ],
    },
    {
      matcher: "/partners/capabilities/samples/:sampleId",
      method: "DELETE",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/capabilities/settings",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/capabilities/settings",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCapabilitySettingsReq)),
      ],
    },

    // #3062 slice 4 — a dedicated store's production on JYT. Thin routes that
    // forward over the link; they answer 404 off a store or for anyone but the
    // store's own partner (assertStoreProducer). JYT validates the bodies.
    // Not "/partners/production*": that would also catch /partners/production-runs.
    // Two literal entries, not a .map(): partner-routes-authenticated reads this file as text.
    {
      matcher: "/partners/production",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/production/*",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // Partner Designs APIs
    {
      matcher: "/partners/designs",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(wrapSchema(listDesignsQuerySchema), {}),
      ],
    },
    {
      matcher: "/partners/designs",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateDesignReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/designs/:designId",
      method: "PUT",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateDesignReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId",
      method: "DELETE",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // Roadmap #6 Phase 2 — design ↔ inventory BOM (partner)
      matcher: "/partners/designs/:designId/inventory",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPostDesignInventoryReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/inventory",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/designs/:designId/inventory/:inventoryLinkId",
      method: "PATCH",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPatchDesignInventoryLinkReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/inventory/delink",
      method: "DELETE",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerDeleteDesignInventoryReq)),
      ],
    },
    {
      // Roadmap #6 Phase 3 — partner cost estimation
      matcher: "/partners/designs/:designId/recalculate-cost",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // #1113 S2 — partner moodboard generate (brief-as-cards). Owner OR
      // assigned partner (the invited designer); guard is in the route.
      matcher: "/partners/designs/:designId/moodboard/generate",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      /**
       * #2228 — the moodboard image proxy. Same per-route auth rule as every
       * sibling; without this entry the route is dead exactly as seed was.
       */
      matcher: "/partners/designs/:designId/moodboard/image",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      /**
       * 🔴 #2229 — the seed route had NO auth entry, so it was DEAD.
       *
       * Authentication here is per-route: `/partners*` carries only CORS and
       * locale. Every sibling declares `authenticate("partner", …)` — generate,
       * blocks, the boards list, the scene PUT — and this one did not, so
       * `req.auth_context` was never populated and
       * `assertPartnerCanAuthorDesign` rejected every caller with "Partner
       * authentication required". It failed closed, so it was a dead route
       * rather than an open one.
       *
       * This is what #2229 could not account for. The confusing part was the
       * OTHER answer it sometimes gave — a 200 with `{ moodboard: null }` —
       * which came from a dev server left in a half-reloaded state by a failed
       * rebind, not from this code.
       */
      matcher: "/partners/designs/:designId/moodboard/seed",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      /**
       * #2017 — the admin's board save. A scene is large; without this the
       * default body limit rejects a real board and the failure looks like a
       * save bug rather than a limit. Mirrors the partner PUT's 20mb.
       */
      matcher: "/admin/designs/:id/moodboards",
      method: "POST",
      bodyParser: { sizeLimit: "20mb" },
      middlewares: [],
    },
    {
      /**
       * #2017 — the design's boards, split into the caller's own (editable)
       * and everyone else's (read-only).
       *
       * ⚠️ Registered here because a partner route 401s until this file names
       * it — `/partners*` above only attaches CORS and locale, not auth. Neither
       * tsc nor the test suite says a word about the omission.
       */
      matcher: "/partners/designs/:designId/moodboards",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // #1113 Feature A — insert-block palette: list drop-in blocks.
      matcher: "/partners/designs/:designId/moodboard/blocks",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // #1113 Feature A — build one drop-in block from the design's data.
      matcher: "/partners/designs/:designId/moodboard/blocks",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // #1113 Feature B — construction catalog for the categorized picker.
      matcher: "/partners/designs/:designId/construction-techniques",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // #1113 Feature B — list the design's construction details.
      matcher: "/partners/designs/:designId/construction-details",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // #1113 Feature B — add a construction detail (author-scoped guard).
      matcher: "/partners/designs/:designId/construction-details",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // #1113 Feature B — delete a construction detail.
      matcher: "/partners/designs/:designId/construction-details/:detailId",
      method: "DELETE",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // #1113 S3 — partner saves the moodboard scene edited on the canvas.
      // Owner OR assigned designer (author-scoped guard in the route), scoped
      // to just the `moodboard` column.
      matcher: "/partners/designs/:designId/moodboard",
      method: "PUT",
      bodyParser: { sizeLimit: "20mb" },
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(SavePartnerMoodboardSchema)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/cost",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // Roadmap #6 — partner design revision lineage (mirrors GET /admin/designs/:id/revisions)
      matcher: "/partners/designs/:designId/revisions",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // Roadmap #6 — partner design "used-in" (mirrors GET /admin/designs/:id/used-in)
      matcher: "/partners/designs/:designId/used-in",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // Roadmap #6 — partner design "components" / BOM children (mirrors GET /admin/designs/:id/components)
      matcher: "/partners/designs/:designId/components",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // Roadmap #6 — partner design "tasks" read (mirrors GET /admin/designs/:id/tasks)
      matcher: "/partners/designs/:designId/tasks",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // Roadmap #6/#337 — partner creates tasks on their OWN design (mirrors
      // POST /admin/designs/:id/tasks, createTasksFromTemplatesWorkflow).
      // Ownership-guarded; no assignee/external side-effects in the handler.
      matcher: "/partners/designs/:designId/tasks",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPostDesignTasksReq)),
      ],
    },
    {
      // Roadmap #6/#337 — partner image segmentation (mirrors POST
      // /admin/designs/:id/segment, fal.ai BiRefNet). Ownership-guarded +
      // quota-metered (image_segment soft-paywall) in the handler.
      matcher: "/partners/designs/:designId/segment",
      method: "POST",
      bodyParser: { sizeLimit: "20mb" },
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(SegmentImageSchema)),
      ],
    },
    {
      // Roadmap #6/#337 — partner depth/normal-map estimation (mirrors POST
      // /admin/designs/:id/segment/depth, fal.ai MiDaS). Ownership-guarded +
      // quota-metered (image_depth soft-paywall) in the handler.
      matcher: "/partners/designs/:designId/segment/depth",
      method: "POST",
      bodyParser: { sizeLimit: "20mb" },
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(DepthImageSchema)),
      ],
    },
    {
      // Roadmap #6/#337 — partner revises their OWN design (mirrors POST
      // /admin/designs/:id/revise). Ownership-guarded + revisable-status
      // pre-check in the handler; reviseDesignWorkflow re-links the partner
      // to the new revision so it stays partner-owned & isolated.
      matcher: "/partners/designs/:designId/revise",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerReviseDesignSchema)),
      ],
    },
    {
      // Roadmap #604 slice C — partner reads the brief of their OWN design
      // (mirrors GET /admin/designs/:id/brief). Ownership-guarded in handler.
      matcher: "/partners/designs/:designId/brief",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      // Roadmap #604 slice C — partner full-replaces the brief of their OWN
      // design (mirrors POST /admin/designs/:id/brief). Ownership-guarded.
      matcher: "/partners/designs/:designId/brief",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerDesignBriefSchema)),
      ],
    },
    {
      // Roadmap #604 slice C — partner partial-updates the brief of their OWN
      // design (mirrors PUT /admin/designs/:id/brief). Ownership-guarded.
      matcher: "/partners/designs/:designId/brief",
      method: "PUT",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateDesignBriefSchema)),
      ],
    },
    // Founder 2026-12-28 — partner-scoped task templates (production steps).
    {
      matcher: "/partners/task-templates",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/task-templates",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateTaskTemplateReq)),
      ],
    },
    {
      matcher: "/partners/task-templates/:id",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/task-templates/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateTaskTemplateReq)),
      ],
    },
    {
      matcher: "/partners/task-templates/:id",
      method: "DELETE",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      // Roadmap #6 Phase 4 — partner-originated (self-approved) runs
      matcher: "/partners/designs/:designId/production-runs",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateProductionRunReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/consumption-logs",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerPostConsumptionLogReq)),
      ],
    },
    {
      matcher: "/partners/designs/:designId/consumption-logs",
      method: "GET",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/designs/:designId/media",
      method: "POST",
      bodyParser: false,
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        maybeMulterArray("files"),
      ],
    },
    {
      matcher: "/partners/designs/:designId/media/attach",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        // JSON body is handled by default express.json; no multer needed here
      ],
    },
    // Partner AI — image description (Qwen vision via SocialPlatform)
    {
      matcher: "/partners/ai/describe-image",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/ai/usage",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner file uploads (product images, etc.)
    {
      matcher: "/partners/uploads",
      method: "POST",
      bodyParser: false,
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        adaptMulter(upload.array("files")),
      ],
    },
    // Partner multipart upload endpoints (bypass Netlify 8MB limit)
    {
      matcher: "/partners/medias/uploads/initiate",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/medias/uploads/parts",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/medias/uploads/complete",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // #3062 slice 6 — full inventory scoped to the partner (see lib/partner-inventory-scope.ts).
    {
      matcher: "/partners/inventory/items",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/items",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerInventoryItemCreate))],
    },
    {
      matcher: "/partners/inventory/items/:id",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/items/:id",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerInventoryItemUpdate))],
    },
    {
      matcher: "/partners/inventory/items/:id",
      method: "DELETE",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/items/:id/location-levels",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/items/:id/location-levels",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerLocationLevelCreate))],
    },
    {
      matcher: "/partners/inventory/items/:id/location-levels/batch",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerLocationLevelsBatch))],
    },
    {
      matcher: "/partners/inventory/items/:id/location-levels/:locationId",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerLocationLevelUpdate))],
    },
    {
      matcher: "/partners/inventory/items/:id/location-levels/:locationId",
      method: "DELETE",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/items/:id/location-levels/:locationId/adjust",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerLevelAdjust))],
    },
    {
      matcher: "/partners/inventory/adjustments",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/reservations",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/reservations",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerReservationCreate))],
    },
    {
      matcher: "/partners/inventory/reservations/:id",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/reservations/:id",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerReservationUpdate))],
    },
    {
      matcher: "/partners/inventory/reservations/:id",
      method: "DELETE",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/stock-locations",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/stock-locations/:id",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/inventory/stock-locations/:id",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerStockLocationUpdate))],
    },
    // #3062 slice 7 — store visitor analytics (aggregates, scoped; see lib/partner-analytics.ts).
    {
      matcher: "/partners/analytics/overview",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/analytics/timeseries",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/analytics/top-pages",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/analytics/top-products",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/analytics/sources",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/analytics/countries",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/analytics/devices",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // #3062 slice 5 — partner media library (scoped to the caller; see lib/partner-media.ts).
    {
      matcher: "/partners/media",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/media",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerMediaCreate))],
    },
    {
      matcher: "/partners/media/:id",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/media/:id",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerMediaUpdate))],
    },
    {
      matcher: "/partners/media/:id",
      method: "DELETE",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/media/:id/move",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerMediaMove))],
    },
    {
      matcher: "/partners/media/:id/attach",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerMediaAttach))],
    },
    {
      matcher: "/partners/media/:id/detach",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerMediaDetach))],
    },
    {
      matcher: "/partners/media-folders",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/media-folders",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerMediaFolderCreate))],
    },
    {
      matcher: "/partners/media-folders/:folderId",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/media-folders/:folderId",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"]), validateAndTransformBody(wrapSchema(PartnerMediaFolderUpdate))],
    },
    {
      matcher: "/partners/media-folders/:folderId",
      method: "DELETE",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // #2909 S2 — album reviews for the signed-in partner (the apps).
    {
      matcher: "/partners/album-review-links",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/album-review-links/:linkId",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/album-review-links/:linkId/cards",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerSaveAlbumReviewCardSchema)),
      ],
    },
    // Partner shared folders endpoints
    {
      matcher: "/partners/shared-folders",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/shared-folders/:folderId",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/shared-folders/:folderId/upload",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/shared-folders/:folderId/media/:mediaId",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/shared-folders/:folderId/media/:mediaId/comments",
      method: ["GET", "POST"],
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // Partner draft orders: a seller builds an order for a buyer by hand,
    // converts it, then takes payment (#2717 follow-up).
    {
      matcher: "/partners/draft-orders",
      method: "GET",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/draft-orders",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreateDraftOrderReq)),
      ],
    },
    {
      matcher: "/partners/draft-orders/:id",
      method: ["GET", "DELETE"],
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/draft-orders/:id",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateDraftOrderReq)),
      ],
    },
    {
      matcher: "/partners/draft-orders/:id/items",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerEditDraftItemsReq)),
      ],
    },
    {
      matcher: "/partners/draft-orders/:id/convert",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/orders/:id/payment-link",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerOrderMoneyActionReq)),
      ],
    },
    {
      matcher: "/partners/orders/:id/mark-paid",
      method: "POST",
      middlewares: [
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerOrderMoneyActionReq)),
      ],
    },
    // Partner customer endpoints
    {
      matcher: "/partners/customers",
      method: ["GET", "POST"],
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/customers/:id",
      method: ["GET", "POST", "DELETE"],
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/customers/:id/addresses",
      method: ["GET", "POST"],
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/customers/:id/addresses/:addressId",
      method: ["GET", "POST", "DELETE"],
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/customers/:id/customer-groups",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // Partner customer group endpoints
    {
      matcher: "/partners/customer-groups",
      method: ["GET", "POST"],
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/customer-groups/:id",
      method: ["GET", "POST", "DELETE"],
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/customer-groups/:id/customers",
      method: "POST",
      middlewares: [authenticate("partner", ["session", "bearer"])],
    },
    // Partner B2B quotes (#1389 S3). The buyer half lives at
    // /store/b2b/quotes/:token and is deliberately unauthenticated — the token
    // IS the credential.
    {
      matcher: "/partners/quotes",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/quotes",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerMintQuoteReq)),
      ],
    },
    // The readiness preflight (#1445). Registered BEFORE /partners/quotes/:id
    // so "readiness" is never matched as a quote id.
    {
      matcher: "/partners/quotes/readiness",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(QuoteReadinessReq)),
      ],
    },
    // The design picker (#1486). Registered BEFORE /partners/quotes/:id, for
    // the same reason `readiness` is: a static segment that lands after the
    // parameterised route is matched as a quote id and 404s.
    {
      matcher: "/partners/quotes/designs",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    /**
     * Minting the made-to-order variant a custom design is quoted through.
     *
     * 🔴 Named explicitly, and it has to be. The `/partners/*` wildcard entry
     * carries CORS and locale only — authentication is per-route on this
     * surface — so a route missing from this list authenticates nobody,
     * `getPartnerFromAuthContext` finds no partner and every call 401s. Both
     * `tsc` and a green test suite are silent about it (#1571).
     */
    {
      matcher: "/partners/quotes/designs/:designId/variant",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        /**
         * 🔴 Without this the route reads NOTHING. `req.validatedBody` is
         * populated by this middleware and by nothing else, so the client's
         * JSON sat in `req.body` unread and every pick answered
         * "currency_code is required" — a message that was true about the
         * requirement and wrong about the cause.
         */
        validateAndTransformBody(wrapSchema(MintDesignVariantReq)),
      ],
    },
    // Admin quotes (#1389 S5). Same capability as the partner surface, but the
    // owning partner must be named — an admin has none of their own.
    {
      matcher: "/admin/quotes",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminMintQuoteReq))],
    },
    /**
     * Draft quotes (#1446).
     *
     * 🔴 Registered BEFORE `/admin/quotes/:id`, like `readiness` and `designs`
     * above it. This file's ordering IS the contract: a static segment landing
     * after the parameterised one is matched as an id called "drafts", and the
     * body arrives unvalidated.
     */
    /**
     * Quote briefs (#2608 S1). The buyer half is /store/b2b/briefs/:token,
     * unauthenticated like a quote: the token is the credential.
     */
    {
      matcher: "/admin/quote-briefs",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateQuoteBriefReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/open",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminOpenQuoteBriefReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/quote",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminMakeBriefQuoteReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/options/:optionId/parts",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAddQuoteBriefPartReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/parts/:partId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateQuoteBriefPartReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/options/:optionId/steps",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAddQuoteBriefStepReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/options/:optionId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateQuoteBriefOptionReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/steps/:stepId/choices",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAddQuoteBriefChoiceReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/steps/:stepId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateQuoteBriefStepReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/questions",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAddQuoteBriefQuestionReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/questions/:questionId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateQuoteBriefQuestionReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/choices/:choiceId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateQuoteBriefChoiceReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id/updates",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminPostQuoteBriefUpdateReq))],
    },
    {
      matcher: "/admin/quote-briefs/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateQuoteBriefReq))],
    },
    /**
     * Producer enquiries (#2856). Admin auth comes from the /admin/* default;
     * only the bodies need naming.
     */
    {
      matcher: "/admin/quote-enquiries",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateQuoteEnquiryReq))],
    },
    {
      matcher: "/admin/quote-enquiries/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateQuoteEnquiryReq))],
    },
    {
      matcher: "/admin/quote-enquiries/:id/payment-link",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminEnquiryPaymentLinkReq))],
    },
    /**
     * Buying requests from a partner's shop (#2984). Public: the shop's key
     * says whose shop, the buyer's token whose request. The deposit is the
     * main filter; the limits stop one address from filling the table. They
     * are wide because every buyer of a shop reaches us through the shop's
     * own server, which may count as one address.
     */
    {
      matcher: "/store/b2b/buying-requests",
      method: "POST",
      middlewares: [
        createRateLimitMiddleware({ key: "buying-request", windowMs: 10 * 60_000, max: 30 }),
        validateAndTransformBody(wrapSchema(StoreCreateBuyingRequest)),
      ],
    },
    /**
     * A buyer's own price on a quote (#2984). The limit is per address and
     * says nothing about the quote: a limit per quote would tell the shop,
     * who has the link too, that somebody else already asked.
     */
    {
      matcher: "/store/b2b/quotes/:token/price-ask",
      method: "POST",
      middlewares: [
        createRateLimitMiddleware({ key: "price-ask", windowMs: 10 * 60_000, max: 20 }),
        validateAndTransformBody(wrapSchema(PriceAskShape)),
      ],
    },
    {
      matcher: "/store/b2b/quotes/:token/price-ask",
      method: "GET",
      middlewares: [createRateLimitMiddleware({ key: "price-ask-read", max: 300 })],
    },
    {
      matcher: "/admin/price-asks/:id/revise",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminRevisePriceAskReq))],
    },
    {
      matcher: "/admin/price-asks/:id/ask-shop",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAskShopReq))],
    },
    {
      matcher: "/admin/price-asks/:id/answer",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminAnswerPriceAskReq))],
    },
    {
      matcher: "/store/b2b/buying-requests/deposit",
      method: "POST",
      middlewares: [
        createRateLimitMiddleware({ key: "buying-request-deposit", windowMs: 10 * 60_000, max: 600 }),
        validateAndTransformBody(wrapSchema(StoreBuyingRequestDeposit)),
      ],
    },
    {
      matcher: "/store/b2b/buying-requests/:token/files",
      method: "POST",
      bodyParser: { sizeLimit: "15mb" },
      middlewares: [
        createRateLimitMiddleware({ key: "buying-request-files", windowMs: 10 * 60_000, max: 300 }),
        validateAndTransformBody(wrapSchema(StoreBuyingRequestFile)),
      ],
    },
    {
      matcher: "/store/b2b/buying-requests/:token",
      method: "GET",
      middlewares: [createRateLimitMiddleware({ key: "buying-request-status", max: 300 })],
    },
    {
      matcher: "/partners/b2b-request-settings",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/b2b-request-settings",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerB2bRequestSettings)),
      ],
    },
    {
      // Artwork upload: base64 JSON, so the body limit is raised for THIS route
      // only (10 MB file ≈ 13.4 MB base64).
      matcher: "/store/b2b/briefs/:token/files",
      method: "POST",
      bodyParser: { sizeLimit: "15mb" },
      middlewares: [validateAndTransformBody(wrapSchema(StoreBriefFileReq))],
    },
    {
      matcher: "/store/b2b/briefs/:token",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(StoreSubmitQuoteBriefReq))],
    },
    {
      matcher: "/admin/quotes/drafts",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminCreateQuoteDraftReq))],
    },
    {
      matcher: "/admin/quotes/drafts/:id",
      method: "PATCH",
      middlewares: [validateAndTransformBody(wrapSchema(AdminUpdateQuoteDraftReq))],
    },
    {
      matcher: "/admin/quotes/drafts/:id/mint",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdminMintQuoteDraftReq as any))],
    },
    {
      matcher: "/admin/quotes/readiness",
      method: "POST",
      middlewares: [
        validateAndTransformBody(wrapSchema(AdminQuoteReadinessReq)),
      ],
    },
    /**
     * The admin twin of the made-to-order mint. No auth entry needed — the
     * /admin surface authenticates globally, unlike /partners — but the body
     * validator is NOT optional: an empty middleware list leaves
     * `req.validatedBody` undefined and the route reads nothing.
     */
    {
      matcher: "/admin/quotes/designs/:designId/variant",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(MintDesignVariantReq))],
    },
    // An admin corrects any quote in place, before acceptance. Same body as the
    // partner surface — the refusals live in `adjustQuote` so they cannot drift.
    {
      matcher: "/admin/quotes/:id/adjust",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(AdjustQuoteReq))],
    },
    // A partner withdraws their own quote (#1517). Registered BEFORE
    // /partners/quotes/:id for the same reason `readiness` and `designs` are:
    // this file's ordering is the contract, and a route that lands after the
    // parameterised one is a support ticket waiting to be filed.
    //
    // No body validator: the route reads none, exactly as the admin twin does.
    {
      matcher: "/partners/quotes/:id/revoke",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // A partner corrects their own quote in place, before acceptance.
    // Registered BEFORE /partners/quotes/:id for the same ordering reason as
    // revoke above — this file's order is the contract.
    {
      matcher: "/partners/quotes/:id/adjust",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(AdjustQuoteReq)),
      ],
    },
    {
      matcher: "/partners/quotes/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // #2942 — what this partner does (producer / maker / own store), for
    // every contextual screen in the portal and the apps.
    {
      matcher: "/partners/role-signals",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Producer enquiries (#2856). Every route named explicitly — the /partners/*
    // wildcard authenticates nobody. The nested routes come BEFORE /:id.
    {
      matcher: "/partners/enquiries",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/enquiries/:id/decline",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/enquiries/:id/quotes/:quoteId/accept",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerAcceptEnquiryQuoteReq)),
      ],
    },
    {
      matcher: "/partners/enquiries/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/enquiries/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdateEnquiryReq)),
      ],
    },
    // Partner price list endpoints (#1405). Unlike customer-groups above,
    // every write body is validated — a price list carries money and the rule
    // that decides whose money it is.
    // Partner coupons. Mirrors the admin promotion routes so the same screens
    // work; every handler scopes to the partner's own coupons and every coupon
    // is fenced to the partner's own store (lib/partner-promotions.ts).
    // #3014 — the partner's own yes/no to JYT's coupons working in their store.
    {
      matcher: "/partners/coupon-settings",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/coupon-settings",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(UpdatePartnerCouponSettings)),
      ],
    },
    // Scoped store credit (2026-12-23): a partner gives credit for their own
    // store, lists and cancels what they gave, and says whether their store
    // accepts JYT's network credit.
    {
      matcher: "/partners/store-credits",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/store-credits",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerGiveStoreCreditSchema)),
      ],
    },
    {
      matcher: "/partners/store-credits/:id/void",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(voidStoreCreditSchema)),
      ],
    },
    // #3090 the seller's JYT network switches (dedicated store only).
    {
      matcher: "/partners/jyt-network",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/jyt-network",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerJytNetworkSchema)),
      ],
    },
    {
      matcher: "/partners/store-credit-settings",
      method: "GET",
      middlewares: [createCorsPartnerMiddleware(), authenticate("partner", ["session", "bearer"])],
    },
    {
      matcher: "/partners/store-credit-settings",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerStoreCreditSettingsSchema)),
      ],
    },
    {
      matcher: "/partners/promotions",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(AdminGetPromotionsParams, PromotionQueryConfig.listTransformQueryConfig),
      ],
    },
    {
      matcher: "/partners/promotions",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(AdminCreatePromotion),
        validateAndTransformQuery(AdminGetPromotionParams, PromotionQueryConfig.retrieveTransformQueryConfig),
      ],
    },
    {
      matcher: "/partners/promotions/rule-value-options/:rule_type/:rule_attribute_id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(AdminGetPromotionsRuleValueParams, PromotionQueryConfig.listRuleValueTransformQueryConfig),
      ],
    },
    {
      matcher: "/partners/promotions/rule-attribute-options/:rule_type",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/promotions/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(AdminGetPromotionParams, PromotionQueryConfig.retrieveTransformQueryConfig),
      ],
    },
    {
      matcher: "/partners/promotions/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(AdminUpdatePromotion),
        validateAndTransformQuery(AdminGetPromotionParams, PromotionQueryConfig.retrieveTransformQueryConfig),
      ],
    },
    {
      matcher: "/partners/promotions/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/promotions/:id/:rule_type",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(AdminGetPromotionRuleTypeParams, PromotionQueryConfig.retrieveTransformQueryConfig),
      ],
    },
    {
      matcher: "/partners/promotions/:id/rules/batch",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(createBatchBody(AdminCreatePromotionRule, AdminUpdatePromotionRule)),
        validateAndTransformQuery(AdminGetPromotionRuleParams, PromotionQueryConfig.retrieveRuleTransformQueryConfig),
      ],
    },
    {
      matcher: "/partners/promotions/:id/target-rules/batch",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(createBatchBody(AdminCreatePromotionRule, AdminUpdatePromotionRule)),
        validateAndTransformQuery(AdminGetPromotionRuleParams, PromotionQueryConfig.retrieveRuleTransformQueryConfig),
      ],
    },
    {
      matcher: "/partners/promotions/:id/buy-rules/batch",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(createBatchBody(AdminCreatePromotionRule, AdminUpdatePromotionRule)),
        validateAndTransformQuery(AdminGetPromotionRuleParams, PromotionQueryConfig.retrieveRuleTransformQueryConfig),
      ],
    },
    {
      matcher: "/partners/price-lists",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/price-lists",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerCreatePriceListReq)),
      ],
    },
    {
      matcher: "/partners/price-lists/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/price-lists/:id",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(PartnerUpdatePriceListReq)),
      ],
    },
    {
      matcher: "/partners/price-lists/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Order endpoints
    {
      matcher: "/partners/orders",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // Without `validateAndTransformQuery` here, the route hands raw
      // field strings (incl. bare relation paths like `region.automatic_taxes`)
      // straight to MikroORM populate, which trips
      // "Cannot read properties of undefined (reading 'kind')". Reusing
      // admin's exact query config keeps partner-ui field requests in
      // lockstep with what admin already validates.
      matcher: "/partners/orders/:id",
      method: ["GET", "POST"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformQuery(
          AdminGetOrdersOrderParams,
          retrieveOrderTransformQueryConfig
        ),
      ],
    },
    {
      // #623 — per-order partner fee (commission). Read-only; no field
      // selection, so no validateAndTransformQuery. Ownership is enforced in
      // the route via validatePartnerOrderOwnership.
      matcher: "/partners/orders/:id/partner-fee",
      method: ["GET"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/cancel",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/fulfillments",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/fulfillments/:fulfillmentId/shipment",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #639 — partner Shiprocket parity: generate a carrier label / attach an
      // existing AWB for the partner's own order. Ownership is enforced inside
      // the handler (validatePartnerOrderOwnership).
      matcher: "/partners/orders/:id/shiprocket-label",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      // #1204 — the `fulfillment-label` alias (#835) re-exports the handler
      // above, but a route file is not a route: with no matcher here
      // `authenticate` never ran, so `auth_context` was always undefined and
      // `validatePartnerOrderOwnership` refused EVERY caller, the owner
      // included. Must stay identical to the canonical matcher above — an alias
      // that authenticates differently from its target is worse than no alias.
      matcher: "/partners/orders/:id/fulfillment-label",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/shiprocket-rates",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/shiprocket-attach-awb",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/fulfillments/:fulfillmentId/cancel",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/fulfillments/:fulfillmentId/mark-as-delivered",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/fulfillments/:fulfillmentId/label",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/fulfillments/:fulfillmentId/tracking",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/fulfillments/:fulfillmentId/pickup",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/preview",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/changes",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/changes/:changeId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/line-items",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/shipping-options",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/transfer",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/transfer/cancel",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/orders/:id/credit-lines",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
        validateAndTransformBody(wrapSchema(partnerOrderCreditLineSchema)),
      ],
    },
    {
      matcher: "/partners/orders/changes/:orderChangeId",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Returns, claims and exchanges: partnerAdminParityRoutes, with admin's validators.
    // Campaigns, draft order edits, order edit shipping: admin's routes, scoped.
    ...partnerAdminParityRoutes(createCorsPartnerMiddleware),
    // Cancelling one of them puts the buyer's payment link right (admin's too).
    ...refreshLinkAfterCancelRoutes,
    // Partner Order Edit endpoints
    {
      matcher: "/partners/order-edits",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/order-edits/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/order-edits/:id/request",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/order-edits/:id/confirm",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/order-edits/:id/items",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/order-edits/:id/items/:itemId",
      method: ["POST", "DELETE"],
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Payment endpoints
    {
      matcher: "/partners/payments/providers",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/payments/:id",
      method: "GET",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/payments/:id/capture",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/payments/:id/refund",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Fulfillment endpoints (standalone)
    {
      matcher: "/partners/fulfillments",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/fulfillments/:id/cancel",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/fulfillments/:id/shipment",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Partner Payment Collection endpoints
    {
      matcher: "/partners/payment-collections",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/payment-collections/:id",
      method: "DELETE",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    {
      matcher: "/partners/payment-collections/:id/mark-as-paid",
      method: "POST",
      middlewares: [
        createCorsPartnerMiddleware(),
        authenticate("partner", ["session", "bearer"]),
      ],
    },
    // Admin Users: list auth identities by email
    {
      matcher: "/admin/users/identities",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListIdentitiesQuerySchema), {})],
    },
    {
      matcher: "/admin/users/:id/suspend",
      method: "POST",
      middlewares: [],
    },
    // Admin Feedbacks routes
    {
      matcher: "/admin/feedbacks",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/feedbacks",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(FeedbackSchema))],
    },
    // Admin Analytics Events routes
    {
      matcher: "/admin/analytics-events",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(AnalyticsEventQuerySchema), {})],
    },
    {
      matcher: "/admin/feedbacks/:id",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/feedbacks/:id",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateFeedbackSchema))],
    },
    {
      matcher: "/admin/feedbacks/:id",
      method: "DELETE",
      middlewares: [],
    },
    // Entity-specific feedback routes
    {
      matcher: "/admin/partners/:id/feedbacks",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/partners/:id/feedbacks",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(FeedbackSchema))],
    },
    {
      matcher: "/admin/tasks/:id/feedbacks",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/tasks/:id/feedbacks",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(FeedbackSchema))],
    },
    {
      matcher: "/admin/inventory-orders/:id/feedbacks",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/inventory-orders/:id/feedbacks",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(FeedbackSchema))],
    },
    // Meta Ads routes
    {
      matcher: "/admin/meta-ads/leads",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListLeadsQuerySchema), {})],
    },
    {
      matcher: "/admin/meta-ads/leads/:id",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/meta-ads/leads/:id",
      method: "PATCH",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateLeadSchema))],
    },
    {
      matcher: "/admin/meta-ads/leads/:id",
      method: "DELETE",
      middlewares: [],
    },
    {
      matcher: "/admin/meta-ads/leads/sync",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SyncLeadsSchema))],
    },
    {
      matcher: "/admin/meta-ads/accounts",
      method: "GET",
      middlewares: [],
    },
    {
      matcher: "/admin/meta-ads/accounts/sync",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SyncAdAccountsSchema))],
    },
    {
      matcher: "/admin/meta-ads/campaigns",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListCampaignsQuerySchema), {})],
    },
    {
      matcher: "/admin/meta-ads/campaigns/sync",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SyncCampaignsSchema))],
    },
    {
      matcher: "/admin/meta-ads/insights/sync",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SyncInsightsSchema))],
    },
    {
      matcher: "/admin/meta-ads/overview",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(MetaAdsOverviewQuerySchema), {})],
    },
    {
      matcher: "/admin/meta-ads/remote/ads",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateRemoteAdSchema))],
    },
    // Admin Messaging routes
    {
      matcher: "/admin/messaging",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListConversationsQuerySchema), {})],
    },
    {
      matcher: "/admin/messaging",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateConversationSchema))],
    },
    {
      matcher: "/admin/messaging/:conversationId/request-photos",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(RequestPartnerPhotosSchema))],
    },
    {
      matcher: "/admin/messaging/:conversationId",
      method: "GET",
      middlewares: [validateAndTransformQuery(wrapSchema(ListMessagesQuerySchema), {})],
    },
    {
      matcher: "/admin/messaging/:conversationId",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(SendMessageSchema))],
    },
    {
      matcher: "/admin/messaging/:conversationId/archive",
      method: "POST",
      middlewares: [],
    },
    {
      matcher: "/admin/messaging/:conversationId/delete",
      method: "DELETE",
      middlewares: [],
    },
    // =====================================================
    // UCP (Universal Commerce Protocol) routes
    // =====================================================

    // --- .well-known/ucp route alias ---
    // Medusa's file-based router ignores directories starting with ".", so the
    // actual /.well-known/ucp route is registered here as a middleware entry.
    {
      matcher: "/.well-known/ucp",
      method: "GET",
      middlewares: [
        async (req: MedusaRequest, res: MedusaResponse) => {
          const proto = (req.protocol || "http").split(",")[0].trim()
          const host = req.get("host")
          const baseUrl = process.env.STORE_MCP_LOOPBACK_URL?.replace(/\/$/, "") || `${proto}://${host}`
          // Buyer-facing store URL is the storefront's own domain (a partner
          // domain when scoped by publishable key, else the core store's
          // cicilabel.com) — not the API host. Env/host fallback.
          const callerKey = (req.headers["x-publishable-api-key"] as string) || undefined
          const storefrontUrl = await resolveStorefrontUrl(req.scope, req, callerKey)
          const UCP_VERSION = "2026-04-08"
          res.json({
            ucp: {
              version: UCP_VERSION,
              services: {
                "dev.ucp.shopping": [{ version: UCP_VERSION, transport: "rest", endpoint: `${baseUrl}/ucp` }],
              },
              capabilities: {
                "dev.ucp.shopping.catalog.search": [{ version: UCP_VERSION }],
                "dev.ucp.shopping.catalog.lookup": [{ version: UCP_VERSION }],
                "dev.ucp.shopping.checkout": [{ version: UCP_VERSION }],
                "dev.ucp.shopping.cart": [{ version: UCP_VERSION }],
                "dev.ucp.shopping.order": [{ version: UCP_VERSION }],
                "dev.ucp.shopping.fulfillment": [{ version: UCP_VERSION }],
                "dev.ucp.shopping.discount": [{ version: UCP_VERSION }],
              },
              payment_handlers: [
                {
                  id: "payu",
                  name: "dev.jyt.payu",
                  version: UCP_VERSION,
                  config: { description: "PayU — INR payments (cards, UPI, netbanking)", currencies: ["inr"] },
                },
                {
                  id: "stripe",
                  name: "dev.jyt.stripe",
                  version: UCP_VERSION,
                  config: { description: "Stripe — non-INR payments (cards, Apple/Google Pay)", currencies: ["usd","eur","gbp","aud","cad","sgd","aed"] },
                },
              ],
            },
            store: { name: process.env.STORE_NAME || "JYT Store", url: storefrontUrl },
          })
        },
      ],
    },

    // --- UCP validation middleware ---
    // Validates UCP-Agent and Request-Id headers on all /ucp/* routes.
    {
      matcher: "/ucp/*",
      middlewares: [
        (req: MedusaRequest, res: MedusaResponse, next: any) => {
          const ucpAgent = req.headers["ucp-agent"]
          if (!ucpAgent) {
            res.status(400).json({
              ucp: { version: "2026-04-08", status: "error" },
              messages: [{ type: "error", code: "missing_ucp_agent", content: "Missing UCP-Agent header for platform identification", severity: "unrecoverable" }],
            })
            return
          }
          // Request-Id is for correlation, not authorization — the UCP spec does
          // not mandate it. Echo the caller's when present, else mint one, so
          // conformant agents that omit it aren't rejected.
          const requestId =
            (req.headers["request-id"] as string) || randomUUID()
          res.set("Request-Id", requestId)
          next()
        },
      ],
    },

    // --- UCP Zod body validation ---
    {
      matcher: "/ucp/checkout-sessions",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CreateUcpCheckoutSessionSchema))],
    },
    {
      matcher: "/ucp/checkout-sessions/:id",
      method: "PUT",
      middlewares: [validateAndTransformBody(wrapSchema(UpdateUcpCheckoutSessionSchema))],
    },
    {
      matcher: "/ucp/checkout-sessions/:id/complete",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CompleteUcpCheckoutSessionSchema))],
    },
    {
      matcher: "/ucp/catalog/search",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CatalogSearchSchema))],
    },
    {
      matcher: "/ucp/catalog/lookup",
      method: "POST",
      middlewares: [validateAndTransformBody(wrapSchema(CatalogLookupSchema))],
    },
  ]),
  errorHandler: ((
    error: any, // or whatever type you prefer
    req,
    res,
    next
  ) => {
    // Only log errors in non-test environments to keep test output clean
    if (!process.env.TEST_TYPE) {
      console.log(error);
    }
    // Option 1: standard name check
    // if (error.name === "ZodError") {
    // Option 2: check if error is an instance of ZodError
    if (error.__isMedusaError) {
      return res.status(medusaErrorStatus(error.type)).json({
        message: error.message,
      });
    }
    if (error instanceof z.ZodError) {
      /*
       * ZodError has an `issues` array. But in some scenarios, it might be missing or
       * shaped unexpectedly. We’ll guard against that possibility.
       */
      const rawIssues = Array.isArray(error.issues) ? error.issues : [];
      const formattedIssues = rawIssues.map((issue) => ({
        path: Array.isArray(issue?.path)
          ? issue.path.join(".")
          : "unknown_path",
        message: issue?.message ?? "Validation error",
        code: issue?.code ?? "unknown_code",
      }));

      // Create a single error message that includes code and path for each issue
      const errorMessage = formattedIssues.map(issue =>
        `${issue.code} ${issue.message} (at path: ${issue.path})`
      ).join('; ');

      return res.status(400).json({
        message: errorMessage,
        //details: formattedIssues // Keep the detailed issues for debugging
      });
    }

    // Non-MedusaError objects that still carry a Medusa-shaped `type` (ORM
    // errors, module errors). Route them through the SAME map so a
    // `duplicate_error` doesn't answer 422 when thrown as a MedusaError and
    // 400 when thrown as a plain object — which is what the two hand-written
    // branches here used to do.
    if (typeof error.type === "string" && error.type in MEDUSA_ERROR_STATUS) {
      return res.status(MEDUSA_ERROR_STATUS[error.type]).json({
        message: error.message,
      });
    }

    // For everything else, fall back to the default error handler
    next(error);
  }) as MedusaErrorHandlerFunction,
});
