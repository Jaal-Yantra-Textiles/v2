"use client"

import { retrieveDeliveryClaims, type DeliveryClaimsView } from "@lib/data/orders"
import { useEffect, useState } from "react"

/**
 * #2732 — the buyer reports damage in transit, or a piece that does not match
 * the photos they approved, with photos, within 7 days of delivery. Change of
 * mind is not an option here on purpose.
 *
 * Posts multipart straight from the browser to the backend: photos are too
 * big for a Next server action's body limit. The backend checks the window,
 * the order's email and the photos; it records the claim and alerts JYT.
 */
const KINDS = [
  { value: "transit_damage", label: "It was damaged in transit" },
  { value: "not_as_approved", label: "It does not match the photos I approved" },
]

const STATUS_LABEL: Record<string, string> = {
  open: "We are looking into it",
  accepted: "Accepted — we will be in touch",
  declined: "Declined — we have emailed you why",
}

const MAX_PHOTOS = 5

export default function ReportProblem({ orderId }: { orderId: string }) {
  const [view, setView] = useState<DeliveryClaimsView | null>(null)
  const [opened, setOpened] = useState(false)
  const [kind, setKind] = useState("")
  const [description, setDescription] = useState("")
  const [email, setEmail] = useState("")
  const [photos, setPhotos] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const load = () => retrieveDeliveryClaims(orderId).then(setView)
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId])

  if (!view) return null
  const { window: w, claims } = view
  if (!w.open && !claims.length) return null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!kind) return setError("Choose what went wrong.")
    if (description.trim().length < 10) return setError("Tell us what is wrong in a sentence or two.")
    if (!photos.length) return setError("Add at least one photo of the problem.")
    setSending(true)
    try {
      const form = new FormData()
      form.append("kind", kind)
      form.append("description", description.trim())
      form.append("email", email.trim())
      photos.slice(0, MAX_PHOTOS).forEach((p) => form.append("photos", p, p.name))
      const base =
        process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
      const res = await fetch(`${base}/store/orders/${orderId}/delivery-claims`, {
        method: "POST",
        body: form,
        headers: {
          "x-publishable-api-key":
            process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || "",
        },
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body?.message || "Could not send your report. Please try again.")
      }
      setDone(true)
      setOpened(false)
      await load()
    } catch (err: any) {
      setError(err?.message || "Could not send your report. Please try again.")
    } finally {
      setSending(false)
    }
  }

  const closes = w.closes_at
    ? new Date(w.closes_at).toLocaleDateString(undefined, { day: "numeric", month: "long" })
    : null

  return (
    <div className="border-t border-ui-border-base pt-4" data-testid="report-problem">
      <h2 className="text-base-semi mb-2">Something wrong with your order?</h2>

      {claims.length > 0 && (
        <ul className="mb-3 flex flex-col gap-1 text-small-regular text-ui-fg-subtle">
          {claims.map((c) => (
            <li key={c.id}>
              Report from {new Date(c.created_at).toLocaleDateString()}:{" "}
              {STATUS_LABEL[c.status] || c.status}
            </li>
          ))}
        </ul>
      )}
      {done && (
        <p className="mb-3 text-small-regular text-ui-fg-base" role="status">
          Thank you. We have your report and photos, and will reply by email.
        </p>
      )}

      {w.open && !opened && (
        <div className="flex flex-col gap-1">
          <p className="text-small-regular text-ui-fg-subtle">
            If it arrived damaged, or does not match the photos you approved, tell us
            {closes ? ` by ${closes}` : " within 7 days of delivery"}, with photos.
          </p>
          <button
            type="button"
            onClick={() => setOpened(true)}
            className="self-start text-small-regular underline underline-offset-2 hover:text-ui-fg-subtle"
            data-testid="report-problem-open"
          >
            Report a problem
          </button>
        </div>
      )}

      {w.open && opened && (
        <form onSubmit={submit} className="flex flex-col gap-3 text-small-regular">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-medium">What went wrong?</legend>
            {KINDS.map((k) => (
              <label key={k.value} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="kind"
                  value={k.value}
                  checked={kind === k.value}
                  onChange={() => setKind(k.value)}
                />
                {k.label}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Tell us what is wrong</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              maxLength={2000}
              className="rounded-md border border-ui-border-base p-2"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Photos (up to {MAX_PHOTOS})</span>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setPhotos(Array.from(e.target.files || []).slice(0, MAX_PHOTOS))}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">The email you ordered with</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="rounded-md border border-ui-border-base p-2"
            />
          </label>
          {error && (
            <p className="text-ui-fg-error" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-3">
            <button
              type="submit"
              disabled={sending}
              className="rounded-md bg-ui-fg-base px-4 py-2 text-ui-bg-base disabled:opacity-50"
              data-testid="report-problem-submit"
            >
              {sending ? "Sending…" : "Send report"}
            </button>
            <button type="button" onClick={() => setOpened(false)} className="underline">
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
