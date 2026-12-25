import { generateKeyPairSync } from "node:crypto"
import jwt from "jsonwebtoken"

import {
  __resetUsedPasses,
  applyDedicatedStorefront,
  consumePass,
  dedicatedInstanceFor,
  mintInstancePass,
  verifyInstancePass,
} from "../instance-pass"

const pair = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  return {
    priv: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    pub: publicKey.export({ type: "spki", format: "pem" }).toString(),
  }
}

const KEYS = pair()
const INSTANCE = { partner_id: "ptr_1", audience: "sila-api.example.com", api_url: "https://sila-api.example.com" }
const mint = () =>
  mintInstancePass({
    instance: INSTANCE,
    partner: { id: "ptr_1", name: "Sila", handle: "sila" },
    admin: { email: "owner@example.com", first_name: "S" },
  }).pass

const ENV = { ...process.env }
beforeEach(() => {
  __resetUsedPasses()
  // One env line, as SSM / .env hold it.
  process.env.INSTANCE_PASS_PRIVATE_KEY = KEYS.priv.replace(/\n/g, "\\n")
  process.env.JYT_PASS_PUBLIC_KEY = KEYS.pub
  process.env.JYT_INSTANCE_AUDIENCE = INSTANCE.audience
})
afterAll(() => {
  process.env = ENV
})

describe("instance pass (#343 global sign-on)", () => {
  it("a pass JYT signs for this instance verifies, carrying who and for which partner", () => {
    const r = verifyInstancePass(mint())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.claims.sub).toBe("ptr_1")
    expect(r.claims.partner.name).toBe("Sila")
    expect(r.claims.admin.email).toBe("owner@example.com")
    expect(r.claims.exp - r.claims.iat).toBe(60)
  })

  it("another instance refuses it", () => {
    const pass = mint()
    process.env.JYT_INSTANCE_AUDIENCE = "other-store.example.com"
    expect(verifyInstancePass(pass).ok).toBe(false)
  })

  it("a pass signed with any other key is refused, including the HS256 shared-secret kind", () => {
    const other = pair()
    process.env.INSTANCE_PASS_PRIVATE_KEY = other.priv
    expect(verifyInstancePass(mint()).ok).toBe(false)

    const forged = jwt.sign(
      { partner: { id: "ptr_1", name: "x" }, admin: { email: "a@b.c" } },
      KEYS.pub, // the public key used as an HMAC secret: the classic confusion attack
      { algorithm: "HS256", issuer: "jyt", audience: INSTANCE.audience, subject: "ptr_1", jwtid: "j" }
    )
    expect(verifyInstancePass(forged).ok).toBe(false)
  })

  it("an expired pass is refused with a message saying so", () => {
    const old = jwt.sign(
      { partner: { id: "ptr_1", name: "Sila" }, admin: { email: "owner@example.com" } },
      KEYS.priv,
      {
        algorithm: "ES256",
        issuer: "jyt",
        audience: INSTANCE.audience,
        subject: "ptr_1",
        jwtid: "j",
        expiresIn: -120,
      }
    )
    const r = verifyInstancePass(old)
    expect(r).toEqual({ ok: false, message: expect.stringContaining("expired") })
  })

  it("a pass whose partner does not match its subject is refused", () => {
    const odd = jwt.sign(
      { partner: { id: "ptr_2", name: "Other" }, admin: { email: "owner@example.com" } },
      KEYS.priv,
      { algorithm: "ES256", issuer: "jyt", audience: INSTANCE.audience, subject: "ptr_1", jwtid: "j", expiresIn: 60 }
    )
    expect(verifyInstancePass(odd).ok).toBe(false)
  })

  it("an instance with no key set refuses everything", () => {
    const pass = mint()
    delete process.env.JYT_PASS_PUBLIC_KEY
    expect(verifyInstancePass(pass).ok).toBe(false)
  })

  it("each pass works once", () => {
    const exp = Math.floor(Date.now() / 1000) + 60
    expect(consumePass("jti-1", exp)).toBe(true)
    expect(consumePass("jti-1", exp)).toBe(false)
    expect(consumePass("jti-2", exp)).toBe(true)
  })

  it("the registry names partners' instances and skips malformed entries", () => {
    process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
      INSTANCE,
      { partner_id: "ptr_bad", audience: "x" },
      { partner_id: "ptr_ftp", audience: "x", api_url: "ftp://x" },
    ])
    expect(dedicatedInstanceFor("ptr_1")).toEqual(INSTANCE)
    expect(dedicatedInstanceFor("ptr_bad")).toBeNull()
    expect(dedicatedInstanceFor("ptr_ftp")).toBeNull()
    process.env.JYT_DEDICATED_INSTANCES = "not json"
    expect(dedicatedInstanceFor("ptr_1")).toBeNull()
  })

  describe("the storefront host lookup (applyDedicatedStorefront)", () => {
    const resolved = () => ({
      partner: { name: "Sila" },
      store: { id: "store_jyt", name: "Sila", default_region_id: "reg_jyt" },
      publishable_key: "pk_jyt",
      sales_channel_id: "sc_jyt",
    })

    it("leaves every partner without a moved storefront exactly as JYT answers", () => {
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([INSTANCE]) // sign-on only, no key
      expect(applyDedicatedStorefront("ptr_1", resolved())).toEqual(resolved())
      expect(applyDedicatedStorefront("ptr_other", resolved())).toEqual(resolved())
    })

    it("a moved storefront gets its instance's key and backend, and no JYT ids", () => {
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        { ...INSTANCE, api_url: "https://sila-api.example.com/", storefront_publishable_key: "pk_instance" },
      ])
      expect(applyDedicatedStorefront("ptr_1", resolved())).toEqual({
        partner: { name: "Sila" },
        store: { id: null, name: "Sila", default_region_id: null },
        publishable_key: "pk_instance",
        sales_channel_id: null,
        backend_url: "https://sila-api.example.com",
      })
    })

    it("with storefront_hosts, only the listed addresses move", () => {
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        {
          ...INSTANCE,
          storefront_publishable_key: "pk_instance",
          storefront_hosts: ["Saransh.CiciLabel.com"],
        },
      ])
      // the listed test address moves (case, port and trailing dot ignored)
      expect(applyDedicatedStorefront("ptr_1", resolved(), { host: "saransh.cicilabel.com:443." }).publishable_key).toBe("pk_instance")
      // the subdomain lookup only knows the handle
      expect(applyDedicatedStorefront("ptr_1", resolved(), { handle: "saransh" }).publishable_key).toBe("pk_instance")
      // the main domain stays on JYT
      expect(applyDedicatedStorefront("ptr_1", resolved(), { host: "sila.you" })).toEqual(resolved())
      expect(applyDedicatedStorefront("ptr_1", resolved(), { handle: "sila" })).toEqual(resolved())
      // no address given at all: stays on JYT rather than guessing
      expect(applyDedicatedStorefront("ptr_1", resolved())).toEqual(resolved())
    })

    it("without storefront_hosts (or an empty list), every address moves", () => {
      for (const extra of [{}, { storefront_hosts: [] }]) {
        process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
          { ...INSTANCE, storefront_publishable_key: "pk_instance", ...extra },
        ])
        expect(applyDedicatedStorefront("ptr_1", resolved(), { host: "sila.you" }).publishable_key).toBe("pk_instance")
        expect(applyDedicatedStorefront("ptr_1", resolved()).publishable_key).toBe("pk_instance")
      }
    })

    it("a key that is not a publishable key does not move anything", () => {
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        { ...INSTANCE, storefront_publishable_key: "sk_secret_by_mistake" },
      ])
      expect(applyDedicatedStorefront("ptr_1", resolved())).toEqual(resolved())
    })
  })
})
