import { Container, Heading, Switch, Text, toast } from "@medusajs/ui"

import { useCouponSettings, useUpdateCouponSettings } from "../../../hooks/api/coupon-settings"

/**
 * #3014 — Settings > Store > Coupons from JYT. Off by default: a JYT coupon
 * used in this store reduces what this partner earns on the sale, so they
 * decide. The server enforces it at checkout; this is only the switch.
 */
export const CouponSettingsSection = () => {
  const { data, isPending, isError } = useCouponSettings()
  const { mutate, isPending: saving } = useUpdateCouponSettings()

  const on = data?.accepts_platform_coupons === true

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Coupons from JYT</Heading>
        <Text className="text-ui-fg-subtle" size="small">
          Coupons you make yourself always work in your store.
        </Text>
      </div>
      <div className="flex items-start justify-between gap-x-6 px-6 py-4">
        <div className="flex flex-col gap-y-1">
          <Text size="small" leading="compact" weight="plus">
            Let JYT coupons work in my store
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            When this is on, buyers can use discount codes that JYT gives out in your store too. The
            discount comes out of the sale, so you earn less on those orders. When it is off, JYT
            codes are refused at your checkout.
          </Text>
          {isError && (
            <Text size="small" className="text-ui-fg-error">
              Could not load this setting. Please reload the page.
            </Text>
          )}
        </div>
        <Switch
          className="shrink-0"
          aria-label="Let JYT coupons work in my store"
          checked={on}
          disabled={isPending || isError || saving}
          onCheckedChange={(next) =>
            mutate(next, {
              onSuccess: (saved) =>
                toast.success(
                  saved.accepts_platform_coupons
                    ? "JYT coupons now work in your store."
                    : "JYT coupons no longer work in your store."
                ),
              onError: () => toast.error("Could not save. Please try again."),
            })
          }
        />
      </div>
    </Container>
  )
}
