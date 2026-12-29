import {
  Badge,
  Button,
  Container,
  Drawer,
  Heading,
  Input,
  Label,
  Text,
  Textarea,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useEffect, useState } from "react"

import { FormSkeleton, SectionSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  usePartnerEmailTemplate,
  usePartnerEmailTemplates,
  usePreviewPartnerEmailTemplate,
  useResetPartnerEmailTemplate,
  useSavePartnerEmailTemplate,
  useTestPartnerEmailTemplate,
  type PartnerEmailSummary,
} from "../../../hooks/api/partner-email-templates"

/**
 * Settings → Emails. The emails the shop sends, in two short lists, each
 * Default or Customised. A row opens a drawer: subject, body, a live preview,
 * "Send me a test" and "Reset to default". Works the same on a shared store
 * and on the partner's own server.
 */

const STATUS: Record<PartnerEmailSummary["status"], { label: string; color: "grey" | "green" | "orange" }> = {
  default: { label: "Default", color: "grey" },
  customised: { label: "Customised", color: "green" },
  off: { label: "Off", color: "orange" },
}

const EmailRow = ({ email, onOpen }: { email: PartnerEmailSummary; onOpen: (key: string) => void }) => (
  <button
    type="button"
    onClick={() => onOpen(email.template_key)}
    className="hover:bg-ui-bg-base-hover flex w-full items-center justify-between gap-x-4 px-6 py-4 text-left outline-none transition-fg focus-visible:shadow-borders-focus"
    data-testid={`email-row-${email.template_key}`}
  >
    <div className="flex min-w-0 flex-col">
      <Text size="small" weight="plus" className="text-ui-fg-base">
        {email.name}
      </Text>
      <Text size="small" className="text-ui-fg-subtle truncate">
        {email.description}
      </Text>
    </div>
    <Badge size="2xsmall" color={STATUS[email.status].color}>
      {STATUS[email.status].label}
    </Badge>
  </button>
)

const Section = ({
  title,
  hint,
  emails,
  onOpen,
}: {
  title: string
  hint: string
  emails: PartnerEmailSummary[]
  onOpen: (key: string) => void
}) => (
  <Container className="divide-y p-0">
    <div className="px-6 py-4">
      <Heading level="h2">{title}</Heading>
      <Text size="small" className="text-ui-fg-subtle">
        {hint}
      </Text>
    </div>
    {emails.map((e) => (
      <EmailRow key={e.template_key} email={e} onOpen={onOpen} />
    ))}
  </Container>
)

/** Waits until typing stops before asking for a new preview. */
function useDebounced<T>(value: T, ms = 600): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}

export const EmailDrawer = ({ templateKey, onClose }: { templateKey: string; onClose: () => void }) => {
  const prompt = usePrompt()
  const { data, isPending, isError } = usePartnerEmailTemplate(templateKey)
  const email = data?.email_template
  const save = useSavePartnerEmailTemplate(templateKey)
  const preview = usePreviewPartnerEmailTemplate(templateKey)
  const test = useTestPartnerEmailTemplate(templateKey)
  const reset = useResetPartnerEmailTemplate(templateKey)

  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  useEffect(() => {
    if (email) {
      setSubject(email.subject)
      setBody(email.html_content)
    }
  }, [email])

  const draft = useDebounced({ subject, html_content: body })
  const [shown, setShown] = useState<{ subject: string; html: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!email || !draft.subject) return
    preview
      .mutateAsync(draft)
      .then((r) => {
        setShown(r.preview)
        setProblem(null)
      })
      .catch((err: any) => setProblem(err?.message || "This email doesn't work yet."))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, draft.subject, draft.html_content])

  const changed = !!email && (subject !== email.subject || body !== email.html_content)

  const onSave = async () => {
    try {
      await save.mutateAsync({ subject, html_content: body })
      toast.success("Saved. Your next emails use this wording.")
    } catch (err: any) {
      toast.error(err?.message || "Couldn't save. Please check the email.")
    }
  }

  const onTest = async () => {
    try {
      const r = await test.mutateAsync({ subject, html_content: body })
      toast.success(`Test sent to ${r.to}.`)
    } catch (err: any) {
      toast.error(err?.message || "Couldn't send the test.")
    }
  }

  const onReset = async () => {
    const ok = await prompt({
      title: "Reset to default?",
      description: "Your own wording for this email is removed. Buyers get the standard email from the next one on.",
      confirmText: "Reset",
      cancelText: "Cancel",
    })
    if (!ok) return
    try {
      await reset.mutateAsync()
      toast.success("Back to the default wording.")
    } catch (err: any) {
      toast.error(err?.message || "Couldn't reset. Please try again.")
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content className="max-w-3xl">
        <Drawer.Header>
          <Drawer.Title asChild>
            <Heading>{email?.name ?? "Email"}</Heading>
          </Drawer.Title>
          {email ? (
            <Drawer.Description asChild>
              <Text size="small" className="text-ui-fg-subtle">
                {email.description}
              </Text>
            </Drawer.Description>
          ) : null}
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          {isPending ? (
            <FormSkeleton className="" />
          ) : isError || !email ? (
            <Text size="small" className="text-ui-fg-error">
              Couldn't load this email. Please try again.
            </Text>
          ) : (
            <>
              <div className="flex flex-col gap-y-2">
                <Label htmlFor="email-subject" size="small" weight="plus">
                  Subject
                </Label>
                <Input id="email-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
              </div>
              <div className="flex flex-col gap-y-2">
                <Label htmlFor="email-body" size="small" weight="plus">
                  Email
                </Label>
                <Textarea
                  id="email-body"
                  rows={12}
                  className="font-mono text-xs"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                />
                <Text size="xsmall" className="text-ui-fg-subtle">
                  You can use {"{{store.name}}"}
                  {email.variables.length ? ", " : ""}
                  {email.variables.map((v) => `{{${v}}}`).join(", ")}.
                </Text>
              </div>
              <div className="flex flex-col gap-y-2">
                <Text size="small" weight="plus">
                  Preview
                </Text>
                {problem ? (
                  <Text size="small" className="text-ui-fg-error">
                    {problem}
                  </Text>
                ) : null}
                {shown ? (
                  <div className="shadow-elevation-card-rest overflow-hidden rounded-lg">
                    <div className="bg-ui-bg-subtle border-b px-4 py-2">
                      <Text size="small" weight="plus">
                        {shown.subject}
                      </Text>
                    </div>
                    {/* sandbox with no permissions: nothing in the email can run. */}
                    <iframe title="Email preview" sandbox="" srcDoc={shown.html} className="h-96 w-full bg-white" />
                  </div>
                ) : null}
              </div>
            </>
          )}
        </Drawer.Body>
        <Drawer.Footer>
          <div className="flex w-full items-center justify-between gap-x-2">
            <div className="flex items-center gap-x-2">
              {email?.status === "customised" || email?.status === "off" ? (
                <Button size="small" variant="transparent" onClick={onReset} isLoading={reset.isPending}>
                  Reset to default
                </Button>
              ) : null}
              <Button size="small" variant="secondary" onClick={onTest} isLoading={test.isPending} disabled={!email}>
                Send me a test
              </Button>
            </div>
            <div className="flex items-center gap-x-2">
              <Drawer.Close asChild>
                <Button size="small" variant="secondary">
                  Cancel
                </Button>
              </Drawer.Close>
              <Button size="small" onClick={onSave} isLoading={save.isPending} disabled={!changed}>
                Save
              </Button>
            </div>
          </div>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

export const SettingsEmails = () => {
  const { data, isPending, isError } = usePartnerEmailTemplates()
  const [open, setOpen] = useState<string | null>(null)
  const emails = data?.email_templates ?? []

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
      <Container className="px-6 py-4">
        <Heading>Emails</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          The emails your shop sends. Change the wording of any of them, or keep the default.
        </Text>
      </Container>
      {isPending ? (
        <>
          <SectionSkeleton rows={6} />
          <SectionSkeleton rows={3} />
        </>
      ) : isError ? (
        <Container className="px-6 py-4">
          <Text size="small" className="text-ui-fg-error">
            Couldn't load your emails. Please try again.
          </Text>
        </Container>
      ) : (
        <>
          <Section
            title="To your buyers"
            hint="Order updates, receipts and links your buyers get."
            emails={emails.filter((e) => e.audience === "buyer")}
            onOpen={setOpen}
          />
          <Section
            title="To you"
            hint="Emails about your own orders."
            emails={emails.filter((e) => e.audience === "shop_owner")}
            onOpen={setOpen}
          />
        </>
      )}
      {open ? <EmailDrawer templateKey={open} onClose={() => setOpen(null)} /> : null}
    </SingleColumnPage>
  )
}
