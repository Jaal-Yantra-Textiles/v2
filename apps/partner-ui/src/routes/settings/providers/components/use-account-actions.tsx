import { ArrowPath, CheckCircle, PencilSquare, Trash } from "@medusajs/icons"
import { toast, usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import type { ActionGroup } from "../../../../components/common/action-menu"
import {
  useDeletePartnerProvider,
  useMakeDefaultPartnerProvider,
  useTestPartnerProvider,
  type PartnerProvider,
} from "../../../../hooks/api/partner-providers"
import { accountLine, afterRemoval } from "./account-text"

/** The menu of one account: Edit, Make default, Test, Remove. */
export const useAccountActions = () => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const makeDefault = useMakeDefaultPartnerProvider()
  const test = useTestPartnerProvider()
  const remove = useDeletePartnerProvider()
  const failed = (err: any) =>
    toast.error(err?.message || t("partner.providers.failed", "That didn't work. Please try again."))

  const onDefault = async (account: PartnerProvider) => {
    try {
      await makeDefault.mutateAsync(account.id)
      toast.success(
        t("partner.providers.madeDefault", "Your shop now uses {{account}}.", { account: accountLine(account, t) })
      )
    } catch (err) {
      failed(err)
    }
  }

  const onTest = async (account: PartnerProvider) => {
    const id = toast.loading(t("partner.providers.testing", "Checking {{name}}...", { name: account.name }))
    try {
      const { check } = await test.mutateAsync(account.id)
      toast.dismiss(id)
      if (check.ok) toast.success(check.message)
      else toast.error(check.message)
    } catch (err) {
      toast.dismiss(id)
      failed(err)
    }
  }

  const onRemove = async (
    account: PartnerProvider,
    after: { inUse: boolean; next?: PartnerProvider; jytDefault: boolean }
  ) => {
    const description = [
      t("partner.providers.remove.key", "Its key is deleted from JYT."),
      afterRemoval(account, after, t),
      account.category === "shipping"
        ? t(
            "partner.providers.remove.openParcels",
            "If parcels booked on it are still on the way, we keep the key only to track or cancel them, and delete it when they are delivered."
          )
        : null,
    ]
      .filter(Boolean)
      .join(" ")
    const confirmed = await prompt({
      title: t("partner.providers.remove.title", "Remove this {{name}} account?", { name: account.name }),
      description,
      confirmText: t("actions.remove", "Remove"),
      cancelText: t("actions.cancel"),
    })
    if (!confirmed) return
    try {
      await remove.mutateAsync(account.id)
      toast.success(t("partner.providers.remove.done", "The account is removed."))
    } catch (err) {
      failed(err)
    }
  }

  return (
    account: PartnerProvider,
    after: { inUse: boolean; next?: PartnerProvider; jytDefault: boolean }
  ): ActionGroup[] => [
    {
      actions: [
        {
          icon: <PencilSquare />,
          label: t("actions.edit"),
          to: `${account.category}/${account.id}/edit`,
        },
        ...(after.inUse
          ? []
          : [
              {
                icon: <CheckCircle />,
                label: String(t("partner.providers.actions.makeDefault", "Make default")),
                onClick: () => onDefault(account),
              },
            ]),
        // Missing on a server that is not updated yet.
        ...(account.is_default === undefined
          ? []
          : [
              {
                icon: <ArrowPath />,
                label: String(t("partner.providers.actions.test", "Test")),
                onClick: () => onTest(account),
              },
            ]),
      ],
    },
    {
      actions: [
        {
          icon: <Trash />,
          label: String(t("actions.remove", "Remove")),
          onClick: () => onRemove(account, after),
        },
      ],
    },
  ]
}
