import { materialWords } from "./fabric-options"
import type { RequestMaterial } from "./sample"

/** A maker's own fabric in place of the request's. PURE. */

export type FabricOffer = {
  id: string
  inquiry_id: string
  response_id: string
  partner_id: string
  name: string
  price_per_metre: unknown
  metres_per_piece: number
  metres_available: number
  photo_urls: string[]
  replaces_option: number | null
  status: "pending" | "verified" | "rejected" | "withdrawn"
  reason: string | null
  from_offer_id: string | null
}

type Ask = {
  fabric_mode?: string | null
  after_inquiry_id?: string | null
  facets?: { material?: string | null; materials?: RequestMaterial[] | null; quantity?: number } | null
}

/** To the millimetre, as the maker typed it. */
export const mm = (v: unknown) => Math.round(Number(v) * 1000) / 1000

/** Why this maker cannot offer a fabric for this request, or null. */
export function ownFabricProblem(inquiry: Ask & { kind?: string | null }, replaces: number | null): string | null {
  if (inquiry.kind !== "estimate") return "A fabric can only be offered on a request for a price"
  if (inquiry.after_inquiry_id) return "You work on pieces another maker sends, so no fabric is needed"
  if (inquiry.fabric_mode === "each") return "The producer wants a sample in each of their own fabrics"
  const materials = inquiry.facets?.materials ?? []
  if (inquiry.fabric_mode === "pick_one") return replaces == null ? null : "It takes the place of the fabric the producer would pick"
  if (materials.length && replaces == null) return "Say which of the materials it takes the place of"
  if (replaces != null && !materials[replaces]) return "That material is not on this request"
  return null
}

/** What the request's own fabric it stands in for is called; null when it is one more. */
export const replacedName = (inquiry: Ask, offer: Pick<FabricOffer, "replaces_option">): string | null =>
  offer.replaces_option == null ? null : inquiry.facets?.materials?.[offer.replaces_option]?.name ?? null

/** The stock items this offer makes unneeded. */
export function replacedItems(inquiry: Ask, offer: Pick<FabricOffer, "replaces_option">): string[] {
  const materials = inquiry.facets?.materials ?? []
  const out = inquiry.fabric_mode === "pick_one" ? materials : materials.filter((_, i) => i === offer.replaces_option)
  return out.map((m) => m.inventory_item_id).filter(Boolean) as string[]
}

const others = (inquiry: Ask, offer: Pick<FabricOffer, "replaces_option">) =>
  inquiry.fabric_mode === "pick_one" ? [] : (inquiry.facets?.materials ?? []).filter((_, i) => i !== offer.replaces_option)

/** The request without the fabric the maker's own stands in for: what is left is priced as always. */
export const withoutReplaced = <T extends Ask>(inquiry: T, offer: Pick<FabricOffer, "replaces_option">): T => ({
  ...inquiry,
  fabric_mode: "all",
  picked_fabric_id: null,
  facets: { ...inquiry.facets, materials: others(inquiry, offer) },
})

/** The request as it goes on after a sample made in it: the maker brings that fabric. */
export function inMakersFabric<T extends Ask>(inquiry: T, offer: Pick<FabricOffer, "name" | "metres_per_piece" | "replaces_option">): { inquiry: T; option: number } {
  const facets = inquiry.facets
  const own: RequestMaterial = { inventory_item_id: null, name: offer.name, metres_per_piece: mm(offer.metres_per_piece), source: "maker" }
  const materials = [own, ...others(inquiry, offer)]
  const listed = materialWords(facets?.materials ?? [], inquiry.fabric_mode)
  return {
    inquiry: {
      ...inquiry,
      fabric_mode: "all",
      picked_fabric_id: null,
      facets: { ...facets, materials, material: !facets?.material || facets.material === listed ? materialWords(materials) : facets.material },
    },
    option: 0,
  }
}
