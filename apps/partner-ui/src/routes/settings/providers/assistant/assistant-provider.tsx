import { Button, Heading, Input, Label, Text, toast, usePrompt } from "@medusajs/ui"
import { FormEvent, useState } from "react"
import { useTranslation } from "react-i18next"

import { FormSkeleton } from "../../../../components/common/skeleton"
import { RouteFocusModal, StackedFocusModal, useRouteModal } from "../../../../components/modals"
import {
  useDeletePartnerProvider,
  usePartnerProviders,
  useSavePartnerProvider,
  type PartnerAiAssistant,
} from "../../../../hooks/api/partner-providers"

/**
 * Settings → Providers → AI assistant: which model answers, what it used this
 * month, and the partner's own Claude key. Whether JYT provides Claude, and
 * how much of it, is JYT's to set: shown here, never changed here.
 */
export const AssistantProvider = () => {
  const { t } = useTranslation()
  const { data, isPending } = usePartnerProviders()

  return (
    <RouteFocusModal>
      <RouteFocusModal.Header>
        <RouteFocusModal.Title asChild>
          <span className="sr-only">{t("partner.providers.assistant.heading", "AI assistant")}</span>
        </RouteFocusModal.Title>
        <RouteFocusModal.Description className="sr-only">
          {t("partner.providers.assistant.description", "Which AI model answers in your assistant")}
        </RouteFocusModal.Description>
      </RouteFocusModal.Header>
      {isPending ? (
        <RouteFocusModal.Body className="flex justify-center overflow-y-auto">
          <FormSkeleton fields={2} className="w-full max-w-[560px] px-6 py-10" />
        </RouteFocusModal.Body>
      ) : (
        <AssistantForm assistant={data?.ai_assistant} />
      )}
    </RouteFocusModal>
  )
}

const usd = (n: number) => `$${n.toFixed(2)}`

export const AssistantForm = ({ assistant }: { assistant?: PartnerAiAssistant }) => {
  const { t, i18n } = useTranslation()
  const prompt = usePrompt()
  const { handleSuccess } = useRouteModal()
  const save = useSavePartnerProvider()
  const remove = useDeletePartnerProvider()
  const [apiKey, setApiKey] = useState("")
  const own = assistant?.own ?? null
  const provided = assistant?.provided

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await save.mutateAsync({ category: "ai", provider: "anthropic", api_key: apiKey.trim() })
      toast.success(t("partner.providers.assistant.saved", "Your key is saved. Your assistant now uses it."))
      handleSuccess()
    } catch (err: any) {
      toast.error(err?.message || t("partner.providers.assistant.saveFailed", "Could not save. Please check the key."))
    }
  }

  const onRemove = async () => {
    if (!own) return
    const confirmed = await prompt({
      title: t("partner.providers.assistant.removeTitle", "Remove your Claude key?"),
      description: t(
        "partner.providers.assistant.removeDescription",
        "Your key is deleted from JYT. Your assistant keeps working without it."
      ),
      confirmText: t("partner.providers.assistant.remove", "Remove my key"),
      cancelText: t("actions.cancel"),
    })
    if (!confirmed) return
    try {
      await remove.mutateAsync(own.provider.id)
      toast.success(t("partner.providers.assistant.removed", "Your key is removed."))
      handleSuccess()
    } catch (err: any) {
      toast.error(err?.message || t("partner.providers.assistant.removeFailed", "Could not remove. Please try again."))
    }
  }

  const renews = assistant
    ? new Date(assistant.period.end).toLocaleDateString(i18n.language, { day: "numeric", month: "long", timeZone: "UTC" })
    : ""

  return (
    <form className="flex flex-1 flex-col overflow-hidden" onSubmit={onSubmit} data-testid="assistant-provider-form">
      <RouteFocusModal.Body className="flex flex-1 justify-center overflow-y-auto">
        <div className="flex w-full max-w-[560px] flex-col gap-y-8 px-6 py-10">
          <div className="flex flex-col gap-y-1">
            <Heading>{t("partner.providers.assistant.heading", "AI assistant")}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {assistant?.source === "own"
                ? t("partner.providers.assistant.sourceOwn", "Your assistant uses Claude, on your own key.")
                : assistant?.source === "jyt"
                  ? t("partner.providers.assistant.sourceJyt", "Your assistant uses Claude, provided by JYT.")
                  : t("partner.providers.assistant.sourceStandard", "Your assistant uses JYT's standard model.")}
            </Text>
          </div>
          {own ? (
            <UsageRow
              label={t("partner.providers.assistant.usedOwn", "Used on your key this month")}
              value={usd(own.cost_usd)}
              questions={own.questions}
              problem={own.problem}
            />
          ) : provided?.enabled ? (
            <UsageRow
              label={t("partner.providers.assistant.usedJyt", "Used this month")}
              value={t("partner.providers.assistant.usedOf", "{{used}} of {{limit}}", {
                used: usd(provided.cost_usd),
                limit: usd(provided.limit_usd),
              })}
              questions={provided.questions}
              problem={
                provided.limit_reached
                  ? t("partner.providers.assistant.limitReached", "Limit reached. The standard model answers until {{date}}.", { date: renews })
                  : null
              }
            />
          ) : null}
          <div className="flex flex-col gap-y-2">
            <Label htmlFor="provider-claude-key" size="small" weight="plus">
              {t("partner.providers.assistant.apiKey", "Your own Claude API key")}
            </Label>
            <Input
              id="provider-claude-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                own?.provider.api_key_hint
                  ? t("partner.providers.assistant.apiKeyKeep", "Saved ({{hint}}). Paste a new key to replace it.", {
                      hint: own.provider.api_key_hint,
                    })
                  : "sk-ant-..."
              }
            />
            <Text size="xsmall" className="text-ui-fg-subtle">
              {t("partner.providers.assistant.apiKeyHint", "Anthropic bills you for what the assistant uses.")}
            </Text>
            <HowItWorks />
          </div>
        </div>
      </RouteFocusModal.Body>
      <RouteFocusModal.Footer>
        <div className="flex items-center justify-end gap-x-2">
          {own ? (
            <Button type="button" variant="secondary" size="small" onClick={onRemove} isLoading={remove.isPending}>
              {t("partner.providers.assistant.remove", "Remove my key")}
            </Button>
          ) : (
            <RouteFocusModal.Close asChild>
              <Button type="button" variant="secondary" size="small">
                {t("actions.cancel")}
              </Button>
            </RouteFocusModal.Close>
          )}
          <Button type="submit" size="small" isLoading={save.isPending} disabled={!apiKey.trim()}>
            {own
              ? t("partner.providers.assistant.replace", "Replace key")
              : t("partner.providers.assistant.add", "Use my key")}
          </Button>
        </div>
      </RouteFocusModal.Footer>
    </form>
  )
}

const UsageRow = ({
  label,
  value,
  questions,
  problem,
}: {
  label: string
  value: string
  questions: number
  problem: string | null
}) => {
  const { t } = useTranslation()
  return (
    <div className="shadow-elevation-card-rest bg-ui-bg-component flex flex-col gap-y-1 rounded-lg px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <Text size="small" weight="plus">{label}</Text>
        <Text size="small">{value}</Text>
      </div>
      <Text size="small" className="text-ui-fg-subtle">
        {t("partner.providers.assistant.questions", "{{n}} questions answered", { n: questions })}
      </Text>
      {problem ? <Text size="small" className="text-ui-fg-error">{problem}</Text> : null}
    </div>
  )
}

/** The rest of the story, one layer up, so the form stays one field long. */
const HowItWorks = () => {
  const { t } = useTranslation()
  const items: [string, string][] = [
    [
      t("partner.providers.assistant.how.keyTitle", "Where to get a key"),
      t("partner.providers.assistant.how.key", "Sign in at platform.claude.com, add credit, then create a key under API keys. A Claude chat subscription alone does not include one."),
    ],
    [
      t("partner.providers.assistant.how.orderTitle", "Which model answers"),
      t("partner.providers.assistant.how.order", "Your own key first. Without one, Claude provided by JYT if you have it. Otherwise JYT's standard model."),
    ],
    [
      t("partner.providers.assistant.how.failTitle", "If Claude does not answer"),
      t("partner.providers.assistant.how.fail", "The standard model takes your question instead. You do not need to send it again."),
    ],
    [
      t("partner.providers.assistant.how.dataTitle", "What Claude sees"),
      t("partner.providers.assistant.how.data", "Your chat, and the shop details the assistant looks up to answer it. Your key is stored encrypted and never shown again."),
    ],
  ]
  return (
    <StackedFocusModal id="assistant-how-it-works">
      <StackedFocusModal.Trigger asChild>
        <Button type="button" variant="transparent" size="small" className="text-ui-fg-interactive self-start px-0">
          {t("partner.providers.assistant.how.open", "How this works")}
        </Button>
      </StackedFocusModal.Trigger>
      <StackedFocusModal.Content>
        <StackedFocusModal.Header>
          <StackedFocusModal.Title asChild>
            <span className="sr-only">{t("partner.providers.assistant.how.open", "How this works")}</span>
          </StackedFocusModal.Title>
          <StackedFocusModal.Description className="sr-only">
            {t("partner.providers.assistant.how.orderTitle", "Which model answers")}
          </StackedFocusModal.Description>
        </StackedFocusModal.Header>
        <StackedFocusModal.Body className="flex justify-center overflow-y-auto">
          <div className="flex w-full max-w-[560px] flex-col gap-y-6 px-6 py-10">
            <Heading>{t("partner.providers.assistant.how.open", "How this works")}</Heading>
            {items.map(([title, text]) => (
              <div key={title} className="flex flex-col gap-y-1">
                <Text size="small" weight="plus">{title}</Text>
                <Text size="small" className="text-ui-fg-subtle">{text}</Text>
              </div>
            ))}
          </div>
        </StackedFocusModal.Body>
      </StackedFocusModal.Content>
    </StackedFocusModal>
  )
}
