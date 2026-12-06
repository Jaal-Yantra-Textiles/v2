import {
  formatEta,
  formatEventTime,
  isOffPathStatus,
  stepIndexFor,
  TRACKING_STEPS,
  type PublicTracking,
} from "@lib/util/public-tracking"

const OFF_PATH_COPY: Record<string, string> = {
  rto: "This parcel couldn't be delivered and is on its way back to us. We'll be in touch about next steps.",
  cancelled: "This shipment was cancelled. If you were expecting it, your order may have been re-sent under a new tracking number. Check your latest shipping email.",
}

function Stepper({ status }: { status: string }) {
  const current = stepIndexFor(status)
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label="Delivery progress">
      {TRACKING_STEPS.map((step, i) => {
        const done = current >= 0 && i <= current
        const isCurrent = i === current
        return (
          <li key={step.key} className="flex flex-col items-center gap-2 text-center">
            <div className="relative flex w-full items-center justify-center">
              {i > 0 && (
                <span
                  aria-hidden
                  className={`absolute right-1/2 top-1/2 h-0.5 w-full -translate-y-1/2 ${
                    current >= 0 && i <= current ? "bg-ui-fg-base" : "bg-ui-border-base"
                  }`}
                />
              )}
              <span
                aria-hidden
                className={`relative z-10 flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                  done ? "border-ui-fg-base bg-ui-fg-base" : "border-ui-border-strong bg-ui-bg-base"
                } ${isCurrent ? "ring-4 ring-ui-border-base" : ""}`}
              />
            </div>
            <span
              className={`text-[11px] leading-tight small:text-xs ${
                done ? "font-medium text-ui-fg-base" : "text-ui-fg-muted"
              }`}
              aria-current={isCurrent ? "step" : undefined}
            >
              {step.label}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export default function TrackingStatus({ tracking }: { tracking: PublicTracking }) {
  const eta = tracking.status === "delivered" ? null : formatEta(tracking.estimated_delivery)
  const offPath = isOffPathStatus(tracking.status)
  const latestEvent = tracking.events[0]
  const showCarrierStatus =
    tracking.carrier_status &&
    tracking.carrier_status.toLowerCase() !== tracking.status_label.toLowerCase()

  return (
    <>
      <section className="rounded-lg border border-ui-border-base bg-ui-bg-base p-5 small:p-8">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 txt-compact-small text-ui-fg-subtle">
          <span className="font-medium text-ui-fg-base">{tracking.carrier_name}</span>
          <span aria-hidden>·</span>
          <span>
            AWB <span className="font-mono text-ui-fg-base">{tracking.awb}</span>
          </span>
        </div>

        <h1 className="mt-4 font-serif text-4xl leading-none text-ui-fg-base small:text-5xl">
          {tracking.status_label}
        </h1>
        {showCarrierStatus ? (
          <p className="mt-2 txt-medium text-ui-fg-subtle">{tracking.carrier_status}</p>
        ) : null}
        {latestEvent?.location && !offPath ? (
          <p className="mt-1 txt-compact-small text-ui-fg-muted">Last seen at {latestEvent.location}</p>
        ) : null}

        {eta ? (
          <p className="mt-4 inline-flex rounded-full bg-ui-tag-green-bg px-3 py-1 txt-compact-small-plus text-ui-tag-green-text">
            Expected by {eta}
          </p>
        ) : null}

        <div className="mt-8">
          {offPath ? (
            <p
              className={`rounded-md px-4 py-3 txt-compact-small ${
                tracking.status === "rto"
                  ? "bg-ui-tag-orange-bg text-ui-tag-orange-text"
                  : "bg-ui-tag-red-bg text-ui-tag-red-text"
              }`}
            >
              {OFF_PATH_COPY[tracking.status]}
            </p>
          ) : (
            <Stepper status={tracking.status} />
          )}
        </div>

        <p className="mt-6 txt-compact-small text-ui-fg-muted">
          {tracking.live
            ? `Live from ${tracking.carrier_name}${
                tracking.checked_at
                  ? `, checked ${formatEventTime({ time: tracking.checked_at, time_text: null })}`
                  : ""
              }.`
            : `Showing the last status we recorded. Live updates from ${tracking.carrier_name} aren't available right now.`}
        </p>
      </section>

      <section className="rounded-lg border border-ui-border-base bg-ui-bg-base p-5 small:p-8">
        <h2 className="txt-compact-medium-plus text-ui-fg-base">Shipment updates</h2>
        {tracking.events.length ? (
          <ol className="mt-5">
            {tracking.events.map((e, i) => {
              const when = formatEventTime(e)
              return (
                <li key={`${e.time ?? e.time_text ?? ""}-${i}`} className="relative flex gap-4 pb-6 last:pb-0">
                  {i < tracking.events.length - 1 && (
                    <span aria-hidden className="absolute left-[5px] top-4 h-full w-px bg-ui-border-base" />
                  )}
                  <span
                    aria-hidden
                    className={`relative mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full ${
                      i === 0 ? "bg-ui-fg-base" : "border-2 border-ui-border-strong bg-ui-bg-base"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className={`txt-compact-medium ${i === 0 ? "font-medium text-ui-fg-base" : "text-ui-fg-base"}`}>
                      {e.status}
                    </p>
                    <p className="mt-0.5 txt-compact-small text-ui-fg-muted">
                      {[when, e.location].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                </li>
              )
            })}
          </ol>
        ) : (
          <p className="mt-3 txt-compact-small text-ui-fg-subtle">
            No scans yet. Updates appear here once the courier scans the parcel.
          </p>
        )}
      </section>
    </>
  )
}
