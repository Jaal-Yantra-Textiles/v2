/**
 * #343 — a partner's own providers: scoping, secrets, and which account sends.
 */
import {
  deletePartnerProvider,
  listPartnerProviders,
  savePartnerProvider,
  updatePartnerProvider,
} from "../lib"
import { CreatePartnerProviderSchema, UpdatePartnerProviderSchema } from "../validators"
import { redactApiConfig } from "../../../admin/social-platforms/secrets"

const encryption = {
  encrypt: (s: string) => ({ encrypted: Buffer.from(s).toString("base64"), iv: "iv", authTag: "t", keyVersion: 1 }),
  decrypt: (d: any) => Buffer.from(d.encrypted, "base64").toString(),
}

function fakeSocials(seed: any[] = []) {
  let rows = seed.map((r) => ({ ...r }))
  let n = 0
  const matches = (r: any, f: any) =>
    Object.entries(f || {}).every(([k, v]) =>
      Array.isArray(v) ? v.includes(r[k]) : r[k] === v
    )
  return {
    get rows() {
      return rows
    },
    listSocialPlatforms: jest.fn(async (f: any) => rows.filter((r) => matches(r, f)).map((r) => ({ ...r }))),
    createSocialPlatforms: jest.fn(async (d: any) => {
      const row = { id: `sp_new_${++n}`, ...d }
      rows.push(row)
      return row
    }),
    updateSocialPlatforms: jest.fn(async (d: any) => {
      const row = rows.find((r) => r.id === d.id)
      Object.assign(row, d)
      return row
    }),
    deleteSocialPlatforms: jest.fn(async (ids: string[]) => {
      rows = rows.filter((r) => !ids.includes(r.id))
    }),
  }
}

const JYT_RESEND = {
  id: "sp_jyt",
  name: "Resend",
  category: "email",
  status: "active",
  api_config: { provider: "resend", api_key_encrypted: encryption.encrypt("re_JYT_MASTER_KEY") },
  metadata: null,
}
const B_ROW = {
  id: "sp_b",
  name: "Resend",
  category: "email",
  status: "active",
  api_config: { provider: "resend", api_key_encrypted: encryption.encrypt("re_partner_b_key"), from_email: "b@b.test" },
  metadata: { partner_id: "partner_b" },
}
const A_STORAGE = {
  id: "sp_a_storage",
  category: "storage",
  status: "active",
  api_config: { provider: "s3" },
  metadata: { partner_id: "partner_a" },
}

const body = {
  category: "email" as const,
  provider: "resend" as const,
  api_key: "re_partner_a_secret_1234",
  from_email: "hello@a-shop.test",
  from_name: "A Shop",
}

const noSecretIn = (value: unknown, secret: string) =>
  expect(JSON.stringify(value)).not.toContain(secret)

describe("partner providers — scoping (#343)", () => {
  it("lists only the partner's own rows: never JYT's, never another partner's", async () => {
    const socials = fakeSocials([JYT_RESEND, B_ROW, A_STORAGE])
    const res = await listPartnerProviders(socials as any, "partner_a")
    expect(res.providers).toEqual([])
    const email = res.categories.find((c) => c.category === "email")!
    expect(email.mode).toBe("default")
    expect(email.can_own).toBe(true)
    // A row in a category a partner may not own yet is not theirs either.
    expect(res.categories.find((c) => c.category === "storage")!.mode).toBe("default")
  })

  it("cannot update or delete JYT's row or another partner's row (404)", async () => {
    const socials = fakeSocials([JYT_RESEND, B_ROW])
    for (const id of ["sp_jyt", "sp_b", "sp_missing"]) {
      await expect(
        updatePartnerProvider(socials as any, encryption, "partner_a", id, { from_email: "x@evil.test" })
      ).rejects.toThrow("Provider not found")
      await expect(deletePartnerProvider(socials as any, "partner_a", id)).rejects.toThrow(
        "Provider not found"
      )
    }
    expect(socials.updateSocialPlatforms).not.toHaveBeenCalled()
    expect(socials.deleteSocialPlatforms).not.toHaveBeenCalled()
    expect(socials.rows.map((r: any) => r.id)).toEqual(["sp_jyt", "sp_b"])
  })

  it("saving creates the partner's own row, and a second save replaces it (no touch on others)", async () => {
    const socials = fakeSocials([JYT_RESEND, B_ROW])
    const first = await savePartnerProvider(socials as any, encryption, "partner_a", body)
    expect(first.created).toBe(true)
    expect(socials.createSocialPlatforms.mock.calls[0][0].metadata).toEqual({
      partner_id: "partner_a",
      owner: "partner",
    })
    const second = await savePartnerProvider(socials as any, encryption, "partner_a", {
      ...body,
      api_key: "re_partner_a_rotated_9999",
    })
    expect(second.created).toBe(false)
    expect(second.provider.id).toBe(first.provider.id)
    expect(second.provider.api_key_hint).toBe("…9999")
    expect(socials.rows).toHaveLength(3)
    expect(socials.rows.find((r: any) => r.id === "sp_jyt").api_config).toEqual(JYT_RESEND.api_config)
    expect(socials.rows.find((r: any) => r.id === "sp_b").metadata.partner_id).toBe("partner_b")

    const listed = await listPartnerProviders(socials as any, "partner_a")
    expect(listed.providers.map((p) => p.id)).toEqual([first.provider.id])
    expect(listed.categories.find((c) => c.category === "email")!.mode).toBe("own")
    // Partner B still sees only their own.
    const b = await listPartnerProviders(socials as any, "partner_b")
    expect(b.providers.map((p) => p.id)).toEqual(["sp_b"])
  })

  it("deleting the own row puts email back on JYT's default", async () => {
    const socials = fakeSocials([JYT_RESEND])
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", body)
    await deletePartnerProvider(socials as any, "partner_a", provider.id)
    const res = await listPartnerProviders(socials as any, "partner_a")
    expect(res.categories.find((c) => c.category === "email")!.mode).toBe("default")
    expect(socials.rows.map((r: any) => r.id)).toEqual(["sp_jyt"])
  })
})

describe("partner providers — secrets (#343)", () => {
  it("stores the key only encrypted, and never returns it", async () => {
    const socials = fakeSocials()
    const saved = await savePartnerProvider(socials as any, encryption, "partner_a", body)
    const stored = socials.rows[0].api_config
    expect(stored.api_key).toBeNull()
    expect(encryption.decrypt(stored.api_key_encrypted)).toBe(body.api_key)
    noSecretIn(saved, body.api_key)
    noSecretIn(saved, stored.api_key_encrypted.encrypted)
    expect(saved.provider.api_key_present).toBe(true)
    expect(saved.provider.api_key_hint).toBe("…1234")

    const listed = await listPartnerProviders(socials as any, "partner_a")
    noSecretIn(listed, body.api_key)
    noSecretIn(listed, stored.api_key_encrypted.encrypted)
  })

  it("an update without a key keeps the saved key", async () => {
    const socials = fakeSocials()
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", body)
    const updated = await updatePartnerProvider(socials as any, encryption, "partner_a", provider.id, {
      from_email: "orders@a-shop.test",
    })
    expect(updated.from_email).toBe("orders@a-shop.test")
    expect(encryption.decrypt(socials.rows[0].api_config.api_key_encrypted)).toBe(body.api_key)
    noSecretIn(updated, body.api_key)
  })

  it("JYT admin redaction also strips the partner's key", () => {
    const cfg = { provider: "resend", api_key_encrypted: encryption.encrypt(body.api_key), api_key_hint: "…1234" }
    noSecretIn(redactApiConfig(cfg), body.api_key)
  })

  it("validators: only email/resend, a real from-address, a key of some length", () => {
    expect(CreatePartnerProviderSchema.safeParse(body).success).toBe(true)
    expect(CreatePartnerProviderSchema.safeParse({ ...body, category: "payment" }).success).toBe(false)
    expect(CreatePartnerProviderSchema.safeParse({ ...body, provider: "mailjet" }).success).toBe(false)
    expect(CreatePartnerProviderSchema.safeParse({ ...body, from_email: "nope" }).success).toBe(false)
    expect(CreatePartnerProviderSchema.safeParse({ ...body, api_key: "short" }).success).toBe(false)
    const blankKey = UpdatePartnerProviderSchema.safeParse({ api_key: "" })
    expect(blankKey.success && blankKey.data.api_key).toBeUndefined()
  })
})

describe("JYT readers skip partner-owned email rows (#343)", () => {
  it("IMAP sync never reads a partner's row as a JYT mailbox", async () => {
    const { listActiveImapPlatforms } = require("../../../../workflows/inbound-emails/lib/sync-imap-platforms")
    const rows = [
      { id: "sp_jyt_imap", category: "email", status: "active", api_config: { provider: "imap" }, metadata: null },
      { id: "sp_a_imap", category: "email", status: "active", api_config: { provider: "imap" }, metadata: { partner_id: "partner_a" } },
    ]
    const container = { resolve: () => ({ listSocialPlatforms: async () => rows }) }
    const found = await listActiveImapPlatforms(container as any)
    expect(found.map((p: any) => p.id)).toEqual(["sp_jyt_imap"])
  })
})

describe("partner providers — own Delhivery (shipping, #343)", () => {
  const INSTANCE = { storeInstance: true }
  const JYT = { storeInstance: false }
  const ship = {
    category: "shipping" as const,
    provider: "delhivery" as const,
    api_key: "dlv_partner_a_TOKEN_5678",
    mode: "test" as const,
  }

  it("on an instance: saved for the owner, token only encrypted, never returned", async () => {
    const socials = fakeSocials([B_ROW])
    const saved = await savePartnerProvider(socials as any, encryption, "partner_a", ship, INSTANCE)
    expect(saved.created).toBe(true)
    const row = socials.rows.find((r: any) => r.category === "shipping")
    expect(row.metadata).toEqual({ partner_id: "partner_a", owner: "partner" })
    expect(row.api_config.api_key).toBeNull()
    expect(row.api_config.provider).toBe("delhivery")
    expect(row.api_config.mode).toBe("test")
    expect(encryption.decrypt(row.api_config.api_key_encrypted)).toBe(ship.api_key)
    noSecretIn(saved, ship.api_key)
    noSecretIn(saved, row.api_config.api_key_encrypted.encrypted)
    expect(saved.provider).toMatchObject({ category: "shipping", provider: "delhivery", mode: "test", api_key_hint: "…5678" })

    const listed = await listPartnerProviders(socials as any, "partner_a", INSTANCE)
    noSecretIn(listed, ship.api_key)
    const cat = listed.categories.find((c) => c.category === "shipping")!
    expect(cat).toMatchObject({ mode: "own", provider: "delhivery", can_own: true })
  })

  it("only the owner sees, changes or removes it", async () => {
    const socials = fakeSocials()
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", ship, INSTANCE)
    const b = await listPartnerProviders(socials as any, "partner_b", INSTANCE)
    expect(b.providers).toEqual([])
    await expect(
      updatePartnerProvider(socials as any, encryption, "partner_b", provider.id, { mode: "live" }, INSTANCE)
    ).rejects.toThrow("Provider not found")
    await expect(deletePartnerProvider(socials as any, "partner_b", provider.id)).rejects.toThrow("Provider not found")
    expect(socials.rows).toHaveLength(1)
  })

  it("an update switches test/live and keeps the saved token when none is sent", async () => {
    const socials = fakeSocials()
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", ship, INSTANCE)
    const updated = await updatePartnerProvider(socials as any, encryption, "partner_a", provider.id, { mode: "live" }, INSTANCE)
    expect(updated.mode).toBe("live")
    expect(encryption.decrypt(socials.rows[0].api_config.api_key_encrypted)).toBe(ship.api_key)
    noSecretIn(updated, ship.api_key)
  })

  it("on JYT: refused (a partner's courier token is never used there), and shows as not ownable", async () => {
    const socials = fakeSocials()
    await expect(savePartnerProvider(socials as any, encryption, "partner_a", ship, JYT)).rejects.toThrow(
      "dedicated server"
    )
    expect(socials.createSocialPlatforms).not.toHaveBeenCalled()
    const listed = await listPartnerProviders(socials as any, "partner_a", JYT)
    expect(listed.categories.find((c) => c.category === "shipping")).toMatchObject({ mode: "default", can_own: false })
  })

  it("validators: shipping takes delhivery + a token + test/live only", () => {
    expect(CreatePartnerProviderSchema.safeParse(ship).success).toBe(true)
    expect(CreatePartnerProviderSchema.safeParse({ ...ship, mode: undefined }).success).toBe(true)
    expect(CreatePartnerProviderSchema.safeParse({ ...ship, provider: "shiprocket" }).success).toBe(false)
    expect(CreatePartnerProviderSchema.safeParse({ ...ship, provider: "resend" }).success).toBe(false)
    expect(CreatePartnerProviderSchema.safeParse({ ...ship, mode: "staging" }).success).toBe(false)
    expect(CreatePartnerProviderSchema.safeParse({ ...ship, api_key: "short" }).success).toBe(false)
    expect(UpdatePartnerProviderSchema.safeParse({ mode: "live" }).success).toBe(true)
  })
})
