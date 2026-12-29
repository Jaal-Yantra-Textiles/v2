import { HttpTypes } from "@medusajs/types"
import { CurrencyInput, Label, Select, Text } from "@medusajs/ui"

import { useShippingOptions } from "../../hooks/api/shipping-options"
import { getCurrencySymbol } from "../../lib/data/currencies"
import { getStylizedAmount } from "../../lib/money-amount-helpers"
import { isReturnOption } from "../../lib/shipping-options"

export type ShippingCharge = { optionId: string; amount: string }

/** The number typed, or undefined when the box is empty ("use the option's price"). */
export const chargeAmount = (amount: string): number | undefined =>
  amount.trim() === "" ? undefined : Number(amount)

/** The flat price of an option in this currency, or null when it is worked out by the courier. */
const flatPrice = (option: HttpTypes.AdminShippingOption, currency: string): number | null => {
  const price = option.prices?.find(
    (p) => p.currency_code === currency && !p.price_rules?.length
  )
  return price ? Number(price.amount) : null
}

/**
 * Which of the store's own shipping options, and what to charge for it. Used
 * wherever shipping is added to or changed on a draft or an order.
 */
export const ShippingChargeFields = ({
  value,
  onChange,
  currencyCode,
  optionLocked,
}: {
  value: ShippingCharge
  onChange: (value: ShippingCharge) => void
  currencyCode: string
  /** Changing the charge only: the option itself stays. */
  optionLocked?: boolean
}) => {
  const { shipping_options = [], isPending } = useShippingOptions()
  const options = shipping_options.filter((o) => !isReturnOption(o))
  const currency = currencyCode.toLowerCase()

  return (
    <div className="flex flex-col gap-y-4">
      {!optionLocked && (
        <div className="flex flex-col gap-y-2">
          <Label size="small" weight="plus" htmlFor="shipping-option">
            Shipping option
          </Label>
          <Select
            value={value.optionId}
            onValueChange={(optionId) => onChange({ ...value, optionId })}
            disabled={isPending || !options.length}
          >
            <Select.Trigger id="shipping-option">
              <Select.Value placeholder="Choose an option" />
            </Select.Trigger>
            <Select.Content>
              {options.map((o) => {
                const price = flatPrice(o, currency)
                return (
                  <Select.Item key={o.id} value={o.id}>
                    {price === null ? o.name : `${o.name} · ${getStylizedAmount(price, currency)}`}
                  </Select.Item>
                )
              })}
            </Select.Content>
          </Select>
          {!isPending && !options.length && (
            <Text size="small" className="text-ui-fg-subtle">
              Your store has no shipping options yet. Add one in Settings, under Locations.
            </Text>
          )}
        </div>
      )}
      <div className="flex flex-col gap-y-2">
        <div className="flex items-center gap-x-1">
          <Label size="small" weight="plus" htmlFor="shipping-charge">
            Charge
          </Label>
          {!optionLocked && (
            <Text size="small" className="text-ui-fg-muted">
              (Optional)
            </Text>
          )}
        </div>
        <CurrencyInput
          id="shipping-charge"
          min={0}
          allowNegativeValue={false}
          code={currency}
          symbol={getCurrencySymbol(currency)}
          value={value.amount}
          onValueChange={(amount) => onChange({ ...value, amount: amount ?? "" })}
        />
        {!optionLocked && (
          <Text size="small" className="text-ui-fg-subtle">
            Leave empty to use the option's own price.
          </Text>
        )}
      </div>
    </div>
  )
}
