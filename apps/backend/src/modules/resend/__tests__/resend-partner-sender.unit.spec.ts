/**
 * #343 — the resend provider sends a partner's mail through the partner's own
 * account, and everything else exactly as before.
 */
const sends: Array<{ key: string; options: any }> = []
jest.mock("resend", () => ({
  Resend: jest.fn().mockImplementation((key: string) => ({
    emails: {
      send: jest.fn(async (options: any) => {
        sends.push({ key, options })
        return { data: { id: `em_${sends.length}` }, error: null }
      }),
    },
  })),
}))

import ResendNotificationProviderService from "../service"
import { invalidatePartnerEmailSenderCache } from "../../../lib/partner-email-sender"

const enc = (s: string) => ({ encrypted: Buffer.from(s).toString("base64") })
const encryption = { decrypt: (d: any) => Buffer.from(d.encrypted, "base64").toString() }
const logger: any = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }

const A_ROW = {
  id: "sp_a",
  category: "email",
  status: "active",
  api_config: { provider: "resend", api_key_encrypted: enc("re_A_OWN"), from_email: "hello@a-shop.test", from_name: "A Shop" },
  metadata: { partner_id: "partner_a" },
}

const provider = (rows: any[]) =>
  new ResendNotificationProviderService(
    {
      logger,
      socials: { listSocialPlatforms: async () => rows },
      encryption,
    } as any,
    { api_key: "re_JYT_DEFAULT", from: "JYT <updates@jaalyantra.com>" }
  )

const note = (data: Record<string, any> = {}) =>
  ({
    to: "buyer@example.com",
    channel: "email",
    template: "order-placed",
    data: {
      _template_html_content: "<p>hi</p>",
      _template_processed: true,
      _template_subject: "Your order",
      _template_from: "JYT <orders@jaalyantra.com>",
      ...data,
    },
  }) as any

const prevProfile = process.env.JYT_INSTANCE_PROFILE

beforeEach(() => {
  sends.length = 0
  invalidatePartnerEmailSenderCache()
  delete process.env.JYT_INSTANCE_PROFILE
})
afterAll(() => {
  if (prevProfile === undefined) delete process.env.JYT_INSTANCE_PROFILE
  else process.env.JYT_INSTANCE_PROFILE = prevProfile
})

describe("resend provider — partner's own account (#343)", () => {
  it("JYT send with no partner named: JYT's key and from, untouched", async () => {
    await provider([A_ROW]).send(note())
    expect(sends).toHaveLength(1)
    expect(sends[0].key).toBe("re_JYT_DEFAULT")
    expect(sends[0].options.from).toBe("JYT <orders@jaalyantra.com>")
  })

  it("JYT send naming a partner with an own row: partner's key, from and reply-to", async () => {
    await provider([A_ROW]).send(note({ _sender_partner_id: "partner_a" }))
    expect(sends[0].key).toBe("re_A_OWN")
    expect(sends[0].options.from).toBe("A Shop <hello@a-shop.test>")
    expect(sends[0].options.replyTo).toBe("A Shop <hello@a-shop.test>")
  })

  it("JYT send naming a partner WITHOUT an own row: JYT's default", async () => {
    await provider([A_ROW]).send(note({ _sender_partner_id: "partner_b" }))
    expect(sends[0].key).toBe("re_JYT_DEFAULT")
  })

  it("store instance: every send goes through the instance partner's account", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    await provider([A_ROW]).send(note())
    expect(sends[0].key).toBe("re_A_OWN")
    expect(sends[0].options.from).toBe("A Shop <hello@a-shop.test>")
  })

  it("store instance with no own row: JYT's default", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    await provider([]).send(note())
    expect(sends[0].key).toBe("re_JYT_DEFAULT")
  })
})
