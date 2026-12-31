import { model } from "@medusajs/framework/utils"

/**
 * One press of "Continue with Google / Facebook" in a store, from the button
 * to the session. Short-lived: a row is deleted when the sign-in finishes, and
 * unfinished ones are swept an hour after they end (lib/social-sign-in).
 *
 * `state`, the browser key and the one-time code are kept as SHA-256 only.
 */
const SocialSignInAttempt = model.define("social_sign_in_attempt", {
  id: model.id({ prefix: "ssatt" }).primaryKey(),
  provider: model.enum(["google", "facebook"]),
  /** The store it started in. It can only finish there. */
  store_id: model.text(),
  partner_id: model.text().nullable(),
  /** The app it started with: `SocialPlatform` row and its public id. */
  platform_id: model.text(),
  client_id: model.text(),
  state_hash: model.text(),
  browser_hash: model.text(),
  code_hash: model.text().nullable(),
  nonce: model.text(),
  code_verifier: model.text(),
  /** The page in the shop to come back to, on an address that store owns. */
  return_url: model.text(),
  return_to: model.text(),
  /** started → returned → confirm_email. Each step is taken once. */
  step: model.enum(["started", "checking", "returned", "confirm_email"]).default("started"),
  subject: model.text().nullable(),
  email: model.text().nullable(),
  email_proven: model.boolean().default(false),
  first_name: model.text().nullable(),
  last_name: model.text().nullable(),
  expires_at: model.dateTime(),
}).indexes([
  { on: ["state_hash"], unique: true, where: "deleted_at IS NULL" },
  { on: ["code_hash"], where: "deleted_at IS NULL" },
  { on: ["expires_at"], where: "deleted_at IS NULL" },
] as any)

export default SocialSignInAttempt
