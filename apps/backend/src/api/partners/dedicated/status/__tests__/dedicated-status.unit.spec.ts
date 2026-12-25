/**
 * #343 — GET /partners/dedicated/status: what the "Dedicated server" settings
 * section shows. Served by the partner's instance; JYT answers
 * `{ dedicated: false }`. Never a secret in the answer.
 */
const mockGetPartner = jest.fn()
jest.mock("../../../helpers", () => ({
  getPartnerFromAuthContext: (...args: any[]) => mockGetPartner(...args),
}))

import { GET } from "../route"
import { dedicatedStatus } from "../lib"
import { isNetworkRoute, storeInstanceRouteGuard } from "../../../../../lib/instance-profile"
import { sealSecret } from "../../../../../lib/secrets/secret-box"

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("base64")

// Every secret an instance holds. None of these may appear in an answer.
const SECRETS = {
  PAYU_SALT: "payu_salt_TOP_SECRET",
  PAYU_KEY: "payu_merchant_KEY_x1",
  RESEND: "re_partner_RESEND_secret",
  JYT_LINK_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----LINKSECRET",
  S3_SECRET: "s3_SECRET_ACCESS_key",
  DELHIVERY: "delhivery_partner_TOKEN_x9",
}

const ENV = {
  S3_PREFIX: "tenants/sila",
  S3_SECRET_ACCESS_KEY: SECRETS.S3_SECRET,
  JYT_LINK_PRIVATE_KEY: SECRETS.JYT_LINK_PRIVATE_KEY,
  JYT_LINK_PARTNER_ID: "01K5RM4ZQ0M2HMWQ120QMSX7AM",
  JYT_LINK_URL: "https://v3.jaalyantra.com",
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
}

const PARTNER = "partner_sila"

const socials = (rows: any[]) => ({
  listSocialPlatforms: jest.fn(async (f: any) =>
    rows.filter((r) => (!f?.category || r.category === f.category) && (!f?.status || r.status === f.status))
  ),
})
const paymentConfigs = (rows: any[]) => ({
  listPartnerPaymentConfigs: jest.fn(async (f: any) =>
    rows.filter((r) => r.partner_id === f.partner_id && r.provider_id === f.provider_id && r.is_active)
  ),
})
const payments = (ids: string[]) => ({
  listPaymentProviders: jest.fn(async () => ids.map((id) => ({ id, is_enabled: true }))),
})

const OWN_EMAIL = {
  id: "sp_own",
  name: "Resend",
  category: "email",
  status: "active",
  api_config: { provider: "resend", api_key_encrypted: { encrypted: SECRETS.RESEND }, from_email: "hello@sila.you" },
  metadata: { partner_id: PARTNER },
}
const OWN_DELHIVERY = {
  id: "sp_own_dlv",
  name: "Delhivery",
  category: "shipping",
  status: "active",
  api_config: { provider: "delhivery", mode: "live", api_key_encrypted: { encrypted: SECRETS.DELHIVERY }, api_key_hint: "…n_x9" },
  metadata: { partner_id: PARTNER, owner: "partner" },
}
const OWN_PAYU = {
  partner_id: PARTNER,
  provider_id: "pp_payu_payu",
  is_active: true,
  credentials: { merchant_key: SECRETS.PAYU_KEY, merchant_salt_sealed: sealSecret(SECRETS.PAYU_SALT), mode: "live" },
}

const expectNoSecret = (out: unknown) => {
  const json = JSON.stringify(out)
  for (const s of [...Object.values(SECRETS), ENV.ENCRYPTION_KEY]) {
    expect(json).not.toContain(s)
  }
  // nor any ciphertext of the sealed salt
  expect(json).not.toContain(OWN_PAYU.credentials.merchant_salt_sealed.encrypted)
}

describe("dedicatedStatus (instance side)", () => {
  it("everything the partner owns: own email, own PayU, JYT link — and no secret in the answer", async () => {
    const out = await dedicatedStatus({
      partnerId: PARTNER,
      socials: socials([OWN_EMAIL]),
      paymentConfigs: paymentConfigs([OWN_PAYU]),
      payments: payments(["pp_payu_payu"]),
      env: ENV,
    })
    expect(out).toEqual({
      dedicated: true,
      plan: "dedicated",
      partner_id: PARTNER,
      providers: {
        email: { mode: "own", label: "Resend · hello@sila.you" },
        payments: { provider: "payu", mode: "own", registered: true, can_store_secrets: true, payu_mode: "live" },
        files: { mode: "default", folder: "tenants/sila/" },
        couriers: { mode: "default", linked: true, provider_id: "jyt-link_jyt-link", label: "Via JYT" },
      },
    })
    expectNoSecret(out)
  })

  it("a fresh instance: JYT email, PayU not set, no JYT link", async () => {
    const out: any = await dedicatedStatus({
      partnerId: PARTNER,
      socials: socials([{ ...OWN_EMAIL, metadata: { partner_id: "someone_else" } }]),
      paymentConfigs: paymentConfigs([{ ...OWN_PAYU, partner_id: "someone_else" }]),
      payments: payments([]),
      env: {},
    })
    expect(out.providers.email).toEqual({ mode: "default", label: null })
    expect(out.providers.payments).toEqual({
      provider: "payu",
      mode: "not_set",
      registered: false,
      can_store_secrets: false,
      payu_mode: null,
    })
    expect(out.providers.files).toEqual({ mode: "default", folder: null })
    expect(out.providers.couriers).toEqual({ mode: "not_set", linked: false, provider_id: null, label: "Not set" })
  })

  it("couriers: 'Your own Delhivery' when the partner saved their own Delhivery row (no token in the answer)", async () => {
    const out: any = await dedicatedStatus({
      partnerId: PARTNER,
      socials: socials([OWN_DELHIVERY]),
      paymentConfigs: paymentConfigs([]),
      payments: payments([]),
      env: ENV,
    })
    expect(out.providers.couriers).toEqual({
      mode: "own",
      linked: true,
      provider_id: "delhivery_delhivery",
      label: "Your own Delhivery",
    })
    expectNoSecret(out)
  })

  it("couriers: another partner's Delhivery row, or one with no token, is not 'own'", async () => {
    for (const row of [
      { ...OWN_DELHIVERY, metadata: { partner_id: "someone_else" } },
      { ...OWN_DELHIVERY, api_config: { provider: "delhivery" } },
      { ...OWN_DELHIVERY, status: "inactive" },
    ]) {
      const out: any = await dedicatedStatus({
        partnerId: PARTNER,
        socials: socials([row]),
        paymentConfigs: paymentConfigs([]),
        payments: payments([]),
        env: {},
      })
      expect(out.providers.couriers).toEqual({ mode: "not_set", linked: false, provider_id: null, label: "Not set" })
    }
  })

  it("a PayU row with a key but no salt is not 'own'", async () => {
    const out: any = await dedicatedStatus({
      partnerId: PARTNER,
      socials: socials([]),
      paymentConfigs: paymentConfigs([{ ...OWN_PAYU, credentials: { merchant_key: "k" } }]),
      payments: payments(["pp_payu_payu"]),
      env: ENV,
    })
    expect(out.providers.payments.mode).toBe("not_set")
  })
})

describe("GET /partners/dedicated/status", () => {
  const ORIGINAL = process.env.JYT_INSTANCE_PROFILE
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.JYT_INSTANCE_PROFILE
    else process.env.JYT_INSTANCE_PROFILE = ORIGINAL
    mockGetPartner.mockReset()
  })

  const call = async (scope: any = { resolve: jest.fn() }) => {
    const res: any = { json: jest.fn(), status: jest.fn() }
    res.status.mockReturnValue(res)
    await GET({ auth_context: { actor_id: PARTNER }, scope } as any, res)
    return res
  }

  it("on JYT: { dedicated: false } for any partner, and nothing is looked up", async () => {
    delete process.env.JYT_INSTANCE_PROFILE
    const scope = { resolve: jest.fn() }
    const res = await call(scope)
    expect(res.json).toHaveBeenCalledWith({ dedicated: false })
    expect(scope.resolve).not.toHaveBeenCalled()
    expect(mockGetPartner).not.toHaveBeenCalled()
  })

  it("on an instance: the partner's status, no secret", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    mockGetPartner.mockResolvedValue({ id: PARTNER })
    const services: Record<string, any> = {
      socials: socials([OWN_EMAIL]),
      partner_payment_config: paymentConfigs([OWN_PAYU]),
      payment: payments(["pp_payu_payu"]),
    }
    const res = await call({ resolve: (k: string) => services[k] })
    const body = res.json.mock.calls[0][0]
    expect(body.dedicated).toBe(true)
    expect(body.providers.payments.mode).toBe("own")
    expectNoSecret(body)
  })

  it("on an instance without a partner sign-in: refused", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    mockGetPartner.mockResolvedValue(null)
    await expect(call({ resolve: jest.fn() })).rejects.toThrow("Partner not found")
  })

  it("the store-only route guard lets it through (not a network route)", () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    expect(isNetworkRoute("/partners/dedicated/status")).toBe(false)
    const next = jest.fn()
    const res: any = { status: jest.fn(() => res), json: jest.fn() }
    storeInstanceRouteGuard({ originalUrl: "/partners/dedicated/status" } as any, res, next)
    expect(next).toHaveBeenCalled()
    expect(res.status).not.toHaveBeenCalled()
  })
})
