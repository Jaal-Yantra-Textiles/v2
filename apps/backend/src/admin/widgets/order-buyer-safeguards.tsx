import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, StatusBadge, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { sdk } from "../lib/config"

/**
 * Buyer safeguards on an order (#2732, backend #2845).
 *
 * - The made-to-order tick: the buyer agreed at checkout that once QC passes
 *   and they approve the photos, they cannot cancel or return for change of
 *   mind.
 * - The 7-day claim window and the buyer's claims (damage in transit, or not
 *   matching the approved photos), with photos, which staff accept or decline.
 *
 * Answering a claim moves NO money: a replacement, credit or refund is done
 * separately, by hand.
 *
 * Renders nothing for an order with no tick, no claims and no open window, so
 * ordinary orders don't get an empty card.
 */
type AdminOrder = { id: string }

type ClaimPhoto = { url: string; filename?: string | null }

type DeliveryClaim = {
  id: string
  kind: "transit_damage" | "not_as_approved"
  description: string
  photos: ClaimPhoto[] | null
  contact_email: string | null
  status: "open" | "accepted" | "declined"
  delivered_at: string | null
  resolution_note: string | null
  resolved_at: string | null
  created_at: string
}

type SafeguardsState = {
  delivery_claims: DeliveryClaim[]
  window: {
    open: boolean
    delivered_at: string | null
    closes_at: string | null
    reason: string | null
  } | null
  made_to_order_terms: {
    accepted: true
    version: string
    accepted_at: string
    text: string
  } | null
}

const KIND_LABEL: Record<DeliveryClaim["kind"], string> = {
  transit_damage: "Damaged in transit",
  not_as_approved: "Does not match the approved photos",
}

const STATUS_BADGE: Record<DeliveryClaim["status"], { color: "orange" | "green" | "grey"; label: string }> = {
  open: { color: "orange", label: "Needs an answer" },
  accepted: { color: "green", label: "Accepted" },
  declined: { color: "grey", label: "Declined" },
}

const when = (iso?: string | null) => {
  if (!iso) return ""
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
  } catch {
    return iso
  }
}

const OrderBuyerSafeguardsWidget = ({ data }: DetailWidgetProps<AdminOrder>) => {
  const orderId = data?.id
  const queryClient = useQueryClient()
  const prompt = usePrompt()
  const [decliningId, setDecliningId] = useState<string | null>(null)
  const [declineNote, setDeclineNote] = useState("")

  const queryKey = ["order-delivery-claims", orderId]
  const { data: state, isLoading } = useQuery<SafeguardsState>({
    queryKey,
    queryFn: async () =>
      (await sdk.client.fetch(`/admin/orders/${orderId}/delivery-claims`)) as SafeguardsState,
    enabled: Boolean(orderId),
  })

  const resolve = useMutation({
    mutationFn: async (vars: { id: string; status: "accepted" | "declined"; note?: string }) =>
      sdk.client.fetch(`/admin/delivery-claims/${vars.id}`, {
        method: "POST",
        body: { status: vars.status, ...(vars.note ? { note: vars.note } : {}) },
      }),
    onSuccess: (_r, vars) => {
      queryClient.invalidateQueries({ queryKey })
      setDecliningId(null)
      setDeclineNote("")
      toast.success(vars.status === "accepted" ? "Claim accepted" : "Claim declined", {
        description: "No money moved. Arrange any replacement, credit or refund by hand.",
      })
    },
    onError: (e: any) => toast.error("Could not save the answer", { description: e?.message }),
  })

  const accept = async (claim: DeliveryClaim) => {
    const ok = await prompt({
      title: "Accept this claim?",
      description:
        "This only records that we accept it. Nothing is refunded or replaced automatically: do that by hand afterwards.",
      confirmText: "Accept",
      cancelText: "Cancel",
    })
    if (ok) resolve.mutate({ id: claim.id, status: "accepted" })
  }

  if (isLoading || !state) return null

  const claims = state.delivery_claims || []
  const tick = state.made_to_order_terms
  const win = state.window
  if (!tick && !claims.length && !win?.open) return null

  const openCount = claims.filter((c) => c.status === "open").length

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Buyer safeguards</Heading>
        {openCount > 0 && <StatusBadge color="orange">{openCount} to answer</StatusBadge>}
      </div>

      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          Made to order, no change of mind
        </Text>
        {tick ? (
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            Agreed at checkout on {when(tick.accepted_at)} (wording {tick.version}).
          </Text>
        ) : (
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            Not asked: ready stock, or placed before the tick existed.
          </Text>
        )}
      </div>

      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          7-day claim window
        </Text>
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          {!win || !win.delivered_at
            ? "Opens when the order is delivered."
            : win.open
              ? `Open: delivered ${when(win.delivered_at)}, closes ${when(win.closes_at)}.`
              : `Closed on ${when(win.closes_at)} (delivered ${when(win.delivered_at)}).`}
        </Text>
      </div>

      {claims.map((claim) => {
        const badge = STATUS_BADGE[claim.status]
        const photos = (claim.photos || []).filter((p) => p?.url)
        const declining = decliningId === claim.id
        return (
          <div key={claim.id} className="flex flex-col gap-y-2 px-6 py-4">
            <div className="flex items-center justify-between gap-x-2">
              <Text size="small" leading="compact" weight="plus">
                {KIND_LABEL[claim.kind] ?? claim.kind}
              </Text>
              <StatusBadge color={badge.color}>{badge.label}</StatusBadge>
            </div>
            <Text size="small" leading="compact" className="text-ui-fg-subtle">
              Reported {when(claim.created_at)}
              {claim.contact_email ? ` by ${claim.contact_email}` : ""}
            </Text>
            <Text size="small" className="whitespace-pre-wrap">
              {claim.description}
            </Text>
            {photos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {photos.map((p, i) => (
                  <a key={`${p.url}-${i}`} href={p.url} target="_blank" rel="noreferrer">
                    <img
                      src={p.url}
                      alt={p.filename || `Photo ${i + 1}`}
                      className="border-ui-border-base h-16 w-16 rounded-md border object-cover"
                    />
                  </a>
                ))}
              </div>
            )}
            {claim.status !== "open" && (
              <Text size="small" leading="compact" className="text-ui-fg-subtle">
                Answered {when(claim.resolved_at)}
                {claim.resolution_note ? `: ${claim.resolution_note}` : ""}
              </Text>
            )}
            {claim.status === "open" && !declining && (
              <div className="flex gap-x-2">
                <Button size="small" variant="secondary" disabled={resolve.isPending} onClick={() => accept(claim)}>
                  Accept
                </Button>
                <Button
                  size="small"
                  variant="transparent"
                  disabled={resolve.isPending}
                  onClick={() => {
                    setDecliningId(claim.id)
                    setDeclineNote("")
                  }}
                >
                  Decline
                </Button>
              </div>
            )}
            {claim.status === "open" && declining && (
              <div className="flex flex-col gap-y-2">
                <Textarea
                  value={declineNote}
                  onChange={(e) => setDeclineNote(e.target.value)}
                  placeholder="Why we are declining (the buyer may be told this)"
                  rows={3}
                />
                <div className="flex gap-x-2">
                  <Button
                    size="small"
                    variant="danger"
                    disabled={!declineNote.trim() || resolve.isPending}
                    isLoading={resolve.isPending}
                    onClick={() => resolve.mutate({ id: claim.id, status: "declined", note: declineNote.trim() })}
                  >
                    Decline claim
                  </Button>
                  <Button size="small" variant="secondary" disabled={resolve.isPending} onClick={() => setDecliningId(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        )
      })}

      {!claims.length && (
        <div className="px-6 py-4">
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            No problems reported.
          </Text>
        </div>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "order.details.side.after",
})

export default OrderBuyerSafeguardsWidget
