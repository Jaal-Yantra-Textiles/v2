import { generateKeyPairSync } from "node:crypto"
import jwt from "jsonwebtoken"

import {
  __resetLinkJtis,
  JytLinkError,
  linkBodyHash,
  linkRequest,
  linkRequestTarget,
  requireJytLink,
  requireSignedLinkBody,
  signLinkToken,
  verifyLinkToken,
} from "../jyt-link"

const pair = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  return {
    priv: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    pub: publicKey.export({ type: "spki", format: "pem" }).toString(),
  }
}

const SILA = pair()
const OTHER = pair()
const REGISTRY = [
  {
    partner_id: "ptr_sila",
    audience: "sila-api.example.com",
    api_url: "https://sila-api.example.com/",
    // One env line, as SSM holds it.
    instance_public_key: SILA.pub.replace(/\n/g, "\\n"),
  },
  {
    partner_id: "ptr_other",
    audience: "other-api.example.com",
    api_url: "https://other-api.example.com",
    instance_public_key: OTHER.pub,
  },
  // A sign-on-only entry: no key, so it can never use the link.
  { partner_id: "ptr_nokey", audience: "nokey.example.com", api_url: "https://nokey.example.com" },
]

const sign = (
  claims: Record<string, unknown> = {},
  opts: { key?: string; iss?: string; aud?: string; sub?: string; jti?: string | null; expiresIn?: number } = {}
) =>
  jwt.sign(claims, opts.key ?? SILA.priv, {
    algorithm: "ES256",
    issuer: opts.iss ?? "sila-api.example.com",
    audience: opts.aud ?? "jyt-link",
    subject: opts.sub ?? "ptr_sila",
    ...(opts.jti === null ? {} : { jwtid: opts.jti ?? `j-${Math.random()}` }),
    expiresIn: opts.expiresIn ?? 60,
  })

const ENV = { ...process.env }
beforeEach(() => {
  __resetLinkJtis()
  process.env = { ...ENV }
  process.env.JYT_DEDICATED_INSTANCES = JSON.stringify(REGISTRY)
  delete process.env.JYT_INSTANCE_PROFILE
})
afterAll(() => {
  process.env = ENV
})

describe("JYT link token (#343, instance → JYT)", () => {
  it("a token the instance signs with its own key verifies and is scoped to its registry partner", () => {
    expect(verifyLinkToken(sign())).toMatchObject({
      ok: true,
      caller: { partner_id: "ptr_sila", audience: "sila-api.example.com", api_url: "https://sila-api.example.com" },
    })
  })

  it("an expired token is refused", () => {
    const now = Math.floor(Date.now() / 1000)
    const old = jwt.sign({ iat: now - 300, exp: now - 120 }, SILA.priv, {
      algorithm: "ES256",
      issuer: "sila-api.example.com",
      audience: "jyt-link",
      subject: "ptr_sila",
      jwtid: "x",
    })
    expect(verifyLinkToken(old)).toMatchObject({ ok: false, message: "Link token expired" })
  })

  it("a token that lives longer than 60 s is refused even while fresh", () => {
    expect(verifyLinkToken(sign({}, { expiresIn: 3600 }))).toMatchObject({
      ok: false,
      message: "Link token lives too long",
    })
  })

  it("a token for another audience (e.g. a sign-on pass) is refused", () => {
    expect(verifyLinkToken(sign({}, { aud: "sila-api.example.com" })).ok).toBe(false)
    expect(verifyLinkToken(sign({}, { aud: "jyt" })).ok).toBe(false)
  })

  it("an instance not in the registry, or in it without a key, is refused", () => {
    expect(verifyLinkToken(sign({}, { iss: "stranger.example.com" }))).toMatchObject({
      ok: false,
      message: "This instance is not linked to JYT",
    })
    expect(verifyLinkToken(sign({}, { iss: "nokey.example.com", sub: "ptr_nokey" })).ok).toBe(false)
  })

  it("removing the registry entry cuts the instance off", () => {
    expect(verifyLinkToken(sign()).ok).toBe(true)
    process.env.JYT_DEDICATED_INSTANCES = JSON.stringify(REGISTRY.slice(1))
    expect(verifyLinkToken(sign()).ok).toBe(false)
  })

  it("a token signed with ANOTHER entry's key, claiming to be sila, is refused", () => {
    expect(verifyLinkToken(sign({}, { key: OTHER.priv })).ok).toBe(false)
  })

  it("an instance cannot speak for another partner (sub must be its own)", () => {
    expect(verifyLinkToken(sign({}, { sub: "ptr_other" }))).toMatchObject({
      ok: false,
      message: "Link token speaks for another partner",
    })
  })

  it("a replayed jti is refused; a fresh one passes", () => {
    const t = sign({}, { jti: "once" })
    expect(verifyLinkToken(t).ok).toBe(true)
    expect(verifyLinkToken(t)).toMatchObject({ ok: false, message: "Link token was already used" })
    expect(verifyLinkToken(sign({}, { jti: "twice" })).ok).toBe(true)
  })

  it("a token without a jti is refused", () => {
    expect(verifyLinkToken(sign({}, { jti: null })).ok).toBe(false)
  })

  it("HS256 with the public key as the secret (alg confusion) is refused", () => {
    const forged = jwt.sign({}, SILA.pub, {
      algorithm: "HS256",
      issuer: "sila-api.example.com",
      audience: "jyt-link",
      subject: "ptr_sila",
      jwtid: "f",
      expiresIn: 60,
    })
    expect(verifyLinkToken(forged).ok).toBe(false)
  })

  it("two entries with one audience: refused rather than guessed", () => {
    process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
      REGISTRY[0],
      { ...REGISTRY[1], audience: "sila-api.example.com" },
    ])
    expect(verifyLinkToken(sign()).ok).toBe(false)
  })
})

describe("requireJytLink middleware", () => {
  const run = (headers: Record<string, string>) => {
    const req: any = { headers }
    const res: any = { statusCode: 200, body: null }
    res.status = (s: number) => ((res.statusCode = s), res)
    res.json = (b: unknown) => ((res.body = b), res)
    const next = jest.fn()
    requireJytLink(req, res, next)
    return { req, res, next }
  }

  it("sets the caller from the token and calls next", () => {
    const { req, next } = run({ authorization: `Bearer ${sign()}` })
    expect(next).toHaveBeenCalled()
    expect(req.jyt_link.partner_id).toBe("ptr_sila")
  })

  it("401s without a token", () => {
    const { res, next } = run({})
    expect(next).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(401)
  })

  it("does not exist on a store instance", () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    const { res, next } = run({ authorization: `Bearer ${sign()}` })
    expect(next).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(404)
  })
})

describe("instance side: signLinkToken + linkRequest", () => {
  beforeEach(() => {
    process.env.JYT_LINK_PRIVATE_KEY = SILA.priv.replace(/\n/g, "\\n")
    process.env.JYT_INSTANCE_AUDIENCE = "sila-api.example.com"
    process.env.JYT_LINK_PARTNER_ID = "ptr_sila"
    process.env.JYT_LINK_URL = "https://jyt.example.com/"
  })

  it("what the instance signs, JYT accepts — once", () => {
    const t = signLinkToken()
    expect(verifyLinkToken(t).ok).toBe(true)
    expect(verifyLinkToken(t).ok).toBe(false)
  })

  it("linkRequest signs a fresh token per call and surfaces JYT's error", async () => {
    const seen: string[] = []
    const fetchImpl = jest.fn(async (url: string, init: any) => {
      seen.push(init.headers.authorization)
      expect(url).toBe("https://jyt.example.com/link/shipping/rates")
      return { ok: true, status: 200, json: async () => ({ rates: [] }), text: async () => "" }
    })
    await linkRequest("/link/shipping/rates", { body: {} }, fetchImpl as any)
    await linkRequest("/link/shipping/rates", { body: {} }, fetchImpl as any)
    expect(seen[0]).not.toBe(seen[1])

    const failing = jest.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({ message: "nope" }),
      text: async () => "",
    }))
    await expect(linkRequest("/link/x", {}, failing as any)).rejects.toBeInstanceOf(JytLinkError)
  })

  it("without its key the instance refuses to sign", () => {
    delete process.env.JYT_LINK_PRIVATE_KEY
    expect(() => signLinkToken()).toThrow(/not set up/)
  })
})

describe("link body fingerprint (#3062)", () => {
  const run = (token: string, body: unknown) => {
    const req: any = { headers: { authorization: `Bearer ${token}` }, body }
    const res: any = { status: jest.fn(() => res), json: jest.fn() }
    const next = jest.fn()
    requireJytLink(req, res, () => requireSignedLinkBody(req, res, next))
    return { res, next }
  }
  beforeEach(() => {
    process.env.JYT_LINK_PRIVATE_KEY = SILA.priv
    process.env.JYT_INSTANCE_AUDIENCE = "sila-api.example.com"
    process.env.JYT_LINK_PARTNER_ID = "ptr_sila"
  })

  it("is the same whatever order the keys were written in, and differs when a value does", () => {
    expect(linkBodyHash({ a: 1, b: { c: [1, 2], d: "x" } })).toBe(linkBodyHash({ b: { d: "x", c: [1, 2] }, a: 1 }))
    expect(linkBodyHash({ a: 1, skip: undefined })).toBe(linkBodyHash({ a: 1 }))
    expect(linkBodyHash({ a: 1 })).not.toBe(linkBodyHash({ a: 2 }))
    expect(linkBodyHash({ lines: [1, 2] })).not.toBe(linkBodyHash({ lines: [2, 1] }))
  })

  it("lets through the body the token was signed for", () => {
    const body = { reference_id: "order_1", lines: [{ item_id: "lmi_1", quantity: 1 }] }
    const { next, res } = run(signLinkToken(body), JSON.parse(JSON.stringify(body)))
    expect(next).toHaveBeenCalled()
    expect(res.status).not.toHaveBeenCalled()
  })

  it("refuses a body that was changed after signing", () => {
    const { next, res } = run(signLinkToken({ lines: [{ item_id: "lmi_1", quantity: 1 }] }), {
      lines: [{ item_id: "lmi_1", quantity: 100 }],
    })
    expect(next).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(401)
  })

  it("refuses a token that carries no fingerprint at all", () => {
    const { next, res } = run(signLinkToken(), { lines: [] })
    expect(next).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(401)
  })

  it("linkRequest binds its token to the body it sends", async () => {
    const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => "" }))
    await linkRequest("/link/maker-orders", { body: { b: 2, a: 1 } }, fetchImpl as any)
    const [, init] = fetchImpl.mock.calls[0] as any
    const token = init.headers.authorization.slice(7)
    expect((jwt.decode(token) as any).bh).toBe(linkBodyHash(JSON.parse(init.body)))
  })
})

describe("link token bound to its request (#3125 hardening)", () => {
  const run = (token: string, method: string, originalUrl: string, body: unknown) => {
    const req: any = { headers: { authorization: `Bearer ${token}` }, method, originalUrl, body }
    const res: any = { statusCode: 200, body: null }
    res.status = (s: number) => ((res.statusCode = s), res)
    res.json = (b: unknown) => ((res.body = b), res)
    const next = jest.fn()
    requireJytLink(req, res, next)
    return { res, next }
  }
  beforeEach(() => {
    process.env.JYT_LINK_PRIVATE_KEY = SILA.priv
    process.env.JYT_INSTANCE_AUDIENCE = "sila-api.example.com"
    process.env.JYT_LINK_PARTNER_ID = "ptr_sila"
  })
  const PAY = "/link/production/bills/pb_1/pay"
  const WITHDRAW = "/link/production/estimate-requests/inq_1/withdraw"

  it("a token signed for one route is refused on another with the same body", () => {
    const t = signLinkToken({}, { method: "POST", path: PAY })
    expect(run(t, "POST", WITHDRAW, {}).res.statusCode).toBe(401)
  })
  it("and on the same path with another method", () => {
    const t = signLinkToken(undefined, { method: "GET", path: "/link/production/runs/r1/send-to" })
    expect(run(t, "POST", "/link/production/runs/r1/send-to", {}).res.statusCode).toBe(401)
  })
  it("the query is part of the request", () => {
    const t = signLinkToken(undefined, { method: "GET", path: "/link/production/makers?technique=stitching" })
    expect(run(t, "GET", "/link/production/makers?technique=weaving", undefined).res.statusCode).toBe(401)
  })
  it("passes on exactly the request it was signed for", () => {
    const t = signLinkToken({}, { method: "POST", path: PAY })
    expect(run(t, "POST", PAY, {}).next).toHaveBeenCalled()
  })
  it("a token with no request claim (older instance image) is refused on /link/production and on an empty-body POST", () => {
    expect(run(signLinkToken({}), "POST", PAY, {}).res.statusCode).toBe(401)
    expect(run(signLinkToken(), "GET", "/link/production/status", undefined).res.statusCode).toBe(401)
    expect(run(signLinkToken({}), "POST", "/link/shipping/cancel", {}).res.statusCode).toBe(401)
  })
  it("…but still works where it cannot be re-aimed: a GET or a non-empty POST outside production (sila's trial image)", () => {
    expect(run(signLinkToken(), "GET", "/link/shipping/track/AWB1", undefined).next).toHaveBeenCalled()
    expect(run(signLinkToken({ awb: "A1" }), "POST", "/link/shipping/book", { awb: "A1" }).next).toHaveBeenCalled()
  })
  it("linkRequestTarget upper-cases the method", () => {
    expect(linkRequestTarget("post", "/link/x?a=1")).toBe("POST /link/x?a=1")
  })
  it("linkRequest signs the method and path it sends", async () => {
    process.env.JYT_LINK_URL = "https://jyt.example.com/"
    const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => "" }))
    await linkRequest("/link/production/makers?q=x", {}, fetchImpl as any)
    await linkRequest("link/production/bills/b/pay", { body: {} }, fetchImpl as any)
    const claims = (fetchImpl.mock.calls as any[]).map(([, init]) => jwt.decode(init.headers.authorization.slice(7)) as any)
    expect(claims[0].rq).toBe("GET /link/production/makers?q=x")
    expect(claims[1].rq).toBe("POST /link/production/bills/b/pay")
  })
})
