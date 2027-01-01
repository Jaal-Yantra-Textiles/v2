import { accessMode, completeGrid, gridWith } from "../areas"
import { askWhom, decideAccess, mayGrantGrid, refusalMessage, roleAllows, type RoleRights } from "../decide"
import { FULL_ACCESS_ROLE_ID, READY_MADE_STAFF_ROLES, readyMadeRole } from "../ready-made-roles"
import { placeAdminRoute } from "../route-areas"

const rights = (id: string): RoleRights => {
  const r = readyMadeRole(id)!
  return { role_id: r.id, full_access: r.full_access, grid: r.grid }
}
const FULL = rights(FULL_ACCESS_ROLE_ID)
const SUPPORT = rights("accrole_support")
const ACCOUNTS = rights("accrole_accounts")
const VIEW = rights("accrole_view_only")
const ID = "01fake0000000000"

describe("ACCESS_ENFORCE", () => {
  it("defaults to watch, and anything misspelt is watch too", () => {
    expect(accessMode({})).toBe("watch")
    expect(accessMode({ ACCESS_ENFORCE: "" })).toBe("watch")
    expect(accessMode({ ACCESS_ENFORCE: "enforce" })).toBe("watch")
    expect(accessMode({ ACCESS_ENFORCE: " OFF " })).toBe("off")
    expect(accessMode({ ACCESS_ENFORCE: "on" })).toBe("on")
  })
})

describe("decideAccess", () => {
  const ask = (mode: any, method: string, rel: string, real: RoleRights | null, trial: RoleRights | null = null) =>
    decideAccess({ mode, method, rel, real, trial })

  it("off does nothing: no refusal and no record, even for a person with no role at a locked route", () => {
    for (const [m, rel] of [["GET", "companies"], ["POST", "access/assignments"], ["POST", `payments/${ID}/refund`], ["GET", "a-folder-nobody-placed"]]) {
      expect(ask("off", m, rel, null, VIEW)).toMatchObject({ refuse: false, record: false })
    }
  })

  it("watch never refuses ordinary work, whatever the role or the trial role", () => {
    for (const real of [null, VIEW, SUPPORT, FULL]) {
      for (const [m, rel] of [["POST", `payments/${ID}/refund`], ["DELETE", `partners/${ID}`], ["POST", "invites"], ["DELETE", `users/${ID}`], ["GET", "a-folder-nobody-placed"], ["POST", `orders/${ID}/cancel`]]) {
        expect(ask("watch", m, rel, real, VIEW).refuse).toBe(false)
      }
    }
  })

  it("watch refuses the two locks for everyone but Full access, and a trial role does not open them", () => {
    for (const real of [null, VIEW, SUPPORT, ACCOUNTS]) {
      expect(ask("watch", "GET", "companies", real)).toMatchObject({ refuse: true, lock: "company", record: true })
      expect(ask("watch", "POST", "access/assignments", real, FULL)).toMatchObject({ refuse: true, lock: "roles_and_keys" })
      expect(ask("watch", "POST", "mcp/scopes", real)).toMatchObject({ refuse: true })
      expect(ask("watch", "DELETE", `api-keys/${ID}`, real)).toMatchObject({ refuse: true })
    }
    expect(ask("watch", "GET", "companies", FULL)).toMatchObject({ refuse: false, record: false })
    expect(ask("watch", "POST", "access/roles", FULL)).toMatchObject({ refuse: false })
  })

  it("watch records what the TRIAL role would have refused, and nothing when there is no trial role", () => {
    expect(ask("watch", "POST", `payments/${ID}/refund`, FULL, SUPPORT)).toMatchObject({ refuse: false, record: true, judged_role_id: "accrole_support" })
    expect(ask("watch", "GET", `orders/${ID}`, FULL, SUPPORT)).toMatchObject({ refuse: false, record: false })
    expect(ask("watch", "POST", `payments/${ID}/refund`, FULL, null)).toMatchObject({ record: false })
    expect(ask("watch", "GET", "a-folder-nobody-placed", FULL, ACCOUNTS)).toMatchObject({ refuse: false, record: true })
    // Open routes are never recorded.
    expect(ask("watch", "GET", "users/me", FULL, VIEW)).toMatchObject({ record: false })
  })

  it("on lets the real role decide every route; a trial role counts for nothing", () => {
    expect(ask("on", "POST", `payments/${ID}/refund`, SUPPORT, FULL).refuse).toBe(true)
    expect(ask("on", "POST", `payments/${ID}/refund`, ACCOUNTS).refuse).toBe(false)
    expect(ask("on", "POST", `orders/${ID}`, SUPPORT).refuse).toBe(false)
    expect(ask("on", "POST", `orders/${ID}/cancel`, SUPPORT).refuse).toBe(true) // approve
    expect(ask("on", "POST", `orders/${ID}`, VIEW).refuse).toBe(true)
    expect(ask("on", "GET", "companies", VIEW).refuse).toBe(true)
    expect(ask("on", "GET", "a-folder-nobody-placed", ACCOUNTS).refuse).toBe(true)
    expect(ask("on", "GET", "a-folder-nobody-placed", FULL).refuse).toBe(false)
  })

  it("on gives a person with no role nothing but the open routes", () => {
    expect(ask("on", "GET", `orders/${ID}`, null).refuse).toBe(true)
    expect(ask("on", "GET", "users/me", null).refuse).toBe(false)
    expect(ask("on", "GET", "access/me", null).refuse).toBe(false)
  })
})

describe("granting", () => {
  it("nobody hands out more than they hold", () => {
    const teamOnly: RoleRights = { role_id: "x", full_access: false, grid: completeGrid({ team: "approve", orders: "manage" }) }
    expect(mayGrantGrid(teamOnly, completeGrid({ orders: "view" }))).toBe(true)
    expect(mayGrantGrid(teamOnly, completeGrid({ orders: "manage", team: "approve" }))).toBe(true)
    // Team cannot make itself Money.
    expect(mayGrantGrid(teamOnly, completeGrid({ money: "view" }))).toBe(false)
    expect(mayGrantGrid(teamOnly, completeGrid({ orders: "approve" }))).toBe(false)
    // Holding approve everywhere is still not Full access.
    expect(mayGrantGrid({ role_id: "y", full_access: false, grid: gridWith("approve") }, gridWith("approve"), true)).toBe(false)
    expect(mayGrantGrid(FULL, gridWith("approve"), true)).toBe(true)
    expect(mayGrantGrid(null, completeGrid({}))).toBe(false)
  })
})

describe("ready-made roles", () => {
  it("has exactly one Full access role, and it is the only one that reaches Company or Team", () => {
    expect(READY_MADE_STAFF_ROLES.filter((r) => r.full_access).map((r) => r.id)).toEqual([FULL_ACCESS_ROLE_ID])
    for (const r of READY_MADE_STAFF_ROLES.filter((x) => !x.full_access)) {
      expect([r.name, r.grid.company, r.grid.team]).toEqual([r.name, "none", "none"])
    }
  })
  it("Full access passes a route nobody placed; approve everywhere does not", () => {
    const place = placeAdminRoute("GET", "a-folder-nobody-placed")
    expect(roleAllows(FULL, place)).toBe(true)
    expect(roleAllows({ role_id: "y", full_access: false, grid: gridWith("approve") }, place)).toBe(false)
  })
})

describe("the refusal a person reads", () => {
  it("names the area and who to ask", () => {
    expect(refusalMessage(placeAdminRoute("GET", "companies"), "company", ["Asha Example"])).toBe(
      "You don't have access to Company & investors. Ask Asha Example."
    )
    expect(refusalMessage(placeAdminRoute("POST", "access/roles"), "roles_and_keys", ["Asha Example", "Ravi Example"])).toBe(
      "Only a person with Full access can change roles, access scopes, API keys or connected apps. Ask Asha Example or Ravi Example."
    )
    expect(askWhom([])).toBe("a person with Full access")
  })
})
