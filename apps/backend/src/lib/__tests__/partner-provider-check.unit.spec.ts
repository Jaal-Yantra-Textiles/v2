import { ANTHROPIC_MODELS_URL, checkProviderAccount, RESEND_DOMAINS_URL } from "../partner-provider-check"

const KEY = "invented_key_98765"
const encryption = { decrypt: () => KEY }
const answer = (status: number, body: any) => ({ ok: status < 300, status, json: async () => body })
const run = async (cfg: any, res: any) => {
  const calls: any[] = []
  const result = await checkProviderAccount({ api_config: { api_key_encrypted: "x", ...cfg } }, encryption, async (url, init) => {
    calls.push([url, init])
    if (res instanceof Error) throw res
    return res
  })
  // Whatever happens: one read, to a fixed address, and no key in the answer.
  expect(calls).toHaveLength(1)
  expect(calls[0][1]).toMatchObject({ method: "GET", redirect: "error" })
  expect(calls[0][1].body).toBeUndefined()
  expect(JSON.stringify(result)).not.toContain(KEY)
  return { ...result, url: calls[0][0] }
}
const resend = { provider: "resend", from_email: "hello@Shop.Example" }
const domains = (status: string, name = "shop.example") => answer(200, { data: [{ name, status }] })

describe("Test on a partner's own account", () => {
  it("Resend: good, unverified, someone else's domain, send-only, refused", async () => {
    expect(await run(resend, domains("verified"))).toMatchObject({ ok: true, url: RESEND_DOMAINS_URL })
    expect((await run(resend, domains("pending"))).ok).toBe(false)
    expect((await run(resend, domains("verified", "evilshop.example"))).ok).toBe(false)
    expect((await run({ ...resend, from_email: "a@notshop.example" }, domains("verified"))).ok).toBe(false)
    expect((await run({ ...resend, from_email: "a@mail.shop.example" }, domains("verified"))).ok).toBe(true)
    expect((await run(resend, answer(401, { name: "restricted_api_key", message: KEY }))).ok).toBe(true)
    expect(await run(resend, answer(401, { name: "validation_error", message: KEY }))).toMatchObject({ ok: false })
  })
  it("Delhivery: the host follows test or live", async () => {
    const good = answer(200, { delivery_codes: [] })
    expect((await run({ provider: "delhivery", mode: "live" }, good)).url).toMatch(/^https:\/\/track\.delhivery\.com\//)
    expect((await run({ provider: "delhivery", mode: "test" }, good)).url).toMatch(/^https:\/\/staging-express\.delhivery\.com\//)
    expect(await run({ provider: "delhivery", mode: "live" }, answer(401, {}))).toMatchObject({ ok: false })
  })
  it("Claude: lists models, asks nothing", async () => {
    expect(await run({ provider: "anthropic" }, answer(200, { data: [] }))).toMatchObject({ ok: true, url: ANTHROPIC_MODELS_URL })
    expect(await run({ provider: "anthropic" }, answer(401, {}))).toMatchObject({ ok: false })
  })
  it.each(["resend", "delhivery", "anthropic"])("%s down or unreachable says nothing about the key", async (provider) => {
    for (const res of [answer(503, {}), answer(429, {}), new Error(`connect failed ${KEY}`)]) {
      expect(await run({ provider, from_email: "a@b.example" }, res)).toMatchObject({ ok: false, unreachable: true })
    }
  })
  it("an unreadable key is said, and nothing is called", async () => {
    const call = jest.fn()
    const bad = { decrypt: () => { throw new Error("bad key version") } }
    expect(await checkProviderAccount({ api_config: { provider: "resend", api_key_encrypted: "x" } }, bad, call)).toMatchObject({ ok: false })
    expect(call).not.toHaveBeenCalled()
  })
})
