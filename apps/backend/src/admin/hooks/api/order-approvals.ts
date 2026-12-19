import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"

/**
 * The customer's finished-goods approval for an order (#2463): a no-login link
 * with photos of the finished piece, which they approve or ask to change.
 * Before 2026-12-20 only the assistant tool could send it (1 send since June);
 * the run page now offers it right after completion.
 */
export type OrderApproval = {
  id: string
  order_id: string
  // Set when the request is for one piece (one order line).
  order_line_item_id?: string | null
  production_run_id?: string | null
  item_title?: string | null
  // decided_via "fulfillment": recorded when the piece shipped, not asked.
  metadata?: {
    decided_via?: string
    fulfillment_id?: string
    after_rejection?: boolean
    superseded_by?: string | null
  } | null
  status: "pending" | "approved" | "rejected" | "superseded" | "expired" | string
  photos: Array<{ url: string; filename?: string | null }>
  note: string | null
  sent_to: string | null
  expires_at: string | null
  decided_at?: string | null
  created_at: string
}

const key = (orderId: string) => ["order-approvals", orderId]

export const useOrderApprovals = (orderId: string | null | undefined) =>
  useQuery({
    queryKey: key(orderId ?? ""),
    enabled: !!orderId,
    queryFn: () =>
      sdk.client.fetch<{ order_approvals: OrderApproval[]; count: number }>(
        `/admin/orders/${orderId}/approval-requests`,
        { method: "GET" }
      ),
  })

export const useRequestOrderApproval = (orderId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      note?: string
      production_run_id?: string
      order_line_item_id?: string
      allow_unfinished?: boolean
    }) =>
      sdk.client.fetch<{ order_approval: OrderApproval & { emailed: boolean; photos: unknown[] } }>(
        `/admin/orders/${orderId}/approval-requests`,
        { method: "POST", body }
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(orderId) }),
  })
}
