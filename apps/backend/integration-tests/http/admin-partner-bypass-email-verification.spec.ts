/**
 * #2732 — "Bypass email verification" verifies EVERY team member. It used to
 * take the first auth identity it found for the partner, so a member added
 * later could never log in until they clicked the email link.
 */
import { Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(90 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  it("verifies the owner and a member added later; a second call changes nothing", async () => {
    await createAdminUser(getContainer())
    const adminHeaders = await getAuthHeaders(api)
    const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const owner = `bypass-owner-${unique}@jyt.test`
    const member = `bypass-member-${unique}@jyt.test`

    const created = await api.post(
      "/admin/partners",
      {
        partner: { name: `Bypass ${unique}`, handle: `bypass-${unique}` },
        admin: { email: owner, first_name: "Owner", last_name: "One" },
      },
      adminHeaders
    )
    const partnerId = created.data.partner.id as string
    const added = await api.post(
      `/admin/partners/${partnerId}/admins`,
      { email: member, first_name: "Member", last_name: "Two" },
      adminHeaders
    )
    expect(added.status).toBe(201)

    const res = await api.post(`/admin/partners/${partnerId}/bypass-email-verification`, {}, adminHeaders)
    expect(res.status).toBe(200)
    expect(res.data.already_verified).toBe(false)
    expect(res.data.members.map((m: any) => m.email).sort()).toEqual([member, owner].sort())

    // Read the rows back: both emails are verified.
    const auth: any = getContainer().resolve(Modules.AUTH)
    const rows = await auth.listAuthVerifications({ entity_id: [owner, member] })
    const verified = new Set(rows.filter((r: any) => r.verified_at).map((r: any) => r.entity_id))
    expect(verified.has(owner)).toBe(true)
    expect(verified.has(member)).toBe(true)

    const again = await api.post(`/admin/partners/${partnerId}/bypass-email-verification`, {}, adminHeaders)
    expect(again.data.already_verified).toBe(true)
    expect(again.data.members.every((m: any) => m.already_verified)).toBe(true)
  })
})
