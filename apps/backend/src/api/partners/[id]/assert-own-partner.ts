import { MedusaError } from "@medusajs/framework/utils"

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
  if (!callerPartnerId || !paramId || callerPartnerId !== paramId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Partner not found")
  }
}
