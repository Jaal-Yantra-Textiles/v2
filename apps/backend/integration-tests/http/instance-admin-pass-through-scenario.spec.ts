/**
 * The partner admin API on a dedicated server, end to end: a real sign-in, the
 * real forward to this server's own admin API. Two admins of one partner, a
 * switched-off admin, another partner, and the parts that stay JYT's.
 */
import { Modules } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PARTNER_MODULE } from "../../src/modules/partner"

jest.setTimeout(240 * 1000)

const KEYS = ["JYT_INSTANCE_PROFILE", "JYT_STORE_PARTNER_ADMIN_API", "JYT_LINK_PARTNER_ID", "ADMIN_MCP_LOOPBACK_URL"] as const
const A = "/partners/admin-api"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]))
  const tried = (p: Promise<any>) => p.then((r) => r, (e: any) => e.response)
  const PASSWORD = "supersecret"
  let staff: any
  let mine: any
  let first: any
  let second: any

  const signIn = async (email: string) =>
    ({ headers: { Authorization: `Bearer ${(await api.post("/auth/partner/emailpass", { email, password: PASSWORD })).data.token}` } })
  const partner = async (tag: string) => {
    const email = `${tag}-${Date.now().toString(36)}@jyt.test`
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    const res = await api.post("/partners", { name: `Shop ${tag}`, handle: email.split("@")[0], admin: { email, first_name: "One", last_name: tag } }, await signIn(email))
    return { id: res.data.partner.id as string, email, headers: await signIn(email) }
  }
  const users = (email: string) => (getContainer().resolve(Modules.USER) as any).listUsers({ email })

  beforeEach(async () => {
    const container = getContainer()
    await createAdminUser(container)
    staff = await getAuthHeaders(api)
    mine = await partner("mine")
    first = { email: mine.email, headers: mine.headers }
    // A second admin of the same partner, with their own login.
    const email = `second-${Date.now().toString(36)}@jyt.test`
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    const auth: any = container.resolve(Modules.AUTH)
    const [provider] = await auth.listProviderIdentities({ entity_id: email })
    await auth.updateAuthIdentities({ id: provider.auth_identity_id, app_metadata: { partner_id: mine.id } })
    const row = await (container.resolve(PARTNER_MODULE) as any).createPartnerAdmins({ partner_id: mine.id, email, first_name: "Two", last_name: "mine", is_active: true })
    second = { email, id: row.id, headers: await signIn(email) }

    process.env.JYT_INSTANCE_PROFILE = "store"
    process.env.JYT_STORE_PARTNER_ADMIN_API = "true"
    process.env.JYT_LINK_PARTNER_ID = mine.id
    process.env.ADMIN_MCP_LOOPBACK_URL = api.defaults.baseURL
  })
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })

  describe("the partner admin API on a dedicated server", () => {
    it("products and regions work", async () => {
      const region = await api.post(`${A}/regions`, { name: "Test India", currency_code: "inr" }, first.headers)
      expect((await api.get(`${A}/regions/${region.data.region.id}`, first.headers)).data.region.currency_code).toBe("inr")
      const made = await api.post(`${A}/products`, { title: "Test scarf", options: [{ title: "Size", values: ["One"] }] }, first.headers)
      const id = made.data.product.id
      await api.post(`${A}/products/${id}`, { title: "Test shawl" }, second.headers)
      const list = await api.get(`${A}/products?id=${id}&fields=id,title`, first.headers)
      expect(list.data.products).toEqual([{ id, title: "Test shawl" }])
      expect((await tried(api.post(`${A}/products`, { nonsense: 1 }, first.headers))).status).toBe(400)
      expect((await tried(api.get(`${A}/products/prod_nope`, first.headers))).status).toBe(404)
    })

    it("each admin is their own user, made once even when a page asks all at once", async () => {
      await Promise.all([1, 2, 3, 4].map(() => api.get(`${A}/regions`, first.headers)))
      await api.get(`${A}/regions`, second.headers)
      const [a, b] = [await users(first.email), await users(second.email)]
      expect([a.length, b.length]).toEqual([1, 1])
      expect(a[0].id).not.toBe(b[0].id)
      expect(b[0].metadata).toEqual({ partner_admin_id: second.id })
    })

    it("a switched-off admin is out at the next call; the other admin is not", async () => {
      expect((await api.get(`${A}/regions`, second.headers)).status).toBe(200)
      const partners: any = getContainer().resolve(PARTNER_MODULE)
      await partners.updatePartnerAdmins({ id: second.id, is_active: false })
      expect((await tried(api.get(`${A}/regions`, second.headers))).status).toBe(401)
      expect((await api.get(`${A}/regions`, first.headers)).status).toBe(200)
      await partners.updatePartnerAdmins({ id: second.id, is_active: true })
      expect((await api.get(`${A}/regions`, second.headers)).status).toBe(200)
      await partners.deletePartnerAdmins(second.id)
      expect((await tried(api.get(`${A}/regions`, second.headers))).status).toBe(401)
      await partners.updatePartners({ id: mine.id, status: "inactive" })
      expect((await tried(api.get(`${A}/regions`, first.headers))).status).toBe(401)
    })

    it("users, invites, workflow executions and the link stay closed to both", async () => {
      for (const who of [first, second]) {
        for (const path of ["users", "users/me", "invites", "workflows-executions", "jyt-link", "USERS", "./users", "%2e/users", "products/../users"]) {
          const res = await tried(api.get(`${A}/${path}`, who.headers))
          expect([path, res.status]).toEqual([path, 403])
        }
        expect((await tried(api.post(`${A}/invites`, { email: "x@jyt.test" }, who.headers))).status).toBe(403)
      }
    })

    it("secret keys cannot be listed, read, made, changed or removed; publishable ones can", async () => {
      const keys: any = getContainer().resolve(Modules.API_KEY)
      const secret = await keys.createApiKeys({ title: "Server key", type: "secret", created_by: "staff" })
      const own = await api.post(`${A}/api-keys`, { title: "Shop", type: "publishable" }, first.headers)
      const ownId = own.data.api_key.id

      for (const q of ["", "?type=secret", "?type[]=secret", "?type[0]=secret&type[1]=publishable"]) {
        const text = JSON.stringify((await tried(api.get(`${A}/api-keys${q}`, first.headers))).data)
        expect(text).not.toContain(secret.id)
      }
      expect((await api.get(`${A}/api-keys`, first.headers)).data.api_keys.map((k: any) => k.id)).toContain(ownId)
      const S = `${A}/api-keys/${secret.id}`
      expect((await tried(api.get(S, first.headers))).status).toBe(404)
      expect((await tried(api.get(`${S}?fields=id,title`, first.headers))).status).toBe(404)
      expect((await tried(api.post(`${A}/api-keys`, { title: "Mine", type: "secret" }, first.headers))).status).toBe(403)
      expect((await tried(api.post(S, { title: "Taken", type: "publishable" }, first.headers))).status).toBe(404)
      expect((await tried(api.post(`${S}/revoke`, { type: "publishable" }, first.headers))).status).toBe(404)
      expect((await tried(api.delete(S, { ...first.headers, data: { type: "publishable" } }))).status).toBe(404)
      expect(await keys.retrieveApiKey(secret.id)).toMatchObject({ title: "Server key", revoked_at: null })

      expect((await api.post(`${A}/api-keys/${ownId}`, { title: "Shop 2" }, first.headers)).data.api_key.title).toBe("Shop 2")
    })

    it("another partner, a staff token, a buyer's guess and no token are refused", async () => {
      const profile = process.env.JYT_INSTANCE_PROFILE
      delete process.env.JYT_INSTANCE_PROFILE
      const other = await partner("other")
      process.env.JYT_INSTANCE_PROFILE = profile
      for (const headers of [other.headers, staff, { headers: { Authorization: "Bearer nope" } }, {}]) {
        expect((await tried(api.get(`${A}/regions`, headers))).status).toBe(401)
      }
    })

    it("is off unless all three switches are on", async () => {
      for (const k of ["JYT_INSTANCE_PROFILE", "JYT_STORE_PARTNER_ADMIN_API", "JYT_LINK_PARTNER_ID"]) {
        const was = process.env[k]
        delete process.env[k]
        expect([k, (await tried(api.get(`${A}/regions`, first.headers))).status]).toEqual([k, 404])
        process.env[k] = was
      }
    })

    it("a page this server does not have is not called a missing partner", async () => {
      const page = await tried(api.get("/partners/some-new-page", first.headers))
      expect([page.status, page.data.message]).toEqual([404, 'This server has no partner page "some-new-page".'])
      const other = await tried(api.get("/partners/01K5ABCDEFGHJKMNPQRSTVWXYZ", first.headers))
      expect([other.status, other.data.message]).toEqual([404, "Partner not found"])
      expect((await api.get(`/partners/${mine.id}`, first.headers)).status).toBe(200)
    })
  })
})
