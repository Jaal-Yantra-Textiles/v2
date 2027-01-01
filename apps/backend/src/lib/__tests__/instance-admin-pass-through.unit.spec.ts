import { isClosedToPartners, apiKeyIdOf, partnerAdminApiProxy, toAdminPath } from "../instance-admin-pass-through"

describe("partner's own admin API on a dedicated store: what stays closed", () => {
  const closed = (url: string, method = "GET", body?: unknown) => {
    const path = toAdminPath(url)
    return path === null || isClosedToPartners(path, method, body)
  }
  it("the closed folders, however the path is written", () => {
    for (const url of [
      "/partners/admin-api/users",
      "/partners/admin-api//users",
      "/partners/admin-api/./users",
      "/partners/admin-api/%2e/users",
      "/partners/admin-api/products/../users",
      "/partners/admin-api/products/%2E%2e/users/u_1",
      "/partners/admin-api/Users",
      "/partners/admin-api/invites?x=1",
      "/partners/admin-api/access/assignments",
      "/partners/admin-api/Access/roles/accrole_full_access",
      "/partners/admin-api/access/me",
    ]) expect({ url, closed: closed(url) }).toEqual({ url, closed: true })
  })
  it("cannot leave /admin", () => {
    expect(toAdminPath("/partners/admin-api/../link/server")).toBeNull()
    expect(toAdminPath("/partners/admin-api-x")).toBeNull()
    expect(toAdminPath("/partners/admin-api@evil.example/")).toBeNull()
  })
  it("ordinary paths keep their query", () => {
    expect(toAdminPath("/partners/admin-api/products?limit=5&q=a%20b")).toBe("/admin/products?limit=5&q=a%20b")
    expect(closed("/partners/admin-api/products")).toBe(false)
  })
  it("secret keys cannot be made", () => {
    expect(closed("/partners/admin-api/api-keys", "POST", { type: "secret" })).toBe(true)
    expect(closed("/partners/admin-api/api-keys", "POST", { type: "publishable" })).toBe(false)
  })
  it("secret keys cannot be listed or read", () => {
    expect(toAdminPath("/partners/admin-api/api-keys")).toBe("/admin/api-keys?type=publishable")
    for (const q of ["type=secret", "type[]=secret", "type%5B0%5D=secret&limit=5", "TYPE=secret"]) {
      const path = decodeURIComponent(toAdminPath(`/partners/admin-api/api-keys?${q}`)!)
      expect(path).toMatch(/type=publishable/)
      expect(path).not.toMatch(/secret/)
    }
    // Making one takes no query: Medusa refuses a create with `type` in the address.
    expect(toAdminPath("/partners/admin-api/api-keys", "POST")).toBe("/admin/api-keys")
    // One key by id is looked up by the proxy, so a body can't call it publishable.
    expect(apiKeyIdOf("/admin/api-keys/apk_1?fields=id")).toBe("apk_1")
    expect(apiKeyIdOf("/admin/API-KEYS/apk%5F1/revoke")).toBe("apk_1")
    expect(apiKeyIdOf("/admin/api-keys?type=publishable")).toBeNull()
    expect(apiKeyIdOf("/admin/products/apk_1")).toBeNull()
  })
  it("does not exist on JYT", async () => {
    delete process.env.JYT_INSTANCE_PROFILE
    const res: any = { status: jest.fn(() => res), json: jest.fn() }
    const next = jest.fn()
    await partnerAdminApiProxy({ originalUrl: "/partners/admin-api/products", headers: {} } as any, res, next)
    expect(res.status).toHaveBeenCalledWith(404)
    expect(next).not.toHaveBeenCalled()
  })
})
