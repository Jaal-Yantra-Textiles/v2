import { redirect } from "next/navigation"

import { normalizeAwbInput } from "@lib/util/public-tracking"
import TrackForm from "@modules/tracking/components/track-form"

/**
 * /track — the lookup form, and the target of its GET submit
 * (`/track?awb=…` → `/track/<awb>`). Also what track.cicilabel.com/ shows.
 */
export default async function TrackLookupPage({
  searchParams,
}: {
  searchParams: Promise<{ awb?: string | string[] }>
}) {
  const sp = await searchParams
  const raw = Array.isArray(sp.awb) ? sp.awb[0] : sp.awb
  const submitted = typeof raw === "string" && raw.trim() !== ""
  const awb = submitted ? normalizeAwbInput(raw) : null
  if (awb) redirect(`/track/${awb}`)

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10 small:py-16">
      <h1 className="font-serif text-3xl leading-tight text-ui-fg-base small:text-4xl">
        Where&rsquo;s my parcel?
      </h1>
      <p className="mt-2 txt-medium text-ui-fg-subtle">
        Enter the tracking (AWB) number from your shipping email.
      </p>
      <div className="mt-8 rounded-lg border border-ui-border-base bg-ui-bg-base p-4 small:p-6">
        <TrackForm
          label="Tracking number"
          defaultValue={submitted ? String(raw) : ""}
          error={
            submitted
              ? "That doesn't look like a tracking number. It's usually 6 to 30 letters and digits."
              : null
          }
        />
      </div>
    </div>
  )
}
