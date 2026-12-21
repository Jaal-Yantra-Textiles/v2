/**
 * The partner PUT route registers no body validator and spreads its body into
 * the update. A yes/no flag sent as the text "true" reached MikroORM and came
 * back as a 500 ("Trying to set Partner.dropship_listed of type 'boolean' to
 * 'false' of type 'string'", 2026-12-07) — nothing saved, nothing explained.
 *
 * Normalise the boolean columns at the door: real booleans pass, "true" /
 * "false" become booleans, `null` is kept where the column allows it
 * (accepts_partner_work: null = undecided), anything else is a 400.
 */
const BOOLEAN_FLAGS: Record<string, { nullable: boolean }> = {
  is_verified: { nullable: false },
  is_public: { nullable: false },
  dropship_listed: { nullable: false },
  accepts_partner_work: { nullable: true },
  // #2990 — trusted partner: JYT materials on account.
  materials_on_account: { nullable: false },
  // Staff chose "no limit" on purpose; separate from a null limit (refused).
  materials_on_account_unlimited: { nullable: false },
}

export const normalizePartnerFlags = (
  data: Record<string, unknown>
): { ok: true } | { ok: false; error: string } => {
  for (const [key, { nullable }] of Object.entries(BOOLEAN_FLAGS)) {
    if (!(key in data)) continue
    const v = data[key]
    if (typeof v === "boolean") continue
    if (v === null && nullable) continue
    if (v === "true" || v === "false") {
      data[key] = v === "true"
      continue
    }
    return { ok: false, error: `${key} must be true or false${nullable ? " (or null)" : ""}` }
  }
  // #2990 — the on-account limit: a number of rupees at or above 0, or null
  // (no limit decided: on-account attaches are refused).
  if ("materials_on_account_limit" in data) {
    const v = data.materials_on_account_limit
    if (v !== null) {
      const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v
      if (typeof n !== "number" || !Number.isFinite(n) || n < 0) {
        return { ok: false, error: "materials_on_account_limit must be a number of rupees at or above 0 (or null)" }
      }
      data.materials_on_account_limit = n
    }
  }
  return { ok: true }
}
