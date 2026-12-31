// spec pass ledger proof: temporary line, removed before review
/**
 * Two-step sign-in (authenticator-app codes) for PARTNERS.
 *
 * The point of every test here: once a partner turns two-step on, a password
 * alone opens NOTHING, through any door. Each door this codebase has is walked:
 *
 *   email + password ........ Medusa core: answers `mfa_required`
 *   phone + PIN ............. same auth identity, so the same answer
 *   a session from before ... refused by our guard (the token cannot know)
 *   a hand-minted token ..... refused by our guard (no claim to trust)
 *   WhatsApp link ........... refused: it needs no password at all
 *   30-day refresh .......... refused: it must not renew a half sign-in
 *   designer invite ......... accepted, but hands out no session
 *   recovery code ........... works once, as the way back in
 *   turning it off .......... needs a current code
 *   admin reset ............. the way back in when phone AND codes are lost
 *   the phone apps .......... told plainly, on their login screen
 *
 * `integration-tests/setup.js` sets a throwaway AUTH_MFA_ENCRYPTION_KEY, which
 * Medusa needs before it will store an authenticator secret.
 */
import crypto from "crypto"
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_MODULE } from "../../src/modules/designs"
import { generatePartnerDeeplink } from "../../src/modules/social-provider/whatsapp-deeplink"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

const PASSWORD = "supersecret"
const PIN = "482913"
/** One authenticator time step. */
const STEP = 30_000
const ANY = { validateStatus: () => true }
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })

/** RFC 6238, so the test can be the authenticator app. */
const totp = (secretBase32: string, at = Date.now()): string => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  let bits = ""
  for (const ch of secretBase32.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0")
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)))
  const h = crypto.createHmac("sha1", key).update(counter).digest()
  const o = h[h.length - 1] & 0xf
  const n = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6
  return String(n).padStart(6, "0")
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner two-step sign-in", () => {
    let email: string
    let partnerId: string
    /** A full partner session from BEFORE two-step was turned on. */
    let before: string
    let jwtSecret: string

    const details = (token: string) => api.get("/partners/details", { headers: bearer(token), ...ANY })
    const password = (extra: Record<string, string> = {}) =>
      api.post("/auth/partner/emailpass", { email, password: PASSWORD }, { headers: extra, ...ANY })

    /** Turn two-step on for whoever `token` signs in as; returns the authenticator secret. */
    const turnOn = async (token: string) => {
      const start = await api.post(
        "/auth/mfa/factors",
        { provider: "totp", issuer: "JYT Partner", label: email },
        { headers: bearer(token), ...ANY }
      )
      expect({ status: start.status, message: start.data?.message }).toEqual({ status: 200, message: undefined })
      expect(start.data.otpauth_url).toContain("otpauth://totp/")
      const secret = start.data.secret as string
      const on = await api.post(
        `/auth/mfa/factors/${start.data.mfa_factor.id}/verify`,
        // Since Medusa 2.24 an authenticator code works ONCE: the server keeps
        // the time step it accepted and refuses that step and any earlier one.
        // Turning on therefore spends the PREVIOUS step's code (still inside
        // the one-step window), which leaves the current code for the
        // sign-in that follows and the next one for a third use.
        { code: totp(secret, Date.now() - STEP) },
        { headers: bearer(token), ...ANY }
      )
      expect(on.status).toBe(200)
      expect(on.data.mfa_factor.status).toBe("enabled")
      return { secret, factorId: start.data.mfa_factor.id as string }
    }

    /** Password, then the code: the full sign-in. Returns the usable token. */
    const signInWithCode = async (method: "totp" | "recovery_code", code: string) => {
      const first = await password()
      expect(first.data.mfa_required).toBe(true)
      const done = await api.post(
        `/auth/mfa/challenges/${first.data.mfa_challenge.id}/verify`,
        { method, code },
        { headers: bearer(first.data.token), ...ANY }
      )
      return done
    }

    beforeEach(async () => {
      const unique = `${Date.now()}${Math.floor(Math.random() * 1e4)}`
      jwtSecret = (getContainer().resolve(ContainerRegistrationKeys.CONFIG_MODULE) as any).projectConfig.http
        .jwtSecret
      email = `two-step-${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await api.post(
        "/partners",
        { name: `Two Step ${unique}`, handle: `two-step-${unique}`, admin: { email, first_name: "T", last_name: "S" } },
        { headers: bearer(l1.data.token) }
      )
      partnerId = p.data.partner.id
      before = (await api.post("/auth/partner/emailpass", { email, password: PASSWORD })).data.token
      expect((await details(before)).status).toBe(200)
    })

    it("says whether it is on, and a password alone then opens nothing", async () => {
      const status = () => api.get("/partners/me/two-step", { headers: bearer(before), ...ANY })
      const off = await status()
      expect(off.status).toBe(200)
      expect(off.data.two_step).toEqual({
        available: true,
        status: "off",
        enabled_factor_id: null,
        pending_factor_id: null,
      })

      const { secret, factorId } = await turnOn(before)

      // 🔴 The session that was open before is refused from now on: its token
      // says nothing about a second step, so the server asks the database.
      const stale = await details(before)
      expect(stale.status).toBe(401)
      expect(stale.data.code).toBe("two_step_required")
      expect((await status()).status).toBe(401)

      // 🔴 Password alone: HTTP 200 and a token, but the token has no partner…
      const first = await password()
      expect(first.status).toBe(200)
      expect(first.data.mfa_required).toBe(true)
      // Medusa 2.24 hands out recovery codes the moment two-step is turned
      // on, so the recovery door is offered from the first sign-in.
      expect(first.data.mfa_challenge.methods).toEqual(["totp", "recovery_code"])
      expect((jwt.decode(first.data.token) as any).actor_id).toBeFalsy()
      // …and it opens no partner route, as a bearer or turned into a cookie session.
      expect((await details(first.data.token)).status).toBe(401)
      const session = await api.post("/auth/session", {}, { headers: bearer(first.data.token), ...ANY })
      const cookie = (session.headers["set-cookie"] ?? []).map((c: string) => c.split(";")[0]).join("; ")
      if (cookie) {
        expect((await api.get("/partners/details", { headers: { Cookie: cookie }, ...ANY })).status).toBe(401)
      }

      // A wrong code does not finish the step.
      const wrong = await api.post(
        `/auth/mfa/challenges/${first.data.mfa_challenge.id}/verify`,
        { method: "totp", code: "000000" },
        { headers: bearer(first.data.token), ...ANY }
      )
      expect(wrong.status).toBeGreaterThanOrEqual(400)
      expect(wrong.data.token).toBeUndefined()

      // The right one does.
      const done = await signInWithCode("totp", totp(secret, Date.now() + STEP))
      expect(done.status).toBe(200)
      const full = done.data.token as string
      expect(jwt.decode(full)).toMatchObject({ actor_id: partnerId, mfa_enabled: true })
      expect((await details(full)).status).toBe(200)

      const on = await api.get("/partners/me/two-step", { headers: bearer(full), ...ANY })
      expect(on.data.two_step).toMatchObject({ available: true, status: "on", enabled_factor_id: factorId })
    })

    it("turning it on from the app keeps that person signed in, with recovery codes shown once", async () => {
      const start = await api.post(
        "/auth/mfa/factors",
        { provider: "totp", issuer: "JYT Partner", label: email },
        { headers: bearer(before), ...ANY }
      )
      expect(start.status).toBe(200)
      const factorId = start.data.mfa_factor.id as string
      const confirm = (token: string, body: Record<string, unknown>) =>
        api.post("/partners/me/two-step/confirm", body, { headers: bearer(token), ...ANY })

      // Half-way through setting up, nothing is demanded yet.
      const half = await api.get("/partners/me/two-step", { headers: bearer(before), ...ANY })
      expect(half.data.two_step).toMatchObject({ status: "setting_up", pending_factor_id: factorId })
      expect((await password()).data.mfa_required).toBeUndefined()

      // 🔴 A wrong code turns nothing on and hands out nothing.
      const wrong = await confirm(before, { factor_id: factorId, code: "000000" })
      expect(wrong.status).toBeGreaterThanOrEqual(400)
      expect(wrong.data.token).toBeUndefined()
      expect(wrong.data.recovery_codes).toBeUndefined()
      expect((await password()).data.mfa_required).toBeUndefined()

      // 🔴 Another partner cannot finish (or probe) this person's set-up.
      const otherEmail = `two-step-other-${Date.now()}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email: otherEmail, password: PASSWORD })
      const o1 = await api.post("/auth/partner/emailpass", { email: otherEmail, password: PASSWORD })
      await api.post(
        "/partners",
        {
          name: `Other ${Date.now()}`,
          handle: `two-step-other-${Date.now()}`,
          admin: { email: otherEmail, first_name: "O", last_name: "T" },
        },
        { headers: bearer(o1.data.token) }
      )
      const other = (await api.post("/auth/partner/emailpass", { email: otherEmail, password: PASSWORD })).data.token
      const stranger = await confirm(other, { factor_id: factorId, code: totp(start.data.secret) })
      expect(stranger.status).toBe(404)
      expect((await password()).data.mfa_required).toBeUndefined()

      const done = await confirm(before, { factor_id: factorId, code: totp(start.data.secret) })
      expect({ status: done.status, message: done.data?.message }).toEqual({ status: 200, message: undefined })
      expect(done.data.two_step).toEqual({ status: "on" })
      expect(done.data.recovery_codes).toHaveLength(10)

      // The new token records the second step, so this person stays signed in…
      const claims = jwt.decode(done.data.token) as any
      expect(claims).toMatchObject({ actor_id: partnerId, actor_type: "partner", mfa_enabled: true })
      expect(claims.mfa_challenge_completed_at).toBeTruthy()
      expect((await details(done.data.token)).status).toBe(200)
      // …while the token they held a moment ago, and any other open session, is refused.
      expect((await details(before)).status).toBe(401)
      // From the next sign-in on, the password is only the first step.
      const next = await password()
      expect(next.data.mfa_required).toBe(true)
      expect(next.data.mfa_challenge.methods).toEqual(["totp", "recovery_code"])

      // The code cannot be spent twice to mint a second token.
      const replay = await confirm(done.data.token, { factor_id: factorId, code: totp(start.data.secret) })
      expect(replay.status).toBeGreaterThanOrEqual(400)
      expect(replay.data.token).toBeUndefined()
    })

    it("closes the other doors: phone PIN, hand-minted tokens, the WhatsApp link, the refresh", async () => {
      // Phone + PIN is set up while signed in, like a partner would.
      await api.patch("/partners/me", { phone: "+91 98765 43210" }, { headers: bearer(before) })
      await api.post("/partners/me/pin", { pin: PIN }, { headers: bearer(before) })
      const phone = () => api.post("/auth/partner/phone-pin", { phone: "98765 43210", pin: PIN }, ANY)
      const waLink = () => {
        const { token } = generatePartnerDeeplink(
          { partner_id: partnerId, run_id: "prod_run_test", type: "production_run" } as any,
          "https://portal.jyt.test"
        )
        return api.get(`/partners/wa-auth?wa_token=${token}`, ANY)
      }
      /** The shape `/partners/wa-auth` and the invite route sign: actor claims only. */
      const handMinted = () => {
        const { auth_identity_id } = jwt.decode(before) as any
        return jwt.sign(
          { actor_id: partnerId, actor_type: "partner", auth_identity_id, app_metadata: { partner_id: partnerId } },
          jwtSecret,
          { expiresIn: "1d" }
        )
      }
      const refresh = (token: string) =>
        api.post("/partners/auth/refresh", {}, { headers: bearer(token), ...ANY })

      // Control: with two-step OFF every one of these doors opens. Without
      // this the refusals below would prove nothing.
      const phoneBefore = await phone()
      expect(phoneBefore.status).toBe(200)
      expect(phoneBefore.data.mfa_required).toBeUndefined()
      expect((await details(phoneBefore.data.token)).status).toBe(200)
      expect((await details(handMinted())).status).toBe(200)
      const waBefore = await waLink()
      expect(waBefore.status).toBe(200)
      expect((await details(waBefore.data.token)).status).toBe(200)
      expect((await refresh(before)).status).toBe(200)

      const { secret } = await turnOn(before)

      // Phone + PIN: the same person, so the same second step.
      const phoneAfter = await phone()
      expect(phoneAfter.status).toBe(200)
      expect(phoneAfter.data.mfa_required).toBe(true)
      expect((await details(phoneAfter.data.token)).status).toBe(401)
      const phoneDone = await api.post(
        `/auth/mfa/challenges/${phoneAfter.data.mfa_challenge.id}/verify`,
        { method: "totp", code: totp(secret) },
        { headers: bearer(phoneAfter.data.token), ...ANY }
      )
      expect(phoneDone.status).toBe(200)
      expect((await details(phoneDone.data.token)).status).toBe(200)

      // 🔴 A token signed by our own code, carrying no word about two-step.
      const minted = await details(handMinted())
      expect(minted.status).toBe(401)
      expect(minted.data.code).toBe("two_step_required")

      // 🔴 The WhatsApp link needs no password: it must not open the account.
      const waAfter = await waLink()
      expect(waAfter.status).toBe(401)
      expect(waAfter.data.code).toBe("two_step_required")
      expect(waAfter.data.token).toBeUndefined()
      // It still says where the link pointed, so the app can go there after sign-in.
      expect(waAfter.data.redirect).toBe("/production-runs/prod_run_test")

      // 🔴 The refresh must not renew a session that never did the second step…
      const refused = await refresh(before)
      expect(refused.status).toBe(401)
      expect(refused.data.code).toBe("two_step_required")
      expect(refused.data.token).toBeUndefined()
      expect((await refresh(handMinted())).status).toBe(401)
      // …and renews one that did, keeping the record that it was done.
      const renewed = await refresh(phoneDone.data.token)
      expect(renewed.status).toBe(200)
      expect(jwt.decode(renewed.data.token)).toMatchObject({ actor_id: partnerId, mfa_enabled: true })
      expect((jwt.decode(renewed.data.token) as any).mfa_challenge_completed_at).toBeTruthy()
      expect((await details(renewed.data.token)).status).toBe(200)

      // A stale sign-in left in the browser must not break a public link page.
      const publicPage = await api.get("/partners/designer-invites/not-a-real-token", {
        headers: bearer(before),
        ...ANY,
      })
      expect(publicPage.status).toBe(404)
    })

    it("a recovery code signs in once; turning it off needs a code; then the password is enough again", async () => {
      const { secret, factorId } = await turnOn(before)
      const full = (await signInWithCode("totp", totp(secret))).data.token as string

      // 🔴 The code that signed in is spent: a second sign-in with it is refused.
      expect((await signInWithCode("totp", totp(secret))).status).toBeGreaterThanOrEqual(400)

      // 🔴 Since Medusa 2.24 a full session alone cannot mint recovery codes:
      // the request must carry a current code.
      const bare = await api.post("/auth/mfa/recovery-codes", {}, { headers: bearer(full), ...ANY })
      expect(bare.status).toBe(400)
      const codes = await api.post(
        "/auth/mfa/recovery-codes",
        { method: "totp", code: totp(secret, Date.now() + STEP) },
        { headers: bearer(full), ...ANY }
      )
      expect(codes.status).toBe(200)
      expect(codes.data.recovery_codes).toHaveLength(10)
      const [one, two] = codes.data.recovery_codes as string[]

      // Lost phone: the password, then a recovery code.
      const offered = await password()
      expect(offered.data.mfa_challenge.methods).toEqual(["totp", "recovery_code"])
      const viaRecovery = await signInWithCode("recovery_code", one)
      expect(viaRecovery.status).toBe(200)
      expect((await details(viaRecovery.data.token)).status).toBe(200)
      // 🔴 Once only.
      const again = await signInWithCode("recovery_code", one)
      expect(again.status).toBeGreaterThanOrEqual(400)
      expect(again.data.token).toBeUndefined()

      // 🔴 Turning it off without a code is refused, with a full session in hand.
      const session = viaRecovery.data.token as string
      const noCode = await api.delete(`/auth/mfa/factors/${factorId}`, { headers: bearer(session), data: {}, ...ANY })
      expect(noCode.status).toBe(400)
      const badCode = await api.delete(`/auth/mfa/factors/${factorId}`, {
        headers: bearer(session),
        data: { method: "totp", code: "000000" },
        ...ANY,
      })
      expect(badCode.status).toBeGreaterThanOrEqual(400)
      expect((await password()).data.mfa_required).toBe(true)

      // With a recovery code (the phone is lost) it goes off.
      const off = await api.delete(`/auth/mfa/factors/${factorId}`, {
        headers: bearer(session),
        data: { method: "recovery_code", code: two },
        ...ANY,
      })
      expect(off.status).toBe(200)
      expect(off.data.mfa_factor.status).toBe("disabled")

      // Read it back the way a partner meets it: the password is enough again.
      const plain = await password()
      expect(plain.status).toBe(200)
      expect(plain.data.mfa_required).toBeUndefined()
      expect((await details(plain.data.token)).status).toBe(200)
      expect((await details(before)).status).toBe(200)
    })

    it("an admin can reset one person who lost both phone and recovery codes", async () => {
      await createAdminUser(getContainer())
      const admin = await getAuthHeaders(api)
      const reset = (body: Record<string, unknown>) =>
        api.post(`/admin/partners/${partnerId}/two-step/reset`, body, { ...admin, ...ANY })

      const { secret } = await turnOn(before)
      const full = (await signInWithCode("totp", totp(secret))).data.token as string
      const minted = await api.post(
        "/auth/mfa/recovery-codes",
        { method: "totp", code: totp(secret, Date.now() + STEP) },
        { headers: bearer(full), ...ANY }
      )
      expect(minted.status).toBe(200)
      expect((await password()).data.mfa_required).toBe(true)

      // Not for a stranger's email, and not without being an admin.
      expect((await reset({ email: "someone-else@jyt.test" })).status).toBe(404)
      expect((await reset({})).status).toBe(400)
      const asPartner = await api.post(
        `/admin/partners/${partnerId}/two-step/reset`,
        { email },
        { headers: bearer(full), ...ANY }
      )
      expect(asPartner.status).toBe(401)
      expect((await password()).data.mfa_required).toBe(true)

      const done = await reset({ email })
      expect({ status: done.status, body: done.data }).toEqual({
        status: 200,
        body: { partner_id: partnerId, email, was_on: true, two_step: "off" },
      })

      // The password alone signs in again, and no recovery code is left to ask for.
      const plain = await password()
      expect(plain.data.mfa_required).toBeUndefined()
      expect((await details(plain.data.token)).status).toBe(200)
      const status = await api.get("/partners/me/two-step", { headers: bearer(plain.data.token), ...ANY })
      expect(status.data.two_step.status).toBe("off")

      // Idempotent, and they can set it up afresh.
      expect((await reset({ email })).data).toMatchObject({ was_on: false, two_step: "off" })
      await turnOn(plain.data.token)
      const fresh = await password()
      expect(fresh.data.mfa_required).toBe(true)
      expect(fresh.data.mfa_challenge.methods).toEqual(["totp", "recovery_code"])
    })

    it("accepts a designer invite for a two-step account without handing out a session", async () => {
      await createAdminUser(getContainer())
      const admin = await getAuthHeaders(api)
      const designService: any = getContainer().resolve(DESIGN_MODULE)
      const design = await designService.createDesigns({
        name: `Two-step invite ${Date.now()}`,
        description: "brief",
        design_type: "Original",
        status: "Conceptual",
        priority: "Medium",
      })
      const mint = async () =>
        (await api.post(`/admin/designs/${design.id}/designer-invites`, { email }, admin)).data.token as string
      const accept = async () =>
        api.post(
          `/partners/designer-invites/${await mint()}/accept`,
          { name: "Ignored", email, password: PASSWORD },
          ANY
        )

      // Control: without two-step the invite signs the partner in.
      const open = await accept()
      expect(open.status).toBe(201)
      expect(open.data.sign_in_required).toBe(false)
      expect((await details(open.data.token)).status).toBe(200)

      const { secret } = await turnOn(before)

      // 🔴 The right password on the invite form is still only the first step.
      const guarded = await accept()
      expect(guarded.status).toBe(201)
      expect(guarded.data.token).toBeNull()
      expect(guarded.data.sign_in_required).toBe(true)
      expect(guarded.data.partner_id).toBe(partnerId)

      // The invite itself did its job: after a real sign-in the design is theirs.
      const full = (await signInWithCode("totp", totp(secret))).data.token as string
      const granted = await api.get(`/partners/designs/${design.id}`, { headers: bearer(full), ...ANY })
      expect(granted.status).toBe(200)
    })

    it("tells the phone apps plainly, and leaves a browser's answer alone", async () => {
      // With two-step off, an app signs in as it always did.
      const appBefore = await password({ "User-Agent": "okhttp/4.12.0" })
      expect(appBefore.status).toBe(200)
      expect(appBefore.data.token).toBeTruthy()

      await turnOn(before)

      for (const ua of ["okhttp/4.12.0", "JYTPartner/42 CFNetwork/1568.200.51 Darwin/24.1.0"]) {
        const res = await password({ "User-Agent": ua })
        expect({ ua, status: res.status, code: res.data.code }).toEqual({ ua, status: 403, code: "two_step_required" })
        expect(res.data.message).toContain("phone app cannot ask for the code yet")
        // 🔴 Nothing a shipped app could store and mistake for a session.
        expect(res.data.token).toBeUndefined()
      }
      const phoneApp = await api.post(
        "/auth/partner/phone-pin",
        { phone: "+919876543210", pin: PIN },
        { headers: { "User-Agent": "okhttp/4.12.0" }, ...ANY }
      )
      // No PIN was set for this partner, so the wrong-PIN answer is untouched.
      expect(phoneApp.status).toBe(401)

      // A browser, and an app build that says it can ask for the code, get Medusa's own answer.
      for (const headers of [
        { "User-Agent": "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15" },
        { "User-Agent": "okhttp/4.12.0", "x-jyt-two-step": "1" },
      ]) {
        const res = await password(headers)
        expect(res.status).toBe(200)
        expect(res.data.mfa_required).toBe(true)
        expect(res.data.mfa_challenge.id).toBeTruthy()
      }
    })
  })
})
