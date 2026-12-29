/**
 * Sign in with Google and Facebook, by somebody who should not get in.
 * Both providers are simulated; every person, shop and key is invented.
 */
import { Modules } from "@medusajs/framework/utils"

import { createAdminUser } from "../helpers/create-admin-user"
import { createSocialSim, FACEBOOK, GOOGLE } from "../helpers/social-providers-sim"
import { addJytApps, createShop, shopper, status, watchCodes, type Shop } from "../helpers/social-shop"
import { forgetSocialAppChecks } from "../../src/lib/social-sign-in/apps"
import { provenEmailsOfCustomer } from "../../src/lib/store-credit/grants"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { SOCIALS_MODULE } from "../../src/modules/socials"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

const claimsOf = (token: string) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString())
const unique = () => `${Date.now()}${Math.random().toString(36).slice(2, 7)}`
const digits = () => String(Date.now()) + String(Math.floor(Math.random() * 1e6))

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const sim = createSocialSim()
  const s = shopper(api, sim)
  let a: Shop
  let b: Shop
  let codes: ReturnType<typeof watchCodes>
  const saved = { mail: process.env.PARTNER_EMAIL_VERIFICATION, profile: process.env.JYT_INSTANCE_PROFILE }

  beforeAll(() => {
    process.env.PARTNER_EMAIL_VERIFICATION = "false"
    sim.install()
    codes = watchCodes(getContainer())
  })
  afterAll(() => {
    sim.uninstall()
    codes.stop()
    if (saved.mail === undefined) delete process.env.PARTNER_EMAIL_VERIFICATION
    else process.env.PARTNER_EMAIL_VERIFICATION = saved.mail
  })
  afterEach(() => {
    if (saved.profile === undefined) delete process.env.JYT_INSTANCE_PROFILE
    else process.env.JYT_INSTANCE_PROFILE = saved.profile
  })
  beforeEach(async () => {
    sim.reset()
    forgetSocialAppChecks()
    await createAdminUser(getContainer())
    a = await createShop(api, getContainer(), "bad-a")
    b = await createShop(api, getContainer(), "bad-b")
    await addJytApps(getContainer())
  })

  const customers = () => getContainer().resolve(Modules.CUSTOMER) as any
  const gmail = () => ({ sub: digits(), email: `p${unique()}@gmail.com`, email_verified: true })
  const identities = async () =>
    (await (getContainer().resolve(Modules.AUTH) as any).listProviderIdentities({ provider: ["store-google", "store-facebook"] })).length

  describe("state", () => {
    it("works once: a second answer with it goes nowhere", async () => {
      const start = (await s.start(a, "google")).data
      const first = sim.approve(start.url, gmail())
      expect((await s.callback(first)).status).toBe(303)
      const second = await s.callback(sim.approve(start.url, gmail()))
      expect(second).toMatchObject({ status: 400, to: null })
      expect(second.body).toContain("go back to the shop")
    })

    it("two answers at the same moment: one gets through", async () => {
      const start = (await s.start(a, "google")).data
      const both = [sim.approve(start.url, gmail()), sim.approve(start.url, gmail())]
      const got = await Promise.all(both.map((p) => s.callback(p)))
      expect(got.map((g) => g.status).sort()).toEqual([303, 400])
    })

    it("made up, missing, doubled or too old: no redirect at all", async () => {
      for (const params of [{ code: "x" }, { code: "x", state: "x" }, { code: "x", state: "A".repeat(43) }] as any[]) {
        expect(await s.callback(params)).toMatchObject({ status: 400, to: null })
      }
      const start = (await s.start(a, "google")).data
      const ok = sim.approve(start.url, gmail())
      const doubled = await api.get(`/social-sign-in/callback?state=${ok.state}&state=${ok.state}&code=${ok.code}`, { maxRedirects: 0, validateStatus: () => true })
      expect(doubled.status).toBe(400)
      await (getContainer().resolve("__pg_connection__") as any).raw(`update social_sign_in_attempt set expires_at = now() - interval '1 second'`)
      expect((await s.callback(ok)).status).toBe(400)
    })

    it("somebody else's link: the victim's browser gets no session from it", async () => {
      const attacker = await s.arrive(a, "google", gmail())
      const victim = (await s.start(a, "google")).data
      expect((await s.exchange(a, attacker.code, victim.browser_key)).data).toEqual({ status: "error", error: "expired" })
      // A code read from a log opens nothing, and trying does not use it up.
      expect((await s.exchange(a, attacker.code, attacker.browser_key)).data.status).toBe("signed_in")
      expect((await s.exchange(a, attacker.code, attacker.browser_key)).data).toEqual({ status: "error", error: "expired" })
    })
  })

  describe("the store", () => {
    it("a sign-in started in one store cannot finish in another", async () => {
      const t = await s.arrive(a, "google", gmail())
      expect((await s.exchange(b, t.code, t.browser_key)).data).toEqual({ status: "error", error: "expired" })
      expect((await s.exchange(a, t.code, t.browser_key)).data.status).toBe("signed_in")
    })

    it("its session is refused with another store's key, on every store route", async () => {
      const { token } = await s.signIn(a, "google", gmail())
      expect((await s.me(a, token)).status).toBe(200)
      for (const path of ["/store/customers/me", "/store/orders", "/store/customers/me/addresses", "/store/credits", "/store/regions"]) {
        expect((await api.get(path, s.headers(b, token)).catch(status)).status).toBe(401)
      }
      const update = await api.post("/store/customers/me", { first_name: "X" }, s.headers(b, token)).catch(status)
      expect(update.status).toBe(401)
    })

    it("the store in the token cannot be edited or left out", async () => {
      const { token } = await s.signIn(a, "google", gmail())
      const [head, body, sig] = token.split(".")
      for (const change of [(m: any) => (m.jyt_store_id = b.storeId), (m: any) => delete m.jyt_store_id]) {
        const claims = JSON.parse(Buffer.from(body, "base64url").toString())
        change(claims.app_metadata)
        const forged = `${head}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${sig}`
        expect((await s.me(b, forged)).status).toBe(401)
      }
    })

    it("the stock sign-in routes do not reach these links", async () => {
      for (const provider of ["store-google", "store-facebook", "google", "facebook"]) {
        for (const path of ["", "/callback", "/register"]) {
          const res = await api.post(`/auth/customer/${provider}${path}`, { email: "x@gmail.com" }).catch(status)
          expect(res.status).toBeGreaterThanOrEqual(400)
          expect(res.data.token).toBeUndefined()
        }
      }
    })
  })

  describe("the address to return to", () => {
    it("only the store's own; everything else is refused", async () => {
      const handle = a.host.split(".")[0]
      const bad = [
        "evil.test", b.host, `${a.host}.evil.test`, `${handle}.evil.test`, `evil.test/${a.host}`, `evil.test#${a.host}`,
        `${a.host}@evil.test`, `https://${a.host}`, `x.${a.host}`, "cicilabel.com", "//evil.test",
      ]
      for (const host of bad) {
        expect({ host, status: (await s.start(a, "google", { host })).status }).toEqual({ host, status: 400 })
        expect(await s.providers(a, host)).toEqual([])
      }
    })

    it("a custom domain counts only once it is verified", async () => {
      const partners: any = getContainer().resolve(PARTNER_MODULE)
      const domain = `shop-${unique()}.example`
      await partners.updatePartners({ id: a.partnerId, custom_domain: domain, custom_domain_verified: false })
      expect((await s.start(a, "google", { host: domain })).status).toBe(400)
      await partners.updatePartners({ id: a.partnerId, custom_domain_verified: true })
      expect((await s.start(a, "google", { host: `www.${domain}` })).status).toBe(200)
      expect((await s.start(b, "google", { host: domain })).status).toBe(400)
    })

    it("the page to go back to stays inside the shop", async () => {
      for (const return_to of ["https://evil.test", "//evil.test", "/\\evil.test", "/\t/evil.test", "javascript:alert(1)", "/a\\b"]) {
        const start = (await s.start(a, "google", { return_to })).data
        const back = await s.callback(sim.approve(start.url, gmail()))
        const { data } = await s.exchange(a, back.to!.searchParams.get("code")!, start.browser_key)
        expect({ return_to, got: data.return_to }).toEqual({ return_to, got: "/account" })
      }
      expect((await s.start(a, "google", { country_code: "us/../evil" })).status).toBe(400)
    })
  })

  describe("somebody else's email", () => {
    it.each([
      ["not verified", { email_verified: false }],
      ["verified, but not Google's own address", { email: `v${unique()}@shop.example`, email_verified: true }],
      ["unverified with a workspace domain", { email: `w${unique()}@shop.example`, hd: "shop.example", email_verified: false }],
    ])("Google, %s: the account is not opened", async (_name, claims) => {
      const person = { ...gmail(), ...claims }
      const [victim] = await customers().createCustomers([{ email: person.email, has_account: true }])
      const [guest] = await customers().createCustomers([{ email: person.email, has_account: false }])
      const res = await s.signIn(a, "google", person)
      expect(res.status).toBe("confirm_email")
      expect(JSON.stringify(res)).not.toMatch(new RegExp(`${victim.id}|${guest.id}|token`))
      expect(await identities()).toBe(0)
      expect(await provenEmailsOfCustomer(getContainer(), victim.id)).toEqual([])
    })

    it("Facebook: never opened by the address it gives, only by a code emailed there", async () => {
      const email = `victim${unique()}@gmail.com`
      const [victim] = await customers().createCustomers([{ email, has_account: true }])
      const attacker = { id: digits(), email }
      const res = await s.signIn(a, "facebook", attacker)
      expect(res.status).toBe("confirm_email")

      // Without a proof, with a password sign-in's token, or with a made-up one.
      expect((await s.confirm(a, res.code, res.browser_key)).status).toBe(401)
      const login = { email: `att${unique()}@shop.example`, password: "supersecret" }
      const reg = await api.post("/auth/customer/emailpass/register", login)
      expect((await s.confirm(a, res.code, res.browser_key, reg.data.token)).status).toBe(401)

      // Proving ANOTHER address opens that one, not the victim's.
      const mine = `own${unique()}@shop.example`
      const done = await s.confirm(a, res.code, res.browser_key, await codes.prove(api, mine))
      expect(claimsOf(done.data.token).actor_id).not.toBe(victim.id)
      expect((await s.me(a, done.data.token)).data.customer.email).toBe(mine)
      // And stays on it: the same Facebook person never slides over later.
      expect(claimsOf((await s.signIn(a, "facebook", attacker)).token).actor_id).not.toBe(victim.id)
    })

    it("the confirm step works once, in the same browser and store", async () => {
      const email = `once${unique()}@shop.example`
      const res = await s.signIn(a, "facebook", { id: digits(), email })
      const otp = await codes.prove(api, email)
      const other = (await s.start(a, "facebook")).data.browser_key
      expect((await s.confirm(a, res.code, other, otp)).data.error).toBe("expired")
      expect((await s.confirm(b, res.code, res.browser_key, otp)).data.error).toBe("expired")
      // The confirm code is not a sign-in code.
      expect((await s.exchange(a, res.code, res.browser_key)).data.error).toBe("expired")
      expect((await s.confirm(a, res.code, res.browser_key, otp)).data.status).toBe("signed_in")
      expect((await s.confirm(a, res.code, res.browser_key, otp)).data.error).toBe("expired")
    })
  })

  describe("a forged or stale answer from Google", () => {
    it.each([
      ["another app's", (c: any) => ({ ...c, aud: "999-other.apps.googleusercontent.com" })],
      ["another sign-in's (nonce)", (c: any) => ({ ...c, nonce: "someone-elses" })],
      ["no nonce", ({ nonce: _n, ...c }: any) => c],
      ["another issuer's", (c: any) => ({ ...c, iss: "https://accounts.evil.test" })],
      ["expired", (c: any) => ({ ...c, exp: 1 })],
      ["no person", ({ sub: _s, ...c }: any) => c],
    ])("%s", async (_name, tamper) => {
      sim.tamperGoogle(tamper)
      const back = (await s.arrive(a, "google", gmail())).back
      expect(back.to!.searchParams.get("error")).toBe("failed")
      expect(back.to!.searchParams.get("code")).toBeNull()
    })
  })

  describe("things that go wrong", () => {
    it("cancelled, broken, or the provider is down: back to the shop with one plain word", async () => {
      for (const [params, error] of [
        [{ error: "access_denied" }, "cancelled"],
        [{ error: "server_error", error_description: "<script>" }, "failed"],
        [{ code: "never-issued" }, "failed"],
      ] as const) {
        const start = (await s.start(a, "facebook")).data
        const back = await s.callback({ ...(params as any), state: new URL(start.url).searchParams.get("state")! })
        expect(back.to!.origin).toBe(`https://${a.host}`)
        expect(Object.fromEntries(back.to!.searchParams)).toEqual({ error, provider: "facebook", return_to: "/us/checkout?step=address" })
      }
      const start = (await s.start(a, "google")).data
      sim.setDown(true)
      expect((await s.callback(sim.approve(start.url, gmail()))).to!.searchParams.get("error")).toBe("failed")
    })

    it("a deleted customer does not come back to life; they start again", async () => {
      const person = gmail()
      const first = claimsOf((await s.signIn(a, "google", person)).token)
      await customers().deleteCustomers([first.actor_id])
      const second = claimsOf((await s.signIn(a, "google", person)).token)
      expect(second.actor_id).not.toBe(first.actor_id)
      expect(second.auth_identity_id).not.toBe(first.auth_identity_id)
    })

    it("two tabs finishing together make one link and one account", async () => {
      const person = gmail()
      const [x, y] = [await s.arrive(a, "google", person), await s.arrive(a, "google", person)]
      const got = await Promise.all([s.exchange(a, x.code, x.browser_key), s.exchange(a, y.code, y.browser_key)])
      const good = got.filter((g) => g.data.status === "signed_in")
      expect(good.length).toBeGreaterThanOrEqual(1)
      expect(new Set(good.map((g) => claimsOf(g.data.token).actor_id)).size).toBe(1)
      expect(await identities()).toBe(1)
      expect(await customers().listCustomers({ email: person.email, has_account: true })).toHaveLength(1)
    })
  })

  describe("a partner's own app", () => {
    const own = { client_id: "555555555555", api_key: "partner-secret-invented-zzzz" }
    const add = async (shop: Shop) => {
      sim.apps.set(own.client_id, own.api_key)
      return (await api.post("/partners/providers", { category: "social_login", provider: "facebook", ...own }, shop.h)).data.provider
    }

    it("removed, switched off or replaced midway: the sign-in ends, ours does not step in", async () => {
      const acts: ((id: string) => Promise<any>)[] = [
        (id) => api.delete(`/partners/providers/${id}`, a.h),
        (id) => api.post(`/partners/providers/${id}`, { status: "inactive" }, a.h),
      ]
      for (const act of acts) {
        const before = await add(a)
        const start = (await s.start(a, "facebook")).data
        const arrived = await s.arrive(a, "facebook", { id: digits() })
        await act(before.id)
        const back = await s.callback(sim.approve(start.url, { id: digits() }))
        expect(back.to!.searchParams.get("error")).toBe("not_available")
        expect((await s.exchange(a, arrived.code, arrived.browser_key)).data).toEqual({ status: "error", error: "not_available" })
        await api.delete(`/partners/providers/${before.id}`, a.h).catch(status)
      }
    })

    it("refused by Facebook during a sign-in: the button goes and the partner is told", async () => {
      await add(a)
      const start = (await s.start(a, "facebook")).data
      sim.apps.set(own.client_id, "changed-at-facebook")
      const back = await s.callback(sim.approve(start.url, { id: digits() }))
      expect(back.to!.searchParams.get("error")).toBe("not_available")
      expect(await s.providers(a)).toEqual(["google"])
      const row = (await api.get("/partners/providers", a.h)).data.categories.find((c: any) => c.category === "social_login")
      expect(row.status).toBe("needs_attention")
    })

    it("is used by nobody else, seen by nobody else, and its secret shown nowhere", async () => {
      const mine = await add(a)
      expect(new URL((await s.start(b, "facebook")).data.url).searchParams.get("client_id")).toBe(FACEBOOK.client_id)
      expect((await api.post(`/partners/providers/${mine.id}/test`, {}, b.h).catch(status)).status).toBe(404)
      expect((await api.post(`/partners/providers/${mine.id}`, { client_id: "666666666666" }, b.h).catch(status)).status).toBe(404)

      const start = (await s.start(a, "facebook")).data
      const seen = [
        (await api.get("/partners/providers", a.h)).data,
        (await api.get("/partners/providers", b.h)).data,
        start,
        mine,
        await s.providers(a),
      ]
      expect(JSON.stringify(seen)).not.toContain(own.api_key)
      expect(JSON.stringify(seen)).not.toMatch(/invented-secret|encrypted/)
      const [stored] = await (getContainer().resolve(SOCIALS_MODULE) as any).listSocialPlatforms({ id: mine.id })
      expect(JSON.stringify(stored)).not.toContain(own.api_key)
    })

    it("cannot be saved as JYT's, whatever is sent along", async () => {
      sim.apps.set(own.client_id, own.api_key)
      for (const more of [{ category: "authentication" }, { metadata: { partner_id: null } }, { partner_id: b.partnerId }]) {
        await api.post("/partners/providers", { category: "social_login", provider: "facebook", ...own, ...more }, a.h).catch(status)
      }
      expect(new URL((await s.start(b, "facebook")).data.url).searchParams.get("client_id")).toBe(FACEBOOK.client_id)
    })
  })

  it("a dedicated server never uses a key without an owner", async () => {
    expect(await s.providers(a)).toEqual(["google", "facebook"])
    process.env.JYT_INSTANCE_PROFILE = "store"
    expect(await s.providers(a)).toEqual([])
    expect((await s.start(a, "google")).status).toBe(400)

    // The partner's own app, on the addresses the server was told about.
    sim.apps.set("444444444444", "partner-own-invented-secret")
    await api.post("/partners/providers", { category: "social_login", provider: "facebook", client_id: "444444444444", api_key: "partner-own-invented-secret" }, a.h)
    process.env.STOREFRONT_HOSTS = "shop.example, www.shop.example"
    try {
      expect(await s.providers(a, "www.shop.example")).toEqual(["facebook"])
      expect(await s.providers(a, "shop.example.evil.test")).toEqual([])
    } finally {
      delete process.env.STOREFRONT_HOSTS
    }
  })

  describe("Meta's deletion request", () => {
    const ask = (signed_request: string) =>
      api
        .post("/social-sign-in/facebook/data-deletion", new URLSearchParams({ signed_request }).toString(), {
          headers: { "content-type": "application/x-www-form-urlencoded" },
        })
        .catch(status)

    it("not signed by an app here: refused, nothing deleted", async () => {
      const person = { id: digits(), email: `keep${unique()}@shop.example` }
      const first = await s.signIn(a, "facebook", person)
      await s.confirm(a, first.code, first.browser_key, await codes.prove(api, person.email))
      const good = sim.signedRequest(person.id, FACEBOOK.secret)
      for (const bad of [
        "", "x", "a.b", sim.signedRequest(person.id, "guessed"), sim.signedRequest(person.id, GOOGLE.secret), `.${good.split(".")[1]}`,
        `${good}.x`, sim.signedRequest(person.id, FACEBOOK.secret, { algorithm: "none" }), sim.signedRequest("%", FACEBOOK.secret),
      ]) {
        expect({ bad: bad.slice(0, 12), status: (await ask(bad)).status }).toEqual({ bad: bad.slice(0, 12), status: 400 })
      }
      expect((await s.signIn(a, "facebook", person)).status).toBe("signed_in")
      expect((await ask(good)).status).toBe(200)
      expect((await s.signIn(a, "facebook", person)).status).toBe("confirm_email")
    })

    it("another shop's app ID saved with one's own secret deletes nobody", async () => {
      sim.apps.set("888888888888", "real-secret-invented-a")
      await api.post("/partners/providers", { category: "social_login", provider: "facebook", client_id: "888888888888", api_key: "real-secret-invented-a" }, a.h)
      const person = { id: digits(), email: `mine${unique()}@shop.example` }
      const first = await s.signIn(a, "facebook", person)
      await s.confirm(a, first.code, first.browser_key, await codes.prove(api, person.email))
      const mine = "chosen-by-b-invented"
      await api.post("/partners/providers", { category: "social_login", provider: "facebook", client_id: "888888888888", api_key: mine }, b.h)
      expect((await ask(sim.signedRequest(person.id, mine))).status).toBe(400)
      expect((await s.signIn(a, "facebook", person)).status).toBe("signed_in")
      // Changing to another app: the old app's people are forgotten with it.
      const own = (await api.get("/partners/providers", a.h)).data.providers.find((p: any) => p.category === "social_login")
      sim.apps.set("999999999999", "new-secret-invented-a")
      await api.post(`/partners/providers/${own.id}`, { client_id: "999999999999", api_key: "new-secret-invented-a" }, a.h)
      expect(await identities()).toBe(0)
    })

    it("signed with one partner's app: forgets nobody of another app", async () => {
      const person = { id: digits(), email: `other${unique()}@shop.example` }
      const first = await s.signIn(a, "facebook", person)
      await s.confirm(a, first.code, first.browser_key, await codes.prove(api, person.email))
      sim.apps.set("777777777777", "partner-b-secret-invented")
      await api.post("/partners/providers", { category: "social_login", provider: "facebook", client_id: "777777777777", api_key: "partner-b-secret-invented" }, b.h)
      expect((await ask(sim.signedRequest(person.id, "partner-b-secret-invented"))).status).toBe(200)
      expect((await s.signIn(a, "facebook", person)).status).toBe("signed_in")
    })
  })
})
