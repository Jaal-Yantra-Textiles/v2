import { useState, type FormEvent } from "react"
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query"
import { Badge, Button, Input, Label, Select, Text, Textarea, toast, usePrompt } from "@medusajs/ui"

import { VITE_MEDUSA_BACKEND_URL } from "../../lib/config"

/** `staffCourierBooking` as the server sends it. */
export type StaffCourierBooking = {
  id: string
  status:
    | "needs_approval"
    | "queued"
    | "booking"
    | "awaiting_confirmation"
    | "unclear"
    | "not_booked"
    | "confirmed"
    | "cancelled"
  label: string
  line: string
  error: string | null
  pickup_date: string
  price: number | null
  quoted: number | null
  booker: string
  cost_bearer: "jyt" | "partner" | null
  cost_reason: string | null
  can_charge_partner: boolean
  article_number: string | null
  can_approve: boolean
  can_confirm: boolean
  can_cancel: boolean
}

async function post(path: string, body: FormData | Record<string, unknown>) {
  const form = body instanceof FormData
  const res = await fetch(`${VITE_MEDUSA_BACKEND_URL?.replace(/\/$/, "") || ""}${path}`, {
    method: "POST",
    credentials: "include",
    ...(form ? { body } : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.message || `Failed with status ${res.status}`)
  return data
}

/**
 * One India Post parcel in JYT's cart: what to do with it, and the two answers
 * only staff can give. Used on inventory orders and on production runs.
 */
export const CourierBookingPanel = ({
  booking,
  refreshKey,
  onSendToBot,
}: {
  booking: StaffCourierBooking
  /** Refetched after confirm or cancel. */
  refreshKey: QueryKey
  /** Offered only when it is certain that nothing was booked. */
  onSendToBot?: { run: () => void; busy: boolean }
}) => {
  const queryClient = useQueryClient()
  const prompt = usePrompt()
  const [awb, setAwb] = useState(booking.article_number ?? "")
  const [price, setPrice] = useState(booking.price == null ? "" : String(booking.price))
  const [bearer, setBearer] = useState<string>("")
  const [notes, setNotes] = useState("")
  const [file, setFile] = useState<File | null>(null)

  const byApi = booking.booker === "api"
  const refresh = () => queryClient.invalidateQueries({ queryKey: refreshKey })
  const onError = (e: Error) => toast.error(e.message)
  const confirm = useMutation({
    mutationFn: (form: FormData) => post(`/admin/courier-bookings/${booking.id}/confirm`, form),
    onSuccess: () => {
      toast.success("Confirmed. The partner has been told what to do next.")
      refresh()
    },
    onError,
  })
  const cancel = useMutation({
    mutationFn: () => post(`/admin/courier-bookings/${booking.id}/cancel`, {}),
    onSuccess: () => {
      toast.success(byApi ? "Cancelled here." : "Cancelled. Take the parcel out of the India Post cart too.")
      refresh()
    },
    onError,
  })
  const approve = useMutation({
    mutationFn: () => post(`/admin/courier-bookings/${booking.id}/approve`, bearer ? { cost_bearer: bearer } : {}),
    onSuccess: () => {
      toast.success("Approved. India Post is being asked to book it.")
      refresh()
    },
    onError,
  })

  const askApprove = async () => {
    const ok = await prompt({
      title: "Book this parcel with India Post?",
      description: `${
        booking.quoted == null ? "" : `It costs about ₹${booking.quoted}. `
      }This can't be undone: India Post has no way to cancel a parcel booked this way.`,
      confirmText: "Book it",
      cancelText: "Not yet",
      variant: "confirmation",
    })
    if (ok) approve.mutate()
  }

  const paysPartner = (booking.cost_bearer ?? bearer) === "partner"
  const ready = !!awb.trim() && !!(booking.cost_bearer || bearer) && (!paysPartner || Number(price) > 0)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const form = new FormData()
    form.append("awb", awb.trim())
    form.append("price", price)
    if (!booking.cost_bearer) form.append("cost_bearer", bearer)
    form.append("notes", notes.trim())
    if (file) form.append("files", file, file.name)
    confirm.mutate(form)
  }
  const askCancel = async () => {
    const ok = await prompt({
      title: "Cancel this India Post parcel?",
      description: `The partner is told not to send it, and gets back anything they were charged. ${
        byApi && booking.article_number
          ? `India Post can't cancel ${booking.article_number}, so JYT may still pay for it.`
          : "This does not cancel it at India Post: do that on their site."
      }`,
      confirmText: "Cancel parcel",
      cancelText: "Keep it",
    })
    if (ok) cancel.mutate()
  }
  const id = (name: string) => `courier-booking-${booking.id}-${name}`

  const whoPays = !booking.cost_bearer && (
    <div className="flex flex-col gap-1">
      <Label size="small" htmlFor={id("bearer")}>
        Who pays?
      </Label>
      <Select size="small" value={bearer} onValueChange={setBearer}>
        <Select.Trigger id={id("bearer")}>
          <Select.Value placeholder="Choose" />
        </Select.Trigger>
        <Select.Content>
          <Select.Item value="jyt">JYT</Select.Item>
          {booking.can_charge_partner && <Select.Item value="partner">The partner, from their JYT balance</Select.Item>}
        </Select.Content>
      </Select>
      <Text size="xsmall" className="text-ui-fg-subtle">
        {booking.cost_reason}
      </Text>
    </div>
  )

  return (
    <div className="flex flex-col gap-y-3 rounded-md border border-ui-border-base bg-ui-bg-subtle p-3">
      <div className="flex flex-col gap-y-1">
        <div className="flex items-center justify-between gap-x-2">
          <Text size="small" leading="compact" weight="plus">
            India Post parcel
          </Text>
          <Badge
            size="2xsmall"
            color={booking.status === "confirmed" ? "green" : booking.status === "cancelled" ? "red" : "orange"}
          >
            {booking.label}
          </Badge>
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {booking.line}
        </Text>
        {booking.error && (
          <Text size="small" className="text-ui-fg-error">
            {booking.error}
          </Text>
        )}
        <Text size="xsmall" className="text-ui-fg-subtle">
          {`Pickup on ${booking.pickup_date}`}
          {booking.price != null ? ` · ₹${booking.price}` : booking.quoted != null ? ` · about ₹${booking.quoted}` : ""}
          {booking.cost_bearer
            ? ` · ${booking.cost_bearer === "jyt" ? "JYT pays" : "Taken from the partner's JYT balance"}`
            : ""}
        </Text>
      </div>
      {booking.can_confirm && (
        <form onSubmit={submit} className="flex flex-col gap-y-3">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label size="small" htmlFor={id("awb")}>
                Article number
              </Label>
              <Input id={id("awb")} size="small" value={awb} onChange={(e) => setAwb(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1">
              <Label size="small" htmlFor={id("price")}>
                India Post charged (₹)
              </Label>
              <Input
                id={id("price")}
                size="small"
                type="number"
                min={0}
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>
          </div>
          {whoPays}
          <div className="flex flex-col gap-1">
            <Label size="small" htmlFor={id("label")}>
              Label PDF
            </Label>
            <input
              id={id("label")}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-ui-fg-subtle txt-compact-small"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label size="small" htmlFor={id("notes")}>
              Notes (optional)
            </Label>
            <Textarea id={id("notes")} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="small"
              variant="secondary"
              type="button"
              isLoading={cancel.isPending}
              onClick={() => void askCancel()}
            >
              Cancel parcel
            </Button>
            {booking.status === "not_booked" && onSendToBot && (
              <Button
                size="small"
                variant="secondary"
                type="button"
                isLoading={onSendToBot.busy}
                onClick={onSendToBot.run}
              >
                Try booking again
              </Button>
            )}
            <Button size="small" type="submit" isLoading={confirm.isPending} disabled={!ready}>
              I finished it on India Post
            </Button>
          </div>
        </form>
      )}
      {booking.can_approve && whoPays}
      {!booking.can_confirm && booking.can_cancel && (
        <div className="flex justify-end gap-x-2">
          <Button size="small" variant="secondary" isLoading={cancel.isPending} onClick={() => void askCancel()}>
            Cancel parcel
          </Button>
          {booking.can_approve && (
            <Button
              size="small"
              isLoading={approve.isPending}
              disabled={!booking.cost_bearer && !bearer}
              onClick={() => void askApprove()}
            >
              Approve and book
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
