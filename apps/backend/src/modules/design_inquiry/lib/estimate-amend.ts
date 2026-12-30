import type { EstimateFacets } from "./estimate"
import type { RequestDetails } from "./request-details"

/**
 * #2947 — a producer fills in what an estimate request left out (the look, the
 * material, the size, photos) after sending it.
 *
 * What can change is the DESCRIPTION of the ask. The technique and the number
 * of pieces cannot: each maker's form was pre-filled from their rate card for
 * exactly that technique and quantity, so changing either would leave a price
 * that answers a different question. For those, send a new request.
 */

export type EstimateAmendPatch = {
  style_text?: string | null
  material?: string | null
  size?: string | null
  complexity?: "simple" | "moderate" | "complex" | null
  finishes?: string[] | null
  note?: string | null
  reference_media_ids?: string[] | null
} & RequestDetails

const FACET_KEYS = ["style_text", "material", "size", "complexity", "finishes", "sizes", "full_sizes", "washing", "shrinkage_test", "sends_reference_piece"] as const

/** The facets after the patch. A key left out is untouched; null clears it. */
export function amendedFacets(current: EstimateFacets, patch: EstimateAmendPatch): EstimateFacets {
  const next: any = { ...current }
  for (const key of FACET_KEYS) {
    if (patch[key] !== undefined) next[key] = patch[key]
  }
  // Never from the patch, whatever it carries.
  next.technique = current.technique
  next.quantity = current.quantity
  return next
}

/** True when the patch would change nothing a maker reads. */
export function patchIsEmpty(patch: EstimateAmendPatch): boolean {
  return (
    FACET_KEYS.every((k) => patch[k] === undefined) &&
    patch.note === undefined &&
    patch.reference_media_ids === undefined
  )
}

type ResponseLike = { submitted_at?: unknown; accepted_at?: unknown; deleted_at?: unknown }

/**
 * Why the request can no longer be amended, or null when it can. Once a maker
 * has sent a price, that price was for the ask as it stood: changing the ask
 * under it would make the estimate mean something they never agreed to.
 */
export function amendBlockReason(
  inquiry: { status?: string | null; kind?: string | null },
  responses: ResponseLike[]
): string | null {
  if (inquiry.kind !== "estimate") return "This is not an estimate request"
  if (inquiry.status !== "open") return "This request is closed"
  const live = responses.filter((r) => !r.deleted_at)
  if (live.some((r) => r.accepted_at)) return "An estimate on this request was already accepted"
  if (live.some((r) => r.submitted_at)) {
    return "A maker has already sent a price for this request. Send a new request instead of changing this one"
  }
  return null
}
