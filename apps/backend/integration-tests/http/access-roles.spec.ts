/**
 * JYT's own roles and permissions, phase (a): the engine, the two locks that
 * are enforced from day one, and watch mode, on the real routes.
 *
 * People and ids here are invented.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/utils"
import { randomBytes } from "crypto"
import Scrypt from "scrypt-kdf"

import { ACCESS_MODULE } from "../../src/modules/access"
import { DAY_ONE_FULL_ACCESS_SQL } from "../../src/modules/access/day-one"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120 * 1000)

const FULL = "accrole_full_access"
const PASSWORD = "a-long-test-password"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const tried = async (p: Promise<any>) => {
    try {
      return await p
    } catch (e: any) {
      if (e?.response) return e.response
      throw e
    }
  }

  type Person = { id: string; name: string; headers: { headers: Record<string, string> } }

  const person = async (first: string): Promise<Person> => {
    const container = getContainer()
    const email = `${first.toLowerCase()}-${randomBytes(4).toString("hex")}@example.com`
    const user = await container.resolve(Modules.USER).createUsers({ first_name: first, last_name: "Example", email })
    const hash = await Scrypt.kdf(PASSWORD, { logN: 15, r: 8, p: 1 })
    await container.resolve(Modules.AUTH).createAuthIdentities({
      provider_identities: [{ provider: "emailpass", entity_id: email, provider_metadata: { password: hash.toString("base64") } }],
      app_metadata: { user_id: user.id },
    })
    const login = await api.post("/auth/user/emailpass", { email, password: PASSWORD })
    return { id: user.id, name: `${first} Example`, headers: { headers: { Authorization: `Bearer ${login.data.token}` } } }
  }

  const access = () => getContainer().resolve(ACCESS_MODULE) as any
  const give = (p: Person, role_id: string | null, trial_role_id?: string | null) =>
    access().setAssignment({ subject: { type: "user", id: p.id }, role_id, trial_role_id }, { type: "system", id: "spec" })
  const keyHeaders = (token: string) => ({ headers: { Authorization: `Basic ${Buffer.from(`${token}:`).toString("base64")}` } })
  const secretKey = async (createdBy: string) => {
    const key = await getContainer().resolve(Modules.API_KEY).createApiKeys({ title: "Spec key", type: "secret", created_by: createdBy })
    return { id: key.id as string, headers: keyHeaders(key.token) }
  }
  const suspend = (p: Person) => getContainer().resolve(Modules.USER).updateUsers({ id: p.id, metadata: { suspended: true } })
  const refusals = async (p: Person) => (await access().listAccessRefusals({ subject_id: p.id })) as any[]
  const waitForRefusal = async (p: Person, route: string) => {
    for (let i = 0; i < 40; i++) {
      const row = (await refusals(p)).find((r) => r.route === route)
      if (row) return row
      await new Promise((r) => setTimeout(r, 100))
    }
    return null
  }
  const withMode = async (mode: string, run: () => Promise<void>) => {
    const before = process.env.ACCESS_ENFORCE
    process.env.ACCESS_ENFORCE = mode
    try {
      await run()
    } finally {
      if (before === undefined) delete process.env.ACCESS_ENFORCE
      else process.env.ACCESS_ENFORCE = before
    }
  }

  describe("day one", () => {
    it("the migration's statement gives EVERY existing staff user Full access, once, and records it", async () => {
      const people = [await person("Asha"), await person("Ravi"), await person("Meera"), await person("Kabir")]
      // Kabir already has a role: the statement must leave him alone.
      await give(people[3], "accrole_support")
      const pg = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await pg.raw(DAY_ONE_FULL_ACCESS_SQL)
      await pg.raw(DAY_ONE_FULL_ACCESS_SQL) // a re-run changes nothing

      const rows = (await access().listAccessAssignments({ subject_type: "user" })) as any[]
      expect(rows).toHaveLength(4)
      for (const p of people.slice(0, 3)) {
        expect(rows.filter((r) => r.subject_id === p.id).map((r) => r.role_id)).toEqual([FULL])
      }
      expect(rows.find((r) => r.subject_id === people[3].id).role_id).toBe("accrole_support")
      const log = (await access().listAccessChanges({ actor_type: "system", actor_id: "migration" })) as any[]
      expect(log.map((c) => c.subject_id).sort()).toEqual(people.slice(0, 3).map((p) => p.id).sort())

      // And each of them can do what only Full access can.
      for (const p of people.slice(0, 3)) {
        expect((await tried(api.get("/admin/companies", p.headers))).status).toBe(200)
        expect((await api.get("/admin/access/me", p.headers)).data.access).toMatchObject({ full_access: true, mode: "watch" })
      }
    })

    it("on a fresh install, where nobody holds Full access yet, every staff user counts as Full access and the first may take it", async () => {
      const asha = await person("Asha")
      const me = (await api.get("/admin/access/me", asha.headers)).data.access
      expect(me).toMatchObject({ full_access: true, via: "nobody_has_full_access" })
      expect((await api.get("/admin/access/team", asha.headers)).data.nobody_has_full_access).toBe(true)
      expect((await tried(api.get("/admin/companies", asha.headers))).status).toBe(200)

      const took = await tried(api.post("/admin/access/assignments", { subject_id: asha.id, role_id: FULL }, asha.headers))
      expect(took.status).toBe(200)
      // From now on the door is shut behind her: a second person has nothing.
      const ravi = await person("Ravi")
      expect((await api.get("/admin/access/me", ravi.headers)).data.access).toMatchObject({ full_access: false, via: "none" })
      expect((await tried(api.post("/admin/access/assignments", { subject_id: ravi.id, role_id: FULL }, ravi.headers))).status).toBe(403)
    })
  })

  describe("watch mode (the default)", () => {
    let asha: Person, ravi: Person
    beforeEach(async () => {
      asha = await person("Asha")
      ravi = await person("Ravi")
      await give(asha, FULL)
      await give(ravi, "accrole_operations")
    })

    it("locks Company & investors, for reading too, to Full access; the refusal names who to ask", async () => {
      const read = await tried(api.get("/admin/companies", ravi.headers))
      expect(read.status).toBe(403)
      expect(read.data).toMatchObject({
        code: "access_refused",
        area: "company",
        message: "You don't have access to Company & investors. Ask Asha Example.",
        ask: ["Asha Example"],
      })
      for (const path of ["/admin/cap-tables", "/admin/investors", "/admin/funding-rounds", "/admin/Companies/", "/admin//companies"]) {
        expect([path, (await tried(api.get(path, ravi.headers))).status]).toEqual([path, 403])
      }
      expect((await tried(api.post("/admin/companies", { name: "Example Mills" }, ravi.headers))).status).toBe(403)
      expect((await tried(api.get("/admin/companies", asha.headers))).status).toBe(200)
    })

    it("locks changing roles, access scopes and API keys to Full access", async () => {
      const calls: [string, any][] = [
        ["/admin/access/assignments", { subject_id: asha.id, role_id: "accrole_view_only" }],
        ["/admin/access/assignments", { subject_id: ravi.id, role_id: FULL }],
        ["/admin/access/roles", { name: "Everything", grid: { money: "approve" } }],
        ["/admin/mcp/scopes", { principal_type: "user", principal_id: ravi.id, level: "dangerous" }],
        ["/admin/api-keys", { title: "Mine", type: "secret" }],
      ]
      for (const [path, body] of calls) {
        const res = await tried(api.post(path, body, ravi.headers))
        expect([path, res.status]).toEqual([path, 403])
        expect(res.data.message).toBe(
          "Only a person with Full access can change roles, access scopes, API keys or connected apps. Ask Asha Example."
        )
      }
      // Nothing was written.
      expect(((await access().listAccessAssignments({ subject_id: ravi.id })) as any[])[0].role_id).toBe("accrole_operations")
      expect((await access().listAccessRoles({})) as any[]).toHaveLength(0)
      // Reading them is not locked.
      expect((await tried(api.get("/admin/access/roles", ravi.headers))).status).toBe(200)
      expect((await tried(api.get("/admin/access/team", ravi.headers))).status).toBe(200)
      // Full access can do all of it.
      expect((await tried(api.post("/admin/api-keys", { title: "Hers", type: "secret" }, asha.headers))).status).toBe(200)
    })

    it("blocks NOTHING else, whatever the role or trial role, and records what the trial role would have refused", async () => {
      const meera = await person("Meera")
      await give(meera, null, "accrole_view_only") // no role at all, trying out View only
      const made = await tried(api.post("/admin/customers", { email: "buyer@example.com" }, meera.headers))
      expect(made.status).toBe(200)
      expect((await tried(api.get("/admin/orders", meera.headers))).status).toBe(200)
      expect((await tried(api.get("/admin/users", meera.headers))).status).toBe(200)
      expect((await tried(api.post("/admin/invites", { email: "new-person@example.com" }, meera.headers))).status).toBe(200)

      const write = await waitForRefusal(meera, "customers")
      expect(write).toMatchObject({ method: "POST", area: "orders", level_needed: "manage", blocked: false, role_id: "accrole_view_only", count: 1 })
      expect(await waitForRefusal(meera, "users")).toMatchObject({ method: "GET", area: "team", blocked: false })
      // What View only allows is not recorded.
      expect((await refusals(meera)).find((r) => r.route === "orders")).toBeUndefined()

      // A repeat raises the count, it does not add a row.
      await api.post("/admin/customers", { email: "buyer-two@example.com" }, meera.headers)
      for (let i = 0; i < 40 && (await waitForRefusal(meera, "customers")).count < 2; i++) await new Promise((r) => setTimeout(r, 100))
      expect((await refusals(meera)).filter((r) => r.route === "customers").map((r) => r.count)).toEqual([2])

      const report = (await api.get("/admin/access/watch-report?days=1", asha.headers)).data
      expect(report.rows.find((r: any) => r.subject_id === meera.id && r.route === "/admin/customers")).toMatchObject({
        person: "Meera Example",
        role_name: "View only",
        area_label: "Orders & customers",
        blocked: false,
      })
    })

    it("records a lock's refusal as refused, and nothing for a person with no trial role", async () => {
      await tried(api.get("/admin/companies", ravi.headers))
      expect(await waitForRefusal(ravi, "companies")).toMatchObject({ blocked: true, area: "company" })
      await api.post("/admin/customers", { email: "buyer@example.com" }, ravi.headers)
      await new Promise((r) => setTimeout(r, 500))
      expect((await refusals(ravi)).map((r) => r.route)).toEqual(["companies"])
    })
  })

  describe("changing roles", () => {
    let asha: Person, ravi: Person
    beforeEach(async () => {
      asha = await person("Asha")
      ravi = await person("Ravi")
      await give(asha, FULL)
    })

    it("nobody changes their own role, and the only Full access person cannot lose it, be suspended or be deleted", async () => {
      const own = await tried(api.post("/admin/access/assignments", { subject_id: asha.id, role_id: "accrole_view_only" }, asha.headers))
      expect(own.status).toBe(403)
      expect(own.data.message).toBe("You cannot change your own role. Ask another person with Full access.")

      // A key she made follows her rights, and is not her: it is stopped by the last-holder rule.
      const key = await secretKey(asha.id)
      const viaKey = await tried(api.post("/admin/access/assignments", { subject_id: asha.id, role_id: null }, key.headers))
      expect(viaKey.status).toBe(403)
      expect(viaKey.data.message).toBe("This is the only person with Full access. Give Full access to someone else first.")

      expect((await tried(api.post(`/admin/users/${asha.id}/suspend`, {}, ravi.headers))).status).toBe(403)
      expect((await tried(api.delete(`/admin/users/${asha.id}`, ravi.headers))).status).toBe(403)
      expect((await tried(api.delete(`/admin/users/${asha.id.toUpperCase()}`, ravi.headers))).status).toBe(403)
      expect(((await access().listAccessAssignments({ subject_id: asha.id })) as any[])[0].role_id).toBe(FULL)
      expect(await getContainer().resolve(Modules.USER).listUsers({ id: [asha.id] })).toHaveLength(1)

      // With a second holder, the first can be changed: by the other, still not by herself.
      expect((await tried(api.post("/admin/access/assignments", { subject_id: ravi.id, role_id: FULL }, asha.headers))).status).toBe(200)
      expect((await tried(api.post("/admin/access/assignments", { subject_id: asha.id, role_id: "accrole_accounts" }, ravi.headers))).status).toBe(200)
      // Now Ravi is the only one.
      const hisKey = await secretKey(ravi.id)
      const last = await tried(api.post("/admin/access/assignments", { subject_id: ravi.id, role_id: null }, hisKey.headers))
      expect(last.status).toBe(403)
      expect(last.data.message).toBe("This is the only person with Full access. Give Full access to someone else first.")
    })

    it("a suspended Full access person does not count as a holder", async () => {
      await give(ravi, FULL)
      await suspend(ravi)
      const key = await secretKey(asha.id)
      const res = await tried(api.post("/admin/access/assignments", { subject_id: asha.id, role_id: null }, key.headers))
      expect(res.status).toBe(403)
    })

    it("two changes that would together leave nobody with Full access cannot both pass", async () => {
      await give(ravi, FULL)
      const actor = { type: "system", id: "spec" }
      const drop = (p: Person) => access().setAssignment({ subject: { type: "user", id: p.id }, role_id: null }, actor)
      const results = await Promise.allSettled([drop(asha), drop(ravi)])
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
      const left = (await access().listAccessAssignments({ role_id: FULL })) as any[]
      expect(left).toHaveLength(1)
    })

    it("writes who changed what in the same transaction as the change", async () => {
      const res = await api.post("/admin/access/assignments", { subject_id: ravi.id, role_id: "accrole_support", trial_role_id: "accrole_view_only" }, asha.headers)
      expect(res.data.assignment).toMatchObject({ role: { name: "Customer support" }, trial_role: { name: "View only" } })
      const [change] = (await access().listAccessChanges({ subject_id: ravi.id })) as any[]
      expect(change).toMatchObject({
        actor_type: "user", actor_id: asha.id, action: "assignment_set",
        role_before: null, role_after: "accrole_support", trial_before: null, trial_after: "accrole_view_only",
      })

      // A change whose record cannot be written is not made at all.
      const meera = await person("Meera")
      await expect(
        access().setAssignment({ subject: { type: "user", id: meera.id }, role_id: "accrole_support" }, { type: "user", id: null })
      ).rejects.toBeDefined()
      expect((await access().listAccessAssignments({ subject_id: meera.id })) as any[]).toHaveLength(0)

      // A refused change leaves no record either.
      await tried(api.post("/admin/access/assignments", { subject_id: asha.id, role_id: null }, asha.headers))
      // (The one row there is the set-up giving her Full access.)
      expect(((await access().listAccessChanges({ subject_id: asha.id })) as any[]).map((c) => c.actor_id)).toEqual(["spec"])

      const log = (await api.get("/admin/access/changes", asha.headers)).data
      expect(log.changes[0]).toMatchObject({ by: "Asha Example", person: "Ravi Example", role_after: "Customer support" })
    })

    it("custom roles: made, changed and deleted with a record; ready-made roles cannot be touched; a held role cannot be deleted", async () => {
      const made = await api.post("/admin/access/roles", { name: "Dispatch desk", grid: { shipping: "manage", orders: "view" } }, asha.headers)
      expect(made.status).toBe(201)
      const id = made.data.role.id
      expect(made.data.role).toMatchObject({ ready_made: false, full_access: false })
      expect(made.data.role.grid).toMatchObject({ shipping: "manage", orders: "view", money: "none", company: "none" })

      expect((await tried(api.post("/admin/access/roles", { name: "dispatch DESK", grid: {} }, asha.headers))).status).toBe(400)
      expect((await tried(api.post("/admin/access/roles", { name: "Odd", grid: { "not-an-area": "view" } }, asha.headers))).status).toBe(400)
      expect((await tried(api.post("/admin/access/roles", { name: "Odd", grid: { money: "everything" } }, asha.headers))).status).toBe(400)

      const changed = await api.post(`/admin/access/roles/${id}`, { name: "Dispatch desk", grid: { shipping: "approve" } }, asha.headers)
      expect(changed.data.role.grid).toMatchObject({ shipping: "approve", orders: "none" })

      for (const call of [
        api.post(`/admin/access/roles/${FULL}`, { name: "Full access", grid: {} }, asha.headers),
        api.delete(`/admin/access/roles/${FULL}`, asha.headers),
        api.delete("/admin/access/roles/accrole_view_only", asha.headers),
      ]) {
        const res = await tried(call)
        expect(res.status).toBe(403)
        expect(res.data.message).toBe("A ready-made role cannot be changed. Copy it to a new role instead.")
      }

      await api.post("/admin/access/assignments", { subject_id: ravi.id, trial_role_id: id }, asha.headers)
      const held = await tried(api.delete(`/admin/access/roles/${id}`, asha.headers))
      expect(held.status).toBe(403)
      expect(held.data.message).toBe("1 person has this role. Give them another role first.")
      await api.post("/admin/access/assignments", { subject_id: ravi.id, trial_role_id: null }, asha.headers)
      expect((await api.delete(`/admin/access/roles/${id}`, asha.headers)).status).toBe(200)

      const actions = ((await access().listAccessChanges({ role_id: id }, { order: { created_at: "ASC" } })) as any[]).map((c) => c.action)
      expect(actions.filter((a) => a.startsWith("role_"))).toEqual(["role_created", "role_updated", "role_deleted"])
      expect((await tried(api.post("/admin/access/assignments", { subject_id: ravi.id, role_id: id }, asha.headers))).status).toBe(404)
      expect((await tried(api.post("/admin/access/assignments", { subject_id: "user_01FAKE", role_id: FULL }, asha.headers))).status).toBe(404)
    })
  })

  describe("API keys follow the person who made them", () => {
    it("a key has its maker's rights as they are now, nothing once the maker is suspended, and its own role if given one", async () => {
      const asha = await person("Asha")
      const ravi = await person("Ravi")
      const meera = await person("Meera")
      await give(asha, FULL)
      await give(meera, FULL)
      await give(ravi, "accrole_operations")
      const hers = await secretKey(asha.id)
      const his = await secretKey(ravi.id)
      const nobodys = await secretKey("a-script")

      expect((await tried(api.get("/admin/companies", hers.headers))).status).toBe(200)
      expect((await tried(api.get("/admin/companies", his.headers))).status).toBe(403)
      expect((await tried(api.get("/admin/companies", nobodys.headers))).status).toBe(403)
      // Ordinary work is not blocked for any of them while roles are only watched.
      for (const k of [hers, his, nobodys]) expect((await tried(api.get("/admin/customers", k.headers))).status).toBe(200)

      // A key cannot make itself more than its maker.
      expect((await tried(api.post("/admin/access/assignments", { subject_type: "api_key", subject_id: his.id, role_id: FULL }, his.headers))).status).toBe(403)

      // The maker is moved down: the key follows at once.
      await give(asha, "accrole_view_only")
      expect((await tried(api.get("/admin/companies", hers.headers))).status).toBe(403)
      await give(asha, FULL)
      expect((await tried(api.get("/admin/companies", hers.headers))).status).toBe(200)
      // The maker is suspended: the key has nothing.
      await suspend(asha)
      expect((await tried(api.get("/admin/companies", hers.headers))).status).toBe(403)

      // A Full access person gives a key its own role: it no longer depends on its maker.
      const given = await tried(api.post("/admin/access/assignments", { subject_type: "api_key", subject_id: nobodys.id, role_id: FULL }, meera.headers))
      expect(given.status).toBe(200)
      expect((await tried(api.get("/admin/companies", nobodys.headers))).status).toBe(200)
      // Only a SECRET key can be given a role.
      const pub = await getContainer().resolve(Modules.API_KEY).createApiKeys({ title: "Shop", type: "publishable", created_by: meera.id })
      expect((await tried(api.post("/admin/access/assignments", { subject_type: "api_key", subject_id: pub.id, role_id: FULL }, meera.headers))).status).toBe(404)
    })
  })

  describe("a key whose maker no longer exists", () => {
    it("is refused at the two locks and nowhere else while roles are watched, until a Full access person gives it its own role", async () => {
      const asha = await person("Asha")
      const gone = await person("Kabir")
      await give(asha, FULL)
      await give(gone, FULL)
      const key = await secretKey(gone.id)
      expect((await tried(api.get("/admin/companies", key.headers))).status).toBe(200)
      await getContainer().resolve(Modules.USER).deleteUsers([gone.id])

      // The two locks.
      expect((await tried(api.get("/admin/companies", key.headers))).status).toBe(403)
      expect((await tried(api.post("/admin/api-keys", { title: "Another", type: "secret" }, key.headers))).status).toBe(403)
      expect((await tried(api.post("/admin/access/assignments", { subject_id: asha.id, trial_role_id: "accrole_view_only" }, key.headers))).status).toBe(403)
      // Everything else: reads, writes, even the writes that will need "approve" later.
      expect((await tried(api.get("/admin/orders", key.headers))).status).toBe(200)
      expect((await tried(api.get("/admin/users", key.headers))).status).toBe(200)
      expect((await tried(api.get("/admin/payment-submissions", key.headers))).status).toBe(200)
      expect((await tried(api.get("/admin/access/team", key.headers))).status).toBe(200)
      const made = await tried(api.post("/admin/customers", { email: "buyer@example.com" }, key.headers))
      expect(made.status).toBe(200)
      expect((await tried(api.delete(`/admin/customers/${made.data.customer.id}`, key.headers))).status).toBe(200)
      // It has no trial role, so nothing but the refusals themselves is recorded.
      await new Promise((r) => setTimeout(r, 500))
      const recorded = (await access().listAccessRefusals({ subject_type: "api_key", subject_id: key.id })) as any[]
      expect(recorded.every((r) => r.blocked === true)).toBe(true)
      expect(recorded.map((r) => r.route).sort()).toEqual(["access/assignments", "api-keys", "companies"])

      const given = await tried(
        api.post("/admin/access/assignments", { subject_type: "api_key", subject_id: key.id, role_id: "accrole_operations" }, asha.headers)
      )
      expect(given.status).toBe(200)
      // Operations does not reach Company or keys: still refused there, by its own role now.
      expect((await tried(api.get("/admin/companies", key.headers))).status).toBe(403)
      await api.post("/admin/access/assignments", { subject_type: "api_key", subject_id: key.id, role_id: FULL }, asha.headers)
      expect((await tried(api.get("/admin/companies", key.headers))).status).toBe(200)
    })
  })

  describe("ACCESS_ENFORCE", () => {
    it("off does nothing at all: no lock, no record", async () => {
      const asha = await person("Asha")
      const ravi = await person("Ravi")
      await give(asha, FULL)
      await give(ravi, null, "accrole_view_only")
      await withMode("off", async () => {
        expect((await tried(api.get("/admin/companies", ravi.headers))).status).toBe(200)
        expect((await tried(api.post("/admin/api-keys", { title: "Mine", type: "secret" }, ravi.headers))).status).toBe(200)
        await api.post("/admin/customers", { email: "buyer@example.com" }, ravi.headers)
        await new Promise((r) => setTimeout(r, 500))
        expect(await refusals(ravi)).toHaveLength(0)
        expect((await api.get("/admin/access/me", ravi.headers)).data.access).toMatchObject({ mode: "off", locks: { company: false, roles_and_keys: false } })
      })
      // Back in watch mode the lock is there again.
      expect((await tried(api.get("/admin/companies", ravi.headers))).status).toBe(403)
    })

    it("on lets the role decide every route, and a person with no role opens only their own profile", async () => {
      const asha = await person("Asha")
      const ravi = await person("Ravi")
      const meera = await person("Meera")
      await give(asha, FULL)
      await give(ravi, "accrole_support", FULL) // a trial role must count for nothing
      await withMode("on", async () => {
        expect((await tried(api.get("/admin/customers", ravi.headers))).status).toBe(200)
        expect((await tried(api.post("/admin/customers", { email: "buyer@example.com" }, ravi.headers))).status).toBe(200)
        expect((await tried(api.get("/admin/products", ravi.headers))).status).toBe(200)
        const refused = await tried(api.post("/admin/products", { title: "Shawl" }, ravi.headers))
        expect(refused.status).toBe(403)
        expect(refused.data.message).toBe("You don't have access to Products & pricing. Ask Asha Example.")
        expect((await tried(api.get("/admin/payment-submissions", ravi.headers))).status).toBe(403)
        expect((await tried(api.get("/admin/users", ravi.headers))).status).toBe(403)
        expect((await tried(api.get("/admin/companies", ravi.headers))).status).toBe(403)

        expect((await tried(api.get("/admin/customers", meera.headers))).status).toBe(403)
        expect((await tried(api.get("/admin/users/me", meera.headers))).status).toBe(200)
        expect((await tried(api.get("/admin/access/me", meera.headers))).data.access).toMatchObject({ full_access: false, role: null, enforced: true })

        expect((await tried(api.get("/admin/payment-submissions", asha.headers))).status).toBe(200)
      })
    })
  })
})
