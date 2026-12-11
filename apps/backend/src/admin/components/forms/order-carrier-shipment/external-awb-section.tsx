import { Button, Checkbox, Input, Label, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { sdk } from "../../../lib/config"

/**
 * #2858 — attach a waybill from a carrier we do NOT integrate (India Post, a
 * local courier, a counter booking). Calls `POST /admin/orders/:id/external-awb`,
 * which checks nothing with any carrier: the person holding the waybill is the
 * authority. Before this the founder ran that route with curl (Rune #176,
 * India Post, 2026-12-11).
 *
 * The "Already booked elsewhere?" box above is different: it LOOKS the AWB up
 * on our integrated carriers, so it rejects an India Post number.
 *
 * Marking shipped is opt-in (attaching and handing over are different events)
 * and, when on, emails the customer their tracking unless that box is cleared.
 */
export const ExternalAwbSection = ({
  orderId,
  onDone,
}: {
  orderId: string
  onDone: () => void
}) => {
  const [carrier, setCarrier] = useState("")
  const [awb, setAwb] = useState("")
  const [trackingUrl, setTrackingUrl] = useState("")
  const [markShipped, setMarkShipped] = useState(false)
  const [notifyCustomer, setNotifyCustomer] = useState(true)
  const [saving, setSaving] = useState(false)

  const url = trackingUrl.trim()
  const urlOk = !url || /^https?:\/\/\S+$/i.test(url)
  const ready = !!carrier.trim() && !!awb.trim() && urlOk

  const submit = async () => {
    if (!ready) return
    setSaving(true)
    try {
      await sdk.client.fetch(`/admin/orders/${orderId}/external-awb`, {
        method: "POST",
        body: {
          carrier: carrier.trim(),
          awb: awb.trim(),
          ...(url ? { tracking_url: url } : {}),
          mark_shipped: markShipped,
          ...(markShipped ? { notify_customer: notifyCustomer } : {}),
        },
      })
      toast.success(
        markShipped
          ? `AWB ${awb.trim()} attached and marked shipped${notifyCustomer ? ", customer emailed" : ""}`
          : `AWB ${awb.trim()} attached`
      )
      setCarrier("")
      setAwb("")
      setTrackingUrl("")
      onDone()
    } catch (e: any) {
      toast.error(e?.message || "Could not attach the AWB")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-y-3 border-t pt-4">
      <div className="flex flex-col gap-y-1">
        <Label size="small" weight="plus">
          Other carrier (India Post, local courier…)
        </Label>
        <Text size="xsmall" className="text-ui-fg-subtle">
          Nothing is checked with the carrier and nothing tracks it for us. Mark it delivered by hand when it arrives.
        </Text>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-y-1">
          <Label size="small" htmlFor="ext-carrier">
            Carrier
          </Label>
          <Input
            id="ext-carrier"
            placeholder="India Post"
            value={carrier}
            onChange={(e) => setCarrier(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="small" htmlFor="ext-awb">
            AWB / tracking number
          </Label>
          <Input id="ext-awb" placeholder="LP993777063IN" value={awb} onChange={(e) => setAwb(e.target.value)} />
        </div>
      </div>
      <div className="flex flex-col gap-y-1">
        <Label size="small" htmlFor="ext-url">
          Tracking link (optional)
        </Label>
        <Input
          id="ext-url"
          placeholder="https://…"
          value={trackingUrl}
          onChange={(e) => setTrackingUrl(e.target.value)}
        />
        {!urlOk && (
          <Text size="xsmall" className="text-ui-fg-error">
            Must start with http:// or https://
          </Text>
        )}
      </div>
      <div className="flex items-center gap-x-2">
        <Checkbox id="ext-shipped" checked={markShipped} onCheckedChange={(v) => setMarkShipped(v === true)} />
        <Label size="small" htmlFor="ext-shipped">
          The parcel is handed over: mark it shipped
        </Label>
      </div>
      {markShipped && (
        <div className="flex items-center gap-x-2 pl-6">
          <Checkbox
            id="ext-notify"
            checked={notifyCustomer}
            onCheckedChange={(v) => setNotifyCustomer(v === true)}
          />
          <Label size="small" htmlFor="ext-notify">
            Email the customer their tracking
          </Label>
        </div>
      )}
      <div>
        <Button variant="secondary" size="small" disabled={!ready} isLoading={saving} onClick={submit}>
          Attach AWB
        </Button>
      </div>
    </div>
  )
}
