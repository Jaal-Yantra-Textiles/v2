import { Button, Heading, Input, Label, ProgressTabs, RadioGroup, Text, Textarea, toast } from "@medusajs/ui"
import { ReactNode, useState } from "react"

import { RouteFocusModal } from "../../../components/modal/route-focus-modal"
import { useRouteModal } from "../../../components/modal/use-route-modal"
import {
  useGiveStoreCredit,
  usePreviewStoreCredit,
  type AdminStoreCreditGiven,
  type AdminStoreCreditPreview,
} from "../../../hooks/api/store-credits"
import {
  MAX_NOTE_LENGTH,
  buildGiveBody,
  checkCreditStep,
  checkScopeStep,
  creditMoney,
  giveWasEmailed,
  idempotencyKeyFor,
  type AdminGiveBody,
  type AdminGiveForm,
  type AdminGiveProblems,
} from "../../../lib/store-credit"
import { SinglePartnerCombobox, type PartnerPick } from "../../quotes/briefs/create/partner-combobox"

/**
 * /store-credits/give ("Customer credits"): give a customer store credit, in three short steps.
 * Each step scrolls by itself; the header and the buttons stay put.
 *
 *   1. Where it works: the network (JYT pays) or one partner's store (that
 *      partner pays).
 *   2. The credit: customer email, amount in ₹, note, expiry.
 *   3. Check and send: the server's PREVIEW (it wrote nothing) with the exact
 *      email. Only here can the credit be given.
 *
 * Then a result that says whether the email really went out, as the server
 * reported it.
 */
type Step = "where" | "credit" | "check"
const STEPS: Step[] = ["where", "credit", "check"]

const todayAsDay = () => {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const day = (v: string) => new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })

const GiveStoreCreditSteps = () => {
  const { handleSuccess } = useRouteModal()
  const preview = usePreviewStoreCredit()
  const give = useGiveStoreCredit()

  const [step, setStep] = useState<Step>("where")
  const [form, setForm] = useState<AdminGiveForm>({
    scope: "",
    partner_id: "",
    email: "",
    amount: "",
    note: "",
    expiry: "",
  })
  const [partner, setPartner] = useState<PartnerPick | null>(null)
  const [problems, setProblems] = useState<AdminGiveProblems>({})
  const [serverProblem, setServerProblem] = useState<string | null>(null)
  // The body the server previewed. The real give sends exactly this, never the live form.
  // `key` goes with the real give: the same checked credit keeps it, so a retry cannot give it twice.
  const [checked, setChecked] = useState<{ body: AdminGiveBody; preview: AdminStoreCreditPreview; key: string } | null>(
    null
  )
  const [done, setDone] = useState<AdminStoreCreditGiven | null>(null)

  const set = (patch: Partial<AdminGiveForm>) => {
    setForm((f) => ({ ...f, ...patch }))
    setProblems((p) => {
      const next = { ...p }
      for (const k of Object.keys(patch)) delete next[k as keyof AdminGiveForm]
      return next
    })
    setServerProblem(null)
  }

  /** Ask the server what would happen. Nothing is written. */
  const runPreview = async () => {
    const body = buildGiveBody(form)
    if (!body) return
    setServerProblem(null)
    try {
      const out = await preview.mutateAsync(body)
      setChecked((last) => ({ body, preview: out, key: idempotencyKeyFor(last, body, () => crypto.randomUUID()) }))
      setStep("check")
    } catch (e: any) {
      setServerProblem(e?.message || "Could not check this credit. Please try again.")
    }
  }

  /** Move to a step, checking every step before it. The check step is only reached through a fresh preview. */
  const go = async (to: Step) => {
    if (done) return
    const target = STEPS.indexOf(to)
    if (target >= 1) {
      const p = checkScopeStep(form)
      if (Object.keys(p).length) {
        setProblems(p)
        return setStep("where")
      }
    }
    if (target >= 2) {
      const p = checkCreditStep(form)
      if (Object.keys(p).length) {
        setProblems(p)
        return setStep("credit")
      }
      return runPreview()
    }
    setStep(to)
  }

  const submit = async () => {
    if (!checked) return
    try {
      const out = await give.mutateAsync({ ...checked.body, idempotency_key: checked.key })
      setDone(out)
      if (giveWasEmailed(out)) toast.success(`Credit given. Email sent to ${out.grant.customer_email}.`)
      else toast.warning("Credit given, but the email was not sent.")
    } catch (e: any) {
      toast.error(e?.message || "Could not give the credit. You can press the button again: the same credit is never given twice.")
    }
  }

  const status = (s: Step): "not-started" | "in-progress" | "completed" =>
    done || STEPS.indexOf(s) < STEPS.indexOf(step) ? "completed" : s === step ? "in-progress" : "not-started"

  return (
    <ProgressTabs value={step} onValueChange={(v) => void go(v as Step)} className="flex h-full flex-col overflow-hidden">
      <RouteFocusModal.Header>
        <div className="-my-2 w-full border-l">
          <ProgressTabs.List className="flex w-full items-center justify-start">
            <ProgressTabs.Trigger status={status("where")} value="where" className="w-full max-w-[200px] truncate">
              Where it works
            </ProgressTabs.Trigger>
            <ProgressTabs.Trigger status={status("credit")} value="credit" className="w-full max-w-[200px] truncate">
              The credit
            </ProgressTabs.Trigger>
            <ProgressTabs.Trigger status={status("check")} value="check" className="w-full max-w-[200px] truncate">
              Check and send
            </ProgressTabs.Trigger>
          </ProgressTabs.List>
        </div>
      </RouteFocusModal.Header>

      {/* FocusModal.Body does not scroll: each step pane scrolls by itself. */}
      <RouteFocusModal.Body className="flex flex-1 flex-col overflow-hidden">
        <StepPane value="where">
          <div>
            <Heading>Where does the credit work?</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              This also decides who pays for it when the customer spends it. It cannot be changed afterwards.
            </Text>
          </div>
          <RadioGroup
            value={form.scope}
            onValueChange={(v) => set({ scope: v as AdminGiveForm["scope"] })}
            className="grid grid-cols-1 gap-3 md:grid-cols-2"
          >
            <RadioGroup.ChoiceBox
              value="network"
              label="Network credit"
              description="Works on JYT's own stores and on every partner store that accepts JYT credit. JYT pays: the partner is paid in full."
            />
            <RadioGroup.ChoiceBox
              value="partner"
              label="One partner's store"
              description="Works only in that partner's store. The partner pays: it comes off what they earn on the order."
            />
          </RadioGroup>
          {problems.scope ? <Problem>{problems.scope}</Problem> : null}

          {form.scope === "partner" ? (
            <Field
              label="Partner"
              hint="The credit can be spent only in this partner's own store. They need a store for it to work."
              problem={problems.partner_id}
            >
              <SinglePartnerCombobox
                value={partner}
                onChange={(p) => {
                  setPartner(p)
                  set({ partner_id: p?.id ?? "" })
                }}
                placeholder="Search partners"
              />
            </Field>
          ) : null}
        </StepPane>

        <StepPane value="credit">
          <div>
            <Heading>Who gets it, and how much?</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {form.scope === "partner"
                ? `Credit for ${partner?.name ?? "the partner"}'s store, paid by the partner.`
                : "Network credit, paid by JYT."}{" "}
              You see the exact email on the next step, before anything is given or sent.
            </Text>
          </div>
          <Field
            label="Customer email"
            hint="The credit is tied to this address. If we have no customer with it, one is saved; no login is made."
            problem={problems.email}
          >
            <Input
              type="email"
              autoComplete="off"
              placeholder="name@example.com"
              aria-label="Customer email"
              aria-invalid={!!problems.email}
              value={form.email}
              onChange={(e) => set({ email: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Field label="Amount (₹)" hint="Indian rupees only." problem={problems.amount}>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="500"
                aria-label="Amount in rupees"
                aria-invalid={!!problems.amount}
                value={form.amount}
                onChange={(e) => set({ amount: e.target.value })}
              />
            </Field>
            <Field
              label="Expiry date (optional)"
              hint="Works until the end of this day. Empty = no expiry."
              problem={problems.expiry}
            >
              <Input
                type="date"
                min={todayAsDay()}
                aria-label="Expiry date"
                aria-invalid={!!problems.expiry}
                value={form.expiry}
                onChange={(e) => set({ expiry: e.target.value })}
              />
            </Field>
          </div>
          <Field
            label="Note to the customer (optional)"
            hint="Shown in the email. For example: Sorry your order was late."
            problem={problems.note}
          >
            <Textarea
              rows={3}
              maxLength={MAX_NOTE_LENGTH}
              aria-label="Note to the customer"
              value={form.note}
              onChange={(e) => set({ note: e.target.value })}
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
            <PreviewPane preview={checked.preview} partnerName={partner?.name ?? null} />
          ) : null}
        </StepPane>
      </RouteFocusModal.Body>

      <RouteFocusModal.Footer>
        <div className="flex w-full items-center justify-end gap-x-2">
          {done ? (
            <Button size="small" onClick={() => handleSuccess()}>
              Close
            </Button>
          ) : (
            <>
              <RouteFocusModal.Close asChild>
                <Button size="small" variant="secondary" disabled={give.isPending}>
                  Cancel
                </Button>
              </RouteFocusModal.Close>
              {step !== "where" ? (
                <Button
                  size="small"
                  variant="secondary"
                  disabled={give.isPending || preview.isPending}
                  onClick={() => setStep(STEPS[STEPS.indexOf(step) - 1])}
                >
                  Back
                </Button>
              ) : null}
              {step !== "check" ? (
                <Button
                  size="small"
                  isLoading={preview.isPending}
                  onClick={() => void go(STEPS[STEPS.indexOf(step) + 1])}
                >
                  Continue
                </Button>
              ) : (
                <Button size="small" isLoading={give.isPending} disabled={!checked} onClick={submit}>
                  {checked?.preview.email.would_send === false ? "Give credit" : "Give credit and send email"}
                </Button>
              )}
            </>
          )}
        </div>
      </RouteFocusModal.Footer>
    </ProgressTabs>
  )
}

const StepPane = ({ value, children }: { value: Step; children: ReactNode }) => (
  <ProgressTabs.Content value={value} className="flex-1 overflow-y-auto data-[state=inactive]:hidden">
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-y-6 px-6 py-10">{children}</div>
  </ProgressTabs.Content>
)

const Problem = ({ children }: { children: ReactNode }) => (
  <Text size="small" className="text-ui-fg-error" role="alert">
    {children}
  </Text>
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
    <Label size="small" weight="plus">
      {label}
    </Label>
    {children}
    {hint ? (
      <Text size="small" className="text-ui-fg-subtle">
        {hint}
      </Text>
    ) : null}
    {problem ? <Problem>{problem}</Problem> : null}
  </div>
)

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[140px_1fr] gap-x-4 px-4 py-2.5">
    <Text size="small" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="small" className="min-w-0 break-words">
      {children}
    </Text>
  </div>
)

/** What the server says would happen, and the exact email. Nothing has been written. */
const PreviewPane = ({ preview, partnerName }: { preview: AdminStoreCreditPreview; partnerName: string | null }) => {
  const { grant, customer, email } = preview
  return (
    <>
      <div>
        <Heading>Check before you give</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Nothing has been given or sent yet.
        </Text>
      </div>

      <div className="shadow-elevation-card-rest bg-ui-bg-base divide-y rounded-lg">
        <Fact label="Goes to">{grant.customer_email}</Fact>
        <Fact label="Amount">
          <span className="txt-compact-small-plus tabular-nums">{creditMoney(grant.amount, grant.currency_code)}</span>
        </Fact>
        <Fact label="Works in">
          {grant.spendable_at || (grant.scope === "partner" ? partnerName ?? "One partner's store" : "The network")}
        </Fact>
        <Fact label="Paid by">
          {grant.funded_by === "jyt"
            ? "JYT. Partners are paid in full when it is spent in their store."
            : `${partnerName ?? "The partner"}. It comes off what they earn when it is spent.`}
        </Fact>
        <Fact label="Expires">{grant.expires_at ? day(grant.expires_at) : "No expiry"}</Fact>
        {grant.note ? <Fact label="Note">{grant.note}</Fact> : null}
        <Fact label="Customer">
          {customer.would_create
            ? "New address. It is saved as a customer when you give the credit; no login is made."
            : customer.has_account
              ? "Already a customer, with an account."
              : "Already a customer (no account yet)."}
        </Fact>
      </div>

      <div className="flex flex-col gap-y-2">
        <Text size="small" leading="compact" weight="plus">
          The email they will get
        </Text>
        {email.would_send ? (
          <div className="shadow-elevation-card-rest bg-ui-bg-base overflow-hidden rounded-lg">
            <div className="divide-y border-b">
              <Fact label="From">{email.from}</Fact>
              <Fact label="To">{email.to}</Fact>
              <Fact label="Subject">
                <span className="txt-compact-small-plus">{email.subject}</span>
              </Fact>
            </div>
            {/* The server's own HTML, shown as a mail app would: no scripts, no access to this page. */}
            <iframe title="Email preview" sandbox="" srcDoc={email.html} className="block h-[420px] w-full bg-white" />
            {email.template_source === "repo" ? (
              <div className="border-t px-4 py-2">
                <Text size="xsmall" className="text-ui-fg-muted">
                  This is the built-in copy of the email: no live template is saved yet.
                </Text>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
            <Text size="small">No email will be sent.</Text>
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
const DonePane = ({ result }: { result: AdminStoreCreditGiven }) => {
  const email = result.grant.customer_email
  const sent = giveWasEmailed(result)
  return (
    <>
      <div>
        <Heading>Credit given</Heading>
        <Text size="small" className="text-ui-fg-subtle break-words">
          {email} now has {creditMoney(result.grant.remaining, result.grant.currency_code)} to spend
          {result.grant.scope === "network" ? " across the network." : " in that partner's store."}
        </Text>
      </div>
      {sent ? (
        <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
          <Text size="small" leading="compact" weight="plus" className="break-words">
            Email sent to {email}.
          </Text>
        </div>
      ) : (
        <div className="bg-ui-bg-subtle border-ui-border-error rounded-lg border px-4 py-3" role="alert">
          <Text size="small" leading="compact" weight="plus" className="text-ui-fg-error">
            The email was NOT sent.
          </Text>
          {!result.replayed && result.email?.reason ? (
            <Text size="small" className="break-words">
              {result.email.reason}
            </Text>
          ) : null}
          <Text size="small" className="text-ui-fg-subtle break-words">
            The credit is in place and works. Tell {email} yourself.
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

const GiveStoreCreditPage = () => (
  <RouteFocusModal>
    <GiveStoreCreditSteps />
  </RouteFocusModal>
)

export default GiveStoreCreditPage
