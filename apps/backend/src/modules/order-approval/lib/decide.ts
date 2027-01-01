/**
 * PURE: may this approval be answered, and is the answer well-formed?
 *
 * A link is answerable ONCE. After a decision the page shows what was decided;
 * a second POST must not flip an approval to a rejection after we have already
 * asked for the balance on the strength of it.
 */
export type ApprovalDecisionInput = {
  approval:
    | {
        status: string
        expires_at?: Date | string | null
        // Set on a per-piece request: it asks about one line, not the order.
        order_line_item_id?: string | null
        metadata?: Record<string, any> | null
      }
    | null
    | undefined
  decision: unknown
  reason: unknown
  now: Date
}

export type ApprovalRefusal =
  | "not_found"
  | "already_decided"
  | "superseded"
  | "expired"
  | "bad_decision"
  | "reason_required"

/**
 * What the customer can answer. `cancel_requested` is "keep what's made, cancel
 * the rest" (#5016: a buyer had to say it inside a rejection). It is a REQUEST:
 * the balance stops only when an admin confirms with cancel-remaining.
 */
export type ApprovalAnswer = "approved" | "rejected" | "cancel_requested"

export const APPROVAL_ANSWERS: readonly ApprovalAnswer[] = [
  "approved",
  "rejected",
  "cancel_requested",
]

export type ApprovalDecision =
  | { ok: true; decision: ApprovalAnswer; reason: string | null }
  | { ok: false; refusal: ApprovalRefusal; message: string }

/** Why a link can't be answered right now, or null when it can. */
export function approvalUnusableReason(
  approval:
    | { status: string; expires_at?: Date | string | null; metadata?: Record<string, any> | null }
    | null
    | undefined,
  now: Date
): { refusal: ApprovalRefusal; message: string } | null {
  if (!approval) {
    return { refusal: "not_found", message: "This approval link is not valid." }
  }
  if ((APPROVAL_ANSWERS as readonly string[]).includes(approval.status)) {
    return {
      refusal: "already_decided",
      message:
        approval.status === "cancel_requested"
          ? "You already asked us to cancel the rest of this order."
          : `This request was already ${approval.status}.`,
    }
  }
  if (approval.status === "superseded" && approval.metadata?.superseded_by === "fulfillment") {
    return {
      refusal: "superseded",
      message:
        "This piece has already been sent to you, so there is nothing to approve here. If something isn't right when it arrives, reply to our email.",
    }
  }
  if (approval.status === "superseded") {
    return {
      refusal: "superseded",
      message: "A newer approval request was sent for this order. Please use the latest email.",
    }
  }
  if (approval.expires_at && new Date(approval.expires_at).getTime() <= now.getTime()) {
    return {
      refusal: "expired",
      message: "This approval link has expired. Reply to our email and we'll send a new one.",
    }
  }
  return null
}

export function decideApproval(input: ApprovalDecisionInput): ApprovalDecision {
  const unusable = approvalUnusableReason(input.approval, input.now)
  if (unusable) {
    return { ok: false, ...unusable }
  }

  if (!(APPROVAL_ANSWERS as readonly unknown[]).includes(input.decision)) {
    return {
      ok: false,
      refusal: "bad_decision",
      message: "decision must be 'approved', 'rejected' or 'cancel_requested'.",
    }
  }
  const decision = input.decision as ApprovalAnswer

  // "Keep what's made, cancel the rest" is a question about the whole order.
  // A per-piece request shows one piece, so the page does not offer it.
  if (decision === "cancel_requested" && input.approval?.order_line_item_id) {
    return {
      ok: false,
      refusal: "bad_decision",
      message: "This link is for one piece. Please approve it or tell us what isn't right.",
    }
  }

  const reason = typeof input.reason === "string" ? input.reason.trim() : ""
  if (decision === "rejected" && !reason) {
    return {
      ok: false,
      refusal: "reason_required",
      message: "Please tell us what isn't right, so we can fix it.",
    }
  }

  return { ok: true, decision, reason: reason || null }
}
