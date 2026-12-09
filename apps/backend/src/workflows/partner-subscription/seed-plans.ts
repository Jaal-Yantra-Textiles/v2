import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { PARTNER_PLAN_MODULE } from "../../modules/partner-plan"
import PartnerPlanService from "../../modules/partner-plan/service"
import { PlanInterval } from "../../modules/partner-plan/types"

const DEFAULT_PLANS = [
  {
    name: "JYT takes the payment",
    slug: "starter",
    description:
      "No monthly fee. Buyers pay through JYT: 2% for payments and 15% commission, taken from your payout. When a maker ships for you, the 15% is only on your share.",
    price: 0,
    currency_code: "inr",
    interval: PlanInterval.MONTHLY,
    sort_order: 0,
    is_active: true,
    features: {
      unlimited_products: true,
      unlimited_staff: true,
      unlimited_selling: true,
      storefront_source_code: true,
      jyt_emails: true,
      custom_domain: true,
      theme_customization: "full",
      live_shipping: true,
      shipping_partners: ["delhivery", "dhl", "ups", "fedex", "auspost"],
      payment_processing_fee: "2% + 15% commission",
      payment_gateways: ["payu", "stripe"],
      analytics: "basic",
      ai_chat_support: false,
      custom_modules: false,
      custom_apis: false,
      priority_support: false,
      white_label: false,
    },
  },
  {
    name: "Your own payment account",
    slug: "growth",
    description:
      "₹1,000 a month. Money goes straight to your own PayU or Stripe. Plus 15% on sales to buyers JYT brings and on goods by makers JYT onboarded.",
    price: 1000,
    currency_code: "inr",
    interval: PlanInterval.MONTHLY,
    sort_order: 1,
    is_active: true,
    features: {
      unlimited_products: true,
      unlimited_staff: true,
      unlimited_selling: true,
      storefront_source_code: true,
      jyt_emails: true,
      custom_domain: true,
      theme_customization: "full",
      live_shipping: true,
      shipping_partners: ["delhivery", "dhl", "ups", "fedex", "auspost"],
      payment_processing_fee: "Your provider's fees + 15% on JYT-brought sales",
      payment_gateways: ["payu", "stripe"],
      analytics: "advanced",
      ai_chat_support: true,
      custom_modules: false,
      custom_apis: false,
      priority_support: true,
      white_label: false,
    },
  },
  {
    name: "Your own payment account (yearly)",
    slug: "growth-yearly",
    description:
      "₹10,000 a year: two months free. Money goes straight to your own PayU or Stripe. Plus 15% on sales to buyers JYT brings and on goods by makers JYT onboarded, billed monthly.",
    price: 10000,
    currency_code: "inr",
    interval: PlanInterval.YEARLY,
    sort_order: 1,
    is_active: true,
    // ₹1,000 × 12, shown struck through next to the yearly price.
    metadata: { list_price: 12000, discount: true },
    features: {
      unlimited_products: true,
      unlimited_staff: true,
      unlimited_selling: true,
      storefront_source_code: true,
      jyt_emails: true,
      custom_domain: true,
      theme_customization: "full",
      live_shipping: true,
      shipping_partners: ["delhivery", "dhl", "ups", "fedex", "auspost"],
      payment_processing_fee: "Your provider's fees + 15% on JYT-brought sales",
      payment_gateways: ["payu", "stripe"],
      analytics: "advanced",
      ai_chat_support: true,
      custom_modules: false,
      custom_apis: false,
      priority_support: true,
      white_label: false,
    },
  },
  {
    // Launch offer for partners billed outside India (charged via Stripe in EUR).
    // list price €18/mo, discounted to €7/mo incl. tax. `price` is what's charged;
    // `metadata.list_price` is the strikethrough shown in the UI.
    name: "Growth",
    slug: "growth-eur",
    description:
      "For scaling brands. Lower fees, AI support, and advanced analytics to grow faster.",
    price: 7,
    currency_code: "eur",
    interval: PlanInterval.MONTHLY,
    sort_order: 1,
    is_active: true,
    metadata: {
      list_price: 18,
      discount: true,
      tax_inclusive: true,
    },
    features: {
      unlimited_products: true,
      unlimited_staff: true,
      unlimited_selling: true,
      storefront_source_code: true,
      jyt_emails: true,
      custom_domain: true,
      theme_customization: "full",
      live_shipping: true,
      shipping_partners: ["delhivery", "dhl", "ups", "fedex", "auspost"],
      payment_processing_fee: "2%",
      payment_gateways: ["stripe"],
      analytics: "advanced",
      ai_chat_support: true,
      custom_modules: false,
      custom_apis: false,
      priority_support: true,
      white_label: false,
    },
  },
  {
    name: "Your own JYT instance",
    slug: "enterprise",
    description:
      "Your own copy of the platform. Platform fee agreed with you, plus 15% on sales to buyers JYT brings and on goods by makers JYT onboarded.",
    price: 9999,
    currency_code: "inr",
    interval: PlanInterval.MONTHLY,
    sort_order: 2,
    is_active: false, // fee agreed per instance; not self-serve
    features: {
      unlimited_products: true,
      unlimited_staff: true,
      unlimited_selling: true,
      storefront_source_code: true,
      jyt_emails: true,
      custom_domain: true,
      theme_customization: "full",
      live_shipping: true,
      shipping_partners: ["delhivery", "dhl", "ups", "fedex", "auspost"],
      payment_processing_fee: "1%",
      payment_gateways: ["payu", "stripe", "custom"],
      analytics: "advanced",
      ai_chat_support: true,
      custom_modules: true,
      custom_apis: true,
      priority_support: true,
      white_label: true,
    },
  },
]

type SeedResult = {
  plans: any[]
  created: number
  created_ids: string[]
}

const seedPlansStep = createStep(
  "seed-partner-plans-step",
  async (_: void, { container }) => {
    const service: PartnerPlanService = container.resolve(PARTNER_PLAN_MODULE)

    const [existing] = await service.listAndCountPartnerPlans({}, { take: 100 })
    const existingSlugs = new Set(existing.map((p: any) => p.slug))

    const toCreate = DEFAULT_PLANS.filter((p) => !existingSlugs.has(p.slug))

    if (toCreate.length === 0) {
      return new StepResponse<SeedResult, SeedResult>({
        plans: existing,
        created: 0,
        created_ids: [],
      })
    }

    const createdIds: string[] = []
    for (const plan of toCreate) {
      const created = await service.createPartnerPlans(plan)
      createdIds.push((created as any).id)
    }

    const [allPlans] = await service.listAndCountPartnerPlans({}, { take: 100 })

    return new StepResponse<SeedResult, SeedResult>(
      { plans: allPlans, created: toCreate.length, created_ids: createdIds },
      { plans: allPlans, created: toCreate.length, created_ids: createdIds }
    )
  },
  async (data, { container }) => {
    if (!data || !data.created_ids?.length) return
    const service: PartnerPlanService = container.resolve(PARTNER_PLAN_MODULE)
    await service.deletePartnerPlans(data.created_ids)
  }
)

export const seedPartnerPlansWorkflow = createWorkflow(
  "seed-partner-plans",
  () => {
    const result = seedPlansStep()
    return new WorkflowResponse(result)
  }
)
