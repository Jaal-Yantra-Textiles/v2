/**
 * "Other" on the WhatsApp list of reasons: the maker types why, sees it back
 * and confirms. A decline cannot be undone, so a typed line never declines a
 * job by itself.
 *
 * Kept on the conversation as one short-lived ask. PURE, no container.
 */
export const PENDING_DECLINE_KEY = "pending_decline_reason"
const TTL_MS = 30 * 60 * 1000

export type PendingDecline = { run_id: string; asked_at: string; notes?: string | null }

export function pendingDecline(meta: Record<string, any> | null | undefined, now = Date.now()): PendingDecline | null {
  const p = meta?.[PENDING_DECLINE_KEY]
  if (!p?.run_id || !p?.asked_at || !(now - Date.parse(p.asked_at) <= TTL_MS)) return null
  return p as PendingDecline
}

/** Buttons that belong to the ask. Any other tap means they moved on, and drops it. */
export const isDeclineReasonButton = (id: string | undefined) => /^decline_(other|note|keep)_/.test(String(id ?? ""))

export const declineConfirmButtons = (runId: string) => [
  { type: "reply" as const, reply: { id: `decline_note_${runId}`, title: "Turn it down" } },
  { type: "reply" as const, reply: { id: `decline_keep_${runId}`, title: "Keep the job" } },
]
