/**
 * "Track another parcel" — a plain GET form to /track, which redirects to
 * /track/<awb>. No client JS, so it works before hydration and on any host.
 */
export default function TrackForm({
  defaultValue = "",
  label = "Track another parcel",
  error,
}: {
  defaultValue?: string
  label?: string
  error?: string | null
}) {
  return (
    <form action="/track" method="get" className="flex flex-col gap-2" role="search">
      <label htmlFor="track-awb" className="txt-compact-small-plus text-ui-fg-subtle">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id="track-awb"
          name="awb"
          defaultValue={defaultValue}
          placeholder="Tracking / AWB number"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          required
          minLength={6}
          maxLength={40}
          className="min-w-0 flex-1 rounded-md border border-ui-border-base bg-ui-bg-field px-3 py-2.5 text-base text-ui-fg-base placeholder:text-ui-fg-muted focus:border-ui-border-interactive focus:outline-none small:text-sm"
        />
        <button
          type="submit"
          className="shrink-0 rounded-md bg-ui-fg-base px-4 py-2.5 txt-compact-small-plus text-white hover:bg-ui-fg-subtle transition-colors"
        >
          Track
        </button>
      </div>
      {error ? <p className="txt-compact-small text-ui-fg-error">{error}</p> : null}
    </form>
  )
}
