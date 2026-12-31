import { Badge, Button, Container, Heading, Input, Label, Text, Textarea } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useLocation, useParams } from "react-router-dom"

import AvatarBox from "../../components/common/logo-box/avatar-box"
import { Skeleton } from "../../components/common/skeleton"
import { sdk } from "../../lib/client"
import {
  OrderLinkAction,
  OrderLinkView,
  actionFromQuery,
  orderLinkClosedWhy,
  orderLinkStatus,
} from "../../lib/order-link"

/**
 * The order a partner opens from the order email, with no sign-in: the token
 * in the URL is the permission (like /album-review).
 *
 * The email's Confirm / Cancel / Ship buttons land here with `?action=`. That
 * only chooses which panel is open. Nothing is sent to the server until the
 * partner presses the button in the panel: a mail scanner that opens the link
 * changes nothing.
 */

type Response = { link: OrderLinkView; message?: string }

const DONE: Record<OrderLinkAction, string> = {
  confirm: "Thank you. The order is confirmed.",
  cancel: "The order is cancelled. Thank you for telling us.",
  ship: "Thank you. We have the courier and tracking number.",
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })

export const OrderLink = () => {
  const { token } = useParams()
  const { search } = useLocation()
  const qc = useQueryClient()
  const key = ["order-link", token]
  const base = `/partners/order-links/${token}`

  const { data, isPending, isError } = useQuery<Response>({
    queryKey: key,
    queryFn: () => sdk.client.fetch<Response>(base, { method: "GET" }),
    enabled: !!token,
    retry: false,
  })

  const [open, setOpen] = useState<OrderLinkAction | null>(() => actionFromQuery(search))
  const [reason, setReason] = useState("")
  const [carrier, setCarrier] = useState("")
  const [tracking, setTracking] = useState("")
  const [done, setDone] = useState<OrderLinkAction | null>(null)
  const [error, setError] = useState<string | null>(null)

  const act = useMutation({
    mutationFn: (input: { action: OrderLinkAction; body?: Record<string, string> }) =>
      sdk.client.fetch<Response>(`${base}/${input.action}`, { method: "POST", body: input.body ?? {} }),
    onMutate: () => setError(null),
    onSuccess: (fresh, input) => {
      qc.setQueryData(key, fresh)
      setDone(input.action)
      setOpen(null)
    },
    onError: (e: any) => {
      setError(e?.message || "That did not work. Please try again, or reply to the email.")
      // Show the order as it is now: someone may have acted in the app meanwhile.
      qc.invalidateQueries({ queryKey: key })
    },
  })

  if (isPending) {
    return (
      <Frame>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-xl" />
      </Frame>
    )
  }

  if (isError || !data) {
    return (
      <Frame>
        <Heading>Link not found</Heading>
        <Text className="text-ui-fg-subtle">Please reply to the email and we will send you a new link.</Text>
      </Frame>
    )
  }

  const { link } = data
  if (link.state !== "live" || !link.order) {
    return (
      <Frame>
        <Heading>{link.state === "expired" ? "This link has expired" : "This link no longer works"}</Heading>
        <Text className="text-ui-fg-subtle">Please reply to the email and we will help.</Text>
      </Frame>
    )
  }

  const order = link.order
  const status = orderLinkStatus(order.status)
  const closedWhy = open ? orderLinkClosedWhy(open, order) : null

  return (
    <Frame>
      <div className="flex flex-col gap-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Heading level="h1">Order {order.ref}</Heading>
          <Badge size="2xsmall" color={status.color}>
            {status.label}
          </Badge>
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          From Jaal Yantra Textiles{order.is_sample ? " · Sample" : ""}
        </Text>
      </div>

      {done && (
        <Container className="p-4" data-testid="order-link-done">
          <Text weight="plus">{DONE[done]}</Text>
        </Container>
      )}

      <Container className="divide-y p-0">
        <div className="flex flex-col gap-y-2 px-4 py-3">
          {order.lines.map((l, i) => (
            <div key={i} className="flex items-start justify-between gap-x-4">
              <Text size="small">{l.title}</Text>
              <Text size="small" className="text-ui-fg-subtle shrink-0 text-right">
                {l.amount}
              </Text>
            </div>
          ))}
        </div>
        {order.total && (
          <div className="flex items-center justify-between px-4 py-3">
            <Text size="small" weight="plus">
              Total
            </Text>
            <Text size="small" weight="plus">
              {order.total}
            </Text>
          </div>
        )}
        {order.place && (
          <div className="px-4 py-3">
            <Text size="small" className="text-ui-fg-subtle">
              Deliver to
            </Text>
            <Text size="small">{order.place}</Text>
          </div>
        )}
        {order.shipments.length > 0 && (
          <div className="px-4 py-3">
            <Text size="small" className="text-ui-fg-subtle">
              Sent with
            </Text>
            {order.shipments.map((s, i) => (
              <Text key={i} size="small">
                {s.carrier.toUpperCase()} · {s.tracking_number}
              </Text>
            ))}
          </div>
        )}
        {order.status === "Cancelled" && order.cancellation_reason && (
          <div className="px-4 py-3">
            <Text size="small" className="text-ui-fg-subtle">
              Reason
            </Text>
            <Text size="small">{order.cancellation_reason}</Text>
          </div>
        )}
      </Container>

      {order.status !== "Cancelled" && order.status !== "Delivered" && (
        <div className="grid grid-cols-3 gap-2">
          <Button variant={open === "confirm" ? "primary" : "secondary"} onClick={() => setOpen("confirm")} data-testid="order-link-choose-confirm">
            Confirm
          </Button>
          <Button variant={open === "cancel" ? "primary" : "secondary"} onClick={() => setOpen("cancel")} data-testid="order-link-choose-cancel">
            Cancel
          </Button>
          <Button variant={open === "ship" ? "primary" : "secondary"} onClick={() => setOpen("ship")} data-testid="order-link-choose-ship">
            Ship
          </Button>
        </div>
      )}

      {open && order.status !== "Cancelled" && order.status !== "Delivered" && (
        <Container className="flex flex-col gap-y-3 p-4" data-testid={`order-link-panel-${open}`}>
          {closedWhy ? (
            <Text size="small" className="text-ui-fg-subtle">
              {closedWhy}
            </Text>
          ) : open === "confirm" ? (
            <>
              <Text size="small">Press the button to confirm that you have these items and will supply this order.</Text>
              <Button isLoading={act.isPending} onClick={() => act.mutate({ action: "confirm" })} data-testid="order-link-do-confirm">
                Confirm the order
              </Button>
            </>
          ) : open === "cancel" ? (
            <>
              <Text size="small">Tell us what you cannot supply. This cancels the whole order.</Text>
              <div className="flex flex-col gap-y-1">
                <Label htmlFor="order-link-reason" size="small">
                  Reason
                </Label>
                <Textarea id="order-link-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
              <Button
                variant="danger"
                isLoading={act.isPending}
                disabled={!reason.trim()}
                onClick={() => act.mutate({ action: "cancel", body: { reason: reason.trim() } })}
                data-testid="order-link-do-cancel"
              >
                Cancel the order
              </Button>
            </>
          ) : (
            <>
              <Text size="small">Tell us which courier you sent it with, and the tracking number.</Text>
              <div className="flex flex-col gap-y-1">
                <Label htmlFor="order-link-carrier" size="small">
                  Courier
                </Label>
                <Input id="order-link-carrier" maxLength={60} value={carrier} onChange={(e) => setCarrier(e.target.value)} />
              </div>
              <div className="flex flex-col gap-y-1">
                <Label htmlFor="order-link-tracking" size="small">
                  Tracking number
                </Label>
                <Input id="order-link-tracking" maxLength={60} value={tracking} onChange={(e) => setTracking(e.target.value)} />
              </div>
              <Button
                isLoading={act.isPending}
                disabled={!carrier.trim() || !tracking.trim()}
                onClick={() => act.mutate({ action: "ship", body: { carrier: carrier.trim(), tracking_number: tracking.trim() } })}
                data-testid="order-link-do-ship"
              >
                Save the tracking number
              </Button>
            </>
          )}
          {error && (
            <Text size="small" className="text-ui-fg-error" role="alert">
              {error}
            </Text>
          )}
        </Container>
      )}

      <Text size="small" className="text-ui-fg-muted">
        If you need anything, reply to the email.{link.expires_at ? ` This link works until ${day(link.expires_at)}.` : ""}
      </Text>
    </Frame>
  )
}

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="bg-ui-bg-subtle min-h-dvh">
    <div className="mx-auto flex w-full max-w-xl flex-col gap-y-4 px-3 py-4 sm:py-8">
      <div className="flex items-center gap-x-2">
        <AvatarBox />
      </div>
      {children}
    </div>
  </div>
)
