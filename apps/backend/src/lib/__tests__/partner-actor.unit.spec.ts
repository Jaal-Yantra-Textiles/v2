import { Modules } from "@medusajs/framework/utils"

import {
  enforceStaffNotSuspended,
  refuseSwitchedOffPartnerLogin,
  refuseSwitchedOffSignIn,
  staffIsSuspended,
} from "../access-guards"
import {
  actedBy,
  actingOwnerId,
  actsAsOwner,
  forgetLoginIdentities,
  LAST_OWNER_MESSAGE,
  LOGIN_SWITCHED_OFF_CODE,
  matchTeamRow,
  mayGrantRole,
  normalizePartnerRole,
  OWNER_ONLY_MESSAGE,
  partnerActorForRequest,
  resolvePartnerActor,
  SELF_SWITCH_OFF_MESSAGE,
  teamAddVerdict,
  teamChangeVerdict,
  type PartnerTeamRow,
} from "../partner-actor"

const row = (id: string, role: string, extra: Partial<PartnerTeamRow> = {}): PartnerTeamRow => ({
  id,
  email: `${id}@example.com`,
  role,
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
  ...extra,
})

/** A container whose reads are counted. */
const fakeContainer = (team: PartnerTeamRow[], logins: Record<string, any[]>, users: any[] = []) => {
  const calls = { team: 0, logins: 0, users: 0 }
  const container = {
    calls,
    resolve: (key: string) => {
      if (key === Modules.AUTH) {
        return {
          listProviderIdentities: async ({ auth_identity_id }: any) => {
            calls.logins++
            return logins[auth_identity_id] ?? []
          },
        }
      }
      if (key === "partner") {
        return {
          listPartnerAdmins: async () => {
            calls.team++
            return team
          },
        }
      }
      if (key === Modules.USER) {
        return {
          listUsers: async ({ id }: any) => {
            calls.users++
            return users.filter((u) => u.id === id)
          },
        }
      }
      return { info: () => {}, warn: () => {} }
    },
  }
  return container
}

const fakeRes = () => {
  const res: any = { statusCode: 200, body: undefined, listeners: {} as Record<string, () => void> }
  res.status = (code: number) => ((res.statusCode = code), res)
  res.json = (body: any) => ((res.body = body), res)
  res.on = (event: string, fn: () => void) => ((res.listeners[event] = fn), res)
  return res
}

beforeEach(() => forgetLoginIdentities())

describe("roles as typed", () => {
  it("forgives case and spaces, refuses every other word", () => {
    expect(normalizePartnerRole(" Owner ")).toBe("owner")
    expect(normalizePartnerRole("MANAGER")).toBe("manager")
    for (const bad of ["", "owner2", "super-owner", "own er", "ｏｗｎｅｒ", null, 3, {}, ["owner"]]) {
      expect(normalizePartnerRole(bad)).toBeNull()
    }
  })

  it("nobody hands out a role above their own", () => {
    expect(mayGrantRole("owner", "owner")).toBe(true)
    expect(mayGrantRole("admin", "owner")).toBe(false)
    expect(mayGrantRole("manager", "admin")).toBe(false)
    expect(mayGrantRole("admin", "manager")).toBe(true)
    expect(mayGrantRole("nobody", "manager")).toBe(false)
  })
})

describe("which team row a sign-in is", () => {
  const team = [row("a", "owner", { email: "Asha@Example.com" }), row("b", "admin", { phone: "+919000000001" })]

  it("email first (any case), else phone, else nobody", () => {
    expect(matchTeamRow(team, [{ provider: "emailpass", entity_id: "asha@example.com" }])?.id).toBe("a")
    expect(matchTeamRow(team, [{ provider: "phone-pin", entity_id: "+919000000001" }])?.id).toBe("b")
    expect(matchTeamRow(team, [{ provider: "emailpass", entity_id: "stranger@example.com" }])).toBeNull()
    expect(matchTeamRow(team, [])).toBeNull()
    expect(matchTeamRow(null, null)).toBeNull()
  })
})

describe("a partner with no owner is not locked out", () => {
  it("the earliest active team member stands in, only while there is no active owner", () => {
    const legacy = [
      row("late", "admin", { created_at: "2026-03-01T00:00:00Z" }),
      row("first", "manager", { created_at: "2026-01-01T00:00:00Z" }),
      row("off", "admin", { created_at: "2025-01-01T00:00:00Z", is_active: false }),
    ]
    expect(actingOwnerId(legacy)).toBe("first")
    expect(actsAsOwner(legacy, "first")).toBe(true)
    expect(actsAsOwner(legacy, "late")).toBe(false)
    expect(actsAsOwner(legacy, "off")).toBe(false)

    const withOwner = [...legacy, row("boss", "owner")]
    expect(actingOwnerId(withOwner)).toBeNull()
    expect(actsAsOwner(withOwner, "first")).toBe(false)
    expect(actsAsOwner(withOwner, "boss")).toBe(true)
  })

  it("a switched-off owner does not count as the owner", () => {
    const team = [row("boss", "owner", { is_active: false }), row("m", "manager")]
    expect(actingOwnerId(team)).toBe("m")
    expect(actsAsOwner(team, "boss")).toBe(false)
  })

  it("nobody at all, or an unknown person: no", () => {
    expect(actingOwnerId([])).toBeNull()
    expect(actsAsOwner([row("a", "owner")], null)).toBe(false)
    expect(actsAsOwner([row("a", "owner")], "someone-else")).toBe(false)
  })
})

describe("adding a team member", () => {
  const team = [row("boss", "owner"), row("adm", "admin"), row("mgr", "manager")]

  it("only the owner", () => {
    expect(teamAddVerdict({ team, actorId: "boss", role: "owner" })).toEqual({ ok: true })
    for (const actorId of ["adm", "mgr", null, "stranger"]) {
      for (const role of ["owner", "admin", "manager"]) {
        expect(teamAddVerdict({ team, actorId, role })).toEqual({ ok: false, status: 403, message: OWNER_ONLY_MESSAGE })
      }
    }
  })
})

describe("changing a team member", () => {
  const team = [row("boss", "owner"), row("adm", "admin"), row("mgr", "manager")]
  const change = (actorId: string | null, targetId: string, c: any, t = team) =>
    teamChangeVerdict({ team: t, actorId, targetId, change: c })

  it("only the owner", () => {
    expect(change("adm", "mgr", { role: "owner" })).toMatchObject({ ok: false, status: 403 })
    expect(change("mgr", "adm", { is_active: false })).toMatchObject({ ok: false, status: 403 })
    expect(change(null, "adm", { is_active: false })).toMatchObject({ ok: false, status: 403 })
    expect(change("boss", "adm", { role: "owner" })).toEqual({ ok: true })
    expect(change("boss", "mgr", { is_active: false })).toEqual({ ok: true })
  })

  it("someone not on this team is not found", () => {
    expect(change("boss", "other-partners-admin", { is_active: false })).toMatchObject({ ok: false, status: 404 })
  })

  it("the last active owner cannot be demoted or switched off", () => {
    expect(change("boss", "boss", { role: "admin" })).toEqual({ ok: false, status: 400, message: LAST_OWNER_MESSAGE })
    const two = [row("boss", "owner"), row("boss2", "owner")]
    expect(change("boss", "boss2", { role: "admin" }, two)).toEqual({ ok: true })
    expect(change("boss", "boss", { role: "admin" }, two)).toEqual({ ok: true })
    // The other owner is switched off, so this one is the last.
    const oneLive = [row("boss", "owner"), row("boss2", "owner", { is_active: false })]
    expect(change("boss", "boss", { role: "manager" }, oneLive)).toMatchObject({ ok: false, message: LAST_OWNER_MESSAGE })
  })

  it("nobody switches themself off", () => {
    const two = [row("boss", "owner"), row("boss2", "owner")]
    expect(change("boss", "boss", { is_active: false }, two)).toEqual({
      ok: false,
      status: 400,
      message: SELF_SWITCH_OFF_MESSAGE,
    })
  })

  it("the stand-in owner of an ownerless partner can set an owner", () => {
    const legacy = [row("first", "admin"), row("late", "admin", { created_at: "2026-06-01T00:00:00Z" })]
    expect(change("first", "first", { role: "owner" }, legacy)).toEqual({ ok: true })
    expect(change("first", "late", { role: "owner" }, legacy)).toEqual({ ok: true })
    expect(change("late", "late", { role: "owner" }, legacy)).toMatchObject({ ok: false, status: 403 })
  })
})

describe("the lookup", () => {
  const team = [row("a", "owner", { first_name: "Asha", last_name: "Rao" }), row("b", "admin", { is_active: false })]
  const logins = {
    id_a: [{ provider: "emailpass", entity_id: "a@example.com" }],
    id_b: [{ provider: "emailpass", entity_id: "b@example.com" }],
    id_x: [{ provider: "emailpass", entity_id: "nobody@example.com" }],
  }

  it("one team read per request; the login's email is read once and remembered", async () => {
    const c = fakeContainer(team, logins)
    await resolvePartnerActor(c, { partnerId: "p1", authIdentityId: "id_a" })
    expect(c.calls).toMatchObject({ team: 1, logins: 1 })
    const again = await resolvePartnerActor(c, { partnerId: "p1", authIdentityId: "id_a" })
    expect(c.calls).toMatchObject({ team: 2, logins: 1 })
    expect(again.admin?.id).toBe("a")
    expect(again.acts_as_owner).toBe(true)
  })

  it("is_active is never remembered: switched off is seen on the very next lookup", async () => {
    const live = [row("a", "owner"), row("b", "admin")]
    const c = fakeContainer(live, logins)
    expect((await resolvePartnerActor(c, { partnerId: "p1", authIdentityId: "id_b" })).admin?.is_active).toBe(true)
    live[1].is_active = false
    expect((await resolvePartnerActor(c, { partnerId: "p1", authIdentityId: "id_b" })).admin?.is_active).toBe(false)
  })

  it("within one request it is looked up once, and actedBy names the person", async () => {
    const c = fakeContainer(team, logins)
    const req: any = { scope: c, auth_context: { actor_type: "partner", actor_id: "p1", auth_identity_id: "id_a" } }
    await partnerActorForRequest(req)
    await partnerActorForRequest(req)
    expect(await actedBy(req)).toEqual({ partner_id: "p1", admin_id: "a", name: "Asha Rao", by: "a" })
    expect(c.calls.team).toBe(1)
  })

  it("a login that matches no team row: the partner is what gets written", async () => {
    const c = fakeContainer(team, logins)
    const req: any = { scope: c, auth_context: { actor_type: "partner", actor_id: "p1", auth_identity_id: "id_x" } }
    expect(await actedBy(req)).toEqual({ partner_id: "p1", admin_id: null, name: null, by: "p1" })
  })

  it("not a partner request: nobody", async () => {
    const c = fakeContainer(team, logins)
    expect(await partnerActorForRequest({ scope: c, auth_context: { actor_type: "user", actor_id: "u1" } })).toBeNull()
    expect(await actedBy({ scope: c })).toBeNull()
    expect(c.calls.team).toBe(0)
  })
})

describe("the guard on every partner request", () => {
  const team = [row("a", "owner"), row("b", "admin", { is_active: false })]
  const logins = {
    id_a: [{ provider: "emailpass", entity_id: "a@example.com" }],
    id_b: [{ provider: "emailpass", entity_id: "b@example.com" }],
    id_x: [{ provider: "emailpass", entity_id: "nobody@example.com" }],
  }
  const run = async (claims: any, container: any = fakeContainer(team, logins)) => {
    const res = fakeRes()
    const next = jest.fn()
    await refuseSwitchedOffPartnerLogin({ scope: container, method: "GET", headers: {} } as any, res, next, claims)
    return { res, next }
  }
  const claims = (id: string) => ({ actor_type: "partner", actor_id: "p1", auth_identity_id: id })

  it("a switched-off login is refused with 401 and a code", async () => {
    const { res, next } = await run(claims("id_b"))
    expect(next).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(401)
    expect(res.body.code).toBe(LOGIN_SWITCHED_OFF_CODE)
  })

  it("an active login, and a login that matches no team row, pass", async () => {
    expect((await run(claims("id_a"))).next).toHaveBeenCalled()
    expect((await run(claims("id_x"))).next).toHaveBeenCalled()
  })

  it("no partner claims: left for authenticate, no read", async () => {
    const c = fakeContainer(team, logins)
    expect((await run(null, c)).next).toHaveBeenCalled()
    expect((await run({ actor_type: "user", actor_id: "u1", auth_identity_id: "id_b" }, c)).next).toHaveBeenCalled()
    expect((await run({ actor_type: "partner", actor_id: "", auth_identity_id: "id_b" }, c)).next).toHaveBeenCalled()
    expect(c.calls.team).toBe(0)
  })

  it("fails closed when the team cannot be read", async () => {
    const broken = { resolve: () => ({ listPartnerAdmins: async () => { throw new Error("db down") }, listProviderIdentities: async () => [] }) }
    const { res, next } = await run(claims("id_b"), broken)
    expect(next).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(503)
  })
})

describe("the sign-in doors", () => {
  const team = [row("a", "owner"), row("b", "admin", { is_active: false })]
  const logins = {
    id_a: [{ provider: "emailpass", entity_id: "a@example.com" }],
    id_b: [{ provider: "emailpass", entity_id: "b@example.com" }],
  }
  // Unsigned on purpose: the door decodes a token this server just minted.
  const token = (claims: any) =>
    `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`
  const answer = async (body: any, status = 200) => {
    const res = fakeRes()
    refuseSwitchedOffSignIn({ scope: fakeContainer(team, logins) } as any, res, () => {})
    res.statusCode = status
    res.json(body)
    await new Promise((r) => setImmediate(r))
    return res
  }

  it("a switched-off login is not handed its token", async () => {
    const res = await answer({ token: token({ actor_type: "partner", actor_id: "p1", auth_identity_id: "id_b" }) })
    // 403 at a sign-in form: clients read a 401 there as "wrong password".
    expect(res.statusCode).toBe(403)
    expect(res.body).toEqual({ message: expect.any(String), code: LOGIN_SWITCHED_OFF_CODE })
    expect(JSON.stringify(res.body)).not.toContain("token")
  })

  it("an active login, a brand-new sign-up and any other answer pass untouched", async () => {
    const ok = { token: token({ actor_type: "partner", actor_id: "p1", auth_identity_id: "id_a" }) }
    expect((await answer(ok)).body).toBe(ok)
    const signUp = { token: token({ actor_type: "partner", actor_id: "", auth_identity_id: "id_b" }) }
    expect((await answer(signUp)).body).toBe(signUp)
    const staff = { token: token({ actor_type: "user", actor_id: "u1", auth_identity_id: "id_b" }) }
    expect((await answer(staff)).body).toBe(staff)
    const wrong = { message: "Invalid email or password" }
    const res = await answer(wrong, 401)
    expect(res.body).toBe(wrong)
    expect(res.statusCode).toBe(401)
    expect((await answer({ token: "not-a-token" })).body).toEqual({ token: "not-a-token" })
  })
})

describe("suspended staff", () => {
  const users = [
    { id: "u_ok", metadata: null },
    { id: "u_off", metadata: { suspended: true } },
    { id: "u_back", metadata: { suspended: false } },
  ]
  it("only a suspended USER is refused", async () => {
    const c = fakeContainer([], {}, users)
    expect(await staffIsSuspended(c, { actor_type: "user", actor_id: "u_off" })).toBe(true)
    expect(await staffIsSuspended(c, { actor_type: "user", actor_id: "u_ok" })).toBe(false)
    expect(await staffIsSuspended(c, { actor_type: "user", actor_id: "u_back" })).toBe(false)
    expect(await staffIsSuspended(c, { actor_type: "user", actor_id: "u_gone" })).toBe(false)
    expect(await staffIsSuspended(c, { actor_type: "api-key", actor_id: "u_off" })).toBe(false)
    expect(await staffIsSuspended(c, null)).toBe(false)
  })

  it("the /admin guard answers 401, and 503 when it cannot check", async () => {
    const run = async (auth: any, container: any = fakeContainer([], {}, users)) => {
      const res = fakeRes()
      const next = jest.fn()
      await enforceStaffNotSuspended({ scope: container, auth_context: auth } as any, res, next)
      return { res, next }
    }
    const off = await run({ actor_type: "user", actor_id: "u_off" })
    expect(off.next).not.toHaveBeenCalled()
    expect(off.res.statusCode).toBe(401)
    expect((await run({ actor_type: "user", actor_id: "u_ok" })).next).toHaveBeenCalled()
    expect((await run(undefined)).next).toHaveBeenCalled()
    const broken = { resolve: () => ({ listUsers: async () => { throw new Error("db down") } }) }
    const down = await run({ actor_type: "user", actor_id: "u_ok" }, broken)
    expect(down.next).not.toHaveBeenCalled()
    expect(down.res.statusCode).toBe(503)
  })
})
