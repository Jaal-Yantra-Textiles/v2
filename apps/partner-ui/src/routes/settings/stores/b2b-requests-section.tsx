import { Container, Heading, Switch, Text, toast } from "@medusajs/ui"

import { Skeleton } from "../../../components/common/skeleton"
import { useB2bRequestSettings, useUpdateB2bRequestSetting } from "../../../hooks/api/b2b-request-settings"

/**
 * #2984 — Settings > Store. Off by default. On: product pages in this shop
 * show "Enquire for B2B", and the requests arrive under Orders.
 */
export const B2bRequestsSection = ({ storeId }: { storeId: string }) => {
  const { data, isPending, isError } = useB2bRequestSettings()
  const { mutate, isPending: saving } = useUpdateB2bRequestSetting()
  const stores = data?.stores ?? []
  // A dedicated store has its own id for the same shop; one shop is no choice.
  const setting = stores.find((s) => s.store_id === storeId) ?? (stores.length === 1 ? stores[0] : undefined)

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">B2B buying requests</Heading>
        <Text className="text-ui-fg-subtle" size="small">
          Businesses can ask you to quote for a list of pieces from your store.
        </Text>
      </div>
      <div className="flex items-start justify-between gap-x-6 px-6 py-4">
        <div className="flex flex-col gap-y-1">
          <Text size="small" leading="compact" weight="plus">
            Receive B2B buying requests
          </Text>
          {isPending ? (
            <Skeleton className="h-10 w-full max-w-md" />
          ) : isError ? (
            <Text size="small" className="text-ui-fg-error">
              Could not load this setting. Please reload the page.
            </Text>
          ) : (
            <Text size="small" className="text-ui-fg-subtle">
              Your product pages show &quot;Enquire for B2B&quot;. Buyers first pay a refundable deposit, {data?.deposit_percent}% of your
              listed price, so
              requests come from real buyers. Send your quote within {data?.refund_days} days, or the deposit
              goes back.
            </Text>
          )}
        </div>
        <Switch
          className="shrink-0"
          aria-label="Receive B2B buying requests"
          checked={setting?.receives_b2b_requests ?? false}
          disabled={!setting || saving}
          onCheckedChange={(next) =>
            setting &&
            mutate(
              { store_id: setting.store_id, receives_b2b_requests: next },
              {
                onSuccess: () =>
                  toast.success(
                    next ? 'Your product pages now show "Enquire for B2B".' : "Your store no longer takes buying requests."
                  ),
                onError: (e) => toast.error(e.message),
              }
            )
          }
        />
      </div>
    </Container>
  )
}
