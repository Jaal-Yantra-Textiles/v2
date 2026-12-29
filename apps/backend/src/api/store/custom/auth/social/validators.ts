import { z } from "@medusajs/framework/zod"

import { SOCIAL_PROVIDERS } from "../../../../../lib/social-sign-in/protocol"

const token = z.string().trim().min(20).max(100)

export const StartSocialSignInSchema = z.object({
  provider: z.enum(SOCIAL_PROVIDERS),
  /** The address the shop is open on. Checked against the store's own. */
  host: z.string().trim().min(1).max(260),
  country_code: z.string().trim().toLowerCase().regex(/^[a-z]{2}$/),
  /** A path in the shop to go back to. */
  return_to: z.string().max(500).optional(),
})
export type StartSocialSignIn = z.infer<typeof StartSocialSignInSchema>

export const SocialSignInCodeSchema = z.object({ code: token, browser_key: token })
export type SocialSignInCode = z.infer<typeof SocialSignInCodeSchema>
