import { enforceAccess } from "../guard"

const call = async (env: string | undefined, url: string, method: string, scope: any, auth: any = { actor_type: "user", actor_id: "user_01FAKE" }) => {
  const before = process.env.ACCESS_ENFORCE
  if (env === undefined) delete process.env.ACCESS_ENFORCE
  else process.env.ACCESS_ENFORCE = env
  const res: any = { statusCode: 0, body: null, status(c: number) { this.statusCode = c; return this }, json(b: any) { this.body = b; return this } }
  const next = jest.fn()
  try {
    await enforceAccess({ method, originalUrl: url, auth_context: auth, scope } as any, res, next)
  } finally {
    if (before === undefined) delete process.env.ACCESS_ENFORCE
    else process.env.ACCESS_ENFORCE = before
  }
  return { res, next }
}

/** A container that must not be touched. */
const untouchable = { resolve: jest.fn(() => { throw new Error("the guard read something") }) }
/** A container whose access module is there but cannot be read. */
const broken = {
  resolve: (key: string) => {
    if (key === "access") return { assignmentFor: async () => { throw new Error("database is down") }, listAccessAssignments: async () => { throw new Error("database is down") } }
    throw new Error(`no ${key}`)
  },
}

describe("enforceAccess", () => {
  beforeEach(() => untouchable.resolve.mockClear())

  it("off is inert: it passes a locked route without reading anything", async () => {
    const { res, next } = await call("off", "/admin/companies", "GET", untouchable)
    expect(next).toHaveBeenCalledTimes(1)
    expect(res.statusCode).toBe(0)
    expect(untouchable.resolve).not.toHaveBeenCalled()
  })

  it("open routes and requests with nobody signed in pass without reading anything", async () => {
    expect((await call(undefined, "/admin/users/me", "GET", untouchable)).next).toHaveBeenCalledTimes(1)
    expect((await call(undefined, "/admin/companies", "GET", untouchable, null)).next).toHaveBeenCalledTimes(1)
    // A partner or customer token is not staff: Medusa's own check answers it.
    expect((await call(undefined, "/admin/companies", "GET", untouchable, { actor_type: "partner", actor_id: "partner_01FAKE" })).next).toHaveBeenCalledTimes(1)
    expect(untouchable.resolve).not.toHaveBeenCalled()
  })

  it("a server without the access module passes (a store instance that leaves it out)", async () => {
    const { next } = await call(undefined, "/admin/companies", "GET", { resolve: () => { throw new Error("not registered") } })
    expect(next).toHaveBeenCalledTimes(1)
  })

  it("fails CLOSED at a lock when the role cannot be read, and lets ordinary work through in watch mode", async () => {
    const locked = await call("watch", "/admin/companies", "GET", broken)
    expect(locked.next).not.toHaveBeenCalled()
    expect(locked.res.statusCode).toBe(503)
    const keys = await call("watch", "/admin/api-keys", "POST", broken)
    expect(keys.res.statusCode).toBe(503)
    const ordinary = await call("watch", "/admin/orders", "GET", broken)
    expect(ordinary.next).toHaveBeenCalledTimes(1)
  })

  it("fails CLOSED everywhere when roles are switched on", async () => {
    const r = await call("on", "/admin/orders", "GET", broken)
    expect(r.next).not.toHaveBeenCalled()
    expect(r.res.statusCode).toBe(503)
  })
})
