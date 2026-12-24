/**
 * #343 — the partner's own email account vs JYT's default.
 */
import {
  formatFrom,
  invalidatePartnerEmailSenderCache,
  resolvePartnerEmailSender,
} from "../partner-email-sender"

const encryption = {
  decrypt: (d: any) => Buffer.from(d.encrypted, "base64").toString(),
}
const enc = (s: string) => ({ encrypted: Buffer.from(s).toString("base64") })

const JYT_ROW = {
  id: "sp_jyt",
  category: "email",
  status: "active",
  api_config: { provider: "resend", api_key_encrypted: enc("re_JYT"), from_email: "hello@jaalyantra.com" },
  metadata: null,
}
const A_ROW = {
  id: "sp_a",
  category: "email",
  status: "active",
  api_config: {
    provider: "resend",
    api_key_encrypted: enc("re_A"),
    from_email: "hello@a-shop.test",
    from_name: "A Shop",
  },
  metadata: { partner_id: "partner_a" },
}
const B_ROW = {
  ...A_ROW,
  id: "sp_b",
  api_config: { ...A_ROW.api_config, api_key_encrypted: enc("re_B"), from_email: "b@b.test", from_name: null },
  metadata: { partner_id: "partner_b" },
}

const socials = (rows: any[]) => ({
  listSocialPlatforms: jest.fn(async () => rows),
})

const prevProfile = process.env.JYT_INSTANCE_PROFILE

beforeEach(() => {
  invalidatePartnerEmailSenderCache()
  delete process.env.JYT_INSTANCE_PROFILE
})
afterAll(() => {
  if (prevProfile === undefined) delete process.env.JYT_INSTANCE_PROFILE
  else process.env.JYT_INSTANCE_PROFILE = prevProfile
})

describe("resolvePartnerEmailSender (#343)", () => {
  it("on JYT, a send that names no partner is JYT's: no lookup at all", async () => {
    const s = socials([JYT_ROW, A_ROW])
    expect(await resolvePartnerEmailSender({ socials: s, encryption })).toBeNull()
    expect(s.listSocialPlatforms).not.toHaveBeenCalled()
  })

  it("on JYT, a send naming a partner uses that partner's own row only", async () => {
    const s = socials([JYT_ROW, B_ROW, A_ROW])
    const own = await resolvePartnerEmailSender({ socials: s, encryption }, { partnerId: "partner_a" })
    expect(own).toEqual({
      provider: "resend",
      api_key: "re_A",
      from: "A Shop <hello@a-shop.test>",
      partner_id: "partner_a",
      platform_id: "sp_a",
    })
  })

  it("on JYT, a partner without an own row gets JYT's default (never JYT's or B's row)", async () => {
    const s = socials([JYT_ROW, B_ROW])
    expect(
      await resolvePartnerEmailSender({ socials: s, encryption }, { partnerId: "partner_a" })
    ).toBeNull()
  })

  it("on a store instance, the instance partner's row sends everything", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    const s = socials([A_ROW])
    const own = await resolvePartnerEmailSender({ socials: s, encryption })
    expect(own?.api_key).toBe("re_A")
  })

  it("on a store instance with no own row (or only a JYT-style row), JYT's default", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    expect(await resolvePartnerEmailSender({ socials: socials([]), encryption })).toBeNull()
    invalidatePartnerEmailSenderCache()
    expect(await resolvePartnerEmailSender({ socials: socials([JYT_ROW]), encryption })).toBeNull()
  })

  it("a row with no usable key or from-address, or a failing lookup, falls back to the default", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    const noFrom = { ...A_ROW, api_config: { ...A_ROW.api_config, from_email: null } }
    expect(await resolvePartnerEmailSender({ socials: socials([noFrom]), encryption })).toBeNull()
    invalidatePartnerEmailSenderCache()
    const broken = { listSocialPlatforms: jest.fn(async () => { throw new Error("db down") }) }
    expect(await resolvePartnerEmailSender({ socials: broken, encryption })).toBeNull()
    invalidatePartnerEmailSenderCache()
    expect(await resolvePartnerEmailSender({ socials: null, encryption })).toBeNull()
  })

  it("formatFrom strips header-breaking characters from the name", () => {
    expect(formatFrom("a@b.test", 'Bad "Name"\r\n<x>')).toBe("Bad Namex <a@b.test>")
    expect(formatFrom("a@b.test", null)).toBe("a@b.test")
  })
})
