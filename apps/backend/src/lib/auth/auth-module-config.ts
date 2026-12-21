import { Modules } from "@medusajs/framework/utils"

/**
 * The Auth module registration, shared by medusa-config.ts and
 * medusa-config.prod.ts.
 *
 * 🔴 Declaring the Auth module REPLACES the providers `defineConfig` would
 * register for us — leave `emailpass` out and nobody can log in, with nothing
 * at boot to say so. `mfa.encryption_key` is merged back by Medusa, so it is
 * not restated here.
 *
 * `phone-pin` (#2320): partner admins log in with their phone number + a PIN.
 * `email-otp` (#2543): design-studio buyers (customer actor) sign in with a
 * 6-digit code emailed to them — no password.
 */
export function authModuleConfig() {
  return {
    resolve: "@medusajs/medusa/auth",
    key: Modules.AUTH,
    options: {
      /**
       * Two-step sign-in. `encryption_key` is NOT set here: Medusa reads
       * `AUTH_MFA_ENCRYPTION_KEY` and merges it into this object
       * (`applyDefaultAuthMfaOptions`), keeping whatever else is listed.
       *
       * `disable_policy: "challenge"`: turning two-step OFF needs a current
       * code (authenticator or recovery). The default, "session", lets anyone
       * holding an open session switch it off with one click, which is the
       * exact moment the second step is meant to matter. Applies to admins
       * and partners alike; the admin dashboard already asks for the code
       * when the server demands one.
       */
      mfa: {
        disable_policy: "challenge",
      },
      providers: [
        {
          resolve: "@medusajs/medusa/auth-emailpass",
          id: "emailpass",
        },
        {
          resolve: "./src/modules/phone-pin-auth",
          id: "phone-pin",
        },
        {
          resolve: "./src/modules/email-otp-auth",
          id: "email-otp",
        },
      ],
    },
  }
}
