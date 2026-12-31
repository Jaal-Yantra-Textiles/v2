/**
 * #343 — a partner's own providers: scoping, secrets, and which account sends.
 */
import {
  checkPartnerProvider,
  deletePartnerProvider,
  listPartnerProviders,
  makeDefaultPartnerProvider,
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
      // The store merges JSON columns (integration-tests/http/partner-providers-accounts.spec.ts).
      Object.assign(row, d, d.metadata ? { metadata: { ...row.metadata, ...d.metadata } } : {})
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

  it("saving adds the partner's own row; a second account is added beside it (no touch on others)", async () => {
    const socials = fakeSocials([JYT_RESEND, B_ROW])
    const first = await savePartnerProvider(socials as any, encryption, "partner_a", body)
    expect(socials.createSocialPlatforms.mock.calls[0][0].metadata).toEqual({ partner_id: "partner_a", owner: "partner" })
    expect(first.provider.is_default).toBe(true)
    const second = await savePartnerProvider(socials as any, encryption, "partner_a", {
      ...body,
      api_key: "re_partner_a_second_9999",
    })
    expect(second.provider.id).not.toBe(first.provider.id)
    // Not asked to be used: the first stays in use.
    expect(second.provider.is_default).toBe(false)
    expect(socials.rows).toHaveLength(4)
    expect(socials.rows.find((r: any) => r.id === "sp_jyt").api_config).toEqual(JYT_RESEND.api_config)
    expect(socials.rows.find((r: any) => r.id === "sp_b").metadata.partner_id).toBe("partner_b")

    const listed = await listPartnerProviders(socials as any, "partner_a")
    expect(listed.providers.map((p) => p.id)).toEqual([first.provider.id, second.provider.id])
    expect(listed.categories.find((c) => c.category === "email")!).toMatchObject({ mode: "own", provider_id: first.provider.id })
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
  const ship = {
    category: "shipping" as const,
    provider: "delhivery" as const,
    api_key: "dlv_partner_a_TOKEN_5678",
    mode: "test" as const,
  }

  it("saved for the owner, token only encrypted, never returned", async () => {
    const socials = fakeSocials([B_ROW])
    const saved = await savePartnerProvider(socials as any, encryption, "partner_a", ship)
    const row = socials.rows.find((r: any) => r.category === "shipping")
    expect(row.metadata).toEqual({ partner_id: "partner_a", owner: "partner" })
    expect(row.api_config.api_key).toBeNull()
    expect(row.api_config.provider).toBe("delhivery")
    expect(row.api_config.mode).toBe("test")
    expect(encryption.decrypt(row.api_config.api_key_encrypted)).toBe(ship.api_key)
    noSecretIn(saved, ship.api_key)
    noSecretIn(saved, row.api_config.api_key_encrypted.encrypted)
    expect(saved.provider).toMatchObject({ category: "shipping", provider: "delhivery", mode: "test", api_key_hint: "…5678" })

    const listed = await listPartnerProviders(socials as any, "partner_a")
    noSecretIn(listed, ship.api_key)
    const cat = listed.categories.find((c) => c.category === "shipping")!
    expect(cat).toMatchObject({ mode: "own", provider: "delhivery", can_own: true })
  })

  it("only the owner sees, changes or removes it", async () => {
    const socials = fakeSocials()
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", ship)
    const b = await listPartnerProviders(socials as any, "partner_b")
    expect(b.providers).toEqual([])
    await expect(
      updatePartnerProvider(socials as any, encryption, "partner_b", provider.id, { mode: "live" })
    ).rejects.toThrow("Provider not found")
    await expect(deletePartnerProvider(socials as any, "partner_b", provider.id)).rejects.toThrow("Provider not found")
    expect(socials.rows).toHaveLength(1)
  })

  it("an update switches test/live and keeps the saved token when none is sent", async () => {
    const socials = fakeSocials()
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", ship)
    const updated = await updatePartnerProvider(socials as any, encryption, "partner_a", provider.id, { mode: "live" })
    expect(updated.mode).toBe("live")
    expect(encryption.decrypt(socials.rows[0].api_config.api_key_encrypted)).toBe(ship.api_key)
    noSecretIn(updated, ship.api_key)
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

describe("several accounts of one kind", () => {
  const add = (socials: any, n: number, more: any = {}) =>
    savePartnerProvider(socials, encryption, "partner_a", { ...body, api_key: `re_account_${n}_key`, ...more })
  const inUse = async (socials: any) =>
    (await listPartnerProviders(socials, "partner_a")).providers.filter((p) => p.is_default).map((p) => p.id)

  it("one is in use, also after switches at the same moment", async () => {
    const socials = fakeSocials()
    const ids: string[] = []
    for (const n of [1, 2, 3]) ids.push((await add(socials, n)).provider.id)
    expect(await inUse(socials)).toEqual([ids[0]])
    await Promise.all(ids.map((id) => makeDefaultPartnerProvider(socials as any, "partner_a", id)))
    expect(await inUse(socials)).toHaveLength(1)
    await makeDefaultPartnerProvider(socials as any, "partner_a", ids[1])
    expect(await inUse(socials)).toEqual([ids[1]])
  })

  it("a switch wins even over a time another server's clock wrote ahead", async () => {
    const socials = fakeSocials()
    const a = (await add(socials, 1)).provider.id
    const b = (await add(socials, 2)).provider.id
    socials.rows.find((r: any) => r.id === a).metadata.default_at = "2999-01-01T00:00:00.000Z"
    await makeDefaultPartnerProvider(socials as any, "partner_a", b)
    expect(await inUse(socials)).toEqual([b])
  })

  it("removing the one in use uncovers the one before it, then JYT's", async () => {
    const socials = fakeSocials([JYT_RESEND])
    const a = (await add(socials, 1)).provider.id
    const b = (await add(socials, 2, { make_default: true })).provider.id
    expect(await inUse(socials)).toEqual([b])
    await deletePartnerProvider(socials as any, "partner_a", b)
    expect(await inUse(socials)).toEqual([a])
    await deletePartnerProvider(socials as any, "partner_a", a)
    const email = (await listPartnerProviders(socials as any, "partner_a")).categories.find((c) => c.category === "email")!
    expect(email).toMatchObject({ mode: "default", status: "default", provider_id: null })
  })

  it("the same account twice is refused, and so is a sixth", async () => {
    const socials = fakeSocials()
    await add(socials, 1)
    await expect(add(socials, 1)).rejects.toThrow("already added")
    for (const n of [2, 3, 4, 5]) await add(socials, n)
    await expect(add(socials, 6)).rejects.toThrow("up to 5")
    expect(socials.rows).toHaveLength(5)
  })

  it("nobody else's account can be made default, tested or removed", async () => {
    const socials = fakeSocials([JYT_RESEND, B_ROW])
    const check = jest.fn()
    for (const id of ["sp_jyt", "sp_b", "nope"]) {
      await expect(makeDefaultPartnerProvider(socials as any, "partner_a", id)).rejects.toThrow("Provider not found")
      await expect(checkPartnerProvider(socials as any, encryption, "partner_a", id, check)).rejects.toThrow("Provider not found")
    }
    expect(check).not.toHaveBeenCalled()
    expect(socials.updateSocialPlatforms).not.toHaveBeenCalled()
  })

  it("a replaced Claude key follows the same rule as a new one", async () => {
    const socials = fakeSocials()
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", {
      category: "ai", provider: "anthropic", api_key: "sk-ant-invented-1",
    })
    await expect(
      updatePartnerProvider(socials as any, encryption, "partner_a", provider.id, { api_key: "re_wrong_service" })
    ).rejects.toThrow("sk-ant-")
  })
})

describe("Test: the answer is kept, a silent provider changes nothing", () => {
  const setup = async () => {
    const socials = fakeSocials()
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", body)
    const status = async () =>
      (await listPartnerProviders(socials as any, "partner_a")).categories.find((c) => c.category === "email")!.status
    return { socials, id: provider.id, status }
  }
  it("refused key: needs attention, until a new key is saved", async () => {
    const { socials, id, status } = await setup()
    expect(await status()).toBe("own")
    await checkPartnerProvider(socials as any, encryption, "partner_a", id, async () => ({ ok: false, unreachable: true, message: "Down." }))
    expect(await status()).toBe("own")
    await checkPartnerProvider(socials as any, encryption, "partner_a", id, async () => ({ ok: false, message: "Refused." }))
    expect(await status()).toBe("needs_attention")
    await checkPartnerProvider(socials as any, encryption, "partner_a", id, async () => ({ ok: false, unreachable: true, message: "Down." }))
    expect(await status()).toBe("needs_attention")
    await updatePartnerProvider(socials as any, encryption, "partner_a", id, { api_key: "re_new_key_0001" })
    expect(await status()).toBe("own")
  })
  it("an answer about an old key does not land on the new one, and a switch made meanwhile stays", async () => {
    const { socials, id, status } = await setup()
    await checkPartnerProvider(socials as any, encryption, "partner_a", id, async () => {
      await updatePartnerProvider(socials as any, encryption, "partner_a", id, { api_key: "re_new_key_0002" })
      await makeDefaultPartnerProvider(socials as any, "partner_a", id)
      return { ok: false, message: "Refused." }
    })
    expect(await status()).toBe("own")
    expect(socials.rows[0].metadata.default_at).toBeTruthy()
  })
})

describe("removing a courier account with parcels on the road", () => {
  const ship = { category: "shipping" as const, provider: "delhivery" as const, api_key: "dlv_invented_1234" }
  const query = (ids: string[]) => ({
    graph: jest.fn(async () => ({ data: ids.map((id) => ({ id: "ful", data: { provider_refs: { partner_account_id: id } } })) })),
  })
  it("is put aside: gone from the list, cannot be touched or used, key kept for its parcels", async () => {
    const socials = fakeSocials()
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", ship)
    const res = await deletePartnerProvider(socials as any, "partner_a", provider.id, query([provider.id]))
    expect(res.kept_for_open_parcels).toBe(true)
    expect(socials.rows[0].status).toBe("inactive")
    expect((await listPartnerProviders(socials as any, "partner_a")).providers).toEqual([])
    await expect(makeDefaultPartnerProvider(socials as any, "partner_a", provider.id)).rejects.toThrow("Provider not found")
  })
  it("without open parcels of its own it is deleted", async () => {
    const socials = fakeSocials()
    const { provider } = await savePartnerProvider(socials as any, encryption, "partner_a", ship)
    const res = await deletePartnerProvider(socials as any, "partner_a", provider.id, query(["another_account"]))
    expect(res.kept_for_open_parcels).toBe(false)
    expect(socials.rows).toEqual([])
  })
})
