import { Heading, Text } from "@medusajs/ui"
import type { ComponentType } from "react"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { FormSkeleton } from "../../../../components/common/skeleton"
import { RouteDrawer } from "../../../../components/modals"
import { usePartnerProviders } from "../../../../hooks/api/partner-providers"
import { EmailAccountForm, ShippingAccountForm, type AccountFormProps } from "../components/account-form"
import { AiAccountForm } from "../components/ai-account-form"
import { SocialAccountForm } from "../components/social-account-form"

const FORMS: Record<string, { name: string; Form: ComponentType<AccountFormProps> }> = {
  email: { name: "Resend", Form: EmailAccountForm },
  shipping: { name: "Delhivery", Form: ShippingAccountForm },
  ai: { name: "Claude", Form: AiAccountForm },
  social_login: { name: "sign-in", Form: SocialAccountForm },
}

/** Add or edit one account: /settings/providers/:category/add and /:category/:id/edit. */
export const ProviderAccount = () => {
  const { t } = useTranslation()
  const { category = "", id } = useParams()
  const { data, isPending } = usePartnerProviders()

  const kind = FORMS[category]
  const canOwn = data?.categories.some((c) => c.category === category && c.can_own)
  const accounts = (data?.providers ?? []).filter((p) => p.category === category)
  const current = id ? accounts.find((p) => p.id === id) : undefined
  const name = (category === "social_login" && current?.name) || kind?.name || ""
  const missing = !kind || !canOwn || (id && !current)

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>
            {id
              ? t("partner.providers.form.editTitle", "Edit {{name}} account", { name })
              : t("partner.providers.form.addTitle", "Add your {{name}} account", { name })}
          </Heading>
        </RouteDrawer.Title>
      </RouteDrawer.Header>
      {isPending ? (
        <RouteDrawer.Body>
          <FormSkeleton fields={3} className="" />
        </RouteDrawer.Body>
      ) : missing ? (
        <RouteDrawer.Body>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.providers.form.missing", "This account isn't here any more. Close this and pick another.")}
          </Text>
        </RouteDrawer.Body>
      ) : (
        <kind.Form key={current?.id ?? "new"} current={current} hasOthers={accounts.length > 0} />
      )}
    </RouteDrawer>
  )
}
