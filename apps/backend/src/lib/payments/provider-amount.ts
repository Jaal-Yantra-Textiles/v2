import { BigNumber } from "@medusajs/framework/utils"

/**
 * The amount Medusa hands a payment provider, as a number.
 *
 * 🔴 It is not always a number: a REFUND arrives as the raw database value,
 * `{ value: "200", precision: 20 }`, and `Number()` of that is NaN. Every
 * refund through such a provider failed before any money moved (#2984).
 */
export const providerAmount = (amount: unknown): number =>
  typeof amount === "number" ? amount : amount == null ? NaN : new BigNumber(amount as any).numeric
