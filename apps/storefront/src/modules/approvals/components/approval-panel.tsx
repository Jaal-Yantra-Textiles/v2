"use client"

import { Button, Text, Textarea } from "@medusajs/ui"
import { useState, useTransition } from "react"

import { decideOrderApproval } from "@lib/data/approvals"
import type { ApprovalAnswer, OrderApprovalView } from "@lib/data/approvals"

/**
 * Approve, reject, or keep what's made and cancel the rest — once (#2463,
 * #5016). After an answer the page shows what was decided — and, on an
 * approval that raised the balance, the pay link. Cancelling the rest is a
 * request: we confirm it and nothing more is charged until we do.
 */
const ApprovalPanel = ({
  token,
  initial,
}: {
  token: string
  initial: OrderApprovalView
}) => {
  const [approval, setApproval] = useState(initial)
  // Which written answer is open: feedback on what isn't right, or a request
  // to cancel the pieces not yet made.
  const [writing, setWriting] = useState<null | "rejected" | "cancel_requested">(null)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const submit = (decision: ApprovalAnswer) =>
    startTransition(async () => {
      setError(null)
      const res = await decideOrderApproval(token, decision, reason)
      if (res.error || !res.approval) {
        setError(res.error ?? "Something went wrong. Please try again.")
        return
      }
      setApproval(res.approval)
    })

  if (approval.status === "approved") {
    return (
      <div className="rounded-lg border border-ui-border-base p-6" data-testid="approval-approved">
        <Text className="txt-large-plus">
          {approval.scope === "piece" && approval.item_title
            ? `Thank you, you've approved your ${approval.item_title}.`
            : "Thank you, you've approved your order."}
        </Text>
        {approval.balance_pay_url ? (
          <>
            <Text className="txt-medium text-ui-fg-subtle mt-2">
              The balance is now due. We'll send your order as soon as it's paid.
            </Text>
            <a href={approval.balance_pay_url} className="inline-block mt-4">
              <Button size="large" data-testid="approval-pay-balance">
                Pay the balance
              </Button>
            </a>
          </>
        ) : (
          <Text className="txt-medium text-ui-fg-subtle mt-2">
            {approval.scope === "piece"
              ? "We'll send photos of the other pieces as they're finished."
              : "We'll be in touch about delivery."}
          </Text>
        )}
      </div>
    )
  }

  if (approval.status === "rejected") {
    return (
      <div className="rounded-lg border border-ui-border-base p-6" data-testid="approval-rejected">
        <Text className="txt-large-plus">Thank you, we've got your feedback.</Text>
        {approval.decision_reason && (
          <Text className="txt-medium text-ui-fg-subtle mt-2">"{approval.decision_reason}"</Text>
        )}
        <Text className="txt-medium text-ui-fg-subtle mt-2">
          We'll look at it and get back to you.
        </Text>
      </div>
    )
  }

  if (approval.status === "cancel_requested") {
    return (
      <div className="rounded-lg border border-ui-border-base p-6" data-testid="approval-cancel-requested">
        <Text className="txt-large-plus">We've got your request to cancel the rest.</Text>
        {approval.decision_reason && (
          <Text className="txt-medium text-ui-fg-subtle mt-2">"{approval.decision_reason}"</Text>
        )}
        <Text className="txt-medium text-ui-fg-subtle mt-2">
          You keep what's already been made. We'll confirm with you before anything else
          happens, and you won't be asked to pay for pieces we don't make.
        </Text>
      </div>
    )
  }

  if (!approval.answerable) {
    return (
      <div className="rounded-lg border border-ui-border-base p-6" data-testid="approval-unavailable">
        <Text className="txt-medium">
          {approval.unavailable_reason ?? "This link can no longer be used."}
        </Text>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-ui-border-base p-6" data-testid="approval-panel">
      <Text className="txt-large-plus">Is everything right?</Text>
      {!writing ? (
        <div className="flex flex-col small:flex-row small:flex-wrap gap-3 mt-4">
          <Button
            size="large"
            isLoading={pending}
            onClick={() => submit("approved")}
            data-testid="approval-approve"
          >
            Approve
          </Button>
          <Button
            size="large"
            variant="secondary"
            disabled={pending}
            onClick={() => setWriting("rejected")}
            data-testid="approval-start-reject"
          >
            Something isn't right
          </Button>
          {/* A question about the whole order: not offered for one piece. */}
          {initial.scope !== "piece" && (
            <Button
              size="large"
              variant="transparent"
              disabled={pending}
              onClick={() => setWriting("cancel_requested")}
              data-testid="approval-start-cancel-rest"
            >
              Keep what's made, cancel the rest
            </Button>
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          <Text className="txt-medium text-ui-fg-subtle">
            {writing === "rejected"
              ? "Tell us what isn't right, so we can fix it."
              : "You keep what's already been made and we stop work on the rest. Tell us why, if you like. We'll confirm with you before anything changes."}
          </Text>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            data-testid="approval-reason"
          />
          <div className="flex gap-3">
            <Button
              size="large"
              variant="danger"
              isLoading={pending}
              disabled={writing === "rejected" && !reason.trim()}
              onClick={() => submit(writing)}
              data-testid={writing === "rejected" ? "approval-reject" : "approval-cancel-rest"}
            >
              {writing === "rejected" ? "Send feedback" : "Ask to cancel the rest"}
            </Button>
            <Button
              size="large"
              variant="transparent"
              disabled={pending}
              onClick={() => setWriting(null)}
            >
              Back
            </Button>
          </div>
        </div>
      )}
      {error && (
        <Text className="txt-small text-ui-fg-error mt-3" data-testid="approval-error">
          {error}
        </Text>
      )}
    </div>
  )
}

export default ApprovalPanel
