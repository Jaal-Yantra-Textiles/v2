/**
 * #343 — a partner's own Delhivery account on their dedicated instance.
 *
 *  - instance: the resolver and the fulfillment provider use the partner's
 *    row only (never env), and refuse in plain words without one;
 *  - JYT: partner-owned rows are ignored; JYT's row / env work as before.
 *
 * Stub transport only: nothing here reaches Delhivery.
 */
import DelhiveryFulfillmentService from "../delhivery/service"
import { createDelhiveryStubFetch } from "../delhivery/stub-fetch"
import { DELHIVERY_NOT_SET_UP, pickPartnerShippingRow } from "../partner-shipping-account"
import { pickShippingPlatform, resolveShippingProvider } from "../resolver"

const encryption = {
  encrypt: (s: string) => ({ encrypted: Buffer.from(s).toString("base64"), iv: "iv", authTag: "t", keyVersion: 1 }),
  decrypt: (d: any) => Buffer.from(d.encrypted, "base64").toString(),
}

const PARTNER_ROW = {
  id: "sp_sila_dlv",
  name: "Delhivery",
  category: "shipping",
  status: "active",
  api_config: {
    provider: "delhivery",
    provider_type: "delhivery",
    mode: "live",
    api_key_encrypted: encryption.encrypt("PARTNER_OWN_TOKEN"),
    api_key_hint: "…OKEN",
  },
  metadata: { partner_id: "partner_sila", owner: "partner" },
}
const JYT_ROW = {
  id: "sp_jyt_dlv",
  name: "Delhivery",
  category: "shipping",
  status: "active",
  api_config: { provider_type: "delhivery", api_key_encrypted: encryption.encrypt("JYT_ROW_TOKEN") },
  metadata: null,
}

const containerWith = (rows: any[]) =>
  ({
    resolve: (key: string) => {
      if (key === "socials") return { listSocialPlatforms: async () => rows.map((r) => ({ ...r })) }
      if (key === "encryption") return encryption
      throw new Error(`no ${key}`)
    },
  }) as any

const tokenOf = (adapter: any) => adapter?.client?.token

const KEYS = ["JYT_INSTANCE_PROFILE", "DELHIVERY_API_TOKEN", "DELHIVERY_SANDBOX", "DELHIVERY_STUB",
  "DELHIVERY_B2B_USERNAME", "DELHIVERY_B2B_PASSWORD", "CARRIER_B2B_ROUTING"] as const
const saved: Record<string, string | undefined> = {}
beforeAll(() => {
  for (const k of KEYS) saved[k] = process.env[k]
})
beforeEach(() => {
  for (const k of KEYS) delete process.env[k]
})
afterAll(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

describe("pickShippingPlatform", () => {
  it("JYT ignores a partner-owned row and picks JYT's own", () => {
    expect(pickShippingPlatform([PARTNER_ROW, JYT_ROW], "delhivery", {})?.id).toBe("sp_jyt_dlv")
    expect(pickShippingPlatform([PARTNER_ROW], "delhivery", {})).toBeNull()
  })

  it("an instance uses the partner's own Delhivery row only", () => {
    const env = { JYT_INSTANCE_PROFILE: "store" }
    expect(pickShippingPlatform([JYT_ROW, PARTNER_ROW], "delhivery", env)?.id).toBe("sp_sila_dlv")
    expect(pickShippingPlatform([JYT_ROW], "delhivery", env)).toBeNull()
  })

  it("an inactive or non-shipping partner row is not picked", () => {
    expect(pickPartnerShippingRow([{ ...PARTNER_ROW, status: "inactive" }], "delhivery")).toBeNull()
    expect(pickPartnerShippingRow([{ ...PARTNER_ROW, category: "email" }], "delhivery")).toBeNull()
  })
})

describe("resolveShippingProvider('delhivery')", () => {
  it("on an instance: the partner's own token, never env", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    process.env.DELHIVERY_API_TOKEN = "JYT_MASTER_TOKEN"
    const adapter = await resolveShippingProvider(containerWith([PARTNER_ROW]), "delhivery")
    expect(tokenOf(adapter)).toBe("PARTNER_OWN_TOKEN")
  })

  it("on an instance without a partner row: refuses, even with JYT's env token or row present", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    process.env.DELHIVERY_API_TOKEN = "JYT_MASTER_TOKEN"
    await expect(resolveShippingProvider(containerWith([JYT_ROW]), "delhivery")).rejects.toThrow(
      DELHIVERY_NOT_SET_UP
    )
  })

  it("on JYT: a partner row is ignored; JYT's row, then env, as before", async () => {
    process.env.DELHIVERY_API_TOKEN = "JYT_ENV_TOKEN"
    expect(tokenOf(await resolveShippingProvider(containerWith([PARTNER_ROW]), "delhivery"))).toBe(
      "JYT_ENV_TOKEN"
    )
    expect(
      tokenOf(await resolveShippingProvider(containerWith([PARTNER_ROW, JYT_ROW]), "delhivery"))
    ).toBe("JYT_ROW_TOKEN")
  })
})

describe("Delhivery fulfillment provider, partner-only mode (instance)", () => {
  const logger: any = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
  const CONTEXT: any = {
    from_location: { address: { postal_code: "176215" } },
    shipping_address: { postal_code: "110001" },
    items: [{ quantity: 1, variant: { weight: 400 } }],
  }

  const recordingFetch = () => {
    const stub = createDelhiveryStubFetch()
    const auth: string[] = []
    const fetchImpl = async (url: string, init?: any) => {
      auth.push(String(init?.headers?.Authorization ?? ""))
      return stub(url, init)
    }
    return { fetchImpl, auth }
  }

  it("without the partner's row: pricing and booking refuse in plain words (no ₹0 price)", async () => {
    const { fetchImpl, auth } = recordingFetch()
    const svc = new DelhiveryFulfillmentService(
      { logger, socials: { listSocialPlatforms: async () => [JYT_ROW] }, encryption },
      { partner_credentials_only: true, fetchImpl } as any
    )
    await expect(svc.calculatePrice({}, {}, CONTEXT)).rejects.toThrow(DELHIVERY_NOT_SET_UP)
    await expect(
      svc.createFulfillment({}, [], { shipping_address: { first_name: "A", phone: "9876500000", address_1: "x", city: "y", postal_code: "110001", country_code: "in" } } as any, {} as any)
    ).rejects.toThrow(DELHIVERY_NOT_SET_UP)
    await expect(svc.cancelFulfillment({ data: { waybill: "123" } })).rejects.toThrow(DELHIVERY_NOT_SET_UP)
    expect(auth).toEqual([])
  })

  it("with the partner's row: prices on the partner's own token", async () => {
    const { fetchImpl, auth } = recordingFetch()
    const svc = new DelhiveryFulfillmentService(
      { logger, socials: { listSocialPlatforms: async () => [JYT_ROW, PARTNER_ROW] }, encryption },
      { partner_credentials_only: true, fetchImpl } as any
    )
    await svc.calculatePrice({}, {}, CONTEXT)
    expect(auth.length).toBeGreaterThan(0)
    expect(auth.every((a) => a === "Token PARTNER_OWN_TOKEN")).toBe(true)
  })

  it("JYT mode is unchanged: the env token passed at boot, no row read", async () => {
    const { fetchImpl, auth } = recordingFetch()
    const listSocialPlatforms = jest.fn(async () => [PARTNER_ROW])
    const svc = new DelhiveryFulfillmentService(
      { logger, socials: { listSocialPlatforms }, encryption },
      { api_token: "JYT_ENV_TOKEN", fetchImpl } as any
    )
    await svc.calculatePrice({}, {}, CONTEXT)
    expect(auth.every((a) => a === "Token JYT_ENV_TOKEN")).toBe(true)
    expect(listSocialPlatforms).not.toHaveBeenCalled()
  })
})
