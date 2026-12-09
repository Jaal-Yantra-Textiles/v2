import type { Metadata } from "next"

import { getPublicTracking } from "@lib/data/public-tracking"
import { normalizeAwbInput } from "@lib/util/public-tracking"
import TrackForm from "@modules/tracking/components/track-form"
import TrackGate from "@modules/tracking/components/track-gate"
import TrackResult from "@modules/tracking/components/track-result"
import { turnstileEnabled } from "@lib/turnstile"

type Props = { params: Promise<{ awb: string }> }

function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v)
  } catch {
    return v
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { awb } = await params
  const clean = normalizeAwbInput(safeDecode(awb))
  return {
    title: clean ? `Tracking ${clean}` : "Track your parcel",
    robots: { index: false, follow: false },
  }
}

/**
 * /track/<awb> — our public tracking page. Server-rendered on every request
 * (it reads the visitor's IP to forward for rate limiting); the backend fetch
 * itself revalidates after 60 s and the carrier answer behind it after 10 min.
 */
export default async function TrackAwbPage({ params }: Props) {
  const { awb: rawAwb } = await params
  const awb = normalizeAwbInput(safeDecode(rawAwb))
  // With Turnstile on, nothing is looked up until the visitor passes the
  // check (TrackGate → server action); the page itself carries no tracking.
  const lookup = turnstileEnabled()
    ? null
    : awb
      ? await getPublicTracking(awb)
      : ({ kind: "not_found" } as const)

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 small:py-10">
      {turnstileEnabled() && awb ? (
        <TrackGate awb={awb} siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!} />
      ) : (
        <TrackResult
          lookup={lookup ?? ({ kind: "not_found" } as const)}
          awb={awb}
          rawAwb={String(rawAwb).slice(0, 40)}
        />
      )}

      <section className="rounded-lg border border-ui-border-base bg-ui-bg-base p-4 small:p-6">
        <TrackForm />
      </section>
    </div>
  )
}
