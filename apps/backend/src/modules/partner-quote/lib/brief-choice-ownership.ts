import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_CAPABILITY_MODULE } from "../../partner_capability"
import { isSellable, type RateKind } from "../../partner_capability/lib/rate-kind"

export type BriefChoiceRef = {
  partner_id: string
  rate_id?: string | null
  cost_rate_id?: string | null
  sample_ids?: string[] | null
}

/**
 * 🔴 A choice's rate and samples must belong to THAT choice's partner. The
 * buyer sees the partner's name beside the price and the photos; a rate id
 * pasted from another workshop would show one workshop's price under
 * another's name.
 *
 * Pure: returns the first problem, or null.
 */
export const briefChoiceOwnershipError = (
  choices: BriefChoiceRef[],
  rateOwner: Map<string, string>,
  sampleOwner: Map<string, string>
): string | null => {
  for (const c of choices) {
    for (const id of [c.rate_id, c.cost_rate_id]) {
      if (id && rateOwner.get(id) !== c.partner_id) {
        return rateOwner.has(id) ? `Rate ${id} belongs to another partner, not ${c.partner_id}` : `Rate ${id} not found`
      }
    }
    for (const sid of c.sample_ids ?? []) {
      if (sampleOwner.get(sid) !== c.partner_id) {
        return sampleOwner.has(sid)
          ? `Sample ${sid} belongs to another partner, not ${c.partner_id}`
          : `Sample ${sid} not found`
      }
    }
  }
  return null
}

/** 🔴 What a maker charges us is no price for the buyer, and what we sell at is no cost. */
export const briefChoiceKindError = (choices: BriefChoiceRef[], kinds: Map<string, RateKind | null>): string | null => {
  for (const c of choices) {
    if (c.rate_id && !isSellable({ kind: kinds.get(c.rate_id) })) {
      return `Rate ${c.rate_id} is what the maker charges us, so the buyer must not see it. Use it as cost_rate_id.`
    }
    if (c.cost_rate_id && kinds.get(c.cost_rate_id) === "sell") {
      return `Rate ${c.cost_rate_id} is what we sell at, not what the maker charges us.`
    }
  }
  return null
}

/** Loads the rates and samples the choices name, and throws on a mismatch. */
export const assertBriefChoiceOwnership = async (container: any, choices: BriefChoiceRef[]) => {
  const capability: any = container.resolve(PARTNER_CAPABILITY_MODULE)
  const rateIds = [...new Set(choices.flatMap((c) => [c.rate_id, c.cost_rate_id]).filter((x): x is string => !!x))]
  const sampleIds = [...new Set(choices.flatMap((c) => c.sample_ids ?? []))]
  // Filter by id only when there are ids — an empty list must not become "no filter".
  const rates = rateIds.length ? await capability.listPartnerCapabilityRates({ id: rateIds }) : []
  const samples = sampleIds.length ? await capability.listPartnerCapabilitySamples({ id: sampleIds }) : []
  const error =
    briefChoiceOwnershipError(
      choices,
      new Map<string, string>(rates.map((r: any) => [r.id, r.partner_id])),
      new Map<string, string>(samples.map((s: any) => [s.id, s.partner_id]))
    ) ?? briefChoiceKindError(choices, new Map(rates.map((r: any) => [r.id, r.kind ?? null])))
  if (error) throw new MedusaError(MedusaError.Types.INVALID_DATA, error)
}
