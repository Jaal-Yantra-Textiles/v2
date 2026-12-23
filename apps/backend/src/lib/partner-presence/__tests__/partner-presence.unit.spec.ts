import jwt from "jsonwebtoken"

import {
  ACTIVITY_WINDOW_MS,
  PARTNER_SEEN_TRACKING_SINCE,
  clientKindFromHeaders,
  matchAdminForIdentity,
  partnerSignInFromResponse,
  shouldRecordActivity,
  summarizePartnerPresence,
} from "../index"

const NOW = new Date("2026-12-23T12:00:00.000Z")
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60000)

describe("partner presence", () => {
  describe("shouldRecordActivity (the 10 minute rule)", () => {
    it("writes when nothing is stored", () => {
      expect(shouldRecordActivity(null, NOW)).toBe(true)
      expect(shouldRecordActivity(undefined, NOW)).toBe(true)
      expect(shouldRecordActivity("", NOW)).toBe(true)
    })

    it("does not write inside the window", () => {
      expect(shouldRecordActivity(minutesAgo(0), NOW)).toBe(false)
      expect(shouldRecordActivity(minutesAgo(9), NOW)).toBe(false)
      expect(shouldRecordActivity(minutesAgo(9).toISOString(), NOW)).toBe(false)
      expect(shouldRecordActivity(new Date(NOW.getTime() - ACTIVITY_WINDOW_MS + 1), NOW)).toBe(false)
    })

    it("writes once the window has passed", () => {
      expect(shouldRecordActivity(new Date(NOW.getTime() - ACTIVITY_WINDOW_MS), NOW)).toBe(true)
      expect(shouldRecordActivity(minutesAgo(11), NOW)).toBe(true)
      expect(shouldRecordActivity(minutesAgo(60 * 24 * 30).toISOString(), NOW)).toBe(true)
    })

    it("a stored time in the future is fresh, an unreadable one is not", () => {
      expect(shouldRecordActivity(minutesAgo(-5), NOW)).toBe(false)
      expect(shouldRecordActivity("not a date", NOW)).toBe(true)
    })

    it("the epoch (0) is a date, not 'nothing stored'", () => {
      // Far older than the window, so it writes, but through the age rule.
      expect(shouldRecordActivity(0, new Date(60000), ACTIVITY_WINDOW_MS)).toBe(false)
      expect(shouldRecordActivity(0, NOW)).toBe(true)
    })
  })

  describe("clientKindFromHeaders", () => {
    it("names the phone apps by their HTTP library and a browser by Mozilla", () => {
      expect(clientKindFromHeaders({ "user-agent": "okhttp/4.12.0" })).toBe("android")
      expect(clientKindFromHeaders({ "user-agent": "Dalvik/2.1.0 (Linux; U; Android 14)" })).toBe("android")
      expect(
        clientKindFromHeaders({ "user-agent": "JYTPartner/42 CFNetwork/1568.200.51 Darwin/24.1.0" })
      ).toBe("ios")
      expect(
        clientKindFromHeaders({
          "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36",
        })
      ).toBe("web")
    })

    it("does not guess for anything else", () => {
      expect(clientKindFromHeaders({ "user-agent": "axios/1.7.2" })).toBeNull()
      expect(clientKindFromHeaders({ "user-agent": "curl/8.4.0" })).toBeNull()
      expect(clientKindFromHeaders({})).toBeNull()
      expect(clientKindFromHeaders(undefined)).toBeNull()
    })
  })

  describe("matchAdminForIdentity", () => {
    const admins = [
      { id: "a1", email: "Owner@Shop.test", phone: "+911111111111" },
      { id: "a2", email: "staff@shop.test", phone: "+912222222222" },
    ]

    it("finds the login by email, whatever the letter case", () => {
      expect(matchAdminForIdentity(admins, [{ provider: "emailpass", entity_id: "owner@shop.test" }])?.id).toBe("a1")
    })

    it("falls back to the phone number of a phone sign-in", () => {
      expect(matchAdminForIdentity(admins, [{ provider: "phone-pin", entity_id: "+912222222222" }])?.id).toBe("a2")
    })

    it("answers null rather than picking somebody", () => {
      expect(matchAdminForIdentity(admins, [{ provider: "emailpass", entity_id: "gone@shop.test" }])).toBeNull()
      expect(matchAdminForIdentity(admins, [])).toBeNull()
      expect(matchAdminForIdentity([], [{ provider: "emailpass", entity_id: "owner@shop.test" }])).toBeNull()
      expect(matchAdminForIdentity(null, null)).toBeNull()
      // A login with no phone must not match an identity with no entity.
      expect(matchAdminForIdentity([{ id: "a3", email: "x@y.z", phone: null }], [{ provider: "phone-pin", entity_id: "" }])).toBeNull()
    })
  })

  describe("summarizePartnerPresence", () => {
    it("a partner nobody signed in to reads null / false, with the tracking date", () => {
      expect(summarizePartnerPresence([{ last_login: null, last_active_at: null }])).toEqual({
        last_seen_at: null,
        last_seen_client: null,
        ever_signed_in: false,
        seen_tracking_since: PARTNER_SEEN_TRACKING_SINCE,
      })
      expect(summarizePartnerPresence([]).ever_signed_in).toBe(false)
      expect(summarizePartnerPresence(undefined).last_seen_at).toBeNull()
    })

    it("takes the newest moment across every login, sign-in or activity", () => {
      const out = summarizePartnerPresence([
        { last_login: minutesAgo(600), last_active_at: minutesAgo(300), last_active_client: "web" },
        { last_login: minutesAgo(50), last_active_at: minutesAgo(20), last_active_client: "android" },
        { last_login: null, last_active_at: null },
      ])
      expect(out.last_seen_at).toBe(minutesAgo(20).toISOString())
      expect(out.last_seen_client).toBe("android")
      expect(out.ever_signed_in).toBe(true)
    })

    it("a sign-in newer than any activity is the last seen, with no app named", () => {
      const out = summarizePartnerPresence([
        { last_login: minutesAgo(1).toISOString(), last_active_at: minutesAgo(30).toISOString(), last_active_client: "ios" },
      ])
      expect(out.last_seen_at).toBe(minutesAgo(1).toISOString())
      expect(out.last_seen_client).toBeNull()
    })

    it("activity alone (a session from before tracking) still counts as signed in", () => {
      const out = summarizePartnerPresence([{ last_login: null, last_active_at: minutesAgo(5), last_active_client: "ios" }])
      expect(out.ever_signed_in).toBe(true)
      expect(out.last_seen_client).toBe("ios")
    })

    it("does not pass on a client value it does not know", () => {
      expect(
        summarizePartnerPresence([{ last_active_at: minutesAgo(5), last_active_client: "fridge" }]).last_seen_client
      ).toBeNull()
    })
  })

  describe("partnerSignInFromResponse", () => {
    const sign = (claims: Record<string, unknown>) => jwt.sign(claims, "test-secret")
    const full = {
      actor_id: "partner_1",
      actor_type: "partner",
      auth_identity_id: "authid_1",
      mfa_enabled: false,
      mfa_challenge_completed_at: null,
    }

    it("a token that names a partner is a sign-in", () => {
      expect(partnerSignInFromResponse({ token: sign(full) })).toEqual({
        partnerId: "partner_1",
        authIdentityId: "authid_1",
      })
      // The WhatsApp link and designer invite answer with extra keys.
      expect(partnerSignInFromResponse({ token: sign(full), partner_id: "partner_1", redirect: "/x" })).not.toBeNull()
    })

    it("a finished two-step code is a sign-in; an unfinished one is not", () => {
      expect(
        partnerSignInFromResponse({
          token: sign({ ...full, mfa_enabled: true, mfa_challenge_completed_at: "2026-12-23T10:00:00.000Z" }),
        })
      ).not.toBeNull()
      expect(partnerSignInFromResponse({ token: sign({ ...full, mfa_enabled: true }) })).toBeNull()
      expect(partnerSignInFromResponse({ mfa_required: true, token: sign({ ...full, actor_id: "" }) })).toBeNull()
      expect(partnerSignInFromResponse({ mfa_required: true, token: sign(full) })).toBeNull()
      expect(partnerSignInFromResponse({ verification_required: true, token: sign(full) })).toBeNull()
    })

    it("nobody to record: no partner yet, another actor, a connected app, no token", () => {
      expect(partnerSignInFromResponse({ token: sign({ ...full, actor_id: "" }) })).toBeNull()
      expect(partnerSignInFromResponse({ token: sign({ ...full, actor_type: "user" }) })).toBeNull()
      expect(partnerSignInFromResponse({ token: sign({ ...full, actor_type: "customer" }) })).toBeNull()
      expect(partnerSignInFromResponse({ token: sign({ ...full, mcp_oauth: { grant: "g" } }) })).toBeNull()
      expect(partnerSignInFromResponse({ token: sign({ ...full, auth_identity_id: "" }) })).toBeNull()
      expect(partnerSignInFromResponse({ token: null, sign_in_required: true })).toBeNull()
      expect(partnerSignInFromResponse({ token: "not-a-jwt" })).toBeNull()
      expect(partnerSignInFromResponse({ location: "https://example.test" })).toBeNull()
      expect(partnerSignInFromResponse(null)).toBeNull()
      expect(partnerSignInFromResponse("token")).toBeNull()
    })
  })
})
