/**
 * Partner store visitor analytics (#3062 slice 7) — through the real routes.
 *
 * Two partners, each with a website and a store. Visits are sent through the
 * real public tracker (POST /web/analytics/track); one order is placed on A's
 * store channel (seeded through the order module: there is no short route to a
 * placed order). Partner A reads exact aggregates for their own store only —
 * B's visits never show in A's numbers, B's website answers 404 to A, and no
 * response carries a visitor id or a referrer's path or query string.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/partner-visitor-analytics.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { WEBSITE_MODULE } from "../../src/modules/website"

jest.setTimeout(180_000)

const PASSWORD = "supersecret"
const ok = { validateStatus: () => true }
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"

async function createPartner(api: any, label: string) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `pan-${label}-${unique}@jyt.test`
  await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
  let login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  const res = await api.post(
    "/partners",
    { name: `PAn ${label} ${unique}`, handle: `pan-${label}-${unique}`, admin: { email, first_name: "Test", last_name: "Partner" } },
    { headers: { Authorization: `Bearer ${login.data.token}` } }
  )
  expect(res.status).toBe(200)
  login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  return { id: res.data.partner.id as string, unique, headers: { Authorization: `Bearer ${login.data.token}` } }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("partner store visitor analytics", () => {
    it("A reads exact numbers for its own store only; B's store is 404 and invisible; no visitor ids or referrer paths", async () => {
      const container = getContainer()
      const websites: any = container.resolve(WEBSITE_MODULE)
      const partners: any = container.resolve(PARTNER_MODULE)
      const link: any = container.resolve(ContainerRegistrationKeys.LINK)

      const A = await createPartner(api, "a")
      const B = await createPartner(api, "b")

      // ── Each partner gets a website and a store on its own sales channel ──
      const setUp = async (p: { id: string; unique: string }, label: string) => {
        const [site] = await websites.createWebsites([{ domain: `${label}-${p.unique}.analytics.test`, name: `Site ${label}` }])
        await partners.updatePartners({ id: p.id, website_id: site.id })
        const [channel] = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels([{ name: `SC ${label} ${p.unique}` }])
        const [store] = await container.resolve(Modules.STORE).createStores([{ name: `Store ${label}`, default_sales_channel_id: channel.id }])
        await link.create({ [PARTNER_MODULE]: { partner_id: p.id }, [Modules.STORE]: { store_id: store.id } })
        return { websiteId: site.id as string, channelId: channel.id as string }
      }
      const a = await setUp(A, "a")
      const b = await setUp(B, "b")

      // ── Visits, through the real public tracker ───────────────────────────
      const track = async (body: Record<string, any>, ua = DESKTOP) => {
        const r = await api.post("/web/analytics/track", body, { ...ok, headers: { "user-agent": ua } })
        expect(r.status).toBe(200)
      }
      const va = `vis-a1-${A.unique}`
      const vb = `vis-a2-${A.unique}`
      // Visitor 1, session 1 (India, desktop): Google → home → silk top, adds it to the cart.
      await track({ website_id: a.websiteId, pathname: "/", referrer: "https://www.google.com/search?q=silk+top", visitor_id: va, session_id: `s1-${A.unique}`, country: "IN" })
      await track({ website_id: a.websiteId, pathname: "/products/silk-top", visitor_id: va, session_id: `s1-${A.unique}`, country: "IN" })
      await track({ website_id: a.websiteId, event_type: "custom_event", event_name: "add_to_cart", pathname: "/products/silk-top", visitor_id: va, session_id: `s1-${A.unique}`, country: "IN" })
      // Visitor 2 (UAE, iPhone): an Instagram campaign straight to the silk top, then a second visit to /about.
      await track(
        { website_id: a.websiteId, pathname: "/products/silk-top", referrer: "https://instagram.com/p/abc?igsh=secret123", utm_source: "instagram", utm_medium: "social", utm_campaign: "diwali", visitor_id: vb, session_id: `s2-${A.unique}`, country: "AE" },
        IPHONE
      )
      await track({ website_id: a.websiteId, pathname: "/about", visitor_id: vb, session_id: `s3-${A.unique}`, country: "AE" }, IPHONE)
      // B's store: one visitor, five pages.
      for (let i = 0; i < 5; i++) {
        await track({ website_id: b.websiteId, pathname: `/b-page-${i}`, visitor_id: `vis-b-${B.unique}`, session_id: `sb-${B.unique}`, country: "DE" })
      }

      // ── One order on A's store: 2 silk tops ───────────────────────────────
      await container.resolve(Modules.ORDER).createOrders({
        sales_channel_id: a.channelId,
        currency_code: "inr",
        email: "buyer@analytics.test",
        items: [{ title: "Silk top", product_handle: "silk-top", quantity: 2, unit_price: 4800 }],
      })

      const get = (path: string, who = A) => api.get(`/partners/analytics/${path}`, { ...ok, headers: who.headers })
      const everything: any[] = []
      const read = async (path: string, who = A) => {
        const r = await get(path, who)
        // The body rides along so a failure shows the server's words.
        expect({ path, status: r.status, body: r.status === 200 ? null : r.data }).toEqual({ path, status: 200, body: null })
        everything.push(r.data)
        return r.data
      }

      // ── Overview: 4 page views (the cart event is not a page), 2 visitors,
      //    3 sessions, 2 of them one page (66.67% bounce), 1 order (33.33%) ──
      const overview = await read("overview")
      expect(overview).toMatchObject({ pageviews: 4, visitors: 2, sessions: 3, bounce_rate: 66.67, orders: 1, conversion_rate: 33.33 })
      expect((await read(`overview?website_id=${a.websiteId}`)).pageviews).toBe(4)

      // ── Time series: today's day holds all 4 page views; the 2-day range
      //    shows both days, yesterday as 0 ──────────────────────────────────
      const today = new Date().toISOString().slice(0, 10)
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
      const series = await read(`timeseries?from=${yesterday}&to=${today}&metric=pageviews`)
      expect(series.points).toEqual([{ date: yesterday, value: 0 }, { date: today, value: 4 }])
      const orderSeries = await read(`timeseries?from=${yesterday}&to=${today}&metric=orders`)
      expect(orderSeries.points).toEqual([{ date: yesterday, value: 0 }, { date: today, value: 1 }])

      // ── Pages and products ───────────────────────────────────────────────
      const pages = await read("top-pages")
      expect(pages.pages).toEqual([
        { path: "/products/silk-top", pageviews: 2, visitors: 2 },
        { path: "/", pageviews: 1, visitors: 1 },
        { path: "/about", pageviews: 1, visitors: 1 },
      ])
      const products = await read("top-products")
      expect(products.products).toEqual([{ handle: "silk-top", views: 2, visitors: 2, add_to_cart: 1, orders: 1, units: 2 }])

      // ── Sources: domains only, campaigns from utm ─────────────────────────
      const sources = await read("sources")
      expect(sources.referrers).toEqual(
        expect.arrayContaining([
          { domain: "direct", sessions: 2, visitors: 2 },
          { domain: "google.com", sessions: 1, visitors: 1 },
          { domain: "instagram.com", sessions: 1, visitors: 1 },
        ])
      )
      expect(sources.referrers).toHaveLength(3)
      expect(sources.campaigns).toEqual([{ source: "instagram", medium: "social", campaign: "diwali", sessions: 1, visitors: 1 }])

      // ── Countries and devices ─────────────────────────────────────────────
      const countries = await read("countries")
      expect(countries.countries).toEqual([
        { country: "AE", visitors: 1, sessions: 2 },
        { country: "IN", visitors: 1, sessions: 1 },
      ])
      const devices = await read("devices")
      expect(devices.devices).toEqual([
        { name: "desktop", visitors: 1 },
        { name: "mobile", visitors: 1 },
      ])

      // ── B sees only B; A cannot read B's website; B's visits are not in A's ──
      expect((await read("overview", B))).toMatchObject({ pageviews: 5, visitors: 1, sessions: 1, bounce_rate: 0, orders: 0 })
      const foreign = await get(`overview?website_id=${b.websiteId}`)
      expect(foreign.status).toBe(404)
      expect((await get(`top-pages?website_id=${b.websiteId}`)).status).toBe(404)
      expect(JSON.stringify(pages)).not.toContain("b-page")

      // ── Bad input is refused in plain words ───────────────────────────────
      expect((await get("overview?from=2024-01-01&to=2026-12-01")).status).toBe(400)
      expect((await get("overview?from=yesterday")).status).toBe(400)
      expect((await get("timeseries?metric=revenue")).status).toBe(400)

      // ── Privacy: no visitor id, no referrer path or query string anywhere ──
      const all = JSON.stringify(everything)
      expect(all).not.toContain(va)
      expect(all).not.toContain(vb)
      expect(all).not.toContain("igsh")
      expect(all).not.toContain("search?q")
      expect(all).not.toContain("buyer@analytics.test")

      // ── Signed out: 401 ───────────────────────────────────────────────────
      expect((await api.get("/partners/analytics/overview", ok)).status).toBe(401)
    })

    it("#3131: a partner who types another store's domain as their custom domain (verified or not) sees none of its visitors", async () => {
      const container = getContainer()
      const websites: any = container.resolve(WEBSITE_MODULE)
      const partners: any = container.resolve(PARTNER_MODULE)
      const track = async (websiteId: string, n: number, tag: string) => {
        for (let i = 0; i < n; i++) {
          const r = await api.post(
            "/web/analytics/track",
            { website_id: websiteId, pathname: `/${tag}-${i}`, visitor_id: `vis-${tag}`, session_id: `ses-${tag}`, country: "IN" },
            { ...ok, headers: { "user-agent": DESKTOP } }
          )
          expect(r.status).toBe(200)
        }
      }

      // setup: A's store on its JYT-issued domain, owned by its website_id; JYT's house site, no partner.
      const A = await createPartner(api, "own")
      const aDomain = `own-${A.unique}.cicilabel.test`
      const [aSite] = await websites.createWebsites([{ domain: aDomain, name: "A store" }])
      await partners.updatePartners({ id: A.id, website_id: aSite.id, storefront_domain: aDomain })
      const houseDomain = `house-${A.unique}.analytics.test`
      const [house] = await websites.createWebsites([{ domain: houseDomain, name: "JYT house" }])
      await track(aSite.id, 3, `a-${A.unique}`)
      await track(house.id, 2, `h-${A.unique}`)

      const overview = (who: { headers: Record<string, string> }, q = "") =>
        api.get(`/partners/analytics/overview${q}`, { ...ok, headers: who.headers })

      // setup: B types A's domain as their custom domain (the domain route stores it unverified).
      const B = await createPartner(api, "squat")
      await partners.updatePartners({ id: B.id, custom_domain: aDomain, custom_domain_verified: false })
      expect((await overview(B)).data.pageviews).toBe(0)
      expect((await overview(B, `?website_id=${aSite.id}`)).status).toBe(404)
      // …and even once it reads as verified (on the shared project "already attached" counts as verified).
      await partners.updatePartners({ id: B.id, custom_domain_verified: true })
      expect((await overview(B)).data.pageviews).toBe(0)
      expect((await overview(B, `?website_id=${aSite.id}`)).status).toBe(404)

      // C claims JYT's own house domain, verified: still nothing.
      const C = await createPartner(api, "house")
      await partners.updatePartners({ id: C.id, custom_domain: houseDomain, custom_domain_verified: true })
      expect((await overview(C)).data.pageviews).toBe(0)
      expect((await overview(C, `?website_id=${house.id}`)).status).toBe(404)

      // D somehow carries A's storefront domain: A owns that site by website_id, so D sees nothing.
      const D = await createPartner(api, "twin")
      await partners.updatePartners({ id: D.id, storefront_domain: aDomain })
      expect((await overview(D)).data.pageviews).toBe(0)

      // A still sees its own 3.
      const mine = await overview(A)
      expect([mine.status, mine.data.pageviews]).toEqual([200, 3])

      // A partner with no website_id yet still reads the site on its own JYT-issued domain.
      const E = await createPartner(api, "legacy")
      const eDomain = `legacy-${E.unique}.cicilabel.test`
      const [eSite] = await websites.createWebsites([{ domain: eDomain, name: "E store" }])
      await partners.updatePartners({ id: E.id, storefront_domain: eDomain })
      await track(eSite.id, 4, `e-${E.unique}`)
      expect((await overview(E)).data.pageviews).toBe(4)
    })
  })
})
