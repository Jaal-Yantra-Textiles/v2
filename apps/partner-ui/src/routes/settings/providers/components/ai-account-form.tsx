import { Button, Drawer, Input, Label, Text, toast, usePrompt } from "@medusajs/ui"
import { FormEvent, useState } from "react"
import { useTranslation } from "react-i18next"

import { StackedDrawer } from "../../../../components/modals"
import {
  useDeletePartnerProvider,
  usePartnerProviders,
  useSavePartnerProvider,
  useUpdatePartnerProvider,
  type PartnerProvider,
} from "../../../../hooks/api/partner-providers"

/**
 * The partner's own Claude account, for their assistant. Form body and footer
 * only: mount it inside a RouteDrawer. Whether JYT provides Claude, and how
 * much of it, is JYT's to set: AiUsageNote shows it, nothing here changes it.
 */
export const AiAccountForm = ({ current, onDone }: { current?: PartnerProvider; onDone: () => void }) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const save = useSavePartnerProvider()
  const update = useUpdatePartnerProvider()
  const remove = useDeletePartnerProvider()
  const [apiKey, setApiKey] = useState("")

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const api_key = apiKey.trim()
    try {
      if (current) await update.mutateAsync({ id: current.id, body: { api_key } })
      else await save.mutateAsync({ category: "ai", provider: "anthropic", api_key })
      toast.success(t("partner.providers.assistant.saved", "Your key is saved. Your assistant now uses it."))
      onDone()
    } catch (err: any) {
      toast.error(err?.message || t("partner.providers.assistant.saveFailed", "Could not save. Please check the key."))
    }
  }

  const onRemove = async () => {
    if (!current) return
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
      await remove.mutateAsync(current.id)
      toast.success(t("partner.providers.assistant.removed", "Your key is removed."))
      onDone()
    } catch (err: any) {
      toast.error(err?.message || t("partner.providers.assistant.removeFailed", "Could not remove. Please try again."))
    }
  }

  return (
    <form className="flex flex-1 flex-col overflow-hidden" onSubmit={onSubmit} data-testid="ai-account-form">
      <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
        <AiUsageNote />
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="provider-claude-key" size="small" weight="plus">
            {t("partner.providers.assistant.apiKey", "Your Claude API key")}
          </Label>
          <Input
            id="provider-claude-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              current?.api_key_hint
                ? t("partner.providers.assistant.apiKeyKeep", "Saved ({{hint}}). Paste a new key to replace it.", {
                    hint: current.api_key_hint,
                  })
                : "sk-ant-..."
            }
          />
          <Text size="xsmall" className="text-ui-fg-subtle">
            {t("partner.providers.assistant.apiKeyHint", "Anthropic bills you for what the assistant uses.")}
          </Text>
          <HowItWorks />
        </div>
      </Drawer.Body>
      <Drawer.Footer>
        {current ? (
          <Button type="button" variant="secondary" size="small" onClick={onRemove} isLoading={remove.isPending}>
            {t("partner.providers.assistant.remove", "Remove my key")}
          </Button>
        ) : null}
        <Button type="submit" size="small" isLoading={save.isPending || update.isPending} disabled={!apiKey.trim()}>
          {current
            ? t("partner.providers.assistant.replace", "Replace key")
            : t("partner.providers.assistant.add", "Use my key")}
        </Button>
      </Drawer.Footer>
    </form>
  )
}

const usd = (n: number) => `$${n.toFixed(2)}`

/** One line: who answers and what was used this month. Two when something is wrong. */
export const AiUsageNote = (_: { category?: string }) => {
  const { t, i18n } = useTranslation()
  const { data } = usePartnerProviders()
  const assistant = data?.ai_assistant
  if (!assistant) return null
  const { source, own, provided } = assistant
  const used = source === "own" ? own : provided
  const questions = t("partner.providers.assistant.questions", "{{n}} questions this month", { n: used?.questions ?? 0 })
  const line =
    source === "own"
      ? `${questions}, ${usd(own?.cost_usd ?? 0)}`
      : provided.enabled
        ? `${questions}, ${t("partner.providers.assistant.usedOf", "{{used}} of {{limit}}", {
            used: usd(provided.cost_usd),
            limit: usd(provided.limit_usd),
          })}`
        : t("partner.providers.assistant.standard", "JYT's standard model")
  const problem =
    source === "own"
      ? own?.problem
      : provided.limit_reached
        ? t("partner.providers.assistant.limitReached", "Limit reached. The standard model answers until {{date}}.", {
            date: new Date(assistant.period.end).toLocaleDateString(i18n.language, {
              day: "numeric",
              month: "long",
              timeZone: "UTC",
            }),
          })
        : null
  return (
    <div className="flex flex-col" data-testid="ai-usage-note">
      <Text size="small" className="text-ui-fg-subtle">{String(line)}</Text>
      {problem ? <Text size="small" className="text-ui-fg-error">{String(problem)}</Text> : null}
    </div>
  )
}

/** The rest of the story, one layer up, so the form stays one field long. */
const HowItWorks = () => {
  const { t } = useTranslation()
  const title = String(t("partner.providers.assistant.how.open", "How this works"))
  const items: [string, string][] = [
    [
      t("partner.providers.assistant.how.keyTitle", "Where to get a key"),
      t("partner.providers.assistant.how.key", "Sign in at platform.claude.com, add credit, then create a key under API keys."),
    ],
    [
      t("partner.providers.assistant.how.orderTitle", "Which model answers"),
      t("partner.providers.assistant.how.order", "Your own key first. Without one, Claude provided by JYT if you have it. Otherwise JYT's standard model."),
    ],
    [
      t("partner.providers.assistant.how.failTitle", "If Claude does not answer"),
      t("partner.providers.assistant.how.fail", "The standard model takes your question instead. If Claude stops half way, the assistant tells you."),
    ],
    [
      t("partner.providers.assistant.how.dataTitle", "What Claude sees"),
      t("partner.providers.assistant.how.data", "Your chat, and the shop details the assistant looks up to answer it. Your key is stored encrypted and never shown again."),
    ],
  ]
  return (
    <StackedDrawer id="ai-how-it-works">
      <StackedDrawer.Trigger asChild>
        <Button type="button" variant="transparent" size="small" className="text-ui-fg-interactive self-start px-0">
          {title}
        </Button>
      </StackedDrawer.Trigger>
      <StackedDrawer.Content>
        <StackedDrawer.Header>
          <StackedDrawer.Title>{title}</StackedDrawer.Title>
          <StackedDrawer.Description className="sr-only">
            {t("partner.providers.assistant.how.orderTitle", "Which model answers")}
          </StackedDrawer.Description>
        </StackedDrawer.Header>
        <StackedDrawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
          {items.map(([heading, text]) => (
            <div key={heading} className="flex flex-col gap-y-1">
              <Text size="small" weight="plus">{heading}</Text>
              <Text size="small" className="text-ui-fg-subtle">{text}</Text>
            </div>
          ))}
        </StackedDrawer.Body>
      </StackedDrawer.Content>
    </StackedDrawer>
  )
}
