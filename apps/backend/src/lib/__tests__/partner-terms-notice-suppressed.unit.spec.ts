import { isRealSend, notifyPartnersOfTerms, TERMS_NOTICES_KEY } from "../partner-terms-notice"

/**
 * 2026-12-09: Neelkala, Vela craft and Kiran Handicrafts are on the suppression list.
 * Their sends came back "success" with a placeholder id, and the first run
 * recorded them as mailed. A suppressed send is not a send.
 */
describe("terms email: a suppressed address is not mailed (#2732)", () => {
  it("tells a real send from a suppressed or failed one", () => {
    expect(isRealSend({ status: "success", external_id: "01a25a26-ba09" })).toBe(true)
    expect(isRealSend({ status: "success", external_id: "email-suppressed-no-send" })).toBe(false)
    expect(isRealSend({ status: "success", external_id: "suppressed-bot-recipient" })).toBe(false)
    expect(isRealSend({ status: "failure", external_id: null })).toBe(false)
    expect(isRealSend(null)).toBe(false)
    // No id: only the test/dev `local` provider counts as delivered.
    expect(isRealSend({ status: "success", external_id: null, provider_id: "local" })).toBe(true)
    expect(isRealSend({ status: "success", external_id: null, provider_id: "resend" })).toBe(false)
    expect(isRealSend({ status: "success", external_id: "email-suppressed-no-send", provider_id: "local" })).toBe(false)
  })

  const run = async (externalIds: Record<string, string>) => {
    const updates: any[] = []
    const partner = {
      id: "partner_1",
      name: "Neelkala",
      status: "active",
      metadata: {},
      admins: [
        { email: "a@x.test", first_name: "A", role: "owner", is_active: true },
        { email: "b@x.test", first_name: "B", role: "admin", is_active: true },
      ],
    }
    const container = {
      resolve: (key: string) => {
        if (key === "query")
          return { graph: async ({ entity }: any) => ({ data: entity === "partners" ? [partner] : [] }) }
        if (key === "production_runs") return { listAndCountProductionRuns: async () => [[], 0] }
        if (key === "partner")
          return {
            retrievePartner: async () => ({ id: partner.id, metadata: {} }),
            updatePartners: async (u: any) => updates.push(u),
          }
        if (key === "email_templates") return { getTemplateByKey: async () => null }
        if (key === "notification")
          return {
            createNotifications: async () => [],
            listNotifications: async ({ idempotency_key }: any) => {
              const email = String(idempotency_key).split(":").pop()!
              return [{ status: "success", external_id: externalIds[email] }]
            },
          }
        throw new Error(`unexpected resolve ${key}`)
      },
    }
    const rows = await notifyPartnersOfTerms(container, { dryRun: false })
    return { row: rows[0], updates }
  }

  it("all addresses suppressed → skipped and NOT recorded as mailed", async () => {
    const { row, updates } = await run({ "a@x.test": "email-suppressed-no-send", "b@x.test": "email-suppressed-no-send" })
    expect(row.action).toBe("skipped")
    expect(row.reason).toMatch(/^suppressed: a@x.test, b@x.test/)
    expect(updates).toEqual([])
  })

  it("one real send → sent and recorded; the suppressed one is named", async () => {
    const { row, updates } = await run({ "a@x.test": "re_123", "b@x.test": "email-suppressed-no-send" })
    expect(row.action).toBe("sent")
    expect(row.to).toEqual(["a@x.test"])
    expect(row.reason).toMatch(/b@x.test/)
    const keys = Object.keys(updates[0].metadata[TERMS_NOTICES_KEY])
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatch(/^seller@/)
  })
})
