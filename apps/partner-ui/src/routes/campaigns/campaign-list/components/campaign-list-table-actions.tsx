import { PencilSquare, Trash } from "@medusajs/icons"
import { AdminCampaign } from "@medusajs/types"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "../../../../components/common/action-menu"
import { DeleteCampaignPrompt } from "../../common/components/delete-campaign-prompt"

export const CampaignListTableActions = ({
  campaign,
}: {
  campaign: AdminCampaign
}) => {
  const { t } = useTranslation()
  const [isDeleting, setIsDeleting] = useState(false)

  return (
    <>
      <ActionMenu
        groups={[
          {
            actions: [
              {
                icon: <PencilSquare />,
                label: t("actions.edit"),
                to: `/campaigns/${campaign.id}/edit`,
              },
            ],
          },
          {
            actions: [
              {
                icon: <Trash />,
                label: t("actions.delete"),
                onClick: () => setIsDeleting(true),
              },
            ],
          },
        ]}
      />
      <DeleteCampaignPrompt
        campaign={campaign}
        open={isDeleting}
        onOpenChange={setIsDeleting}
      />
    </>
  )
}
