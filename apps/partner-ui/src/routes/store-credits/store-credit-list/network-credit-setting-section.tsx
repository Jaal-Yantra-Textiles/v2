import { Container, Heading, Switch, Text, toast } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { useStoreCreditSettings, useUpdateStoreCreditSettings } from "../../../hooks/api/store-credits"

/**
 * The partner's own yes/no to JYT's network credit being spent in their store.
 * On unless they switch it off: JYT pays for that credit, so the partner is
 * paid in full either way. The server enforces it at checkout; this is only
 * the switch.
 */
export const NetworkCreditSettingSection = () => {
  const { t } = useTranslation()
  const { data, isPending, isError } = useStoreCreditSettings()
  const { mutate, isPending: saving } = useUpdateStoreCreditSettings()

  // Shown as off until the server has answered: never a guess.
  const on = data?.accepts_network_credit === true

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">{t("storeCredits.setting.heading")}</Heading>
        <Text className="text-ui-fg-subtle" size="small">
          {t("storeCredits.setting.subtitle")}
        </Text>
      </div>
      <div className="flex items-start justify-between gap-x-6 px-6 py-4">
        <div className="flex min-w-0 flex-col gap-y-1">
          <Text size="small" leading="compact" weight="plus">
            {t("storeCredits.setting.label")}
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            {t("storeCredits.setting.line1")}
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            {t("storeCredits.setting.line2")}
          </Text>
          {isError && (
            <Text size="small" className="text-ui-fg-error">
              {t("storeCredits.setting.loadError")}
            </Text>
          )}
        </div>
        <Switch
          className="shrink-0"
          aria-label={t("storeCredits.setting.label")}
          checked={on}
          disabled={isPending || isError || saving}
          onCheckedChange={(next) =>
            mutate(next, {
              onSuccess: (saved) =>
                toast.success(
                  saved.accepts_network_credit
                    ? t("storeCredits.setting.savedOn")
                    : t("storeCredits.setting.savedOff")
                ),
              onError: () => toast.error(t("storeCredits.setting.saveError")),
            })
          }
        />
      </div>
    </Container>
  )
}
