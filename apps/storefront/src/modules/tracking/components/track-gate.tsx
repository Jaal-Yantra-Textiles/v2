"use client"

import { useCallback, useState } from "react"

import { lookupTrackingAction, type GatedLookup } from "@modules/tracking/actions/lookup-tracking"
import TrackResult from "@modules/tracking/components/track-result"
import TurnstileWidget from "@modules/tracking/components/turnstile-widget"

/**
 * /track/<awb> with Cloudflare Turnstile on. Most people pass the check
 * without clicking anything; the tracking is fetched only after it.
 */
export default function TrackGate({ awb, siteKey }: { awb: string; siteKey: string }) {
  const [result, setResult] = useState<GatedLookup | null>(null)
  const [loading, setLoading] = useState(false)
  const [widgetError, setWidgetError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const onToken = useCallback(
    async (token: string) => {
      setLoading(true)
      try {
        setResult(await lookupTrackingAction(awb, token))
      } catch {
        setResult({ kind: "unavailable" })
      } finally {
        setLoading(false)
      }
    },
    [awb]
  )

  if (result && result.kind !== "challenge_failed") {
    return <TrackResult lookup={result} awb={awb} rawAwb={awb} />
  }

  return (
    <section className="rounded-lg border border-ui-border-base bg-ui-bg-base p-5 small:p-8">
      <p className="txt-compact-small text-ui-fg-subtle">
        Tracking number <span className="font-mono text-ui-fg-base">{awb}</span>
      </p>
      <h1 className="mt-3 font-serif text-2xl leading-tight text-ui-fg-base small:text-3xl">
        {loading ? "Looking up your parcel…" : "Just checking you're human"}
      </h1>
      <p className="mt-3 txt-medium text-ui-fg-subtle">
        {result?.kind === "challenge_failed" || widgetError
          ? "That check didn't go through. Please try again."
          : "This keeps bots from reading other people's parcels. It usually takes a second."}
      </p>
      <div className="mt-5" key={attempt}>
        <TurnstileWidget
          siteKey={siteKey}
          action="track"
          onToken={onToken}
          onError={() => setWidgetError(true)}
        />
      </div>
      {(result?.kind === "challenge_failed" || widgetError) && (
        <button
          type="button"
          onClick={() => {
            setResult(null)
            setWidgetError(false)
            setAttempt((n) => n + 1)
          }}
          className="mt-3 rounded-md border border-ui-border-base px-4 py-2 txt-compact-small-plus text-ui-fg-base hover:bg-ui-bg-base-hover"
        >
          Try again
        </button>
      )}
    </section>
  )
}
