import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Input, Label, Text, Textarea, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { sdk } from "../lib/config"

/**
 * Where an order came from (#2732, backend #2845): our store, a partner's
 * store or a work order, and how the buyer arrived (a person we know, a
 * referral link, a campaign or ad click, another site, or direct).
 *
 * Staff can record who referred the buyer. That is a record only: it changes
 * no fee.
 */
type AdminOrder = { id: string }

type OrderSource = {
  kind: "jyt_store" | "partner_store" | "work_order"
  partner_id: string | null
  via: "reference" | "referral_link" | "campaign" | "referrer" | "direct"
  jyt_brought: boolean
  ref: string | null
  utm: { source: string | null; medium: string | null; campaign: string | null; term: string | null; content: string | null }
  ad_click: "google" | "meta" | null
  referrer: string | null
  landing_page: string | null
  reference: { name: string; note: string | null; recorded_by: string | null; recorded_at: string } | null
  recorded_at: string
}

type SourceState = { source: OrderSource | null; recorded: boolean }

const KIND_LABEL: Record<OrderSource["kind"], string> = {
  jyt_store: "Our store",
  partner_store: "A partner's store",
  work_order: "Work order",
}

const viaLabel = (s: OrderSource): string => {
  switch (s.via) {
    case "reference":
      return s.reference ? `Referred by ${s.reference.name}` : "Referred by someone we know"
    case "referral_link":
      return s.ref ? `Referral link (${s.ref})` : "Referral link"
    case "campaign": {
      if (s.ad_click) return `${s.ad_click === "google" ? "Google" : "Meta"} ad${s.utm.campaign ? `: ${s.utm.campaign}` : ""}`
      const parts = [s.utm.source, s.utm.campaign].filter(Boolean)
      return parts.length ? `Campaign: ${parts.join(" / ")}` : "Campaign"
    }
    case "referrer":
      return s.referrer ? `From ${hostOf(s.referrer)}` : "From another website"
    default:
      return "Came directly"
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

const when = (iso?: string | null) => {
  if (!iso) return ""
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
  } catch {
    return iso
  }
}

const OrderSourceWidget = ({ data }: DetailWidgetProps<AdminOrder>) => {
  const orderId = data?.id
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState("")
  const [note, setNote] = useState("")

  const queryKey = ["order-source", orderId]
  const { data: state, isLoading } = useQuery<SourceState>({
    queryKey,
    queryFn: async () => (await sdk.client.fetch(`/admin/orders/${orderId}/source`)) as SourceState,
    enabled: Boolean(orderId),
  })

  const save = useMutation({
    mutationFn: async () =>
      sdk.client.fetch(`/admin/orders/${orderId}/source`, {
        method: "POST",
        body: { name: name.trim(), ...(note.trim() ? { note: note.trim() } : {}) },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey })
      setEditing(false)
      toast.success("Reference recorded", { description: "A record only: no fee changes." })
    },
    onError: (e: any) => toast.error("Could not record the reference", { description: e?.message }),
  })

  if (isLoading || !state?.source) return null
  const s = state.source

  const startEditing = () => {
    setName(s.reference?.name ?? "")
    setNote(s.reference?.note ?? "")
    setEditing(true)
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Where this order came from</Heading>
        {!editing && (
          <Button size="small" variant="secondary" onClick={startEditing}>
            {s.reference ? "Change referrer" : "Add referrer"}
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-y-2 px-6 py-4">
        <div className="flex items-center justify-between gap-x-2">
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            Placed through
          </Text>
          <Text size="small" leading="compact">
            {KIND_LABEL[s.kind] ?? s.kind}
          </Text>
        </div>
        <div className="flex items-center justify-between gap-x-2">
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            How the buyer came
          </Text>
          <Text size="small" leading="compact" className="text-right">
            {viaLabel(s)}
          </Text>
        </div>
        {s.reference?.note && (
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            {s.reference.note}
          </Text>
        )}
        {!state.recorded && (
          <Text size="xsmall" leading="compact" className="text-ui-fg-muted">
            Worked out now: this order was placed before sources were recorded.
          </Text>
        )}
        {state.recorded && (
          <Text size="xsmall" leading="compact" className="text-ui-fg-muted">
            Recorded {when(s.recorded_at)}
          </Text>
        )}
      </div>

      {editing && (
        <div className="flex flex-col gap-y-3 px-6 py-4">
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="order-ref-name">
              Who referred the buyer
            </Label>
            <Input
              id="order-ref-name"
              size="small"
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              placeholder="A person or business we know"
            />
          </div>
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="order-ref-note">
              Note (optional)
            </Label>
            <Textarea
              id="order-ref-note"
              value={note}
              maxLength={1000}
              rows={2}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Text size="xsmall" leading="compact" className="text-ui-fg-muted">
            A record only: it changes no fee.
          </Text>
          <div className="flex gap-x-2">
            <Button
              size="small"
              disabled={!name.trim() || save.isPending}
              isLoading={save.isPending}
              onClick={() => save.mutate()}
            >
              Save
            </Button>
            <Button size="small" variant="secondary" disabled={save.isPending} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "order.details.side.after",
})

export default OrderSourceWidget
