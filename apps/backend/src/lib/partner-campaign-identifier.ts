/**
 * Two partners must both be able to run "SUMMER", but core keeps
 * `campaign_identifier` unique across the whole platform. So the stored value
 * carries the partner's id in front, and nothing a partner reads or types
 * ever does: it goes on here on the way in and comes off here on the way out.
 */
const SEPARATOR = "::"

const prefixOf = (partnerId: string) => `${partnerId}${SEPARATOR}`

/** PURE — what is stored for the name a partner typed. Always adds; it never guesses that a name is already stored. */
export const storedIdentifier = (partnerId: string, plain: string): string => `${prefixOf(partnerId)}${plain}`

/** PURE — what the partner sees. A campaign made without a prefix reads as it is. */
export const plainIdentifier = (partnerId: string, stored: string): string =>
  stored.startsWith(prefixOf(partnerId)) ? stored.slice(prefixOf(partnerId).length) : stored

/** PURE — a campaign create or update body as core gets it. */
export function storeCampaignIdentifier<T extends Record<string, any>>(partnerId: string, body: T): T {
  if (typeof body?.campaign_identifier !== "string") return body
  return { ...body, campaign_identifier: storedIdentifier(partnerId, body.campaign_identifier) }
}

/** PURE — a campaign as its partner sees it. */
export function showCampaignIdentifier<T extends Record<string, any> | null | undefined>(partnerId: string, campaign: T): T {
  if (typeof campaign?.campaign_identifier !== "string") return campaign
  return { ...campaign, campaign_identifier: plainIdentifier(partnerId, campaign.campaign_identifier) }
}

/** PURE — list filters name the plain identifier too, at the top or inside `$and` / `$or`. */
export function storeIdentifierFilters(partnerId: string, filters: any): any {
  if (Array.isArray(filters)) return filters.map((f) => storeIdentifierFilters(partnerId, f))
  if (!filters || typeof filters !== "object") return filters
  const out: any = { ...filters }
  for (const key of ["$and", "$or"]) if (out[key]) out[key] = storeIdentifierFilters(partnerId, out[key])
  return storeCampaignIdentifier(partnerId, out)
}

/** Core's duplicate error quotes the stored value, so take the prefix out of any message on its way to the partner. */
export async function withPlainIdentifiers<T>(partnerId: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (e: any) {
    if (typeof e?.message === "string" && e.message.includes(prefixOf(partnerId))) {
      e.message = e.message.split(prefixOf(partnerId)).join("")
    }
    throw e
  }
}
