import { Container, Heading, Switch, Text, toast } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { Skeleton } from "../../../../../components/common/skeleton"
import { useB2bRequestSettings, useUpdateB2bRequestSetting } from "../../../../../hooks/api/b2b-request-settings"

/**
 * #2984 — off by default. On: product pages in this shop show "Enquire for
 * B2B", and the requests arrive under Orders → Buying requests.
 */
export const StoreB2bRequestsSection = ({ storeId }: { storeId: string }) => {
  const { t } = useTranslation()
  const { data: stores, isPending, isError } = useB2bRequestSettings()
  const { mutateAsync, isPending: saving } = useUpdateB2bRequestSetting()
  // A dedicated store has its own id for the same shop; one shop is no choice.
  const setting = stores?.find((s) => s.store_id === storeId) ?? (stores?.length === 1 ? stores[0] : undefined)

  const handleChange = async (next: boolean) => {
    if (!setting) return
    try {
      await mutateAsync({ store_id: setting.store_id, receives_b2b_requests: next })
      toast.success(
        next
          ? t("store.b2bRequests.on", "Your product pages now show \"Enquire for B2B\".")
          : t("store.b2bRequests.off", "Your shop no longer takes buying requests.")
      )
    } catch (e: any) {
      toast.error(e?.message ?? t("store.b2bRequests.error", "Could not save this."))
    }
  }

  return (
    <Container className="p-0">
      <div className="flex items-start justify-between gap-x-4 px-6 py-4">
        <div className="flex min-w-0 flex-col gap-y-1">
          <Heading level="h2">{t("store.b2bRequests.title", "Receive B2B buying requests")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {isError
              ? t("store.b2bRequests.loadError", "This setting could not be loaded. Please reload the page.")
              : t(
                  "store.b2bRequests.hint",
                  "Buyers can ask you to quote for a list of pieces. They pay a small refundable deposit first, so requests come from real buyers. Say yes or no within 7 days, or the deposit goes back."
                )}
          </Text>
        </div>
        {isPending ? (
          <Skeleton className="h-[18px] w-8 shrink-0 rounded-full" />
        ) : (
          <Switch
            className="mt-1 shrink-0"
            checked={setting?.receives_b2b_requests ?? false}
            disabled={!setting || saving}
            onCheckedChange={handleChange}
            aria-label={String(t("store.b2bRequests.title", "Receive B2B buying requests"))}
          />
        )}
      </div>
    </Container>
  )
}
