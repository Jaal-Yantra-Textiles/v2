import { Modules } from "@medusajs/framework/utils"

import {
  identityHasTwoStep,
  isPhoneAppRequest,
  needsTwoStepLookup,
  partnerHasTwoStep,
  partnerSessionOwesTwoStep,
  twoStepAvailable,
} from "../partner-two-step"

/** A container whose auth module answers from the given functions. */
const containerWith = (auth: Record<string, any>) => ({
  resolve: (key: string) => {
    if (key !== Modules.AUTH) throw new Error(`unexpected resolve(${key})`)
    return auth
  },
})

describe("partner two-step sign-in rules", () => {
  describe("twoStepAvailable", () => {
    it("is on only when the server has an encryption key", () => {
      expect(twoStepAvailable({ AUTH_MFA_ENCRYPTION_KEY: "k" } as any)).toBe(true)
      expect(twoStepAvailable({} as any)).toBe(false)
      expect(twoStepAvailable({ AUTH_MFA_ENCRYPTION_KEY: "" } as any)).toBe(false)
      expect(twoStepAvailable({ AUTH_MFA_ENCRYPTION_KEY: "   " } as any)).toBe(false)
    })
  })

  describe("needsTwoStepLookup", () => {
    const partner = { actor_type: "partner", auth_identity_id: "authid_1" }

    it("asks the database for a partner session with no finished second step", () => {
      expect(needsTwoStepLookup(partner)).toBe(true)
      expect(needsTwoStepLookup({ ...partner, mfa_challenge_completed_at: null })).toBe(true)
      // What the token SAYS about mfa_enabled is not trusted either way.
      expect(needsTwoStepLookup({ ...partner, mfa_enabled: false } as any)).toBe(true)
    })

    it("does not ask when the second step is on record, or the session is not ours to judge", () => {
      expect(needsTwoStepLookup({ ...partner, mfa_challenge_completed_at: "2026-12-21T00:00:00.000Z" })).toBe(false)
      expect(needsTwoStepLookup({ ...partner, mcp_oauth: { token_id: "t" } })).toBe(false)
      expect(needsTwoStepLookup({ actor_type: "user", auth_identity_id: "authid_1" })).toBe(false)
      expect(needsTwoStepLookup({ actor_type: "partner", auth_identity_id: "" })).toBe(false)
      expect(needsTwoStepLookup({ actor_type: "partner" })).toBe(false)
      expect(needsTwoStepLookup(null)).toBe(false)
      expect(needsTwoStepLookup(undefined)).toBe(false)
    })
  })

  describe("identityHasTwoStep", () => {
    it("asks only for ENABLED factors of that identity", async () => {
      const listAuthMfa = jest.fn().mockResolvedValue([{ id: "authmfa_1" }])
      expect(await identityHasTwoStep(containerWith({ listAuthMfa }), "authid_1")).toBe(true)
      expect(listAuthMfa).toHaveBeenCalledWith(
        { auth_identity_id: ["authid_1"], status: "enabled" },
        { select: ["id"] }
      )
    })

    it("is false with no enabled factor, and never queries for nobody", async () => {
      const listAuthMfa = jest.fn().mockResolvedValue([])
      expect(await identityHasTwoStep(containerWith({ listAuthMfa }), "authid_1")).toBe(false)
      expect(await identityHasTwoStep(containerWith({ listAuthMfa }), [])).toBe(false)
      expect(await identityHasTwoStep(containerWith({ listAuthMfa }), "")).toBe(false)
      // An empty id list would otherwise read "every identity".
      expect(listAuthMfa).toHaveBeenCalledTimes(1)
    })

    it("fails CLOSED when the factors cannot be read", async () => {
      const listAuthMfa = jest.fn().mockRejectedValue(new Error("db down"))
      expect(await identityHasTwoStep(containerWith({ listAuthMfa }), "authid_1")).toBe(true)
    })
  })

  describe("partnerHasTwoStep", () => {
    it("is true when ANY login of the partner has it on", async () => {
      const listAuthIdentities = jest.fn().mockResolvedValue([{ id: "authid_1" }, { id: "authid_2" }])
      const listAuthMfa = jest.fn().mockResolvedValue([{ id: "authmfa_9" }])
      expect(await partnerHasTwoStep(containerWith({ listAuthIdentities, listAuthMfa }), "partner_1")).toBe(true)
      expect(listAuthIdentities).toHaveBeenCalledWith({ app_metadata: { partner_id: "partner_1" } }, { select: ["id"] })
      expect(listAuthMfa).toHaveBeenCalledWith(
        { auth_identity_id: ["authid_1", "authid_2"], status: "enabled" },
        { select: ["id"] }
      )
    })

    it("is false when nobody has it on, or the partner has no login", async () => {
      const listAuthMfa = jest.fn().mockResolvedValue([])
      expect(
        await partnerHasTwoStep(
          containerWith({ listAuthIdentities: jest.fn().mockResolvedValue([{ id: "authid_1" }]), listAuthMfa }),
          "partner_1"
        )
      ).toBe(false)
      expect(
        await partnerHasTwoStep(
          containerWith({ listAuthIdentities: jest.fn().mockResolvedValue([]), listAuthMfa }),
          "partner_1"
        )
      ).toBe(false)
    })

    it("fails CLOSED when the logins cannot be read", async () => {
      const listAuthIdentities = jest.fn().mockRejectedValue(new Error("db down"))
      expect(await partnerHasTwoStep(containerWith({ listAuthIdentities }), "partner_1")).toBe(true)
    })
  })

  describe("partnerSessionOwesTwoStep", () => {
    const on = containerWith({ listAuthMfa: jest.fn().mockResolvedValue([{ id: "authmfa_1" }]) })
    const off = containerWith({ listAuthMfa: jest.fn().mockResolvedValue([]) })
    const session = { actor_type: "partner", auth_identity_id: "authid_1" }

    it("owes it when two-step is on and the token records no finished step", async () => {
      expect(await partnerSessionOwesTwoStep(on, session)).toBe(true)
    })

    it("owes nothing when it is off, or the step is on record", async () => {
      expect(await partnerSessionOwesTwoStep(off, session)).toBe(false)
      expect(
        await partnerSessionOwesTwoStep(on, { ...session, mfa_challenge_completed_at: "2026-12-21T00:00:00.000Z" })
      ).toBe(false)
    })
  })

  describe("isPhoneAppRequest", () => {
    it("knows the two apps by their HTTP library", () => {
      expect(isPhoneAppRequest({ "user-agent": "okhttp/4.12.0" })).toBe(true)
      expect(isPhoneAppRequest({ "user-agent": "JYTPartner/42 CFNetwork/1568.200.51 Darwin/24.1.0" })).toBe(true)
      expect(isPhoneAppRequest({ "user-agent": "Dalvik/2.1.0 (Linux; U; Android 14)" })).toBe(true)
    })

    it("leaves browsers and other clients alone", () => {
      expect(
        isPhoneAppRequest({
          "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
        })
      ).toBe(false)
      expect(isPhoneAppRequest({ "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36" })).toBe(false)
      expect(isPhoneAppRequest({ "user-agent": "axios/1.7.2" })).toBe(false)
      expect(isPhoneAppRequest({})).toBe(false)
      expect(isPhoneAppRequest(undefined)).toBe(false)
    })

    it("lets an app build that can ask for the code opt out", () => {
      expect(isPhoneAppRequest({ "user-agent": "okhttp/4.12.0", "x-jyt-two-step": "1" })).toBe(false)
      expect(isPhoneAppRequest({ "user-agent": "okhttp/4.12.0", "x-jyt-two-step": "true" })).toBe(false)
      expect(isPhoneAppRequest({ "user-agent": "okhttp/4.12.0", "x-jyt-two-step": "0" })).toBe(true)
    })
  })
})
