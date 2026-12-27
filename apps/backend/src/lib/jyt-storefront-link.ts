/**
 * #3062 — JYT's own surfaces mark the buyers they send to a DEDICATED store.
 *
 * A link into a dedicated store that carries `?ref=<JYT code>` makes the sale
 * "brought by JYT" (commission kept at payout, see jyt-link-referrals.ts).
 * Staff used to make every code by hand. Now each JYT surface that links to a
 * dedicated store asks for "its" code here, made once and reused:
 *
 *   one code per (seller, place)   e.g. quote page, cicilabel showcase,
 *                                  order emails, campaign <id>, ad <id>
 *
 * so the seller's referral list shows where each JYT-brought sale came from.
 *
 * Founder, 2026-12-27: quote pages + briefs, cicilabel showcase + footer,
 * jaalyantra.com brands list, Meta ads, campaigns, AND order emails + cart
 * recovery all carry the code.
 *
 * Shared-server stores are left alone: their money already runs through JYT.
 * A failure here never breaks the page or email: the link goes out without
 * the code (a missed commission, not a broken link).
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { JYT_LINK_MODULE } from "../modules/jyt_link"
import { dedicatedInstanceFor } from "./instance-pass"
import { newReferralCode } from "./jyt-link-referrals"

/** The places JYT links from, with the label staff see on the code. */
export const JYT_LINK_PLACES = {
  "quote-page": "JYT quote page (Made by)",
  "quote-brief": "JYT quote brief",
  "cicilabel-showcase": "cicilabel showcase and footer",
  "jyt-brands": "jaalyantra.com brands list",
  "order-email": "JYT order emails",
  "cart-recovery": "JYT cart recovery emails",
} as const

export type JytLinkPlace = keyof typeof JYT_LINK_PLACES | `campaign:${string}` | `ad:${string}`

/** PURE — the label for a place. Campaign and ad places carry their own name. */
export function placeLabel(place: JytLinkPlace, name?: string | null): string {
  if (place in JYT_LINK_PLACES) return JYT_LINK_PLACES[place as keyof typeof JYT_LINK_PLACES]
  const [kind, id] = place.split(":")
  const what = kind === "ad" ? "Ad" : "Campaign"
  return `${what}: ${(name || id || "").slice(0, 100)}`
}

/**
 * PURE — `url` with `ref` set to `code` (replacing any `ref` already there).
 * Accepts a bare host ("sila.you"), a full URL, or a path-less origin.
 * Anything unparseable comes back unchanged.
 */
export function withJytRef(url: string, code: string | null | undefined): string {
  if (!url || !code) return url
  const bare = !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)
  try {
    const u = new URL(bare ? `https://${url}` : url)
    u.searchParams.set("ref", code)
    const out = u.toString()
    return bare ? out.replace(/^https:\/\//, "") : out
  } catch {
    return url
  }
}

/** Is this seller's store a dedicated instance (where JYT codes count)? */
export function isDedicatedStore(partnerId: string | null | undefined): boolean {
  return !!partnerId && !!dedicatedInstanceFor(partnerId)
}

/**
 * The seller's active code for one place, made the first time it is asked
 * for. Null when the store is not dedicated or anything fails.
 */
export async function jytReferralCodeFor(
  container: MedusaContainer,
  partnerId: string | null | undefined,
  place: JytLinkPlace,
  opts: { name?: string | null } = {}
): Promise<string | null> {
  if (!partnerId || !isDedicatedStore(partnerId)) return null
  try {
    const svc: any = container.resolve(JYT_LINK_MODULE)
    const find = async () => {
      const rows: any[] = await svc.listLinkReferrals(
        { partner_id: partnerId, revoked_at: null },
        { take: 500, order: { created_at: "ASC" } }
      )
      return rows.find((r) => r?.metadata?.place === place) ?? null
    }
    const existing = await find()
    if (existing) return existing.code as string

    // One code per (seller, place) even when two pages ask at once.
    const locking: any = container.resolve(Modules.LOCKING)
    return await locking.execute(`jyt-ref-place:${partnerId}:${place}`, async () => {
      const again = await find()
      if (again) return again.code as string
      const row = await svc.createLinkReferrals({
        partner_id: partnerId,
        code: newReferralCode(),
        label: placeLabel(place, opts.name),
        created_by: "system:auto",
        metadata: { place, auto: true },
      })
      return row.code as string
    })
  } catch {
    return null
  }
}

/**
 * The link a JYT surface should send a buyer to: `url` with this place's code
 * when the seller's store is dedicated, `url` unchanged otherwise.
 */
export async function jytStorefrontLink(
  container: MedusaContainer,
  partnerId: string | null | undefined,
  url: string,
  place: JytLinkPlace,
  opts: { name?: string | null } = {}
): Promise<string> {
  if (!url) return url
  const code = await jytReferralCodeFor(container, partnerId, place, opts)
  return withJytRef(url, code)
}
