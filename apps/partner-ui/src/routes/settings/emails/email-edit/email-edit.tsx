import { zodResolver } from "@hookform/resolvers/zod"
import { Button, Copy, Heading, Input, Tabs, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { useParams } from "react-router-dom"
import * as zod from "zod"

import { Form } from "../../../../components/common/form"
import { FormSkeleton, Skeleton } from "../../../../components/common/skeleton"
import { RouteFocusModal, StackedFocusModal, useRouteModal } from "../../../../components/modals"
import { KeyboundForm } from "../../../../components/utilities/keybound-form"
import {
  usePartnerEmailTemplate,
  usePreviewPartnerEmailTemplate,
  useResetPartnerEmailTemplate,
  useSavePartnerEmailTemplate,
  useTestPartnerEmailTemplate,
  type PartnerEmailDetail,
} from "../../../../hooks/api/partner-email-templates"
import { previewDocument } from "./preview-document"

/**
 * One email of the shop, whole: a large preview as buyers see it, beside its
 * subject and wording. What can be filled in (order number, buyer's name) is
 * one layer up.
 */

const Schema = zod.object({
  subject: zod.string().trim().min(1, "Write a subject."),
  html_content: zod.string().trim().min(1, "The email is empty."),
})
type Values = zod.infer<typeof Schema>

/** Waits until typing stops before asking for a new preview. */
function useDebounced<T>(value: T, ms = 600): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}

type Width = "desktop" | "phone"

const Preview = ({ templateKey, subject, html }: { templateKey: string; subject: string; html: string }) => {
  const { mutateAsync } = usePreviewPartnerEmailTemplate(templateKey)
  const draftSubject = useDebounced(subject)
  const draftHtml = useDebounced(html)
  const [shown, setShown] = useState<{ subject: string; html: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [width, setWidth] = useState<Width>(() =>
    typeof window !== "undefined" && window.innerWidth < 640 ? "phone" : "desktop"
  )

  useEffect(() => {
    // An answer that arrives after a newer question is dropped.
    let latest = true
    mutateAsync({ subject: draftSubject, html_content: draftHtml })
      .then((r) => {
        if (!latest) return
        setShown(r.preview)
        setProblem(null)
      })
      .catch((err: any) => {
        if (latest) setProblem(err?.message || "This email doesn't work yet.")
      })
    return () => {
      latest = false
    }
  }, [mutateAsync, draftSubject, draftHtml])

  return (
    <section
      aria-label="Preview"
      className="bg-ui-bg-subtle flex h-[70dvh] shrink-0 flex-col gap-y-3 border-b p-4 lg:h-auto lg:min-h-0 lg:flex-1 lg:border-b-0 lg:border-r lg:p-6"
    >
      <div className="flex items-center justify-between gap-x-4">
        <Text size="small" weight="plus" className="truncate">
          {shown?.subject ?? "Preview"}
        </Text>
        <Tabs value={width} onValueChange={(v) => setWidth(v as Width)}>
          <Tabs.List aria-label="Preview width">
            <Tabs.Trigger value="desktop">Desktop</Tabs.Trigger>
            <Tabs.Trigger value="phone">Phone</Tabs.Trigger>
          </Tabs.List>
        </Tabs>
      </div>
      {problem ? (
        <Text size="small" className="text-ui-fg-error" role="alert">
          {problem}
        </Text>
      ) : null}
      <div className="flex min-h-0 flex-1 overflow-x-auto">
        {shown ? (
          <iframe
            title="Email preview"
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={previewDocument(shown.html)}
            className="shadow-elevation-card-rest mx-auto h-full shrink-0 rounded-lg bg-white"
            style={width === "phone" ? { width: 375, maxWidth: "100%" } : { width: "100%", minWidth: 640 }}
          />
        ) : problem ? null : (
          <Skeleton className="h-full w-full rounded-lg" />
        )}
      </div>
    </section>
  )
}

/** The names that are filled in when the email is sent. */
const FillIns = ({ variables }: { variables: string[] }) => (
  <StackedFocusModal id="email-fill-ins">
    <StackedFocusModal.Trigger asChild>
      <Button type="button" variant="transparent" size="small" className="text-ui-fg-interactive self-start px-0">
        What you can fill in
      </Button>
    </StackedFocusModal.Trigger>
    <StackedFocusModal.Content>
      <StackedFocusModal.Header />
      <StackedFocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto">
        <div className="flex w-full max-w-[560px] flex-col gap-y-6 px-6 py-10">
          <div>
            <StackedFocusModal.Title asChild>
              <Heading>What you can fill in</Heading>
            </StackedFocusModal.Title>
            <StackedFocusModal.Description asChild>
              <Text size="small" className="text-ui-fg-subtle">
                Copy one into the subject or the email. The real value takes its place when the email is sent.
              </Text>
            </StackedFocusModal.Description>
          </div>
          <ul className="divide-y rounded-lg border">
            {["store.name", ...variables.filter((v) => v !== "store.name")].map((v) => (
              <li key={v} className="flex items-center justify-between gap-x-4 px-4 py-2">
                <Text size="small" className="break-all font-mono">{`{{${v}}}`}</Text>
                <Copy content={`{{${v}}}`} />
              </li>
            ))}
          </ul>
        </div>
      </StackedFocusModal.Body>
    </StackedFocusModal.Content>
  </StackedFocusModal>
)

const EmailForm = ({ email }: { email: PartnerEmailDetail }) => {
  const prompt = usePrompt()
  const { handleSuccess } = useRouteModal()
  const save = useSavePartnerEmailTemplate(email.template_key)
  const test = useTestPartnerEmailTemplate(email.template_key)
  const reset = useResetPartnerEmailTemplate(email.template_key)

  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: { subject: email.subject, html_content: email.html_content },
  })
  const { subject, html_content } = form.watch()

  const onSave = form.handleSubmit(async (values) => {
    try {
      await save.mutateAsync(values)
      toast.success("Saved. Your next emails use this wording.")
      handleSuccess()
    } catch (err: any) {
      toast.error(err?.message || "Couldn't save. Please check the email.")
    }
  })

  const onTest = form.handleSubmit(async (values) => {
    try {
      const r = await test.mutateAsync(values)
      toast.success(`Test sent to ${r.to}.`)
    } catch (err: any) {
      toast.error(err?.message || "Couldn't send the test.")
    }
  })

  const onReset = async () => {
    const ok = await prompt({
      title: "Reset to default?",
      description: "Your own wording for this email is removed. The standard email is sent from the next one on.",
      confirmText: "Reset",
      cancelText: "Cancel",
    })
    if (!ok) return
    try {
      const { email_template } = await reset.mutateAsync()
      form.reset({ subject: email_template.subject, html_content: email_template.html_content })
      toast.success("Back to the default wording.")
    } catch (err: any) {
      toast.error(err?.message || "Couldn't reset. Please try again.")
    }
  }

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={onSave} className="flex h-full min-h-0 flex-col overflow-hidden">
        <RouteFocusModal.Header />
        <RouteFocusModal.Body className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          <Preview templateKey={email.template_key} subject={subject} html={html_content} />
          <div className="flex shrink-0 flex-col gap-y-6 p-4 lg:w-[420px] lg:overflow-y-auto lg:p-6 xl:w-[480px]">
            <div>
              <RouteFocusModal.Title asChild>
                <Heading>{email.name}</Heading>
              </RouteFocusModal.Title>
              <RouteFocusModal.Description asChild>
                <Text size="small" className="text-ui-fg-subtle">
                  {email.description}
                </Text>
              </RouteFocusModal.Description>
            </div>
            <Form.Field
              control={form.control}
              name="subject"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label>Subject</Form.Label>
                  <Form.Control>
                    <Input {...field} />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
            <Form.Field
              control={form.control}
              name="html_content"
              render={({ field }) => (
                <Form.Item className="flex flex-1 flex-col">
                  <Form.Label>Wording (HTML)</Form.Label>
                  <Form.Control>
                    <Textarea {...field} spellCheck={false} className="min-h-80 flex-1 font-mono text-xs" />
                  </Form.Control>
                  <Form.ErrorMessage />
                  <FillIns variables={email.variables} />
                </Form.Item>
              )}
            />
          </div>
        </RouteFocusModal.Body>
        <RouteFocusModal.Footer>
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {email.status !== "default" ? (
              <Button type="button" size="small" variant="transparent" onClick={onReset} isLoading={reset.isPending}>
                Reset to default
              </Button>
            ) : null}
            <Button type="button" size="small" variant="secondary" onClick={onTest} isLoading={test.isPending}>
              Send me a test
            </Button>
            <Button type="submit" size="small" isLoading={save.isPending} disabled={!form.formState.isDirty}>
              Save
            </Button>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}

export const EmailEdit = () => {
  const { key = "" } = useParams()
  const { data, isError } = usePartnerEmailTemplate(key)
  const email = data?.email_template

  return (
    <RouteFocusModal>
      {email ? (
        <EmailForm key={email.template_key} email={email} />
      ) : (
        <>
          <RouteFocusModal.Header />
          <RouteFocusModal.Body className="flex flex-1 flex-col overflow-hidden lg:flex-row">
            <RouteFocusModal.Title className="sr-only">Email</RouteFocusModal.Title>
            {isError ? (
              <Text size="small" className="text-ui-fg-error p-6">
                Couldn't load this email. Please close it and try again.
              </Text>
            ) : (
              <>
                <div className="bg-ui-bg-subtle h-[70dvh] shrink-0 p-4 lg:h-auto lg:flex-1 lg:p-6">
                  <Skeleton className="h-full w-full rounded-lg" />
                </div>
                <FormSkeleton fields={3} className="p-4 lg:w-[420px] lg:p-6 xl:w-[480px]" />
              </>
            )}
          </RouteFocusModal.Body>
        </>
      )}
    </RouteFocusModal>
  )
}
