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
import { Link } from "react-router-dom"

import { FormSkeleton, ListSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useDeletePartnerProvider,
  usePartnerProviders,
  useSavePartnerProvider,
  useUpdatePartnerProvider,
  type PartnerAiAssistant,
  type PartnerProvider,
  type PartnerProviderCategory,
} from "../../../hooks/api/partner-providers"

/**
 * #343 — Settings → Providers. Every category runs on JYT's provider by
 * default. The partner can switch email to their own Resend account (key,
 * from-address, sender name), replace it, or remove it to go back to JYT.
 * On their dedicated server they can also add their own Delhivery account
 * (API token, test or live): the server then prices and books on it.
 * A saved key is never shown again: only its last four characters.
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
            {own.category === "shipping" && own.mode
              ? ` · ${own.mode === "test" ? t("partner.providers.shipping.modeTest", "Test") : t("partner.providers.shipping.modeLive", "Live")}`
              : ""}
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

/** The assistant's row: who answers, and a way in. Its form opens on top. */
const AssistantRow = ({ assistant }: { assistant: PartnerAiAssistant }) => {
  const { t } = useTranslation()
  const { source, own, provided } = assistant
  const detail =
    source === "own"
      ? `Claude · ${own?.provider.api_key_hint ?? ""}`
      : source === "jyt"
        ? t("partner.providers.assistant.byJyt", "Claude, provided by JYT")
        : provided.limit_reached
          ? t("partner.providers.assistant.limitRow", "Claude limit reached this month")
          : t("partner.providers.assistant.standard", "JYT's standard model")
  return (
    <div className="flex items-center justify-between gap-x-4 px-6 py-4" data-testid="provider-category-ai">
      <div className="flex min-w-0 flex-col">
        <Text size="small" weight="plus" className="text-ui-fg-base">
          {t("partner.providers.assistant.heading", "AI assistant")}
        </Text>
        <Text size="small" className="text-ui-fg-subtle">{String(detail)}</Text>
        {own?.problem ? <Text size="small" className="text-ui-fg-error">{own.problem}</Text> : null}
      </div>
      <div className="flex shrink-0 items-center gap-x-2">
        <Button size="small" variant="transparent" asChild>
          <Link to="assistant">{t("partner.providers.assistant.manage", "Manage")}</Link>
        </Button>
        {source === "own" ? (
          <Badge color="green" size="2xsmall">{t("partner.providers.mode.own", "Your own")}</Badge>
        ) : (
          <Badge color="grey" size="2xsmall">{t("partner.providers.mode.default", "JYT default")}</Badge>
        )}
      </div>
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

export const ShippingProviderForm = ({ current }: { current?: PartnerProvider }) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const save = useSavePartnerProvider()
  const update = useUpdatePartnerProvider()
  const remove = useDeletePartnerProvider()
  const [apiKey, setApiKey] = useState("")
  const [mode, setMode] = useState<"test" | "live">(current?.mode === "test" ? "test" : "live")

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      if (current) {
        // A blank token keeps the saved one; test/live may change.
        await update.mutateAsync({ id: current.id, body: { api_key: apiKey.trim() || undefined, mode } })
      } else {
        await save.mutateAsync({ category: "shipping", provider: "delhivery", api_key: apiKey.trim(), mode })
      }
      setApiKey("")
      toast.success(
        t("partner.providers.shipping.saved", "Your Delhivery account is saved. Courier costs and bookings now use it.")
      )
    } catch (err: any) {
      toast.error(err?.message || t("partner.providers.shipping.saveFailed", "Could not save. Please check the token."))
    }
  }

  const onRemove = async () => {
    if (!current) return
    const confirmed = await prompt({
      title: t("partner.providers.shipping.removeTitle", "Remove your Delhivery account?"),
      description: t(
        "partner.providers.shipping.removeDescription",
        "Your Delhivery token is deleted from your server. Delhivery prices and bookings stop until you add it again."
      ),
      confirmText: t("partner.providers.shipping.remove", "Remove my Delhivery"),
      cancelText: t("actions.cancel"),
    })
    if (!confirmed) return
    try {
      await remove.mutateAsync(current.id)
      toast.success(t("partner.providers.shipping.removed", "Your Delhivery account is removed."))
    } catch (err: any) {
      toast.error(err?.message || t("partner.providers.shipping.removeFailed", "Could not remove. Please try again."))
    }
  }

  const ModeButton = ({ value, label }: { value: "test" | "live"; label: string }) => (
    <Button
      type="button"
      size="small"
      variant={mode === value ? "primary" : "secondary"}
      aria-pressed={mode === value}
      data-testid={`shipping-mode-${value}`}
      onClick={() => setMode(value)}
    >
      {label}
    </Button>
  )

  return (
    <form className="flex flex-col gap-y-4 px-6 py-4" onSubmit={onSubmit} data-testid="shipping-provider-form">
      <Text size="small" className="text-ui-fg-subtle">
        {t(
          "partner.providers.shipping.intro",
          "Use your own Delhivery account. Your shop prices Delhivery shipping and books parcels on it. Find the API token in your Delhivery dashboard under Settings → API setup."
        )}
      </Text>
      <div className="flex flex-col gap-y-2">
        <Label htmlFor="provider-delhivery-token" size="small" weight="plus">
          {t("partner.providers.shipping.apiKey", "Delhivery API token")}
        </Label>
        <Input
          id="provider-delhivery-token"
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={
            current?.api_key_hint
              ? t("partner.providers.shipping.apiKeyKeep", "Saved ({{hint}}). Paste a new token to replace it.", {
                  hint: current.api_key_hint,
                })
              : t("partner.providers.shipping.apiKeyPlaceholder", "Paste your Delhivery API token")
          }
        />
      </div>
      <div className="flex flex-col gap-y-2">
        <Label size="small" weight="plus">
          {t("partner.providers.shipping.mode", "Account")}
        </Label>
        <div className="flex gap-x-2">
          <ModeButton value="live" label={t("partner.providers.shipping.modeLive", "Live")} />
          <ModeButton value="test" label={t("partner.providers.shipping.modeTest", "Test")} />
        </div>
        <Text size="xsmall" className="text-ui-fg-subtle">
          {mode === "test"
            ? t("partner.providers.shipping.modeTestHint", "Test uses Delhivery's staging server and needs a staging token.")
            : t("partner.providers.shipping.modeLiveHint", "Live books real, billable parcels on your account.")}
        </Text>
      </div>
      <div className="flex items-center justify-end gap-x-2">
        {current ? (
          <Button type="button" variant="secondary" size="small" onClick={onRemove} isLoading={remove.isPending}>
            {t("partner.providers.shipping.remove", "Remove my Delhivery")}
          </Button>
        ) : null}
        <Button
          type="submit"
          size="small"
          isLoading={save.isPending || update.isPending}
          disabled={!current && !apiKey.trim()}
        >
          {current
            ? t("partner.providers.shipping.replace", "Save changes")
            : t("partner.providers.shipping.add", "Use my Delhivery")}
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
  const ownShipping = providers.find((p) => p.category === "shipping")
  // Only where the server can use it: the partner's dedicated server.
  const canOwnShipping = categories.some((c) => c.category === "shipping" && c.can_own)

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet>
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
          <ListSkeleton rows={4} />
        ) : (
          categories.map((row) =>
            row.category === "ai" && data?.ai_assistant ? (
              <AssistantRow key={row.category} assistant={data.ai_assistant} />
            ) : (
              <CategoryRow
                key={row.category}
                row={row}
                own={providers.find((p) => p.id === row.provider_id)}
              />
            )
          )
        )}
      </Container>
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">{t("partner.providers.email.heading", "Your own email")}</Heading>
        </div>
        {isPending ? (
          <FormSkeleton fields={3} className="px-6 py-4" />
        ) : (
          <EmailProviderForm key={ownEmail?.id ?? "new"} current={ownEmail} />
        )}
      </Container>
      {!isPending && canOwnShipping ? (
        <Container className="divide-y p-0">
          <div className="px-6 py-4">
            <Heading level="h2">{t("partner.providers.shipping.heading", "Your own Delhivery")}</Heading>
          </div>
          <ShippingProviderForm key={ownShipping?.id ?? "new"} current={ownShipping} />
        </Container>
      ) : null}
    </SingleColumnPage>
  )
}
