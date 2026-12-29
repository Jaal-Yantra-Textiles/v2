/**
 * Settings → Dedicated server, both sides of the link: the server's own
 * 10-minute job really runs and really reports over the signed link; JYT then
 * tells the partner, and staff, what it knows.
 */
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { dedicatedWorld, NEW, OLD, resetDedicatedEnv, startNet, type Net } from "../helpers/dedicated-server-world"
import syncJob from "../../src/jobs/sync-jyt-maker-orders"
import { linkRequest } from "../../src/lib/jyt-link"
import { __resetStoreImage } from "../../src/lib/store-image"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { JYT_LINK_MODULE } from "../../src/modules/jyt_link"

jest.setTimeout(240 * 1000)

const until = async (what: string, test: () => Promise<boolean>) => {
  for (let i = 0; i < 40; i++) {
    if (await test()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`never happened: ${what}`)
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("a partner reads the state of their dedicated server", () => {
    let net: Net
    let w: Awaited<ReturnType<typeof dedicatedWorld>>
    beforeEach(async () => {
      net = await startNet()
      w = await dedicatedWorld(api, getContainer(), net)
    })
    afterEach(async () => {
      resetDedicatedEnv()
      await net.close()
    })

    it("a shop on JYT hears one word: shared", async () => {
      expect(await w.status(w.shared)).toEqual({ plan: "shared", server: null, checklist: [] })
    })

    it("a new server: answering, not switched on, version not known until it says so itself", async () => {
      const before = await w.status(w.seller)
      expect(before.server).toMatchObject({
        answering: true, shop_on: "jyt", version: null, update: "not_known", last_heard_at: null,
        latest: { commit: "bbbbbbb", built_at: "2026-12-28T10:00:00.000Z" },
      })
      const states = Object.fromEntries(before.checklist.map((i: any) => [i.key, i.state]))
      expect(states).toMatchObject({ link: "needs_jyt", partner: "not_checked", version: "needs_jyt", updates: "not_checked" })

      const ran: any = await syncJob(getContainer())
      expect(ran.server).toEqual({ sent: true })

      const after = await w.status(w.seller)
      expect(after.server).toMatchObject({
        answering: true, shop_on: "jyt",
        version: { commit: "aaaaaaa", built_at: "2026-12-20T10:00:00.000Z" },
        update: "update_available",
      })
      const now = Object.fromEntries(after.checklist.map((i: any) => [i.key, i.state]))
      expect(now).toMatchObject({ link: "ready", partner: "ready", version: "ready", updates: "ready" })
    })

    it("after the update it says up to date; when it stops answering, the version is not known again", async () => {
      w.speakAs("seller", NEW)
      await syncJob(getContainer())
      expect((await w.status(w.seller)).server).toMatchObject({ update: "up_to_date", version: { commit: "bbbbbbb" } })

      net.health = (res) => {
        res.statusCode = 502
        res.end()
      }
      expect((await w.status(w.seller)).server).toMatchObject({ answering: false, version: null, update: "not_known" })
    })

    it("no image is checked for stores yet: the newest is not known, nothing is claimed", async () => {
      net.latest = null
      __resetStoreImage()
      await syncJob(getContainer())
      expect((await w.status(w.seller)).server).toMatchObject({ latest: null, update: "not_known", version: { commit: "aaaaaaa" } })
    })

    it("the report is not sent again until something changes", async () => {
      expect(((await syncJob(getContainer())) as any).server).toEqual({ sent: true })
      expect(((await syncJob(getContainer())) as any).server).toEqual({ sent: false, reason: "up to date" })
      expect(OLD.commit).not.toBe(NEW.commit)
    })

    it("the shop's address: on JYT, partly, then on the server, by the switch the storefront itself uses", async () => {
      const container = getContainer()
      const partners: any = container.resolve("partner")
      const home = `shop-${w.seller.id.slice(-8).toLowerCase()}.example`
      const second = `demo-${w.seller.id.slice(-8).toLowerCase()}.example`
      await partners.updatePartners({ id: w.seller.id, custom_domain: home, storefront_domain: second })
      const shop = async () => (await w.status(w.seller)).server.shop_on
      expect(await shop()).toBe("jyt")
      w.registry({ storefront_publishable_key: "pk_test_server", storefront_hosts: [second] })
      expect(await shop()).toBe("both")
      w.registry({ storefront_publishable_key: "pk_test_server" })
      expect(await shop()).toBe("dedicated")
    })

    it("plan, design and address turn Ready when they are really there", async () => {
      expect((await w.check("plan")).state).toBe("needs_you")
      expect((await w.check("designs")).state).toBe("needs_you")
      expect((await w.check("address")).state).toBe("needs_you")

      await w.producerPlan(w.seller.id)
      await w.warehouse(w.seller.id)
      expect((await w.check("address")).detail).toContain("missing")
      await w.warehouse(w.seller.id, { address_1: "1 Test Lane", city: "Testpur", province: "Karnataka", country_code: "in", postal_code: "560001", phone: "9000000000" })
      await (getContainer().resolve(DESIGN_MODULE) as any).createDesigns({
        name: "Test scarf", description: "x", owner_partner_id: w.seller.id,
      })
      expect((await w.check("plan")).state).toBe("ready")
      expect((await w.check("designs")).state).toBe("ready")
      expect((await w.check("address")).state).toBe("ready")
    })

    it("a design sent over the link that JYT refuses is not Ready; the next good one is", async () => {
      await syncJob(getContainer())
      await (getContainer().resolve(DESIGN_MODULE) as any).createDesigns({ name: "One", description: "x", owner_partner_id: w.seller.id })
      expect((await w.check("designs")).state).toBe("ready")

      await expect(linkRequest("/link/production/designs", { body: { nonsense: true } })).rejects.toMatchObject({ status: 400 })
      await until("the failed try is noted", async () => (await w.check("designs")).state === "needs_jyt")
      expect((await w.check("designs")).at).toBeTruthy()

      await linkRequest("/link/production/designs", { body: { reference_id: "d-1", name: "Two" } })
      await until("the good try is noted", async () => (await w.check("designs")).state === "ready")
    })

    it("JYT's own store pays through the house account", async () => {
      const link: any = getContainer().resolve(JYT_LINK_MODULE)
      await link.createLinkAccounts({ partner_id: w.seller.id, credit_limit: 0, house: true })
      expect(await w.check("payments")).toMatchObject({ state: "ready" })
    })

    it("staff see exactly what the partner sees", async () => {
      await syncJob(getContainer())
      const mine = await w.status(w.seller)
      const theirs = (await api.get(`/admin/partners/${w.seller.id}/dedicated-server`, w.admin)).data
      const still = (s: any) => ({ ...s, server: { ...s.server, checked_at: null } })
      expect(still(theirs)).toEqual(still(mine))
      expect((await api.get(`/admin/partners/${w.shared.id}/dedicated-server`, w.admin)).data.plan).toBe("shared")
      const missing = await api.get("/admin/partners/nobody/dedicated-server", w.admin).catch((e: any) => e.response)
      expect(missing.status).toBe(404)
    })
  })
})
