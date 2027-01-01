/**
 * Four access faults, on the real routes.
 *
 *  1. Only a partner's OWNER adds people or changes their access. The answer
 *     never carries the new person's password.
 *  2. A switched-off partner login is refused on its very next request, with a
 *     token that is still valid, on every door: the API, password and phone-PIN
 *     sign-in, the refresh, a cookie session, the WhatsApp link, a connected
 *     app (OAuth) and the partner MCP.
 *  3. A suspended staff user's still-valid token is refused on /admin routes
 *     and on the admin MCP.
 *  4. Team changes are recorded against the person who made them.
 *
 * Plus the adversarial cases: another partner's team, role strings with odd
 * case and spaces, junk bodies, and the two last owners demoting each other at
 * the same moment.
 */
import crypto from "crypto"
import jwt from "jsonwebtoken"

import { PARTNER_MODULE } from "../../src/modules/partner"
import { generatePartnerDeeplink } from "../../src/modules/social-provider/whatsapp-deeplink"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240000)

const PASSWORD = "supersecret-1"
const PIN = "482913"
const ANY = { validateStatus: () => true }
const SWITCHED_OFF = "login_switched_off"
const REDIRECT = "https://client.example/callback"
const PARTNER_RESOURCE = "https://api.example/mcp/partner"
const MCP_HEADERS = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
const rpc = (method: string, params: Record<string, unknown> = {}) => ({ jsonrpc: "2.0", id: 1, method, params })

type Member = { id: string; email: string; token: string }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const partnerService = () => getContainer().resolve(PARTNER_MODULE) as any

  let n = 0
  const unique = (tag: string) => `${tag}-${Date.now().toString(36)}-${(n++).toString(36)}`

  const signIn = (email: string) => api.post("/auth/partner/emailpass", { email, password: PASSWORD }, ANY)

  /** A partner and its first team member, made the way the sign-up page makes them. */
  const newPartner = async (tag: string, firstRole?: string) => {
    const u = unique(tag)
    const email = `${u}@example.com`
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    const first = await signIn(email)
    const res = await api.post(
      "/partners",
      {
        name: `Example Weavers ${u}`,
        handle: `example-${u}`,
        admin: { email, first_name: "Asha", last_name: "Example", ...(firstRole ? { role: firstRole } : {}) },
      },
      { headers: bearer(first.data.token) }
    )
    const partnerId = res.data.partner.id as string
    await partnerService().updatePartners({ id: partnerId, status: "active" })
    const token = (await signIn(email)).data.token as string
    const [row] = await partnerService().listPartnerAdmins({ partner_id: partnerId })
    return { partnerId, first: { id: row.id, email, token } as Member }
  }

  const add = (token: string, body: Record<string, unknown>) =>
    api.post("/partners/admins", body, { headers: bearer(token), ...ANY })

  const change = (token: string, adminId: string, body: unknown) =>
    api.patch(`/partners/admins/${adminId}`, body, { headers: bearer(token), ...ANY })

  /** The owner adds a member, who then signs in. */
  const addMember = async (ownerToken: string, role: string, tag = role): Promise<Member> => {
    const email = `${unique(tag)}@example.com`
    const res = await add(ownerToken, { email, first_name: "Bina", last_name: "Example", role, password: PASSWORD })
    expect(res.status).toBe(201)
    const token = (await signIn(email)).data.token as string
    expect(typeof token).toBe("string")
    return { id: res.data.admin.id, email, token }
  }

  const details = (token: string) => api.get("/partners/details", { headers: bearer(token), ...ANY })
  const rowOf = async (adminId: string) => (await partnerService().listPartnerAdmins({ id: adminId }))[0]

  /** In a session the refusal is 401 (the client ends the session); at a sign-in form it is 403. */
  const expectSwitchedOff = (res: any, status = 401) => {
    expect(res.status).toBe(status)
    expect(res.data.code).toBe(SWITCHED_OFF)
    expect(res.data.message).toBe(
      "Your access to this account has been switched off. Ask the account owner to switch it back on."
    )
    expect(res.data.token).toBeUndefined()
  }

  // ───────────────────────────── 1. the team ─────────────────────────────
  describe("who may add people", () => {
    it("a manager and an admin cannot; the owner can, and the password is not in the answer", async () => {
      const { first: owner } = await newPartner("own", "owner")
      const admin = await addMember(owner.token, "admin")
      const manager = await addMember(owner.token, "manager")

      for (const role of ["owner", "admin", "manager"]) {
        const byManager = await add(manager.token, {
          email: `${unique("x")}@example.com`, first_name: "X", last_name: "Y", role,
        })
        expect(byManager.status).toBe(403)
        const byAdmin = await add(admin.token, {
          email: `${unique("x")}@example.com`, first_name: "X", last_name: "Y", role,
        })
        expect(byAdmin.status).toBe(403)
        expect(byAdmin.data.message).toBe("Only the account owner can add people or change their access.")
      }

      const email = `${unique("new-owner")}@example.com`
      const ok = await add(owner.token, { email, first_name: "Chitra", last_name: "Example", role: " Owner " })
      expect(ok.status).toBe(201)
      expect(ok.data.admin).toMatchObject({ email, role: "owner", is_active: true })
      expect(JSON.stringify(ok.data)).not.toMatch(/password/i)
      expect(Object.keys(ok.data)).toEqual(["admin"])

      // Fault 4: who added them is on the new row.
      const row = await rowOf(ok.data.admin.id)
      expect(row.metadata.added_by.admin_id).toBe(owner.id)
    })

    it("the team list tells the page who may manage it", async () => {
      const { first: owner } = await newPartner("list", "owner")
      const manager = await addMember(owner.token, "manager")
      const asOwner = await api.get("/partners/admins", { headers: bearer(owner.token) })
      expect(asOwner.data).toMatchObject({ count: 2, can_manage_team: true, current_admin_id: owner.id })
      const asManager = await api.get("/partners/admins", { headers: bearer(manager.token) })
      expect(asManager.data).toMatchObject({ can_manage_team: false, current_admin_id: manager.id })
    })

    it("a partner with no owner is not locked out: its earliest member stands in", async () => {
      // The sign-up page sets no role, so the first member is an "admin".
      const { partnerId, first } = await newPartner("legacy")
      expect((await rowOf(first.id)).role).toBe("admin")
      const list = await api.get("/partners/admins", { headers: bearer(first.token) })
      expect(list.data.can_manage_team).toBe(true)

      const second = await addMember(first.token, "admin", "second")
      // The later member is an admin too, and is NOT the stand-in.
      expect((await add(second.token, { email: `${unique("x")}@example.com`, first_name: "X", last_name: "Y" })).status).toBe(403)
      expect((await change(second.token, first.id, { is_active: false })).status).toBe(403)

      // The stand-in can make a real owner, after which the role decides.
      expect((await change(first.token, second.id, { role: "owner" })).status).toBe(200)
      expect((await change(first.token, second.id, { role: "manager" })).status).toBe(403)
      expect((await change(second.token, first.id, { role: "manager" })).status).toBe(200)
      expect((await partnerService().listPartnerAdmins({ partner_id: partnerId })).length).toBe(2)
    })

    it("junk never reaches a 500, and unknown fields are refused", async () => {
      const { first: owner } = await newPartner("fuzz", "owner")
      const taken = await addMember(owner.token, "manager")
      const good = () => ({ email: `${unique("f")}@example.com`, first_name: "F", last_name: "G" })
      const bodies: unknown[] = [
        {},
        [],
        "owner",
        { email: 5 },
        { email: "not-an-email" },
        { ...good(), role: "superowner" },
        { ...good(), role: "own er" },
        { ...good(), role: { $ne: null } },
        { ...good(), role: ["owner"] },
        { ...good(), first_name: ["a"] },
        { ...good(), phone: { a: 1 } },
        { ...good(), password: "short" },
        { ...good(), is_active: false },
        { ...good(), partner_id: "01FAKEOTHERPARTNER" },
        { ...good(), permissions: { all: true } },
        { ...good(), metadata: { added_by: "someone else" } },
        { ...good(), first_name: "x".repeat(5000) },
        { email: `${unique("nofirst")}@example.com` },
        { ...good(), email: taken.email },
        { ...good(), phone: "not a phone" },
      ]
      for (const body of bodies) {
        const res = await add(owner.token, body as any)
        expect([JSON.stringify(body).slice(0, 80), res.status >= 400 && res.status < 500]).toEqual([
          JSON.stringify(body).slice(0, 80),
          true,
        ])
      }
      const patches: unknown[] = [
        {},
        [],
        { role: "superowner" },
        { role: null },
        { is_active: "false" },
        { is_active: 0 },
        { role: "admin", email: "other@example.com" },
        { role: "admin", partner_id: "01FAKEOTHERPARTNER" },
        { password: "a-new-password" },
      ]
      for (const body of patches) {
        const res = await change(owner.token, taken.id, body)
        expect([JSON.stringify(body), res.status]).toEqual([JSON.stringify(body), 400])
      }
      expect((await change(owner.token, "01FAKENOTAMEMBER", { is_active: false })).status).toBe(404)
      expect(await rowOf(taken.id)).toMatchObject({ role: "manager", is_active: true })
    })
  })

  describe("changing a member", () => {
    it("only the owner; the change is recorded against them", async () => {
      const { first: owner } = await newPartner("chg", "owner")
      const admin = await addMember(owner.token, "admin")
      const manager = await addMember(owner.token, "manager")

      expect((await change(admin.token, manager.id, { role: "owner" })).status).toBe(403)
      expect((await change(manager.token, manager.id, { role: "owner" })).status).toBe(403)
      expect((await change(manager.token, admin.id, { is_active: false })).status).toBe(403)
      expect(await rowOf(manager.id)).toMatchObject({ role: "manager", is_active: true })

      const ok = await change(owner.token, manager.id, { role: " ADMIN " })
      expect(ok.status).toBe(200)
      expect(ok.data.admin).toMatchObject({ id: manager.id, role: "admin" })
      const row = await rowOf(manager.id)
      expect(row.role).toBe("admin")
      expect(row.metadata.access_log).toHaveLength(1)
      expect(row.metadata.access_log[0]).toMatchObject({
        by_admin_id: owner.id,
        change: { role: { from: "manager", to: "admin" } },
      })
      // Saying the same thing again changes nothing and logs nothing.
      expect((await change(owner.token, manager.id, { role: "admin" })).status).toBe(200)
      expect((await rowOf(manager.id)).metadata.access_log).toHaveLength(1)
    })

    it("a member of partner A cannot touch partner B's team", async () => {
      const a = await newPartner("pa", "owner")
      const b = await newPartner("pb", "owner")
      const bMember = await addMember(b.first.token, "manager")

      for (const body of [{ is_active: false }, { role: "owner" }]) {
        expect((await change(a.first.token, bMember.id, body)).status).toBe(404)
        expect((await change(a.first.token, b.first.id, body)).status).toBe(404)
      }
      expect(await rowOf(bMember.id)).toMatchObject({ role: "manager", is_active: true })
      expect(await rowOf(b.first.id)).toMatchObject({ role: "owner", is_active: true })
      // A's list never shows B's people.
      const list = await api.get("/partners/admins", { headers: bearer(a.first.token) })
      expect(list.data.admins.map((x: any) => x.id)).toEqual([a.first.id])
    })

    it("the last owner cannot be demoted or switched off, by themself or by a race", async () => {
      const { partnerId, first: owner } = await newPartner("last", "owner")
      expect((await change(owner.token, owner.id, { role: "admin" })).data.message).toBe(
        "This is the only owner. Make someone else an owner first."
      )
      expect((await change(owner.token, owner.id, { is_active: false })).data.message).toBe(
        "You cannot switch off your own access."
      )

      const second = await addMember(owner.token, "owner", "owner-two")
      // Both owners step down at the same moment: one must be told no.
      const [x, y] = await Promise.all([
        change(owner.token, owner.id, { role: "admin" }),
        change(second.token, second.id, { role: "admin" }),
      ])
      expect([x.status, y.status].sort()).toEqual([200, 400])
      expect([x, y].find((r) => r.status === 400)!.data.message).toBe(
        "This is the only owner. Make someone else an owner first."
      )
      const team = await partnerService().listPartnerAdmins({ partner_id: partnerId })
      expect(team.filter((r: any) => r.role === "owner" && r.is_active).length).toBe(1)

      // Each owner demotes the OTHER at the same moment: only one goes through
      // (the loser is no longer an owner by the time its turn comes).
      const fourth = await newPartner("last3", "owner")
      const rival = await addMember(fourth.first.token, "owner", "owner-two")
      const [v, w] = await Promise.all([
        change(fourth.first.token, rival.id, { role: "admin" }),
        change(rival.token, fourth.first.id, { role: "admin" }),
      ])
      expect([v.status, w.status].sort()).toEqual([200, 403])
      const team3 = await partnerService().listPartnerAdmins({ partner_id: fourth.partnerId })
      expect(team3.filter((r: any) => r.role === "owner" && r.is_active).length).toBe(1)

      // Same race with switching off.
      const third = await newPartner("last2", "owner")
      const other = await addMember(third.first.token, "owner", "owner-two")
      const [p, q] = await Promise.all([
        change(third.first.token, other.id, { is_active: false }),
        change(other.token, third.first.id, { is_active: false }),
      ])
      // The loser is refused either by the rule (400) or, arriving after it was
      // switched off, at the door (401).
      expect([p.status, q.status].filter((s) => s === 200)).toHaveLength(1)
      const team2 = await partnerService().listPartnerAdmins({ partner_id: third.partnerId })
      expect(team2.filter((r: any) => r.role === "owner" && r.is_active).length).toBe(1)
    })
  })

  // ───────────────────────── 2. a switched-off login ─────────────────────────
  describe("a switched-off login", () => {
    it("is refused on its very next request and at every sign-in door, and works again when switched on", async () => {
      const { first: owner } = await newPartner("off", "owner")
      const member = await addMember(owner.token, "manager")

      // Phone + PIN and a cookie session, set up while still allowed.
      const phone = `+91900000${String(1000 + Math.floor(Math.random() * 8999))}`
      expect((await api.patch("/partners/me", { phone }, { headers: bearer(member.token), ...ANY })).status).toBe(200)
      expect((await api.post("/partners/me/pin", { pin: PIN }, { headers: bearer(member.token), ...ANY })).status).toBeLessThan(300)
      const byPin = () => api.post("/auth/partner/phone-pin", { phone, pin: PIN }, ANY)
      expect(typeof (await byPin()).data.token).toBe("string")
      const session = await api.post("/auth/session", {}, { headers: bearer(member.token), ...ANY })
      const cookie = ((session.headers["set-cookie"] as string[] | undefined) ?? []).map((c) => c.split(";")[0]).join("; ")
      const byCookie = () => api.get("/partners/details", { headers: { Cookie: cookie }, ...ANY })
      expect(cookie).not.toBe("")
      expect((await byCookie()).status).toBe(200)
      expect((await details(member.token)).status).toBe(200)

      expect((await change(owner.token, member.id, { is_active: false })).status).toBe(200)

      // The very next request, same token: a read, a write, the cookie.
      expectSwitchedOff(await details(member.token))
      expectSwitchedOff(await api.patch("/partners/me", { first_name: "Still" }, { headers: bearer(member.token), ...ANY }))
      expectSwitchedOff(await byCookie())
      // Every door that would hand them a new token.
      expectSwitchedOff(await signIn(member.email), 403)
      expectSwitchedOff(await byPin(), 403)
      expectSwitchedOff(await api.post("/partners/auth/refresh", {}, { headers: bearer(member.token), ...ANY }))
      const coreRefresh = await api.post("/auth/token/refresh", {}, { headers: bearer(member.token), ...ANY })
      expect(coreRefresh.status).toBeGreaterThanOrEqual(400)
      expect(coreRefresh.data.token).toBeUndefined()
      // A wrong password still reads as a wrong password, not as "switched off".
      const wrong = await api.post("/auth/partner/emailpass", { email: member.email, password: "not-the-password" }, ANY)
      expect(wrong.status).toBe(401)
      expect(wrong.data.code).toBeUndefined()
      // Nobody else is touched.
      expect((await details(owner.token)).status).toBe(200)

      expect((await change(owner.token, member.id, { is_active: true })).status).toBe(200)
      expect((await details(member.token)).status).toBe(200)
      expect(typeof (await signIn(member.email)).data.token).toBe("string")
    })

    it("a connected app and the partner MCP stop with the person who connected them", async () => {
      const { first: owner } = await newPartner("mcp", "owner")
      const member = await addMember(owner.token, "admin")

      const client = await api.post(
        "/oauth/register",
        {
          client_name: "Example app",
          redirect_uris: [REDIRECT],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        },
        ANY
      )
      expect(client.status).toBe(201)
      const verifier = crypto.randomBytes(48).toString("base64url")
      const challenge = crypto.createHash("sha256").update(verifier).digest("base64url")
      const consent = await api.post(
        "/oauth/authorize/partner-consent",
        {
          client_id: client.data.client_id,
          redirect_uri: REDIRECT,
          code_challenge: challenge,
          code_challenge_method: "S256",
          state: "st-1",
          resource: PARTNER_RESOURCE,
        },
        { headers: bearer(member.token), ...ANY }
      )
      expect(consent.status).toBe(200)
      const tok = await api.post(
        "/oauth/token",
        new URLSearchParams({
          grant_type: "authorization_code",
          client_id: client.data.client_id,
          code: new URL(consent.data.redirect_to).searchParams.get("code") as string,
          code_verifier: verifier,
          redirect_uri: REDIRECT,
          resource: PARTNER_RESOURCE,
        }).toString(),
        { headers: { "Content-Type": "application/x-www-form-urlencoded" }, ...ANY }
      )
      expect(tok.status).toBe(200)
      const access = tok.data.access_token as string
      const mcp = () =>
        api.post("/mcp/partner", rpc("tools/list"), { headers: { ...MCP_HEADERS, ...bearer(access) }, ...ANY })

      expect((await mcp()).status).toBe(200)
      expect((await details(access)).status).toBe(200)
      // The connected app could never manage the team, and still cannot.
      expect((await change(access, member.id, { role: "owner" })).status).toBe(403)
      expect((await add(access, { email: `${unique("x")}@example.com`, first_name: "X", last_name: "Y" })).status).toBe(403)

      expect((await change(owner.token, member.id, { is_active: false })).status).toBe(200)

      const after = await mcp()
      expect(after.status).toBe(401)
      expect(JSON.stringify(after.data)).toContain("switched off")
      expectSwitchedOff(await details(access))
    })

    it("the WhatsApp link signs in as an active member, and opens nothing when there is none", async () => {
      const { partnerId, first: owner } = await newPartner("wa", "owner")
      const member = await addMember(owner.token, "manager")
      const waLink = (id: string) => {
        const { token } = generatePartnerDeeplink(
          { partner_id: id, run_id: "prod_run_test", type: "production_run" } as any,
          "https://portal.example.com"
        )
        return api.get(`/partners/wa-auth?wa_token=${token}`, ANY)
      }
      const identityOf = (token: string) => (jwt.decode(token) as any).auth_identity_id

      // Whichever login the link would have picked, switch THAT one off: it
      // must now pick the other, and the session must work.
      const before = await waLink(partnerId)
      expect(before.status).toBe(200)
      const pickedOwner = identityOf(before.data.token) === identityOf(owner.token)
      const picked = pickedOwner ? owner : member
      const other = pickedOwner ? member : owner
      await partnerService().updatePartnerAdmins({ id: picked.id, is_active: false })

      const after = await waLink(partnerId)
      expect(after.status).toBe(200)
      expect(identityOf(after.data.token)).toBe(identityOf(other.token))
      expect((await details(after.data.token)).status).toBe(200)
      // The session the link minted a moment ago for the switched-off login is dead.
      expectSwitchedOff(await details(before.data.token))

      await partnerService().updatePartnerAdmins({ id: other.id, is_active: false })
      expectSwitchedOff(await waLink(partnerId))
    })
  })

  // ───────────────────────── 3. a suspended staff user ─────────────────────────
  describe("a suspended staff user", () => {
    it("is refused on /admin and on the admin MCP with a token that is still valid, until unsuspended", async () => {
      await createAdminUser(getContainer())
      const adminHeaders = await getAuthHeaders(api)
      const email = `${unique("staff")}@example.com`

      const invite = await api.post("/admin/invites", { email }, adminHeaders)
      const reg = await api.post("/auth/user/emailpass/register", { email, password: PASSWORD })
      const accepted = await api.post(
        `/admin/invites/accept?token=${invite.data.invite.token}`,
        { email, first_name: "Devi", last_name: "Example" },
        { headers: bearer(reg.data.token) }
      )
      const userId = accepted.data.user.id as string
      const token = (await api.post("/auth/user/emailpass", { email, password: PASSWORD })).data.token as string

      const me = () => api.get("/admin/users/me", { headers: bearer(token), ...ANY })
      const write = () => api.post("/admin/product-tags", { value: unique("tag") }, { headers: bearer(token), ...ANY })
      const oauthMcp = () =>
        api.post("/mcp/admin", rpc("tools/list"), { headers: { ...MCP_HEADERS, ...bearer(token) }, ...ANY })
      const adminMcp = () =>
        api.post("/admin/mcp", rpc("tools/list"), { headers: { ...MCP_HEADERS, ...bearer(token) }, ...ANY })

      expect((await me()).status).toBe(200)
      expect((await oauthMcp()).status).toBe(200)
      expect((await adminMcp()).status).toBe(200)

      expect((await api.post(`/admin/users/${userId}/suspend`, {}, adminHeaders)).status).toBe(200)

      for (const call of [me, write, adminMcp]) {
        const res = await call()
        expect(res.status).toBe(401)
        expect(res.data.code).toBe("staff_suspended")
      }
      const mcpRes = await oauthMcp()
      expect(mcpRes.status).toBe(401)
      expect(JSON.stringify(mcpRes.data)).toContain("suspended")
      // The staff user who did the suspending is untouched.
      expect((await api.get("/admin/users/me", adminHeaders)).status).toBe(200)

      expect((await api.post(`/admin/users/${userId}/unsuspend`, {}, adminHeaders)).status).toBe(200)
      expect((await me()).status).toBe(200)
      expect((await oauthMcp()).status).toBe(200)
    })
  })
})
