/**
 * Partner "last seen": `partner_admin.last_login` is written when a login
 * signs in, `last_active_at` when it uses the partner API (at most once per
 * 10 minutes), and the admin partner reads show both plus the derived
 * `last_seen_at` / `ever_signed_in` / `push_devices`.
 *
 * Both writes happen AFTER the response has gone out, so every read of them
 * here waits for the row instead of reading it once.
 */
import { PARTNER_MODULE } from "../../src/modules/partner"
import { ACTIVITY_WINDOW_MS, PARTNER_SEEN_TRACKING_SINCE } from "../../src/lib/partner-presence"
import {
  __resetPartnerPresenceMemory,
  recordPartnerActivity,
} from "../../src/lib/partner-presence/record"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import jwt from "jsonwebtoken"

jest.setTimeout(120000)

const PASSWORD = "supersecret"
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("partner last seen", () => {
    let partnerId: string
    let partnerToken: string
    let email: string
    let adminHeaders: { headers: Record<string, string> }

    const partnerService = () => getContainer().resolve(PARTNER_MODULE) as any

    const readLogin = async (): Promise<any> => {
      const [row] = await partnerService().listPartnerAdmins({ email })
      return row
    }

    /** Poll the login's row until `ready` says yes (the writes are after-response). */
    const waitForLogin = async (ready: (row: any) => boolean): Promise<any> => {
      let row: any
      for (let i = 0; i < 50; i++) {
        row = await readLogin()
        if (row && ready(row)) return row
        await sleep(100)
      }
      return row
    }

    const asPhone = (token: string) => ({
      headers: { Authorization: `Bearer ${token}`, "User-Agent": "okhttp/4.12.0" },
    })

    beforeEach(async () => {
      __resetPartnerPresenceMemory()
      const unique = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)

      email = `seen-${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      // A token with no partner yet: signs nobody in.
      const first = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      const created = await api.post(
        "/partners",
        { name: `Seen ${unique}`, handle: `seen-${unique}`, admin: { email, first_name: "S", last_name: "N" } },
        { headers: { Authorization: `Bearer ${first.data.token}` } }
      )
      partnerId = created.data.partner.id
    })

    const signIn = async () => {
      const res = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      partnerToken = res.data.token
      return res
    }

    it("a login that has not signed in since it was created reads null", async () => {
      // Creating the partner used a token that names no partner.
      await sleep(300)
      const row = await readLogin()
      expect(row.last_login).toBeNull()
      expect(row.last_active_at).toBeNull()
      expect(row.last_active_client).toBeNull()
    })

    it("signing in sets last_login, and only that", async () => {
      const before = Date.now()
      await signIn()
      const row = await waitForLogin((r) => r.last_login !== null)
      expect(row.last_login).not.toBeNull()
      expect(new Date(row.last_login).getTime()).toBeGreaterThanOrEqual(before - 1000)
      expect(new Date(row.last_login).getTime()).toBeLessThanOrEqual(Date.now() + 1000)
      // Signing in is not using the app.
      expect(row.last_active_at).toBeNull()
    })

    it("a wrong password signs nobody in", async () => {
      const res = await api
        .post("/auth/partner/emailpass", { email, password: "not-the-password" })
        .catch((e: any) => e.response)
      expect(res.status).toBe(401)
      await sleep(300)
      expect((await readLogin()).last_login).toBeNull()
    })

    it("using the partner API sets last_active_at and the app; a second call inside 10 minutes does not rewrite it", async () => {
      await signIn()
      const ok = await api.get("/partners/details", asPhone(partnerToken))
      expect(ok.status).toBe(200)

      const first = await waitForLogin((r) => r.last_active_at !== null)
      expect(first.last_active_at).not.toBeNull()
      expect(first.last_active_client).toBe("android")
      const stamped = new Date(first.last_active_at).getTime()

      // Again, from the same process: the in-memory note stops it.
      await sleep(50)
      await api.get("/partners/details", asPhone(partnerToken))
      await api.get("/partners/me", asPhone(partnerToken))
      await sleep(400)
      expect(new Date((await readLogin()).last_active_at).getTime()).toBe(stamped)

      // Again, as another server would (no memory): the stored value stops it.
      __resetPartnerPresenceMemory()
      const authIdentityId = (jwt.decode(partnerToken) as any).auth_identity_id
      const seen = { partnerId, authIdentityId, client: "web" as const }
      const insideWindow = new Date(stamped + ACTIVITY_WINDOW_MS - 1000)
      expect(await recordPartnerActivity(getContainer(), seen, insideWindow)).toBe("fresh")
      const still = await readLogin()
      expect(new Date(still.last_active_at).getTime()).toBe(stamped)
      expect(still.last_active_client).toBe("android")

      // Once the window has passed it is written again.
      const afterWindow = new Date(stamped + ACTIVITY_WINDOW_MS + 1000)
      expect(await recordPartnerActivity(getContainer(), seen, afterWindow)).toBe("written")
      const later = await readLogin()
      expect(new Date(later.last_active_at).getTime()).toBe(afterWindow.getTime())
      expect(later.last_active_client).toBe("web")
    })

    it("a refused request records nothing", async () => {
      const res = await api
        .get("/partners/details", { headers: { Authorization: "Bearer not-a-token" } })
        .catch((e: any) => e.response)
      expect(res.status).toBe(401)
      await sleep(300)
      expect((await readLogin()).last_active_at).toBeNull()
    })

    it("a connected app's token (OAuth) is not the partner using the app", async () => {
      await signIn()
      const authIdentityId = (jwt.decode(partnerToken) as any).auth_identity_id
      const req: any = {
        headers: { "user-agent": "okhttp/4.12.0" },
        scope: getContainer(),
        auth_context: { actor_type: "partner", actor_id: partnerId, auth_identity_id: authIdentityId, mcp_oauth: { grant_id: "g" } },
      }
      let finish: () => void = () => {}
      const res: any = { on: (_: string, fn: () => void) => (finish = fn) }
      const { trackPartnerActivity } = require("../../src/lib/partner-presence/record")
      trackPartnerActivity(req, res, () => {})
      finish()
      await sleep(300)
      expect((await readLogin()).last_active_at).toBeNull()

      // The same request without the OAuth claim IS recorded (the check above can fail).
      delete req.auth_context.mcp_oauth
      trackPartnerActivity(req, res, () => {})
      finish()
      const row = await waitForLogin((r) => r.last_active_at !== null)
      expect(row.last_active_at).not.toBeNull()
    })

    it("staff see it: partner, list row and each login", async () => {
      await signIn()
      await api.get("/partners/details", asPhone(partnerToken))
      const login = await waitForLogin((r) => r.last_active_at !== null && r.last_login !== null)

      const detail = await api.get(`/admin/partners/${partnerId}`, adminHeaders)
      expect(detail.status).toBe(200)
      const partner = detail.data.partner
      expect(partner.id).toBe(partnerId)
      expect(partner.ever_signed_in).toBe(true)
      expect(partner.last_seen_at).toBe(
        new Date(
          Math.max(new Date(login.last_active_at).getTime(), new Date(login.last_login).getTime())
        ).toISOString()
      )
      expect(partner.last_seen_client).toBe("android")
      expect(partner.seen_tracking_since).toBe(PARTNER_SEEN_TRACKING_SINCE)
      expect(partner.push_devices).toBe(0)
      expect(partner.admins).toHaveLength(1)
      expect(new Date(partner.admins[0].last_login).getTime()).toBe(new Date(login.last_login).getTime())
      expect(new Date(partner.admins[0].last_active_at).getTime()).toBe(new Date(login.last_active_at).getTime())
      expect(partner.admins[0].last_active_client).toBe("android")

      const admins = await api.get(`/admin/partners/${partnerId}/admins`, adminHeaders)
      expect(admins.data.admins).toHaveLength(1)
      expect(admins.data.admins[0].last_login).not.toBeNull()
      expect(admins.data.admins[0].last_active_at).not.toBeNull()
      expect(admins.data.admins[0].last_active_client).toBe("android")

      // A phone registers for push: staff see one device.
      const reg = await api.post(
        "/partners/device-tokens",
        { token: "a".repeat(64), platform: "android" },
        asPhone(partnerToken)
      )
      expect(reg.status).toBe(200)

      const list = await api.get(`/admin/partners?handle=${encodeURIComponent(partner.handle)}`, adminHeaders)
      const row = list.data.partners.find((p: any) => p.id === partnerId)
      expect(row).toBeDefined()
      expect(row.name).toBe(partner.name)
      expect(row.ever_signed_in).toBe(true)
      expect(row.last_seen_at).toBe(partner.last_seen_at)
      expect(row.last_seen_client).toBe("android")
      expect(row.push_devices).toBe(1)
    })

    it("a partner nobody ever signed in to reads null / false / 0, not an error", async () => {
      const unique = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      const quiet = await partnerService().createPartners({
        name: `Quiet ${unique}`,
        handle: `quiet-${unique}`,
      })
      await partnerService().createPartnerAdmins({
        partner_id: quiet.id,
        email: `quiet-${unique}@jyt.test`,
        first_name: "Q",
        last_name: "T",
      })

      const detail = await api.get(`/admin/partners/${quiet.id}`, adminHeaders)
      expect(detail.data.partner.last_seen_at).toBeNull()
      expect(detail.data.partner.last_seen_client).toBeNull()
      expect(detail.data.partner.ever_signed_in).toBe(false)
      expect(detail.data.partner.push_devices).toBe(0)
      expect(detail.data.partner.admins[0].last_login).toBeNull()
      expect(detail.data.partner.admins[0].last_active_at).toBeNull()

      const admins = await api.get(`/admin/partners/${quiet.id}/admins`, adminHeaders)
      expect(admins.data.admins[0].last_login).toBeNull()
      expect(admins.data.admins[0].last_active_at).toBeNull()

      // The other partner in the same list page keeps its own answer.
      await signIn()
      await waitForLogin((r) => r.last_login !== null)
      const list = await api.get("/admin/partners?limit=50", adminHeaders)
      const byId = new Map<string, any>(list.data.partners.map((p: any) => [p.id, p]))
      expect(byId.get(quiet.id).ever_signed_in).toBe(false)
      expect(byId.get(quiet.id).last_seen_at).toBeNull()
      expect(byId.get(partnerId).ever_signed_in).toBe(true)
      expect(byId.get(partnerId).last_seen_at).not.toBeNull()
    })
  })
})
