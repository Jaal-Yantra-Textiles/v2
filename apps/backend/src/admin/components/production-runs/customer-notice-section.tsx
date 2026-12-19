import { Badge, Button, Heading, Text, toast, usePrompt } from "@medusajs/ui"

import { useOrderApprovals, useRequestOrderApproval } from "../../hooks/api/order-approvals"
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

export const CustomerNoticeSection = ({
  runId,
  orderId,
  lineItemId,
}: {
  runId: string
  orderId?: string | null
  lineItemId?: string | null
}) => {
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
      {orderId && (
        <ApprovalRequestBlock
          orderId={orderId}
          runId={runId}
          lineItemId={lineItemId ?? null}
          pieceName={notice.design_name ?? null}
          who={who}
        />
      )}
    </div>
  )
}

const APPROVAL_BADGE: Record<string, { label: string; color: "grey" | "orange" | "green" | "blue" | "red" }> = {
  pending: { label: "Waiting for them", color: "blue" },
  approved: { label: "Approved", color: "green" },
  // Not a stored status: approved by a shipment after they asked for changes.
  shipped_after_changes: { label: "Shipped after changes", color: "orange" },
  rejected: { label: "Asked for changes", color: "red" },
  cancel_requested: { label: "Asked to cancel the rest", color: "orange" },
  // Not a stored status: a pending request past its expiry date.
  expired: { label: "Link expired", color: "grey" },
}

/**
 * Next step after "Production complete": photos of the finished piece and a
 * link to approve it or ask for changes (what the welcome email promises).
 * It asks about THIS piece only (the run's order line): approving it never
 * bills for the rest of the order (2026-12-20). Photos come from the piece's
 * runs, then its design.
 */
const ApprovalRequestBlock = ({
  orderId,
  runId,
  lineItemId,
  pieceName,
  who,
}: {
  orderId: string
  runId: string
  lineItemId: string | null
  pieceName: string | null
  who: string
}) => {
  const { data, isLoading } = useOrderApprovals(orderId)
  const request = useRequestOrderApproval(orderId)
  const prompt = usePrompt()
  if (isLoading) return null

  // This piece's requests (by line, so a stage run sees its parent's), plus
  // any older whole-order request.
  const mine = (a: { order_line_item_id?: string | null; production_run_id?: string | null }) =>
    lineItemId
      ? a.order_line_item_id === lineItemId || !a.order_line_item_id
      : a.production_run_id === runId || !a.order_line_item_id
  const newest = (data?.order_approvals ?? [])
    .filter((a) => a.status !== "superseded" && mine(a))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
  const expired =
    newest?.status === "pending" && !!newest.expires_at && new Date(newest.expires_at).getTime() < Date.now()
  const latest = newest && expired ? { ...newest, status: "expired" } : newest
  const badge = latest
    ? APPROVAL_BADGE[
        latest.status === "approved" && latest.metadata?.after_rejection ? "shipped_after_changes" : latest.status
      ]
    : { label: "Not sent", color: "orange" as const }
  const decided = !!latest && ["approved", "rejected", "cancel_requested"].includes(latest.status)

  const send = async () => {
    const ok = await prompt({
      title: latest ? "Send a new approval link?" : "Send photos for approval?",
      description: `${who} gets photos of ${pieceName ? `"${pieceName}"` : "this piece"} (from its runs, or its design) and a link to approve it or ask for changes. Only this piece: the balance is asked for once every piece of the order is approved.${
        latest?.status === "pending" ? " The link they already have stops working." : ""
      } An email cannot be recalled.`,
      confirmText: "Send",
      cancelText: "Cancel",
    })
    if (!ok) return
    const done = (r: any) =>
      r.order_approval.emailed
        ? toast.success(`Sent to ${r.order_approval.sent_to} with ${r.order_approval.photos.length} photo(s).`)
        : toast.warning("The approval link was made, but the email did not go. Check the email log.")
    try {
      done(await request.mutateAsync({ production_run_id: runId }))
    } catch (e: any) {
      // 409 = the piece is not finished (another run on its line is open).
      // Say why and let the admin send anyway on purpose.
      if (e?.status !== 409) {
        toast.error(e?.message ?? "Could not send the approval request")
        return
      }
      const anyway = await prompt({
        title: "This piece is not finished",
        description: `${e.message}`,
        confirmText: "Send anyway",
        cancelText: "Don't send",
      })
      if (!anyway) return
      request
        .mutateAsync({ production_run_id: runId, allow_unfinished: true })
        .then(done)
        .catch((err: any) => toast.error(err?.message ?? "Could not send the approval request"))
    }
  }

  return (
    <div className="mt-2 flex flex-col gap-y-2 border-t pt-3">
      <div className="flex items-center justify-between">
        <Text size="small" weight="plus">Photos for approval</Text>
        {badge && <Badge color={badge.color}>{badge.label}</Badge>}
      </div>
      <Text size="small" className="text-ui-fg-subtle">
        {!latest
          ? "Next step: send them photos of this piece to approve, or to tell us what to change. Attach the photos to the run or the design first."
          : latest.status === "pending"
            ? `Sent to ${latest.sent_to ?? who}${latest.expires_at ? `, link open until ${new Date(latest.expires_at).toLocaleDateString("en-GB")}` : ""}.`
            : latest.status === "approved"
              ? latest.metadata?.decided_via === "fulfillment"
                ? latest.metadata?.after_rejection
                  ? "Shipped after they asked for changes. Their note is on the order; check it was fixed."
                  : "Marked approved when it was shipped (they were not asked)."
                : "They approved the piece."
              : latest.status === "rejected"
                ? "They asked for changes. See the order for their note."
                : latest.status === "cancel_requested"
                  ? "They keep what is made and asked us to cancel the rest. Confirm it on the order."
                  : "The link expired before they answered."}
      </Text>
      {!decided && (
        <div>
          <Button size="small" variant={latest ? "secondary" : "primary"} isLoading={request.isPending} onClick={send}>
            {latest ? "Send a new link" : "Send photos for approval"}
          </Button>
        </div>
      )}
    </div>
  )
}
