/**
 * #2753 — the marks an accepted estimate leaves on its runs. Kept apart from
 * the workflows so the PayU settle path, the decline subscriber and the
 * workflows can all import them without importing each other.
 */
export const ESTIMATE_RUN_SOURCE = "partner.estimate_accepted"
export const ESTIMATE_RUN_ROLE = "maker"
