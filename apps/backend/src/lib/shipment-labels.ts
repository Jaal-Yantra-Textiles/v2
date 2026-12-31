/**
 * The labels to send when a fulfilment is marked shipped.
 *
 * Core writes `labels: input.labels ?? []` and REPLACES what is stored, so a
 * caller that says nothing about labels deletes the courier's tracking number,
 * and the buyer's shipped email is then withheld for want of one. The labels
 * already on the fulfilment are therefore always sent back, by id.
 */
type StoredLabel = {
  id: string
  tracking_number?: string | null
  tracking_url?: string | null
  label_url?: string | null
}

type LabelInput = {
  tracking_number?: string | null
  tracking_url?: string | null
  label_url?: string | null
}

type OutLabel = {
  id?: string
  tracking_number: string
  tracking_url: string
  label_url: string
}

/** Core refuses empty label fields; "#" is what the partner app sends too. */
const fill = (l: LabelInput): Omit<OutLabel, "id"> => ({
  tracking_number: String(l.tracking_number ?? "").trim(),
  tracking_url: l.tracking_url || "#",
  label_url: l.label_url || "#",
})

export const mergeShipmentLabels = (
  stored: StoredLabel[] | null | undefined,
  given: { labels?: unknown; tracking_numbers?: unknown }
): OutLabel[] => {
  const added = [
    ...(Array.isArray(given.labels) ? (given.labels as LabelInput[]) : []),
    ...(Array.isArray(given.tracking_numbers)
      ? given.tracking_numbers.map((n) => ({ tracking_number: String(n) }))
      : []),
  ]
    .map(fill)
    .filter((l) => l.tracking_number || l.tracking_url !== "#" || l.label_url !== "#")

  // A number sent again is the label we already hold: keep that row, taking a
  // link only when one was given, instead of adding a second copy.
  const kept = (stored ?? []).map((l) => {
    const own = fill(l)
    const again = added.find(
      (a) => a.tracking_number && a.tracking_number === own.tracking_number
    )
    return {
      id: l.id,
      tracking_number: own.tracking_number,
      tracking_url:
        again && again.tracking_url !== "#" ? again.tracking_url : own.tracking_url,
      label_url: again && again.label_url !== "#" ? again.label_url : own.label_url,
    }
  })
  const seen = new Set(kept.map((l) => l.tracking_number).filter(Boolean))
  const fresh = added.filter((l) => {
    if (!l.tracking_number) return true
    if (seen.has(l.tracking_number)) return false
    seen.add(l.tracking_number)
    return true
  })
  return [...kept, ...fresh]
}
