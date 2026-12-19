import { Badge, Button, Heading, Text, toast, usePrompt } from "@medusajs/ui"

import { useNotifyRunCustomer, useRunCustomerNotice } from "../../hooks/api/production-run-customer-notice"

/**
 * "Tell the customer": the Production complete email to the customer linked to
 * this run's design. Completions queue it themselves; this is for a run that
 * closed before that, or to send it again.
 */
const BADGE: Record<string, { label: string; color: "grey" | "orange" | "green" | "blue" }> = {
  would_queue: { label: "Not sent", color: "orange" },
  already_queued: { label: "Queued", color: "blue" },
  already_sent: { label: "Sent", color: "green" },
  no_customer: { label: "No customer", color: "grey" },
  stages_pending: { label: "Waiting on a stage", color: "grey" },
}

export const CustomerNoticeSection = ({ runId }: { runId: string }) => {
  const { data, isLoading } = useRunCustomerNotice(runId)
  const notify = useNotifyRunCustomer(runId)
  const prompt = usePrompt()

  const notice = data?.notice
  if (isLoading || !notice || notice.status === "not_completed" || notice.status === "no_design") {
    return null
  }

  const badge = BADGE[notice.status]
  const canSend = notice.status === "would_queue"
  const canResend = notice.status === "already_sent"
  const who = notice.customer?.email ?? notice.customer?.name ?? "the customer"

  const send = async (force: boolean) => {
    const ok = await prompt({
      title: force ? "Send the email again?" : "Email the customer?",
      description: `${who} gets "Production complete for your design: ${notice.design_name ?? ""}". An email cannot be recalled.`,
      confirmText: "Send",
      cancelText: "Cancel",
    })
    if (!ok) return
    notify
      .mutateAsync({ force })
      .then((r) => toast.success(r.notice.message))
      .catch((e) => toast.error((e as any)?.message ?? "Could not queue the email"))
  }

  return (
    <div className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex items-center justify-between">
        <Heading level="h2">Customer</Heading>
        {badge && <Badge color={badge.color}>{badge.label}</Badge>}
      </div>
      {notice.customer && (
        <Text size="small">
          {notice.customer.name ? `${notice.customer.name} · ` : ""}
          {notice.customer.email ?? "no email"}
        </Text>
      )}
      <Text size="small" className="text-ui-fg-subtle">
        {notice.status === "would_queue"
          ? "They have not been told this piece is finished."
          : notice.message}
      </Text>
      {(canSend || canResend) && (
        <div>
          <Button
            size="small"
            variant={canSend ? "primary" : "secondary"}
            isLoading={notify.isPending}
            onClick={() => send(canResend)}
          >
            {canSend ? "Email: production complete" : "Send again"}
          </Button>
        </div>
      )}
    </div>
  )
}
