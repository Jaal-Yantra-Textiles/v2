import type {
  CalculatedShippingOptionPrice,
  CreateFulfillmentResult,
  FulfillmentOption,
  Logger,
} from "@medusajs/framework/types"
import { AbstractFulfillmentProviderService, MedusaError } from "@medusajs/framework/utils"

import { quoteIndiaPost } from "../../../lib/india-post/quote"
import { estimateParcel } from "../../../lib/parcel-estimate"
import { isCodOrder } from "../shiprocket/payment-mode"

/**
 * India Post as a checkout option (`india-post_india-post`).
 *
 * It only prices. A fulfilment made with it books nothing: it waits for JYT's
 * team, who book by hand and add the article number (see lib/india-post/store-parcel).
 */

/**
 * No amount, on purpose. Core drops a method that has no price and the checkout
 * greys the option out, while 0 would post the parcel free and a throw would
 * stop the buyer from changing their own cart.
 */
const NO_PRICE = {} as CalculatedShippingOptionPrice

const isIndia = (country: unknown, whenMissing: boolean) =>
  country ? String(country).toLowerCase() === "in" : whenMissing

class IndiaPostFulfillmentService extends AbstractFulfillmentProviderService {
  static identifier = "india-post"

  protected logger: Logger

  constructor({ logger }: { logger: Logger }) {
    super()
    this.logger = logger
  }

  async getFulfillmentOptions(): Promise<FulfillmentOption[]> {
    return [{ id: "india-post-speed-post", name: "India Post Speed Post", is_return: false }]
  }

  async validateFulfillmentData(optionData: Record<string, unknown>, data: Record<string, unknown>) {
    return { ...data, ...optionData }
  }

  async validateOption(): Promise<boolean> {
    return true
  }

  async canCalculate(): Promise<boolean> {
    return true
  }

  async calculatePrice(
    _optionData: Record<string, unknown>,
    _data: Record<string, unknown>,
    context: any
  ): Promise<CalculatedShippingOptionPrice> {
    const from = context?.from_location?.address
    const to = context?.shipping_address
    if (
      String(context?.currency_code ?? "").toLowerCase() !== "inr" ||
      !isIndia(to?.country_code, false) ||
      !isIndia(from?.country_code, true)
    ) {
      return NO_PRICE
    }
    const quote = await quoteIndiaPost({
      use: "store",
      fromPincode: String(from?.postal_code ?? ""),
      toPincode: String(to?.postal_code ?? ""),
      ...estimateParcel(context?.items),
    }).catch((e: any) => ({ state: "unknown" as const, reason: String(e?.message ?? e) }))
    if (quote.state !== "priced") {
      this.logger.info(`[india-post] not offered at checkout: ${quote.reason}`)
      return NO_PRICE
    }
    return { calculated_amount: quote.pricePaise / 100, is_calculated_price_tax_inclusive: true }
  }

  async createFulfillment(
    _data: Record<string, unknown>,
    _items: unknown[],
    order: any
  ): Promise<CreateFulfillmentResult> {
    if (isCodOrder(order)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "India Post can't collect cash. Send a cash on delivery order with Delhivery."
      )
    }
    if (order?.shipping_address?.country_code && !isIndia(order.shipping_address.country_code, false)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This option is for addresses in India only.")
    }
    return { data: { carrier: "india_post", booked_by: "jyt_team" }, labels: [] }
  }

  /** India Post has no cancel. The team is told by order-fulfillment-india-post. */
  async cancelFulfillment(): Promise<any> {
    return {}
  }

  async createReturnFulfillment(): Promise<CreateFulfillmentResult> {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Returns don't go by India Post. Choose another option.")
  }
}

export default IndiaPostFulfillmentService
