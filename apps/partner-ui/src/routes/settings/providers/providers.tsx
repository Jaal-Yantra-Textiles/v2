import {
  Badge,
  Button,
  Container,
  Heading,
  Input,
  Label,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { FormEvent, useState } from "react"
import { useTranslation } from "react-i18next"

import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useDeletePartnerProvider,
  usePartnerProviders,
  useSavePartnerProvider,
  type PartnerProvider,
  type PartnerProviderCategory,
} from "../../../hooks/api/partner-providers"

/**
 * #343 — Settings → Providers. Every category runs on JYT's provider by
 * default. The partner can switch email to their own Resend account (key,
 * from-address, sender name), replace it, or remove it to go back to JYT.
 * The saved key is never shown again: only its last four characters.
 */

const CATEGORY_LABELS: Record<string, string> = {
  email: "Email",
  storage: "File storage",
  payment: "Payments",
  shipping: "Shipping",
  ai: "AI",
  social_login: "Social sign-in",
}

const CategoryRow = ({
  row,
  own,
}: {
  row: PartnerProviderCategory
  own?: PartnerProvider
}) => {
  const { t } = useTranslation()
  return (
    <div
      className="flex items-center justify-between px-6 py-4"
      data-testid={`provider-category-${row.category}`}
    >
      <div className="flex flex-col">
        <Text size="small" weight="plus" className="text-ui-fg-base">
          {t(`partner.providers.categories.${row.category}`, CATEGORY_LABELS[row.category] ?? row.category)}
        </Text>
        {own ? (
          <Text size="small" className="text-ui-fg-subtle">
            {own.name}
            {own.from_email ? ` · ${own.from_email}` : ""}
            {own.api_key_hint ? ` · ${own.api_key_hint}` : ""}
          </Text>
        ) : !row.can_own ? (
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.providers.comingSoon", "Your own account here is coming soon.")}
          </Text>
        ) : null}
      </div>
      {row.mode === "own" ? (
        <Badge color="green" size="2xsmall">
          {t("partner.providers.mode.own", "Your own")}
        </Badge>
      ) : (
        <Badge color="grey" size="2xsmall">
          {t("partner.providers.mode.default", "JYT default")}
        </Badge>
      )}
    </div>
  )
}

export const EmailProviderForm = ({ current }: { current?: PartnerProvider }) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const save = useSavePartnerProvider()
  const remove = useDeletePartnerProvider()
  const [apiKey, setApiKey] = useState("")
  const [fromEmail, setFromEmail] = useState(current?.from_email ?? "")
  const [fromName, setFromName] = useState(current?.from_name ?? "")

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await save.mutateAsync({
        category: "email",
        provider: "resend",
        api_key: apiKey.trim(),
        from_email: fromEmail.trim(),
        from_name: fromName.trim() || null,
      })
      setApiKey("")
      toast.success(t("partner.providers.email.saved", "Your email account is saved. Your emails now go out from it."))
    } catch (err: any) {
      toast.error(err?.message || t("partner.providers.email.saveFailed", "Could not save. Please check the details."))
    }
  }

  const onRemove = async () => {
    if (!current) return
    const confirmed = await prompt({
      title: t("partner.providers.email.removeTitle", "Go back to JYT's email?"),
      description: t(
        "partner.providers.email.removeDescription",
        "Your Resend key is deleted from JYT. Your emails go out through JYT again."
      ),
      confirmText: t("partner.providers.email.remove", "Remove my account"),
      cancelText: t("actions.cancel"),
    })
    if (!confirmed) return
    try {
      await remove.mutateAsync(current.id)
      toast.success(t("partner.providers.email.removed", "Back on JYT's email."))
    } catch (err: any) {
      toast.error(err?.message || t("partner.providers.email.removeFailed", "Could not remove. Please try again."))
    }
  }

  return (
    <form className="flex flex-col gap-y-4 px-6 py-4" onSubmit={onSubmit} data-testid="email-provider-form">
      <Text size="small" className="text-ui-fg-subtle">
        {t(
          "partner.providers.email.intro",
          "Send your shop's emails from your own Resend account. The from-address must be on a domain you verified in Resend."
        )}
      </Text>
      <div className="flex flex-col gap-y-2">
        <Label htmlFor="provider-api-key" size="small" weight="plus">
          {t("partner.providers.email.apiKey", "Resend API key")}
        </Label>
        <Input
          id="provider-api-key"
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={
            current?.api_key_hint
              ? t("partner.providers.email.apiKeyKeep", "Saved ({{hint}}). Paste a new key to replace it.", {
                  hint: current.api_key_hint,
                })
              : "re_..."
          }
        />
      </div>
      <div className="flex flex-col gap-y-2">
        <Label htmlFor="provider-from-email" size="small" weight="plus">
          {t("partner.providers.email.fromEmail", "From email")}
        </Label>
        <Input
          id="provider-from-email"
          type="email"
          value={fromEmail}
          onChange={(e) => setFromEmail(e.target.value)}
          placeholder="hello@yourshop.com"
        />
      </div>
      <div className="flex flex-col gap-y-2">
        <Label htmlFor="provider-from-name" size="small" weight="plus">
          {t("partner.providers.email.fromName", "Sender name")}
        </Label>
        <Input
          id="provider-from-name"
          value={fromName}
          onChange={(e) => setFromName(e.target.value)}
          placeholder={t("partner.providers.email.fromNamePlaceholder", "Your shop name")}
        />
      </div>
      <div className="flex items-center justify-end gap-x-2">
        {current ? (
          <Button type="button" variant="secondary" size="small" onClick={onRemove} isLoading={remove.isPending}>
            {t("partner.providers.email.remove", "Remove my account")}
          </Button>
        ) : null}
        <Button
          type="submit"
          size="small"
          isLoading={save.isPending}
          disabled={!fromEmail.trim() || (!current && !apiKey.trim())}
        >
          {current
            ? t("partner.providers.email.replace", "Save changes")
            : t("partner.providers.email.add", "Use my account")}
        </Button>
      </div>
    </form>
  )
}

export const SettingsProviders = () => {
  const { t } = useTranslation()
  const { data, isPending } = usePartnerProviders()
  const categories = data?.categories ?? []
  const providers = data?.providers ?? []
  const ownEmail = providers.find((p) => p.category === "email")

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">{t("partner.providers.heading", "Providers")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t(
              "partner.providers.subHeading",
              "Your shop uses JYT's providers by default. Switch one to your own account any time."
            )}
          </Text>
        </div>
        {isPending ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">
              {t("general.loading", "Loading...")}
            </Text>
          </div>
        ) : (
          categories.map((row) => (
            <CategoryRow
              key={row.category}
              row={row}
              own={providers.find((p) => p.id === row.provider_id)}
            />
          ))
        )}
      </Container>
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">{t("partner.providers.email.heading", "Your own email")}</Heading>
        </div>
        {isPending ? null : <EmailProviderForm key={ownEmail?.id ?? "new"} current={ownEmail} />}
      </Container>
    </SingleColumnPage>
  )
}
