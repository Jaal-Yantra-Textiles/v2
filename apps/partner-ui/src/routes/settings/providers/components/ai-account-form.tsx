import { zodResolver } from "@hookform/resolvers/zod"
import { Text } from "@medusajs/ui"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import * as zod from "zod"

import { usePartnerProviders } from "../../../../hooks/api/partner-providers"
import { AccountShell, KeyField, keySchema, useAccountSave, type AccountFormProps } from "./account-form"
import { HowItWorks } from "./how-it-works"

const schema = (editing: boolean) =>
  zod.object({
    api_key: keySchema(editing).refine((v) => v === "" || v.startsWith("sk-ant-"), {
      message: "This isn't a Claude API key. It starts with sk-ant-",
    }),
    make_default: zod.boolean(),
  })

/**
 * The partner's own Claude account, for their assistant. Whether JYT provides
 * Claude, and how much of it, is JYT's to set: AiUsageNote shows it, nothing
 * here changes it.
 */
export const AiAccountForm = ({ current, hasOthers }: AccountFormProps) => {
  const { t } = useTranslation()
  const { save, update, run, isPending } = useAccountSave(current)
  const form = useForm<zod.infer<ReturnType<typeof schema>>>({
    resolver: zodResolver(schema(!!current)),
    defaultValues: { api_key: "", make_default: true },
  })
  return (
    <AccountShell
      form={form}
      isPending={isPending}
      askDefault={!current && hasOthers}
      onSubmit={(v) =>
        run(() =>
          current
            ? update.mutateAsync({ id: current.id, body: { api_key: v.api_key || undefined } })
            : save.mutateAsync({ category: "ai", provider: "anthropic", api_key: v.api_key, make_default: v.make_default })
        )
      }
    >
      <AiUsageNote />
      <KeyField
        form={form}
        current={current}
        label={t("partner.providers.assistant.apiKey", "Your Claude API key")}
        placeholder="sk-ant-..."
      >
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.providers.assistant.apiKeyHint", "Anthropic bills you for what the assistant uses.")}
        </Text>
        <HowItWorks
          items={[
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
          ]}
        />
      </KeyField>
    </AccountShell>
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
