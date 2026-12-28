import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser } from "../helpers/create-admin-user"

/**
 * A store's sign-up box: POST /web/website/:domain/signup saves the email on
 * THAT store's list, and GET /partners/storefront/signups shows the partner
 * their own list.
 *
 * What these tests hold it to:
 *  - the email is really saved (the box used to say "thanks" and save nothing);
 *  - a store only ever sees its own sign-ups, and JYT's own list gets none;
 *  - one row per address per store, however often and however it is typed;
 *  - the public answer is the same for new, repeat, unsubscribed and bot;
 *  - a bot that fills the hidden field saves nothing;
 *  - bad input is refused and saves nothing; a flood is slowed down.
 */

const PASSWORD = "supersecret"

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const safe = (p: Promise<any>) => p.catch((e: any) => e.response)

  let seq = 0
  const makePartner = async () => {
    const container = getContainer()
    const unique = `${Date.now()}-${++seq}`
    const email = `signup-${unique}@medusa-test.com`
    const domain = `signup-${unique}.test.com`
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    const first = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    const created = await api.post(
      "/partners",
      {
        name: `Signup Test ${unique}`,
        handle: `signup-test-${unique}`,
        admin: { email, first_name: "Sign", last_name: "Up" },
      },
      { headers: { Authorization: `Bearer ${first.data.token}` } }
    )
    const partnerId = created.data.partner.id
    const login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    const headers = { Authorization: `Bearer ${login.data.token}` }
    const website = await (container.resolve("websites") as any).createWebsites({
      domain,
      name: `Signup Site ${unique}`,
    })
    await (container.resolve("partner") as any).updatePartners({
      selector: { id: partnerId },
      data: { storefront_domain: domain, website_id: website.id },
    })
    return { headers, partnerId, websiteId: website.id as string, domain }
  }

  /** Each test posts from its own address so the per-IP limit of one never meets another. */
  let ipSeq = 0
  let ip = ""
  const post = (domain: string, body: Record<string, unknown>, fromIp = ip) =>
    safe(api.post(`/web/website/${domain}/signup`, body, { headers: { "x-forwarded-for": fromIp } }))

  const rows = async (websiteId?: string) =>
    (getContainer().resolve("websites") as any).listWebsiteSignups(websiteId ? { website_id: websiteId } : {})

  const list = async (headers: Record<string, string>, query = "") =>
    (await api.get(`/partners/storefront/signups${query}`, { headers })).data

  describe("Store sign-ups", () => {
    let a: Awaited<ReturnType<typeof makePartner>>
    let b: Awaited<ReturnType<typeof makePartner>>

    beforeEach(async () => {
      await createAdminUser(getContainer())
      a = await makePartner()
      b = await makePartner()
      ip = `10.77.${Math.floor(Date.now() / 1000) % 250}.${++ipSeq}`
    })

    it("saves the email on that store's list, with where it came from and what for", async () => {
      const res = await post(a.domain, {
        email: "  Asha@Example.com ",
        source: "home_signup",
        interest: "pre_order",
        page_url: "/in",
      })
      expect(res.status).toBe(200)
      expect(res.data).toEqual({ ok: true, message: "You're on the list." })

      const saved = await rows(a.websiteId)
      expect(saved).toHaveLength(1)
      expect(saved[0]).toMatchObject({
        website_id: a.websiteId,
        email: "asha@example.com",
        status: "subscribed",
        source: "home_signup",
        interest: "pre_order",
        page_url: "/in",
        signup_count: 1,
      })

      const mine = await list(a.headers)
      expect(mine.count).toBe(1)
      expect(mine.signups[0]).toMatchObject({
        email: "asha@example.com",
        status: "subscribed",
        source: "home_signup",
        interest: "pre_order",
      })
      expect(mine.signups[0].signed_up_at).toEqual(expect.any(String))
    })

    it("never puts a store's visitor on JYT's own newsletter list", async () => {
      await post(a.domain, { email: "visitor@example.com" })
      const people = await (getContainer().resolve("person") as any).listPeople({ email: "visitor@example.com" })
      expect(people).toHaveLength(0)
    })

    it("one store never sees another store's sign-ups", async () => {
      await post(a.domain, { email: "for-a@example.com" })
      await post(b.domain, { email: "for-b@example.com" })

      const forA = await list(a.headers)
      const forB = await list(b.headers)
      expect(forA.signups.map((s: any) => s.email)).toEqual(["for-a@example.com"])
      expect(forB.signups.map((s: any) => s.email)).toEqual(["for-b@example.com"])

      // No query lets A reach B's rows.
      for (const q of [`?website_id=${b.websiteId}`, "?q=for-b", `?domain=${b.domain}`, "?q=%25"]) {
        const got = await list(a.headers, q)
        expect([q, JSON.stringify(got)]).toEqual([q, expect.not.stringContaining("for-b@example.com")])
      }
      const csv = await api.get("/partners/storefront/signups?format=csv", { headers: a.headers })
      expect(csv.data).toContain("for-a@example.com")
      expect(csv.data).not.toContain("for-b@example.com")
    })

    it("needs a signed-in partner to read a list", async () => {
      const res = await safe(api.get("/partners/storefront/signups"))
      expect(res.status).toBe(401)
    })

    it("the same address on two stores is one row on each", async () => {
      await post(a.domain, { email: "both@example.com" })
      await post(b.domain, { email: "both@example.com" })
      expect(await rows(a.websiteId)).toHaveLength(1)
      expect(await rows(b.websiteId)).toHaveLength(1)
    })

    it("a repeat is one row, and answers exactly like a first sign-up", async () => {
      const first = await post(a.domain, { email: "again@example.com", interest: "pre_order" })
      const second = await post(a.domain, { email: "AGAIN@example.com" })
      const fresh = await post(a.domain, { email: "never-seen@example.com" })

      expect(second.status).toBe(first.status)
      expect(second.data).toEqual(first.data)
      expect(fresh.data).toEqual(first.data)
      expect(Object.keys(second.data).sort()).toEqual(["message", "ok"])

      const saved = (await rows(a.websiteId)).filter((r: any) => r.email === "again@example.com")
      expect(saved).toHaveLength(1)
      expect(saved[0]).toMatchObject({ signup_count: 2, interest: "pre_order" })
    })

    it("five requests at once for one address end as one row", async () => {
      const results = await Promise.all(
        Array.from({ length: 5 }, () => post(a.domain, { email: "race@example.com" }))
      )
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200])
      expect((await rows(a.websiteId)).filter((r: any) => r.email === "race@example.com")).toHaveLength(1)
    })

    it("a bot that fills the hidden field is told the same thing and saves nothing", async () => {
      const res = await post(a.domain, { email: "bot@example.com", company: "Acme SEO" })
      expect(res.status).toBe(200)
      expect(res.data).toEqual({ ok: true, message: "You're on the list." })
      expect(await rows(a.websiteId)).toHaveLength(0)
    })

    it.each([
      ["no email", {}],
      ["not an email", { email: "asha" }],
      ["two addresses", { email: "a@b.co,c@d.co" }],
      ["a header-injection email", { email: "a@b.co\nBcc: x@y.co" }],
      ["an email object", { email: { $ne: "" } }],
      ["a marked-up interest", { email: "ok@example.com", interest: "<img src=x>" }],
      ["an over-long source", { email: "ok@example.com", source: "x".repeat(60) }],
    ])("refuses %s and saves nothing", async (_name, body) => {
      const res = await post(a.domain, body as any)
      expect(res.status).toBe(400)
      expect(await rows()).toHaveLength(0)
    })

    it.each([
      ["the website", { website_id: "__B__" }],
      ["the status", { status: "unsubscribed" }],
      ["the count", { signup_count: 500 }],
      ["the row id", { id: "wsu_chosen" }],
    ])("a caller who tries to pick %s is refused whole", async (_name, extra) => {
      const body = JSON.parse(JSON.stringify(extra).replace("__B__", b.websiteId))
      const res = await post(a.domain, { email: "sneaky@example.com", ...body })
      expect(res.status).toBe(400)
      expect(await rows()).toHaveLength(0)
    })

    it("an address that is not a store saves nothing", async () => {
      const res = await post("no-such-store.test.com", { email: "lost@example.com" })
      expect(res.status).toBe(404)
      expect(await rows()).toHaveLength(0)
    })

    it("unsubscribing takes the address off this store's list only; signing up again brings it back", async () => {
      await post(a.domain, { email: "leave@example.com" })
      await post(b.domain, { email: "leave@example.com" })

      const off = await api.post(`/web/website/${a.domain}/unsubscribe`, { email: "leave@example.com" })
      expect(off.status).toBe(200)
      expect(off.data).toMatchObject({ unsubscribed: 1, already_off: false })

      expect((await rows(a.websiteId))[0]).toMatchObject({ status: "unsubscribed" })
      expect((await rows(a.websiteId))[0].unsubscribed_at).toBeTruthy()
      expect((await rows(b.websiteId))[0]).toMatchObject({ status: "subscribed" })

      expect((await list(a.headers, "?status=subscribed")).count).toBe(0)
      expect((await list(a.headers, "?status=unsubscribed")).count).toBe(1)

      const back = await post(a.domain, { email: "leave@example.com" })
      expect(back.data).toEqual({ ok: true, message: "You're on the list." })
      expect((await rows(a.websiteId))[0]).toMatchObject({ status: "subscribed", unsubscribed_at: null })
    })

    it("filters by interest and pages the list", async () => {
      await post(a.domain, { email: "one@example.com", interest: "pre_order" })
      await post(a.domain, { email: "two@example.com", interest: "pre_order" })
      await post(a.domain, { email: "three@example.com" })

      expect((await list(a.headers, "?interest=pre_order")).count).toBe(2)
      expect((await list(a.headers, "?q=THREE")).signups.map((s: any) => s.email)).toEqual(["three@example.com"])
      const page = await list(a.headers, "?limit=2&offset=2")
      expect(page).toMatchObject({ count: 3, limit: 2, offset: 2 })
      expect(page.signups).toHaveLength(1)
    })

    it("the file is a sheet-safe CSV of this store's list", async () => {
      await post(a.domain, { email: "+cmd@example.com", interest: "pre_order" })
      const res = await api.get("/partners/storefront/signups?format=csv", { headers: a.headers })
      expect(String(res.headers["content-type"])).toContain("text/csv")
      const lines = String(res.data).trimEnd().split("\r\n")
      expect(lines[0]).toBe(
        "email,status,source,interest,signed_up_at,last_signup_at,unsubscribed_at,signup_count,page_url"
      )
      expect(lines[1].startsWith("'+cmd@example.com,subscribed,home_signup,pre_order,")).toBe(true)
      expect(lines).toHaveLength(2)
    })

    it("slows a flood from one address down, and what it lets through is still one row each", async () => {
      const statuses: number[] = []
      for (let i = 0; i < 10; i++) {
        statuses.push((await post(a.domain, { email: `flood-${i}@example.com` }, "10.99.99.99")).status)
      }
      expect(statuses.slice(0, 8)).toEqual(Array(8).fill(200))
      expect(statuses.slice(8)).toEqual([429, 429])
      expect(await rows(a.websiteId)).toHaveLength(8)
      // Someone else is not caught by it.
      expect((await post(a.domain, { email: "calm@example.com" })).status).toBe(200)
    })
  })
})
