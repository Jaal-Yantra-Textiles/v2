/**
 * What the number on a rate means (#2608). Staff set it; null is a row nobody
 * has sorted, and it works as every row did before.
 *
 * 🔴 The maker never sees what we sell at, and nobody but staff and the maker
 * sees what the maker charges us.
 */
export const RATE_KINDS = ["maker_cost", "sell"] as const
export type RateKind = (typeof RATE_KINDS)[number]

type Rate = { kind?: RateKind | null }

/** A price our buyer may see. */
export const isSellable = (r: Rate): boolean => r.kind !== "maker_cost"

/** A row the partner it belongs to may read and change. */
export const isMakersOwn = (r: Rate): boolean => r.kind !== "sell"

/** The same as a list filter. */
export const MAKERS_OWN = { $or: [{ kind: null }, { kind: "maker_cost" }] }

/** Rows another partner may see: the maker's own card, and neither of our two prices. */
export const PUBLIC_CARD = { kind: null }
export const isPublicCard = (r: Rate): boolean => r.kind == null
