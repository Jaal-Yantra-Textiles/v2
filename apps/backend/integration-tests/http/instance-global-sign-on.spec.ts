/**
 * #343 global sign-on. A partner signs in on JYT, asks where their shop lives
 * (GET /partners/me/instance), and swaps the one-minute pass on their
 * dedicated instance (POST /partners/sso/exchange) for that instance's own
 * token. Both ends run in this one test server; the profile env flips which
 * one it is.
 */
import { generateKeyPairSync } from "node:crypto"
import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { __resetUsedPasses, mintInstancePass } from "../../src/lib/instance-pass"

jest.setTimeout(120 * 1000)

const KEYS = (() => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  return {
    priv: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    pub: publicKey.export({ type: "spki", format: "pem" }).toString(),
  }
})()
const AUD = "sila-api.test"
const ENV_KEYS = [
  "JYT_INSTANCE_PROFILE",
  "JYT_DEDICATED_INSTANCES",
  "INSTANCE_PASS_PRIVATE_KEY",
  "JYT_PASS_PUBLIC_KEY",
  "JYT_INSTANCE_AUDIENCE",
] as const
const SAVED = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))

const call = async (p: Promise<any>) => {
  try {
    const r = await p
    return { status: r.status, data: r.data }
  } catch (e: any) {
    return { status: e.response?.status, data: e.response?.data }
  }
}

const asJyt = () => {
  delete process.env.JYT_INSTANCE_PROFILE
  process.env.INSTANCE_PASS_PRIVATE_KEY = KEYS.priv
}
const asInstance = () => {
  process.env.JYT_INSTANCE_PROFILE = "store"
  process.env.JYT_PASS_PUBLIC_KEY = KEYS.pub
  process.env.JYT_INSTANCE_AUDIENCE = AUD
}

setupSharedTestSuite(() => {
  const { api } = getSharedTestEnv()

  beforeEach(() => __resetUsedPasses())
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (SAVED[k] === undefined) delete process.env[k]
      else process.env[k] = SAVED[k]
    }
  })

  const signUpPartner = async (unique: string) => {
    const email = `sso-${unique}@example.com`
    const password = "Sso-test-123!"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const first = await api.post("/auth/partner/emailpass", { email, password })
    const created = await api.post(
      "/partners",
      { name: `SSO ${unique}`, handle: `sso-${unique}`, admin: { email, first_name: "S", last_name: "O" } },
      { headers: { Authorization: `Bearer ${first.data.token}` } }
    )
    // A fresh login now carries the partner as actor.
    const login = await api.post("/auth/partner/emailpass", { email, password })
    return { email, partnerId: created.data.partner.id as string, token: login.data.token as string }
  }

  describe("JYT side: GET /partners/me/instance", () => {
    it("says null for a partner with no dedicated instance, and a pass for one with", async () => {
      asJyt()
      const p = await signUpPartner(`a${Date.now()}`)
      const headers = { headers: { Authorization: `Bearer ${p.token}` } }

      expect((await call(api.get("/partners/me/instance", headers))).data).toEqual({ instance: null })

      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        { partner_id: p.partnerId, audience: AUD, api_url: "https://sila-api.test" },
      ])
      const r = await call(api.get("/partners/me/instance", headers))
      expect(r.status).toBe(200)
      expect(r.data.instance).toEqual({ api_url: "https://sila-api.test", audience: AUD })
      expect(typeof r.data.pass).toBe("string")
      expect(r.data.expires_in).toBe(60)

      // ...and that pass works on the instance, once.
      asInstance()
      const ex = await call(api.post("/partners/sso/exchange", { pass: r.data.pass }))
      expect(ex.status).toBe(200)
      expect(ex.data.partner_id).toBe(p.partnerId)
      const again = await call(api.post("/partners/sso/exchange", { pass: r.data.pass }))
      expect(again.status).toBe(401)
    })

    it("needs a signed-in partner", async () => {
      asJyt()
      expect((await call(api.get("/partners/me/instance"))).status).toBe(401)
    })
  })

  describe("instance side: POST /partners/sso/exchange", () => {
    it("first arrival makes the partner here under JYT's id, and the token works on shop routes", async () => {
      asJyt()
      const partnerId = `01SSOTEST${Date.now()}`
      const ownerEmail = `owner-${Date.now()}@example.com`
      const { pass } = mintInstancePass({
        instance: { partner_id: partnerId, audience: AUD, api_url: "https://sila-api.test" },
        partner: { id: partnerId, name: "Sila Test Store", handle: `sila-test-${Date.now()}`, workspace_type: "seller" },
        admin: { email: ownerEmail, first_name: "Owner", last_name: "Sila" },
      })

      asInstance()
      const ex = await call(api.post("/partners/sso/exchange", { pass }))
      expect(ex.status).toBe(200)
      expect(ex.data.partner_id).toBe(partnerId)

      const me = await call(
        api.get("/partners/me", { headers: { Authorization: `Bearer ${ex.data.token}` } })
      )
      expect(me.status).toBe(200)
      expect(me.data.partner_id).toBe(partnerId)
      expect(me.data.workspace_type).toBe("seller")
      expect(me.data.admin).toEqual(
        expect.objectContaining({ email: ownerEmail, first_name: "Owner", role: "owner" })
      )
    })

    it("refuses a pass made for another instance", async () => {
      asJyt()
      const { pass } = mintInstancePass({
        instance: { partner_id: "x", audience: "someone-else.test", api_url: "https://x.test" },
        partner: { id: "x", name: "X" },
        admin: { email: "x@example.com" },
      })
      asInstance()
      expect((await call(api.post("/partners/sso/exchange", { pass }))).status).toBe(401)
    })

    it("does not exist on JYT itself", async () => {
      asJyt()
      expect((await call(api.post("/partners/sso/exchange", { pass: "anything" }))).status).toBe(404)
    })
  })
})
