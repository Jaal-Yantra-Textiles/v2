import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

jest.setTimeout(90 * 1000)

/**
 * /register?for=producer|maker (from jaalyantra.com "Have it made") sends a
 * `signup` record with the partner create. It is kept on the partner for us
 * to follow up on; a plain sign-up without it still works.
 */
const register = async (api: any, body: Record<string, any>) => {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `signup-intent-${unique}@medusa-test.com`
  await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" })
  const login = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
  return api.post(
    "/partners",
    {
      name: `Signup ${unique}`,
      handle: `signup-${unique}`,
      admin: { email, first_name: "A", last_name: "B" },
      ...body,
    },
    { headers: { Authorization: `Bearer ${login.data.token}` }, validateStatus: () => true }
  )
}

setupSharedTestSuite(() => {
  describe("POST /partners — signup intent", () => {
    const { api, getContainer } = getSharedTestEnv()
    let adminHeaders: any

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)
    })

    it("keeps the producer/maker signup record on the partner", async () => {
      const res = await register(api, {
        signup: {
          intent: "maker",
          about: "Kantha embroidery, 40 pieces a month",
          contact_phone: "+91 98160 00000",
          source: "make-with-makers",
        },
      })
      expect(res.status).toBe(200)

      const got = await api.get(`/admin/partners/${res.data.partner.id}`, adminHeaders)
      const signup = got.data.partner.metadata?.signup
      expect(signup).toMatchObject({
        intent: "maker",
        about: "Kantha embroidery, 40 pieces a month",
        contact_phone: "+91 98160 00000",
        source: "make-with-makers",
      })
      expect(typeof signup.at).toBe("string")
    })

    it("a plain sign-up still works and records nothing", async () => {
      const res = await register(api, {})
      expect(res.status).toBe(200)
      const got = await api.get(`/admin/partners/${res.data.partner.id}`, adminHeaders)
      expect(got.data.partner.metadata?.signup).toBeUndefined()
      expect(got.data.partner.metadata?.terms_acceptance).toBeUndefined()
    })

    it("records the seller and maker terms the person accepted: version, when, from where", async () => {
      const before = Date.now()
      const res = await register(api, {
        signup: { intent: "maker" },
        terms: { version: "2026-12-07", accepted: true },
      })
      expect(res.status).toBe(200)
      const got = await api.get(`/admin/partners/${res.data.partner.id}`, adminHeaders)
      const t = got.data.partner.metadata?.terms_acceptance
      expect(t).toMatchObject({ version: "2026-12-07", url: "https://www.jaalyantra.com/seller-terms" })
      expect(new Date(t.accepted_at).getTime()).toBeGreaterThanOrEqual(before - 1000)
      expect(t.ip).toBeTruthy()
      // The signup record sits beside it, untouched.
      expect(got.data.partner.metadata?.signup).toMatchObject({ intent: "maker" })
    })

    it("terms without the tick, or with a made-up time, are refused", async () => {
      expect((await register(api, { terms: { version: "2026-12-07", accepted: false } })).status).toBe(400)
      expect(
        (await register(api, { terms: { version: "2026-12-07", accepted: true, accepted_at: "2020-01-01" } })).status
      ).toBe(400)
    })

    it("rejects an unknown intent", async () => {
      const res = await register(api, { signup: { intent: "investor" } })
      expect(res.status).toBe(400)
    })
  })
})
