import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { Modules } from "@medusajs/framework/utils"

jest.setTimeout(90 * 1000)

setupSharedTestSuite(({ api, getContainer }) => {
  describe("Admin Partners API", () => {
    let adminHeaders: { headers: Record<string, string> }

    beforeAll(async () => {
      // Ensure an admin user exists for this test run
      const container = await getContainer()
      await createAdminUser(container)
      // Create the email template used by the subscriber workflow
      adminHeaders = await getAuthHeaders(api)
      await api.post(
        "/admin/email-templates",
        {
          name: "Admin Partner Created",
          template_key: "partner-created-from-admin",
          subject: "You're invited to set up your partner account at {{partner_name}}",
          html_content: `
            <div>
              <h1>Welcome to {{partner_name}}</h1>
              <p>Your partner admin account has been created by our team.</p>
              <p>Temporary password: <strong>{{temp_password}}</strong></p>
              <p>Please log in and change your password immediately.</p>
            </div>
          `,
          from: "partners@jaalyantra.com",
          variables: {
            partner_name: "Partner display name",
            temp_password: "Temporary password issued to the partner admin"
          },
          template_type: "email",
        },
        adminHeaders
      )
    })

    // beforeEach(async () => {
    //   // Get fresh admin auth token before each test
    //   adminHeaders = await getAuthHeaders(api)
    // })

    test("POST /admin/partners creates partner and admin", async () => {
      const unique = Date.now()
      const payload = {
        partner: {
          name: `Acme Admin ${unique}`,
          handle: `acme-admin-${unique}`,
        },
        admin: {
          email: `partner-admin-${unique}@jyt.test`,
          first_name: "Admin",
          last_name: "User",
        },
      }

      const res = await api.post("/admin/partners", payload, adminHeaders)

      expect(res.status).toBe(201)
      expect(res.data.partner).toBeDefined()
      expect(res.data.partner.name).toBe(payload.partner.name)
      expect(res.data.partner.handle).toBe(payload.partner.handle)
      expect(res.data.partner_admin).toBeDefined()
      expect(res.data.partner_admin.email).toBe(payload.admin.email)
    })

    test("POST /admin/partners without an admin creates a partner nobody can sign in to (#2386)", async () => {
      // A supplier we only buy from: no partner_admin row, no login, no email.
      const unique = Date.now()
      const res = await api.post(
        "/admin/partners",
        { partner: { name: `Jhonea Supplier ${unique}`, status: "active" } },
        adminHeaders
      )

      expect(res.status).toBe(201)
      expect(res.data.partner_admin).toBeNull()
      expect(res.data.partner.handle).toBe(`partner_jhonea-supplier-${unique}`)
      expect(res.data.partner.status).toBe("active")

      const partnerId = res.data.partner.id
      const listed = await api.get(`/admin/partners/${partnerId}/admins`, adminHeaders)
      expect(listed.status).toBe(200)
      expect(listed.data.admins).toHaveLength(0)

      // The partner page still reads (it fetches admins.*).
      const detail = await api.get(`/admin/partners/${partnerId}`, adminHeaders)
      expect(detail.status).toBe(200)
      expect(detail.data.partner.id).toBe(partnerId)

      // Inviting later is the existing Add Admin route.
      const invited = await api.post(
        `/admin/partners/${partnerId}/admins`,
        { email: `jhonea-invite-${unique}@jyt.test`, first_name: "Later", last_name: "Admin" },
        adminHeaders
      )
      expect(invited.status).toBe(201)
      const relisted = await api.get(`/admin/partners/${partnerId}/admins`, adminHeaders)
      expect(relisted.data.admins).toHaveLength(1)

      // A missing surname is a 400 that says what to send, not a bare 500
      // (2026-11-24). An empty surname is allowed.
      const noSurname = await api
        .post(`/admin/partners/${partnerId}/admins`, { email: `nosurname-${unique}@jyt.test`, first_name: "Akshit" }, adminHeaders)
        .catch((e) => e.response)
      expect(noSurname.status).toBe(400)
      expect(noSurname.data.message).toMatch(/last_name/)
      expect(noSurname.data.message).toMatch(/empty string/)

      const emptySurname = await api.post(
        `/admin/partners/${partnerId}/admins`,
        { email: `emptysurname-${unique}@jyt.test`, first_name: "Akshit", last_name: "" },
        adminHeaders
      )
      expect(emptySurname.status).toBe(201)
    })

    test("POST /admin/partners/:id/admins says what really happened to the welcome email (#1856)", async () => {
      const unique = Date.now()
      const res = await api.post(
        "/admin/partners",
        {
          partner: { name: `Welcome Mail ${unique}`, handle: `welcome-mail-${unique}` },
          admin: { email: `welcome-owner-${unique}@jyt.test`, first_name: "Owner", last_name: "One" },
        },
        adminHeaders
      )
      const partnerId = res.data.partner.id

      // The suite seeds the template and the test provider is `local`, so the
      // email really goes out: the response says "sent", and the made-up
      // password stays out of the response (it is in the new admin's inbox).
      const email = `welcome-gen-${unique}@jyt.test`
      const generated = await api.post(
        `/admin/partners/${partnerId}/admins`,
        { email, first_name: "Gen", last_name: "" },
        adminHeaders
      )
      expect(generated.status).toBe(201)
      expect(generated.data.admin.email).toBe(email)
      expect(generated.data.welcome_email).toEqual({ status: "sent" })
      expect(generated.data.temp_password).toBeNull()

      // Exactly ONE welcome email: the route sent it, so the background
      // `partner.admin.added` copy must not go out as well. Give that
      // subscriber time to run before counting.
      await new Promise((r) => setTimeout(r, 3000))
      const notifications = getSharedTestEnv().getContainer().resolve(Modules.NOTIFICATION) as any
      const sent = await notifications.listNotifications({ to: email })
      expect(sent).toHaveLength(1)

      // A password the admin typed is never echoed back.
      const typed = await api.post(
        `/admin/partners/${partnerId}/admins`,
        { email: `welcome-typed-${unique}@jyt.test`, first_name: "Typed", last_name: "", password: "Typed-Secret-123" },
        adminHeaders
      )
      expect(typed.status).toBe(201)
      expect(typed.data.temp_password).toBeNull()
    })

    test("POST /admin/partners without a handle derives partner_<name-slug>", async () => {
      // The MCP tool has always advertised "auto-derived if omitted"; until the
      // prod 500s of 2026-09-07 nothing derived it — the workflow passed
      // undefined to MikroORM's required column and the route answered 500.
      const unique = Date.now()
      const payload = {
        partner: {
          name: `JP Handloom ${unique}`,
          // no handle on purpose
        },
        admin: {
          email: `partner-nohandle-${unique}@jyt.test`,
          first_name: "Admin",
          last_name: "User",
        },
      }

      const res = await api.post("/admin/partners", payload, adminHeaders)

      expect(res.status).toBe(201)
      expect(res.data.partner.handle).toBe(`partner_jp-handloom-${unique}`)
    })

    test("POST /admin/partners with a duplicate admin email returns 422, not a 500", async () => {
      const unique = Date.now()
      const email = `partner-dupe-email-${unique}@jyt.test`

      const first = {
        partner: { name: `First ${unique}`, handle: `dupe-email-first-${unique}` },
        admin: { email, first_name: "First", last_name: "Admin" },
      }
      const ok = await api.post("/admin/partners", first, adminHeaders)
      expect(ok.status).toBe(201)

      // Same email, different partner: the unique column on partner_admin is
      // a validation question and must be answered before the first insert.
      const second = {
        partner: {
          name: `Second ${unique}`,
          handle: `dupe-email-second-${unique}`,
        },
        admin: { email, first_name: "Second", last_name: "Admin" },
      }
      const err = await api
        .post("/admin/partners", second, adminHeaders)
        .catch((e: any) => e)

      expect(err.response.status).toBe(422)
      expect(err.response.data?.message).toBe(
        `A partner admin with email "${email}" already exists. Please use a different email.`
      )
    })

    test("POST /admin/partners with an explicit taken handle returns the duplicate message", async () => {
      const unique = Date.now()
      const handle = `explicit-taken-${unique}`
      const first = {
        partner: { name: `Taken ${unique}`, handle },
        admin: { email: `taken-first-${unique}@jyt.test`, first_name: "A", last_name: "B" },
      }
      const ok = await api.post("/admin/partners", first, adminHeaders)
      expect(ok.status).toBe(201)

      // No handle on the second — it derives partner_taken-<unique>, which is
      // free; so instead assert the EXPLICIT path: same handle again.
      const second = {
        partner: { name: `Taken Again ${unique}`, handle },
        admin: { email: `taken-second-${unique}@jyt.test`, first_name: "A", last_name: "B" },
      }
      const err = await api
        .post("/admin/partners", second, adminHeaders)
        .catch((e: any) => e)

      expect(err.response.status).toBe(422)
      expect(err.response.data?.message).toBe(
        `A partner with handle "${handle}" already exists. Please use a unique handle.`
      )
    })

    test("POST /admin/partners with duplicate handle returns 422", async () => {
      const unique = Date.now()
      const baseHandle = `acme-admin-dupe-${unique}`
      const first = {
        partner: {
          name: `Acme Admin Dupe ${unique}`,
          handle: baseHandle,
        },
        admin: {
          email: `partner-admin-dupe-${unique}@jyt.test`,
          first_name: "Admin",
          last_name: "User",
        },
      }

      const second = {
        partner: {
          name: `Acme Admin Dupe ${unique}`,
          handle: baseHandle,
        },
        admin: {
          email: `partner-admin-dupe2-${unique}@jyt.test`,
          first_name: "Admin",
          last_name: "User",
        },
      }

      console.log("[TEST] Creating first partner", first)
      const ok = await api.post("/admin/partners", first, adminHeaders)
      console.log("[TEST] First POST status:", ok.status)
      console.log("[TEST] First POST data:", JSON.stringify(ok.data))
      expect(ok.status).toBe(201)

      console.log("[TEST] Creating second partner (expect 400)", second)
      try {
        const resp = await api.post("/admin/partners", second, adminHeaders)
        console.log("[TEST][UNEXPECTED] Second POST status:", resp.status)
        console.log("[TEST][UNEXPECTED] Second POST data:", JSON.stringify(resp.data))
        // If it gets here, fail explicitly
        expect(resp.status).toBe(422)
      } catch (err: any) {
        const res = err?.response || {}
        console.log("[TEST] Second POST error status:", res?.status)
        console.log("[TEST] Second POST error data:", JSON.stringify(res?.data))
        console.log("[TEST] Second POST error headers:", JSON.stringify(res?.headers))
        console.log("[TEST] Second POST request URL:", res?.config?.url)
        console.log("[TEST] Second POST request data:", JSON.stringify(res?.config?.data))
        // 422 since #1202 — DUPLICATE_ERROR, not a validation failure.
        expect(res.status).toBe(422)
        expect(res.data?.message).toBe(
          `A partner with handle "${baseHandle}" already exists. Please use a unique handle.`
        )
      }
    })
  })
})
