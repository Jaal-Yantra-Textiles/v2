import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { FORMS_MODULE } from "../../src/modules/forms"

jest.setTimeout(180 * 1000)

/**
 * Clearing contact-form spam: responses of ONE form are hidden (soft delete)
 * and can be brought back; ids of another form are refused.
 */
setupSharedTestSuite(() => {
  describe("POST /admin/forms/:id/responses/delete|restore", () => {
    const { api, getContainer } = getSharedTestEnv()
    let headers: any

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      headers = await getAuthHeaders(api)
    })

    const setup = async () => {
      const forms: any = getContainer().resolve(FORMS_MODULE)
      const u = Date.now().toString(36)
      const [a, b] = await forms.createForms([
        { handle: `contact-${u}`, title: "Contact", domain: `a-${u}.test`, status: "published" },
        { handle: `waitlist-${u}`, title: "Waitlist", domain: `b-${u}.test`, status: "published" },
      ])
      const mk = (form_id: string, email: string) =>
        forms.createFormResponses({ form_id, email, data: { message: "x" }, submitted_at: new Date() })
      const spam1 = await mk(a.id, "bot1@spam.test")
      const spam2 = await mk(a.id, "bot2@spam.test")
      const keep = await mk(a.id, "real@person.test")
      const other = await mk(b.id, "other@form.test")
      return { a, b, spam1, spam2, keep, other }
    }

    const listEmails = async (formId: string) =>
      (await api.get(`/admin/forms/${formId}/responses?limit=100`, headers)).data.responses
        .map((r: any) => r.email)
        .sort()

    it("hides the chosen responses and brings them back", async () => {
      const { a, spam1, spam2 } = await setup()

      const del = await api.post(`/admin/forms/${a.id}/responses/delete`, { ids: [spam1.id, spam2.id] }, headers)
      expect(del.data).toEqual({ deleted: 2 })
      expect(await listEmails(a.id)).toEqual(["real@person.test"])

      const back = await api.post(`/admin/forms/${a.id}/responses/restore`, { ids: [spam1.id] }, headers)
      expect(back.data).toEqual({ restored: 1 })
      expect(await listEmails(a.id)).toEqual(["bot1@spam.test", "real@person.test"])
    })

    it("refuses ids of another form and changes nothing", async () => {
      const { a, b, spam1, other } = await setup()
      const r = await api
        .post(`/admin/forms/${a.id}/responses/delete`, { ids: [spam1.id, other.id] }, headers)
        .catch((e: any) => e.response)
      expect(r.status).toBe(400)
      expect(await listEmails(a.id)).toContain("bot1@spam.test")
      expect(await listEmails(b.id)).toEqual(["other@form.test"])
    })

    it("refuses an empty list", async () => {
      const { a } = await setup()
      const r = await api.post(`/admin/forms/${a.id}/responses/delete`, { ids: [] }, headers).catch((e: any) => e.response)
      expect(r.status).toBe(400)
    })
  })
})
