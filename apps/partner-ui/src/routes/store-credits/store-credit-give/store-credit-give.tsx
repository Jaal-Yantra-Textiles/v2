import { Button, Heading, Input, ProgressTabs, Text, Textarea, toast } from "@medusajs/ui"
import { ReactNode, useState } from "react"
import { useTranslation } from "react-i18next"

import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import {
  useGiveStoreCredit,
  usePreviewStoreCredit,
  type StoreCreditGiven,
  type StoreCreditPreview,
} from "../../../hooks/api/store-credits"
import { useDate } from "../../../hooks/use-date"
import {
  MAX_NOTE_LENGTH,
  checkGiveCreditForm,
  creditMoney,
  giveWasEmailed,
  idempotencyKeyFor,
  isGiveRateLimited,
  type GiveCreditBody,
  type GiveCreditForm,
  type GiveCreditProblem,
} from "../../../lib/store-credit"

/**
 * Give a customer credit for this partner's own store.
 *
 * Two steps, each with its own scroll so the buttons never move:
 *   1. Details: email, amount, note, expiry.
 *   2. Check and send: the server's PREVIEW (it wrote nothing) with the exact
 *      email. Only here can the credit be given.
 * Then a result that says whether the email really went out, as the server
 * reported it.
 */
type Step = "details" | "check"

export const StoreCreditGive = () => (
  <RouteFocusModal>
    <GiveSteps />
  </RouteFocusModal>
)

const todayAsDay = () => {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const GiveSteps = () => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const preview = usePreviewStoreCredit()
  const give = useGiveStoreCredit()

  const [step, setStep] = useState<Step>("details")
  const [form, setForm] = useState<GiveCreditForm>({ email: "", amount: "", note: "", expiry: "" })
  const [problems, setProblems] = useState<Partial<Record<keyof GiveCreditForm, GiveCreditProblem>>>({})
  const [serverProblem, setServerProblem] = useState<string | null>(null)
  // The body the server previewed. The real give sends exactly this, never the live form.
  // `key` goes with the real give: the same checked credit keeps it, so a retry cannot give it twice.
  const [checked, setChecked] = useState<{ body: GiveCreditBody; preview: StoreCreditPreview; key: string } | null>(
    null
  )
  // Why the last real give was refused. Shown on the check step; what was typed stays.
  const [giveProblem, setGiveProblem] = useState<{ message: string; rateLimited: boolean } | null>(null)
  const [done, setDone] = useState<StoreCreditGiven | null>(null)

  const problemText: Record<GiveCreditProblem, string> = {
    emailMissing: t("storeCredits.form.problems.emailMissing"),
    emailInvalid: t("storeCredits.form.problems.emailInvalid"),
    amountMissing: t("storeCredits.form.problems.amountMissing"),
    amountInvalid: t("storeCredits.form.problems.amountInvalid"),
    amountTooPrecise: t("storeCredits.form.problems.amountTooPrecise"),
    amountTooLarge: t("storeCredits.form.problems.amountTooLarge"),
    noteTooLong: t("storeCredits.form.problems.noteTooLong"),
    expiryInvalid: t("storeCredits.form.problems.expiryInvalid"),
    expiryPast: t("storeCredits.form.problems.expiryPast"),
  }
  const problemOf = (field: keyof GiveCreditForm) => (problems[field] ? problemText[problems[field]!] : undefined)

  const set = (field: keyof GiveCreditForm) => (value: string) => {
    setForm((f) => ({ ...f, [field]: value }))
    setProblems((p) => ({ ...p, [field]: undefined }))
    setServerProblem(null)
  }

  /** Ask the server what would happen. Nothing is written. */
  const runPreview = async () => {
    const check = checkGiveCreditForm(form)
    if (!check.ok) {
      setProblems(check.problems)
      return
    }
    setProblems({})
    setServerProblem(null)
    try {
      const out = await preview.mutateAsync(check.body)
      setChecked((last) => ({
        body: check.body,
        preview: out,
        key: idempotencyKeyFor(last, check.body, () => crypto.randomUUID()),
      }))
      setGiveProblem(null)
      setStep("check")
    } catch (e: any) {
      setServerProblem(e?.message || t("storeCredits.form.previewError"))
    }
  }

  const submit = async () => {
    if (!checked) return
    setGiveProblem(null)
    try {
      const out = await give.mutateAsync({ ...checked.body, idempotency_key: checked.key })
      setDone(out)
      const email = out.grant.customer_email
      if (giveWasEmailed(out)) toast.success(t("storeCredits.done.toastSent", { email }))
      else toast.warning(t("storeCredits.done.toastNotSent"))
    } catch (e: any) {
      // Stay on this step with everything as typed, and say why in place.
      setGiveProblem({
        message: e?.message || t("storeCredits.form.giveError"),
        rateLimited: isGiveRateLimited(e),
      })
    }
  }

  const status = (s: Step): "not-started" | "in-progress" | "completed" =>
    done ? "completed" : s === step ? "in-progress" : s === "details" ? "completed" : "not-started"

  const onTab = (to: string) => {
    if (done) return
    if (to === "details") setStep("details")
    // The check step is only ever reached through a fresh preview.
    else if (step !== "check") void runPreview()
  }

  return (
    <ProgressTabs value={step} onValueChange={onTab} className="flex h-full flex-col overflow-hidden">
      <RouteFocusModal.Header>
        <div className="-my-2 w-full border-l">
          <ProgressTabs.List className="flex w-full items-center justify-start">
            <ProgressTabs.Trigger status={status("details")} value="details" className="min-w-0 max-w-[200px] flex-1 truncate px-3 sm:px-4">
              {t("storeCredits.form.steps.details")}
            </ProgressTabs.Trigger>
            <ProgressTabs.Trigger status={status("check")} value="check" className="min-w-0 max-w-[200px] flex-1 truncate px-3 sm:px-4">
              <span className="hidden sm:inline">{t("storeCredits.form.steps.check")}</span>
              <span className="sm:hidden">{t("storeCredits.form.steps.checkShort")}</span>
            </ProgressTabs.Trigger>
          </ProgressTabs.List>
        </div>
        <RouteFocusModal.Title asChild>
          <Heading className="sr-only">{t("storeCredits.form.title")}</Heading>
        </RouteFocusModal.Title>
        <RouteFocusModal.Description className="sr-only">
          {t("storeCredits.form.description")}
        </RouteFocusModal.Description>
      </RouteFocusModal.Header>

      <RouteFocusModal.Body className="flex flex-1 flex-col overflow-hidden">
        <StepPane value="details">
          <div>
            <Heading>{t("storeCredits.form.title")}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {t("storeCredits.form.description")}
            </Text>
          </div>
          <Field label={t("storeCredits.form.email")} hint={t("storeCredits.form.emailHint")} problem={problemOf("email")}>
            <Input
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label={t("storeCredits.form.email")}
              aria-invalid={!!problems.email}
              placeholder="name@example.com"
              value={form.email}
              onChange={(e) => set("email")(e.target.value)}
            />
          </Field>
          <Field label={t("storeCredits.form.amount")} hint={t("storeCredits.form.amountHint")} problem={problemOf("amount")}>
            <Input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label={t("storeCredits.form.amount")}
              aria-invalid={!!problems.amount}
              className="w-full sm:w-[180px]"
              placeholder="500"
              value={form.amount}
              onChange={(e) => set("amount")(e.target.value)}
            />
          </Field>
          <Field label={t("storeCredits.form.note")} hint={t("storeCredits.form.noteHint")} problem={problemOf("note")}>
            <Textarea
              rows={3}
              maxLength={MAX_NOTE_LENGTH}
              aria-label={t("storeCredits.form.note")}
              value={form.note}
              onChange={(e) => set("note")(e.target.value)}
            />
          </Field>
          <Field label={t("storeCredits.form.expiry")} hint={t("storeCredits.form.expiryHint")} problem={problemOf("expiry")}>
            <Input
              type="date"
              min={todayAsDay()}
              aria-label={t("storeCredits.form.expiry")}
              aria-invalid={!!problems.expiry}
              className="w-full sm:w-[180px]"
              value={form.expiry}
              onChange={(e) => set("expiry")(e.target.value)}
            />
          </Field>
          {serverProblem ? (
            <div className="bg-ui-bg-subtle rounded-lg px-4 py-3" role="alert">
              <Text size="small" className="text-ui-fg-error">
                {serverProblem}
              </Text>
            </div>
          ) : null}
        </StepPane>

        <StepPane value="check">
          {done ? (
            <DonePane result={done} />
          ) : checked ? (
            <>
              {giveProblem ? (
                <div className="bg-ui-bg-subtle border-ui-border-error rounded-lg border px-4 py-3" role="alert">
                  <Text size="small" weight="plus" className="text-ui-fg-error">
                    {giveProblem.rateLimited
                      ? t("storeCredits.form.rateLimitedHeading")
                      : t("storeCredits.form.notGivenHeading")}
                  </Text>
                  <Text size="small" className="break-words">
                    {giveProblem.message}
                  </Text>
                  <Text size="small" className="text-ui-fg-subtle">
                    {giveProblem.rateLimited
                      ? t("storeCredits.form.rateLimitedHint")
                      : t("storeCredits.form.notGivenHint")}
                  </Text>
                </div>
              ) : null}
              <PreviewPane preview={checked.preview} />
            </>
          ) : null}
        </StepPane>
      </RouteFocusModal.Body>

      <RouteFocusModal.Footer>
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {done ? (
            <Button size="small" onClick={() => handleSuccess()}>
              {t("storeCredits.form.close")}
            </Button>
          ) : (
            <>
              <RouteFocusModal.Close asChild>
                <Button size="small" variant="secondary">
                  {t("storeCredits.form.cancel")}
                </Button>
              </RouteFocusModal.Close>
              {step === "check" ? (
                <>
                  <Button size="small" variant="secondary" disabled={give.isPending} onClick={() => setStep("details")}>
                    {t("storeCredits.form.back")}
                  </Button>
                  <Button size="small" isLoading={give.isPending} disabled={!checked} onClick={submit}>
                    {checked?.preview.email.would_send === false
                      ? t("storeCredits.form.submitNoEmail")
                      : t("storeCredits.form.submit")}
                  </Button>
                </>
              ) : (
                <Button size="small" isLoading={preview.isPending} onClick={runPreview}>
                  {t("storeCredits.form.continue")}
                </Button>
              )}
            </>
          )}
        </div>
      </RouteFocusModal.Footer>
    </ProgressTabs>
  )
}

/** One step: it scrolls by itself, the header and the buttons stay put. */
const StepPane = ({ value, children }: { value: Step; children: ReactNode }) => (
  <ProgressTabs.Content value={value} className="flex-1 overflow-y-auto data-[state=inactive]:hidden" data-lenis-prevent>
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-y-5 px-6 py-6">{children}</div>
  </ProgressTabs.Content>
)

const Field = ({
  label,
  hint,
  problem,
  children,
}: {
  label: string
  hint?: string
  problem?: string
  children: ReactNode
}) => (
  <div className="flex flex-col gap-y-1.5">
    <Text size="small" weight="plus">
      {label}
    </Text>
    {hint ? (
      <Text size="small" className="text-ui-fg-subtle">
        {hint}
      </Text>
    ) : null}
    {children}
    {problem ? (
      <Text size="small" className="text-ui-fg-error" role="alert">
        {problem}
      </Text>
    ) : null}
  </div>
)

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-1 gap-x-4 gap-y-0.5 px-4 py-2.5 sm:grid-cols-[140px_1fr]">
    <Text size="small" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="small" className="min-w-0 break-words">
      {children}
    </Text>
  </div>
)

/** What the server says would happen, and the exact email. Nothing has been written. */
const PreviewPane = ({ preview }: { preview: StoreCreditPreview }) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const { grant, email } = preview

  return (
    <>
      <div>
        <Heading>{t("storeCredits.preview.heading")}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {t("storeCredits.preview.nothingYet")}
        </Text>
      </div>

      <div className="shadow-elevation-card-rest bg-ui-bg-base divide-y rounded-lg">
        <Fact label={t("storeCredits.preview.to")}>{grant.customer_email}</Fact>
        <Fact label={t("storeCredits.preview.amount")}>
          <span className="txt-compact-small-plus tabular-nums">{creditMoney(grant.amount, grant.currency_code)}</span>
        </Fact>
        <Fact label={t("storeCredits.preview.worksIn")}>
          {grant.spendable_at || t("storeCredits.preview.worksInFallback")}
        </Fact>
        <Fact label={t("storeCredits.preview.paidBy")}>{t("storeCredits.preview.paidByYou")}</Fact>
        <Fact label={t("storeCredits.preview.expires")}>
          {grant.expires_at ? getFullDate({ date: grant.expires_at }) : t("storeCredits.noExpiry")}
        </Fact>
        {grant.note ? <Fact label={t("storeCredits.preview.note")}>{grant.note}</Fact> : null}
      </div>

      <div className="flex flex-col gap-y-2">
        <Text size="small" weight="plus">
          {t("storeCredits.preview.emailHeading")}
        </Text>
        {email.would_send ? (
          <div className="shadow-elevation-card-rest bg-ui-bg-base overflow-hidden rounded-lg">
            <div className="divide-y border-b">
              <Fact label={t("storeCredits.preview.emailFrom")}>{email.from}</Fact>
              <Fact label={t("storeCredits.preview.emailTo")}>{email.to}</Fact>
              <Fact label={t("storeCredits.preview.emailSubject")}>
                <span className="txt-compact-small-plus">{email.subject}</span>
              </Fact>
            </div>
            {/* The server's own HTML, shown as the customer's mail app would: no scripts, no access to this page. */}
            <iframe
              title={t("storeCredits.preview.emailFrameTitle")}
              sandbox=""
              srcDoc={email.html}
              className="block h-[420px] w-full bg-white"
            />
          </div>
        ) : (
          <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
            <Text size="small">{t("storeCredits.preview.noEmail")}</Text>
            {email.reason ? (
              <Text size="small" className="text-ui-fg-subtle">
                {email.reason}
              </Text>
            ) : null}
          </div>
        )}
      </div>
    </>
  )
}

/** After a real give: what is in place, and whether the email really went out. */
const DonePane = ({ result }: { result: StoreCreditGiven }) => {
  const { t } = useTranslation()
  const email = result.grant.customer_email
  const sent = giveWasEmailed(result)

  return (
    <>
      <div>
        <Heading>{t("storeCredits.done.heading")}</Heading>
        <Text size="small" className="text-ui-fg-subtle break-words">
          {t("storeCredits.done.given", {
            email,
            amount: creditMoney(result.grant.remaining, result.grant.currency_code),
          })}
        </Text>
      </div>

      {sent ? (
        <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
          <Text size="small" weight="plus" className="break-words">
            {t("storeCredits.done.emailSent", { email })}
          </Text>
        </div>
      ) : (
        <div className="bg-ui-bg-subtle border-ui-border-error rounded-lg border px-4 py-3" role="alert">
          <Text size="small" weight="plus" className="text-ui-fg-error">
            {t("storeCredits.done.emailNotSent")}
          </Text>
          {!result.replayed && result.email?.reason ? (
            <Text size="small" className="break-words">
              {result.email.reason}
            </Text>
          ) : null}
          <Text size="small" className="text-ui-fg-subtle break-words">
            {t("storeCredits.done.emailNotSentHint", { email })}
          </Text>
        </div>
      )}

      {(result.warnings ?? []).map((w) => (
        <div key={w} className="bg-ui-bg-subtle rounded-lg px-4 py-3" role="alert">
          <Text size="small" className="text-ui-fg-error break-words">
            {w}
          </Text>
        </div>
      ))}
    </>
  )
}
