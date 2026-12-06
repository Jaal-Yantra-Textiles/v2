import type { Metadata } from "next"

import { getPublicTracking } from "@lib/data/public-tracking"
import { normalizeAwbInput } from "@lib/util/public-tracking"
import TrackForm from "@modules/tracking/components/track-form"
import TrackingStatus from "@modules/tracking/components/tracking-status"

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
  const lookup = awb ? await getPublicTracking(awb) : ({ kind: "not_found" } as const)

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 small:py-10">
      {lookup.kind === "found" ? (
        <TrackingStatus tracking={lookup.tracking} />
      ) : lookup.kind === "not_found" ? (
        <section className="rounded-lg border border-ui-border-base bg-ui-bg-base p-5 small:p-8">
          <p className="txt-compact-small text-ui-fg-subtle">
            Tracking number{" "}
            <span className="font-mono text-ui-fg-base">{awb || String(rawAwb).slice(0, 40)}</span>
          </p>
          <h1 className="mt-3 font-serif text-2xl leading-tight text-ui-fg-base small:text-3xl">
            Not scanned yet
          </h1>
          <p className="mt-3 txt-medium text-ui-fg-subtle">
            We couldn&rsquo;t find this parcel. If you just received the number, the courier may
            not have picked it up yet. Updates usually appear within a day of dispatch. Please
            check the number and try again later.
          </p>
        </section>
      ) : (
        <section className="rounded-lg border border-ui-border-base bg-ui-bg-base p-5 small:p-8">
          <h1 className="font-serif text-2xl leading-tight text-ui-fg-base small:text-3xl">
            Tracking is taking a break
          </h1>
          <p className="mt-3 txt-medium text-ui-fg-subtle">
            We couldn&rsquo;t load tracking for{" "}
            <span className="font-mono text-ui-fg-base">{awb}</span> just now. Your parcel is
            fine. Please refresh in a minute.
          </p>
        </section>
      )}

      <section className="rounded-lg border border-ui-border-base bg-ui-bg-base p-4 small:p-6">
        <TrackForm />
      </section>
    </div>
  )
}
