import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { deletePriceListsWorkflow } from "@medusajs/medusa/core-flows"

import { PARTNER_QUOTE_MODULE } from ".."
import { withQuoteLock } from "../../../lib/quotes/locks"
import { retireQuoteProducts } from "../../../lib/quotes/quote-only-products"
import { deleteQuoteFreightOptions } from "./quote-freight-option"

/**
 * Revoke one quote (#1389 S5, extracted for the partner surface in #1517).
 *
 * 🔴 Flipping `status` alone is NOT a revoke. The quote's prices live in a
 * real, active price list scoped to the buyer's customer group — if that list
 * survives, the buyer keeps the quoted prices in any cart they build, whatever
 * the quote row says. The link dies and the discount does not.
 *
 * So the price list is deleted FIRST and only then is the row marked. Doing it
 * in that order means a failure leaves a quote that still says "active"
 * alongside a list that is already gone — visibly inconsistent and safe. The
 * reverse order would leave a revoked-looking quote still quietly pricing
 * carts, which is the failure nobody would notice.
 *
 * ## 🔴 The prices are not the only thing the quote owns (#1527)
 *
 * An accepted quote also minted itself a shipping option carrying its frozen
 * freight. That survived every revoke, and three of them were live on prod on
 * 25 Aug — including a `99 INR` row that, because the freight picker sorts on
 * the raw amount, would win **any** INR quote by being the smallest number.
 * Two had already surfaced as candidates on a real customer's quote.
 *
 * A revoke that leaves part of the quote standing is not a revoke, for the
 * same reason a status flip alone is not one. So the option goes with the
 * price list. It is torn down AFTER them both, deliberately: unlike the price
 * list it is no longer dangerous once `isQuotableShippingOption` refuses
 * anything carrying a `quote_id` rule, so it must never be the thing that
 * fails a revoke.
 *
 * ## Why this is a function and not two handlers
 *
 * The partner route (#1517) needs precisely the admin route's body, and the
 * admin route's body contains one defect worth never copying: it once
 * destructured the `updatePartnerQuotes` result and threw AFTER the price list
 * had been deleted and the status written, so every revoke on prod did its
 * whole job and answered 500 — inviting a retry of a destructive operation.
 * Two copies of that body is two places for it to come back. The ordering
 * above, the idempotent early return and the un-destructured update now exist
 * once, and both surfaces differ only in who is allowed to call them and what
 * the audit line says.
 *
 * Ownership is NOT checked here. The caller has already decided the actor may
 * touch this quote — the partner route by scoping its lookup to the partner in
 * the auth context, the admin route because an admin may touch any of them —
 * and a guard that runs after the row is in hand cannot re-derive who asked.
 */
export const revokeQuote = async (
  scope: any,
  quote: any,
  actor: { type: "partner" | "admin"; id?: string | null }
) => {
  // In the quote's own lock, on the row as it is now: a buyer may be accepting it.
  const result = await withQuoteLock(scope, quote.id, async () => {
    const now = await scope.resolve(PARTNER_QUOTE_MODULE).retrievePartnerQuote(quote.id)
    if (now.accepted_at && actor.type === "partner") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "This quote has just been accepted by the buyer, so it cannot be revoked here. Ask an operator to unwind the deal."
      )
    }
    return revokeOnce(scope, now, actor)
  })
  // The hourly job does this too, so a failure here is only logged.
  await retireQuoteProducts(scope, quote.id).catch((e: any) =>
    scope.resolve(ContainerRegistrationKeys.LOGGER).error(`[quote] revoke ${quote.id}: its products are still on sale: ${e?.message ?? e}`)
  )
  return result
}

const revokeOnce = async (
  scope: any,
  quote: any,
  actor: { type: "partner" | "admin"; id?: string | null }
): Promise<{
  quote: any
  price_list_deleted: boolean
  /** Which of the quote's OWN freight options were torn down (#1527). */
  deleted_shipping_option_ids: string[]
  already_revoked?: boolean
}> => {
  const service: any = scope.resolve(PARTNER_QUOTE_MODULE)
  const logger: any = scope.resolve(ContainerRegistrationKeys.LOGGER)

  if (quote.status === "revoked") {
    // Idempotent: re-revoking is a no-op, not an error. Anyone hitting the
    // button twice must not see a failure that suggests the first one did not
    // take.
    return {
      quote,
      price_list_deleted: false,
      deleted_shipping_option_ids: [],
      already_revoked: true,
    }
  }

  /**
   * #1440 moved this off `metadata` and onto a column. The metadata fallback
   * stays for rows minted before that migration ran — the backfill covers them,
   * but a revoke that silently skipped a live price list because a backfill was
   * missed is the exact failure this code exists to prevent.
   */
  const priceListId =
    (quote as any)?.price_list_id ?? (quote.metadata as any)?.price_list_id
  if (priceListId) {
    await deletePriceListsWorkflow(scope).run({ input: { ids: [priceListId] } })
    logger.info(`[quote] revoke ${quote.id} deleted price list ${priceListId}`)
  } else {
    // A quote with no recorded price list either never froze or was minted
    // before the id was stored. Say so rather than reporting a clean revoke.
    logger.warn(
      `[quote] revoke ${quote.id} had no price_list_id recorded — nothing to delete`
    )
  }

  /**
   * 🔴 NOT array-destructured. `updateX` returns whatever the inner service
   * returns: the `{ selector, data }` bulk form yields an ARRAY, the bare
   * entity form used here yields a SINGLE OBJECT. Destructuring it threw
   * `TypeError: (intermediate value) is not iterable` — and it threw *after*
   * the price list had been deleted and the status written.
   *
   * So every revoke on prod did its whole job and then answered 500. That is
   * the worst possible pairing for a destructive route: the caller sees a
   * failure and retries an operation that already ran. Found by revoking four
   * real quotes, not by reading the file — the `already_revoked` branch above
   * returns the row from `listPartnerQuotes` and so has always been fine,
   * which is exactly why a retry "worked" and hid the defect.
   */
  const updated = await service.updatePartnerQuotes({
    id: quote.id,
    status: "revoked",
  })

  /**
   * 🔑 After the status is written, and never allowed to throw.
   *
   * The option is inert by this point — the estimate refuses any option
   * carrying a `quote_id` rule — so this is hygiene, and hygiene must not be
   * able to fail a destructive operation that has already completed. That is
   * exactly how every revoke on prod once did its whole job and answered 500,
   * inviting a retry.
   */
  const { deleted_shipping_option_ids: deletedOptionIds } =
    await deleteQuoteFreightOptions(scope, quote)

  const by = actor.type === "admin" ? "an admin" : "the partner"
  await service
    .recordEvent({
      quote_id: quote.id,
      type: "revoked",
      actor_type: actor.type,
      actor_id: actor.id ?? null,
      message: priceListId
        ? `Revoked by ${by}; the quoted price list was deleted.`
        : `Revoked by ${by}. No price list was recorded on the quote, so none was deleted.`,
      data: {
        price_list_id: priceListId ?? null,
        deleted_shipping_option_ids: deletedOptionIds,
      },
    })
    .catch(() => {})

  return {
    quote: updated ?? { ...quote, status: "revoked" },
    price_list_deleted: !!priceListId,
    deleted_shipping_option_ids: deletedOptionIds,
  }
}
