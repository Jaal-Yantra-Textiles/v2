import { MedusaError } from "@medusajs/framework/utils"

/** The portal looks for these words (partner-ui lib/client/needs-update.ts). */
export const NO_SUCH_PAGE = "This server has no partner page"

/**
 * PURE: `/partners/email-templates` on a server from before that route lands on
 * `/partners/:id` with "email-templates" as the id. Every partner id has digits
 * in it (a ULID, with or without `partner_`); a page name is words and hyphens.
 */
export const isPageName = (id: string | null | undefined): id is string => /^[a-z]+(-[a-z]+)*$/.test(id ?? "")

/**
 * PURE: `/partners/:id` may only be the caller's own partner.
 *
 * 🔴 2026-12-11 audit: GET returned any partner's people and POST added people
 * to any partner, for any authenticated partner. Answers NOT_FOUND so the
 * response does not confirm that the other partner exists.
 */
export const assertOwnPartnerId = (
  callerPartnerId: string | null | undefined,
  paramId: string | null | undefined
): void => {
  if (isPageName(paramId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `${NO_SUCH_PAGE} "${paramId}".`)
  }
  if (!callerPartnerId || !paramId || callerPartnerId !== paramId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Partner not found")
  }
}
