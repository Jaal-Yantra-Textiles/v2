// Which energy / labour rate prices a log that carries no unit cost of its own.
//
// 🔴 #1975: every costing path used to keep "the latest `effective_from` per
// `energy_type`" and never looked at `region`. A rate created for ONE state
// with a later start date therefore became the rate for the whole platform.
// Prod already held two active electricity rates (General ₹9.50, Maharashtra
// ₹10.08) with the same start date, so which one priced a run depended on the
// order the rows came back in.
//
// The rule, in one place for every caller:
//   1. A rate with a named region prices ONLY work done in that region.
//   2. A rate with no region — or the seeded "India - General" — is the default.
//   3. Work in a region with no rate of its own falls back to the default.
//   4. Within a tier the latest `effective_from` that has already started wins;
//      a rate that has ended, or has not started yet, prices nothing.

export type EnergyRateLike = {
  id?: string | null
  name?: string | null
  energy_type?: string | null
  rate_per_unit?: number | string | null
  effective_from?: string | Date | null
  effective_to?: string | Date | null
  region?: string | null
  is_active?: boolean | null
}

export type PickedRate = {
  id: string | null
  name: string
  rate_per_unit: number
  /** The region the rate is scoped to, or null for the default rate. */
  region: string | null
  /** "region" when a regional rate matched, "default" otherwise. */
  matched: "region" | "default"
}

const norm = (v: unknown): string =>
  String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ")

/**
 * PURE. A rate is the DEFAULT when it names no region, or names a "general"
 * one. The seed script writes `India - General`; treating that as a state would
 * leave the platform with no default at all.
 */
export function isDefaultRegion(region: unknown): boolean {
  const r = norm(region)
  return r === "" || /\b(general|default|all)\b/.test(r)
}

const time = (v: unknown): number | null => {
  if (v == null || v === "") return null
  const t = new Date(v as any).getTime()
  return Number.isFinite(t) ? t : null
}

/**
 * PURE. The rate for each energy type, for work done in `region` at `at`.
 *
 * `region` null / unknown ⇒ only default rates are considered. Inactive rows
 * are ignored here too, so a caller that forgot the `is_active` filter cannot
 * price off a switched-off rate.
 */
export function pickEnergyRates(
  rates: EnergyRateLike[] | null | undefined,
  opts: { region?: string | null; at?: Date | string | null } = {}
): Map<string, PickedRate> {
  const want = isDefaultRegion(opts.region) ? null : norm(opts.region)
  const at = time(opts.at) ?? Date.now()

  type Held = { rate: EnergyRateLike; from: number; tier: 0 | 1 }
  const best = new Map<string, Held>()

  for (const rate of rates || []) {
    const type = rate?.energy_type
    if (!type) continue
    if (rate.is_active === false) continue
    const price = Number(rate.rate_per_unit)
    if (!Number.isFinite(price) || price < 0) continue

    const isDefault = isDefaultRegion(rate.region)
    let tier: 0 | 1
    if (isDefault) tier = 0
    else if (want !== null && norm(rate.region) === want) tier = 1
    else continue // another region's rate: never ours

    const from = time(rate.effective_from) ?? 0
    if (from > at) continue
    const to = time(rate.effective_to)
    if (to !== null && to <= at) continue

    const held = best.get(type)
    if (
      !held ||
      tier > held.tier ||
      (tier === held.tier && from > held.from) ||
      // Same tier, same start: the row order must not decide a price.
      (tier === held.tier &&
        from === held.from &&
        String(rate.id ?? "") < String(held.rate.id ?? ""))
    ) {
      best.set(type, { rate, from, tier })
    }
  }

  const out = new Map<string, PickedRate>()
  for (const [type, held] of best) {
    out.set(type, {
      id: held.rate.id ?? null,
      name: held.rate.name ?? "",
      rate_per_unit: Number(held.rate.rate_per_unit),
      region: isDefaultRegion(held.rate.region)
        ? null
        : String(held.rate.region).trim(),
      matched: held.tier === 1 ? "region" : "default",
    })
  }
  return out
}
