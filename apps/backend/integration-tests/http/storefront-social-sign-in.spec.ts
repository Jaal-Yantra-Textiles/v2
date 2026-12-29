/**
 * Sign in with Google and Facebook in a partner's shop: the whole trip over
 * the real routes and a real database, with both providers simulated.
 */
import { Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { createSocialSim, FACEBOOK, GOOGLE } from "../helpers/social-providers-sim"
import { addJytApps, createShop, placeOrder, shopper, status, watchCodes, type Shop } from "../helpers/social-shop"
import { forgetSocialAppChecks } from "../../src/lib/social-sign-in/apps"
import { provenEmailsOfCustomer, verifiedEmailOf } from "../../src/lib/store-credit/grants"
import storeCustomerLink from "../../src/links/store-customer-link"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

const claimsOf = (token: string) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString())
const unique = () => `${Date.now()}${Math.random().toString(36).slice(2, 7)}`
const digits = () => String(Date.now()) + String(Math.floor(Math.random() * 1e6))

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const sim = createSocialSim()
  const s = shopper(api, sim)
  let shop: Shop
  let admin: any
  let codes: ReturnType<typeof watchCodes>
  const saved = process.env.PARTNER_EMAIL_VERIFICATION

  beforeAll(() => {
    process.env.PARTNER_EMAIL_VERIFICATION = "false"
    sim.install()
    codes = watchCodes(getContainer())
  })
  afterAll(() => {
    sim.uninstall()
    codes.stop()
    if (saved === undefined) delete process.env.PARTNER_EMAIL_VERIFICATION
    else process.env.PARTNER_EMAIL_VERIFICATION = saved
  })
  beforeEach(async () => {
    sim.reset()
    forgetSocialAppChecks()
    await createAdminUser(getContainer())
    admin = await getAuthHeaders(api)
    shop = await createShop(api, getContainer(), "social-a")
  })

  const customers = () => getContainer().resolve(Modules.CUSTOMER) as any
  const accounts = (email: string) => customers().listCustomers({ email, has_account: true })

  describe("the buttons", () => {
    it("none without keys, JYT's once they work, gone when they are refused", async () => {
      expect(await s.providers(shop)).toEqual([])
      expect((await s.start(shop, "google")).status).toBe(400)

      await addJytApps(getContainer(), ["google"])
      expect(await s.providers(shop)).toEqual(["google"])

      sim.apps.set(GOOGLE.client_id, "rotated-elsewhere")
      forgetSocialAppChecks()
      expect(await s.providers(shop)).toEqual([])
    })

    it("Settings > Providers: own accounts side by side, checked as they are saved, secrets never shown", async () => {
      const row = async () => (await api.get("/partners/providers", shop.h)).data
      const social = (d: any) => d.categories.find((c: any) => c.category === "social_login")
      expect(social(await row())).toMatchObject({ status: "not_set_up", can_own: true, jyt_default: false })

      await addJytApps(getContainer(), ["google"])
      expect(social(await row())).toMatchObject({
        status: "default",
        apps: [{ provider: "google", status: "default" }, { provider: "facebook", status: "not_set_up" }],
      })

      const own = { client_id: "222-partner.apps.googleusercontent.com", api_key: "partner-invented-secret-wxyz" }
      const bad = await api.post("/partners/providers", { category: "social_login", provider: "google", ...own }, shop.h)
      expect(bad.data.provider).toMatchObject({ is_default: true, needs_attention: true, api_key_hint: "…wxyz", client_id: own.client_id })
      // Their own is in use and refused: no button, and ours is not swapped in.
      expect(await s.providers(shop)).toEqual([])

      sim.apps.set(own.client_id, own.api_key)
      const test = await api.post(`/partners/providers/${bad.data.provider.id}/test`, {}, shop.h)
      expect(test.data.check.ok).toBe(true)
      expect(await s.providers(shop)).toEqual(["google"])
      expect(new URL((await s.start(shop, "google")).data.url).searchParams.get("client_id")).toBe(own.client_id)

      sim.apps.set("333333333333", "partner-facebook-secret-fbfb")
      const fb = await api.post(
        "/partners/providers",
        { category: "social_login", provider: "facebook", client_id: "333333333333", api_key: "partner-facebook-secret-fbfb" },
        shop.h
      )
      // Facebook does not push Google out of use.
      expect(fb.data.provider.is_default).toBe(true)
      expect(await s.providers(shop)).toEqual(["google", "facebook"])

      const data = await row()
      expect(social(data)).toMatchObject({ status: "own", apps: [{ status: "own" }, { status: "own" }] })
      expect(data.social_callback_url).toMatch(/\/social-sign-in\/callback$/)
      expect(data.providers.filter((p: any) => p.category === "social_login").every((p: any) => p.is_default)).toBe(true)
      expect(JSON.stringify(data)).not.toMatch(/partner-invented|partner-facebook|encrypted/)

      const wrong = await api
        .post("/partners/providers", { category: "social_login", provider: "facebook", client_id: "not-a-number", api_key: "whatever-secret" }, shop.h)
        .catch(status)
      expect(wrong.status).toBe(400)
    })
  })

  describe("Google", () => {
    beforeEach(() => addJytApps(getContainer()))

    it("a new shopper gets an account, a session, and comes back to it", async () => {
      const email = `asha${unique()}@gmail.com`
      const person = { sub: digits(), email, email_verified: true, given_name: "Asha", family_name: "Rao" }

      const a = await s.arrive(shop, "google", person)
      const asked = new URL(a.url)
      expect(asked.origin + asked.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth")
      expect(asked.searchParams.get("code_challenge_method")).toBe("S256")
      expect(asked.searchParams.get("nonce")).toBeTruthy()
      expect(a.back.status).toBe(303)
      expect(a.back.to!.origin).toBe(`https://${shop.host}`)
      expect(a.back.to!.pathname).toBe("/us/social-sign-in")
      expect([...a.back.to!.searchParams.keys()]).toEqual(["code"])

      const { data } = await s.exchange(shop, a.code, a.browser_key)
      expect(data).toMatchObject({ status: "signed_in", return_to: "/us/checkout?step=address" })
      const me = await s.me(shop, data.token)
      expect(me.data.customer).toMatchObject({ email, first_name: "Asha", last_name: "Rao" })

      // The shop sees them among its customers.
      const { data: links } = await (getContainer().resolve("query") as any).graph({
        entity: storeCustomerLink.entryPoint,
        fields: ["store_id", "customer_id"],
        filters: { customer_id: me.data.customer.id },
      })
      expect(links.map((l: any) => l.store_id)).toEqual([shop.storeId])

      const again = await s.signIn(shop, "google", { ...person, email: "changed@gmail.com" })
      expect(claimsOf(again.token).actor_id).toBe(me.data.customer.id)
      expect(await accounts(email)).toHaveLength(1)
      expect(await accounts("changed@gmail.com")).toHaveLength(0)

      // The normal refresh keeps the session, still bound to this store.
      const fresh = await api.post("/auth/token/refresh", {}, { headers: { authorization: `Bearer ${data.token}` } })
      expect(claimsOf(fresh.data.token).app_metadata).toMatchObject({ jyt_store_id: shop.storeId, customer_id: me.data.customer.id })
      // Nothing about the trip is kept.
      expect(await (getContainer().resolve("social_sign_in") as any).listSocialSignInAttempts({ store_id: shop.storeId })).toHaveLength(0)
    })

    it("joins the account of a Gmail address, and proves it for store credit", async () => {
      const email = `meera${unique()}@gmail.com`
      const [mine] = await customers().createCustomers([{ email, has_account: true, first_name: "Meera" }])
      const { token } = await s.signIn(shop, "google", { sub: digits(), email: email.toUpperCase(), email_verified: "true", given_name: "Other" })
      const claims = claimsOf(token)
      expect(claims.actor_id).toBe(mine.id)
      expect((await customers().retrieveCustomer(mine.id)).first_name).toBe("Meera")
      expect(await verifiedEmailOf(getContainer(), claims.auth_identity_id, mine.id)).toBe(email)
      expect(await provenEmailsOfCustomer(getContainer(), mine.id)).toEqual([email])
      const credits = await api.get("/store/credits", s.headers(shop, token))
      expect(credits.data).toMatchObject({ email_verified: true, store_credits: [] })
    })
  })

  describe("Facebook", () => {
    beforeEach(() => addJytApps(getContainer()))

    it("asks for an emailed code once, then signs straight in", async () => {
      const email = `ravi${unique()}@shop.example`
      const person = { id: digits(), email }
      const first = await s.signIn(shop, "facebook", person)
      expect(first).toMatchObject({ status: "confirm_email", provider: "facebook", email })
      expect(first.token).toBeUndefined()
      expect(await accounts(email)).toHaveLength(0)

      const otp = await codes.prove(api, email)
      const done = await s.confirm(shop, first.code, first.browser_key, otp)
      expect(done.data).toMatchObject({ status: "signed_in", return_to: "/us/checkout?step=address" })
      const me = await s.me(shop, done.data.token)
      expect(me.data.customer.email).toBe(email)
      expect(await provenEmailsOfCustomer(getContainer(), me.data.customer.id)).toEqual([email])

      const again = await s.signIn(shop, "facebook", person)
      expect(again.status).toBe("signed_in")
      expect(claimsOf(again.token).actor_id).toBe(me.data.customer.id)
      // Only the id and the address were asked for.
      const asked = sim.calls.filter((c) => c.url.includes("/me?")).map((c) => new URL(c.url).searchParams.get("fields"))
      expect(new Set(asked)).toEqual(new Set(["id,email"]))
      expect(sim.calls.some((c) => c.url.includes(FACEBOOK.secret))).toBe(false)
    })

    it("no email from Facebook: the shopper types one and proves it", async () => {
      const first = await s.signIn(shop, "facebook", { id: digits() })
      expect(first).toMatchObject({ status: "confirm_email", email: null })
      const email = `typed${unique()}@shop.example`
      const done = await s.confirm(shop, first.code, first.browser_key, await codes.prove(api, email))
      expect((await s.me(shop, done.data.token)).data.customer.email).toBe(email)
    })

    it("deletes what we keep when Meta asks, and shows the status", async () => {
      const person = { id: digits(), email: `del${unique()}@shop.example` }
      const first = await s.signIn(shop, "facebook", person)
      await s.confirm(shop, first.code, first.browser_key, await codes.prove(api, person.email))

      const res = await api.post(
        "/social-sign-in/facebook/data-deletion",
        new URLSearchParams({ signed_request: sim.signedRequest(person.id, FACEBOOK.secret) }).toString(),
        { headers: { "content-type": "application/x-www-form-urlencoded" } }
      )
      expect(res.data.confirmation_code).toMatch(/^[a-f0-9]{24}$/)
      expect(res.data.url).toContain(`/social-sign-in/data-deletion/${res.data.confirmation_code}`)
      const page = await api.get(`/social-sign-in/data-deletion/${res.data.confirmation_code}`)
      expect(page.data).toContain("We removed the link")

      // Forgotten: the next time is a first time again. The account stays.
      expect((await s.signIn(shop, "facebook", person)).status).toBe("confirm_email")
      expect(await accounts(person.email)).toHaveLength(1)
    })
  })

  it("orders: only those of the store signed in at", async () => {
    await addJytApps(getContainer())
    const other = await createShop(api, getContainer(), "social-b")
    const person = { sub: digits(), email: `two${unique()}@gmail.com`, email_verified: true }
    const { token } = await s.signIn(shop, "google", person)
    const id = claimsOf(token).actor_id
    const here = await placeOrder(api, getContainer(), admin, shop, id, person.email)
    const there = await placeOrder(api, getContainer(), admin, other, id, person.email)

    expect((await s.orders(shop, token)).data.orders.map((o: any) => o.id)).toEqual([here])
    const me = await s.me(shop, token, "?fields=id,*orders")
    expect(me.data.customer.orders.map((o: any) => o.id)).toEqual([here])

    // Signing in at the other store is its own session, on the same account.
    const second = await s.signIn(other, "google", person)
    expect(claimsOf(second.token).actor_id).toBe(id)
    expect((await s.orders(other, second.token)).data.orders.map((o: any) => o.id)).toEqual([there])

    // The emailed-code sign-in is as it was: every order of the account.
    const otp = await codes.prove(api, person.email)
    await api.post("/store/custom/auth/email-otp/complete", {}, s.headers(shop, otp))
    const full = (await api.post("/auth/token/refresh", {}, { headers: { authorization: `Bearer ${otp}` } })).data.token
    expect((await s.orders(shop, full)).data.orders.map((o: any) => o.id).sort()).toEqual([here, there].sort())
  })
})
