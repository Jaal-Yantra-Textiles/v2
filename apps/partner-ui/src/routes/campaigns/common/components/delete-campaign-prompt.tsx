import { AdminCampaign } from "@medusajs/types"
import { Prompt, RadioGroup, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Skeleton } from "../../../../components/common/skeleton"
import { useDeleteCampaign } from "../../../../hooks/api/campaigns"
import { usePromotions } from "../../../../hooks/api/promotions"
import type { CouponsOnDelete } from "../../../../lib/client/partner-campaign"
import { campaignLimits } from "../utils/campaign-limits"

type DeleteCampaignPromptProps = {
  campaign: AdminCampaign
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted?: () => void
}

/**
 * Deleting a campaign takes its coupons out of it. When the campaign had a
 * budget or dates, that leaves them with no limit, so the partner says what
 * should happen to them before anything is deleted.
 */
export const DeleteCampaignPrompt = ({
  campaign,
  open,
  onOpenChange,
  onDeleted,
}: DeleteCampaignPromptProps) => {
  const { t } = useTranslation()
  const [coupons, setCoupons] = useState<CouponsOnDelete | "">("")
  const { count = 0, isPending } = usePromotions(
    { campaign_id: campaign.id, limit: 1 },
    { enabled: open }
  )
  const { mutateAsync, isPending: isDeleting } = useDeleteCampaign(campaign.id)

  const mustChoose = count > 0 && campaignLimits(campaign)

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setCoupons("")
    }
    onOpenChange(next)
  }

  const handleDelete = async (event: React.MouseEvent) => {
    // Stay open while the server answers, so a refusal is not lost.
    event.preventDefault()
    await mutateAsync(mustChoose && coupons ? coupons : undefined, {
      onSuccess: () => {
        toast.success(
          t("campaigns.delete.successToast", { name: campaign.name })
        )
        handleOpenChange(false)
        onDeleted?.()
      },
      onError: (error) => {
        toast.error(error.message)
      },
    }).catch(() => undefined)
  }

  return (
    <Prompt open={open} onOpenChange={handleOpenChange}>
      <Prompt.Content>
        <Prompt.Header>
          <Prompt.Title>{t("campaigns.delete.title")}</Prompt.Title>
          <Prompt.Description>
            {t("campaigns.delete.description", { name: campaign.name })}
          </Prompt.Description>
        </Prompt.Header>
        <div className="flex flex-col gap-y-3 px-6 pt-4">
          {isPending && <Skeleton className="h-5 w-full" />}
          {count > 0 && !mustChoose && (
            <Text size="small" className="text-ui-fg-subtle">
              {count === 1 ? "Its coupon keeps" : `Its ${count} coupons keep`}{" "}
              working on your store as before.
            </Text>
          )}
          {mustChoose && (
            <>
              <Text size="small" className="text-ui-fg-subtle">
                {count === 1 ? "One coupon is" : `${count} coupons are`} limited
                by this campaign's budget or dates. What should happen to{" "}
                {count === 1 ? "it" : "them"}?
              </Text>
              <RadioGroup
                value={coupons}
                onValueChange={(value) => setCoupons(value as CouponsOnDelete)}
              >
                <RadioGroup.ChoiceBox
                  value="stop"
                  label="Switch off"
                  description="Buyers can no longer use the code. You can switch it on again later."
                />
                <RadioGroup.ChoiceBox
                  value="keep"
                  label="Keep working with no limit"
                  description="Buyers can use the code as often as they like, with no end date."
                />
              </RadioGroup>
            </>
          )}
        </div>
        <Prompt.Footer>
          <Prompt.Cancel>{t("actions.cancel")}</Prompt.Cancel>
          <Prompt.Action
            onClick={handleDelete}
            disabled={isPending || isDeleting || (mustChoose && !coupons)}
          >
            {t("actions.delete")}
          </Prompt.Action>
        </Prompt.Footer>
      </Prompt.Content>
    </Prompt>
  )
}
