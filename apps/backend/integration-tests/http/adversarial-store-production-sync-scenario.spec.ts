/**
 * ADVERSARIAL — production over the link, the STORE side (#3140, #3062 slice 4).
 *
 * The JYT side (`/link/production/*`) is attacked in
 * adversarial-link-production-scenario.spec.ts. This file attacks what the
 * store does with JYT's answers, and who may reach the store's routes:
 *
 *   - the sync: a job that drops out of JYT's answer and comes back; an emit
 *     that fails after the mirror already moved; an order tied after the maker
 *     started;
 *   - the routes: a partner who is not the store's own, and a store with the
 *     link not set up, on every `/partners/production/*` route.
 *
 * Each test states what SHOULD happen. The three bugs this pass found (a lost
 * emit, a flapping job re-announcing steps, a late-tied order never told) are
 * fixed; their repros run here.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/adversarial-store-production-sync-scenario.spec.ts
 */
import { generateKeyPairSync } from "node:crypto"
import { Modules } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { GONE_AFTER_MISSES, PRODUCTION_EVENTS, syncProductionJobs } from "../../src/lib/jyt-production-link"
import { installStoreEmailTemplates } from "../../src/lib/store-email-templates/install"
import { JYT_NETWORK_MODULE } from "../../src/modules/jyt_network"
import { PARTNER_MODULE } from "../../src/modules/partner"

jest.setTimeout(300 * 1000)

const ENV_KEYS = ["JYT_INSTANCE_PROFILE", "JYT_LINK_PRIVATE_KEY", "JYT_INSTANCE_AUDIENCE", "JYT_LINK_PARTNER_ID", "JYT_LINK_URL"] as const
const SAVED = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))
const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("ADVERSARIAL: the store's side of production over the link", () => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const fail = (p: Promise<any>) => p.catch((e) => e.response)
    const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

    const login = async (who: string) => {
      const unique = `${who}-${tag()}`
      const email = `advsync-${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      const res = await api.post(
        "/partners",
        { name: `Partner ${unique}`, handle: `advsync-${unique}`, admin: { email, first_name: "P", last_name: who } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const id = res.data.partner.id as string
      await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
      const l2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    /** The process now speaks as the store whose partner is `partnerId`. */
    const asStore = (partnerId: string) => {
      const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
      process.env.JYT_LINK_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString()
      process.env.JYT_INSTANCE_AUDIENCE = "adv-store.test"
      process.env.JYT_LINK_PARTNER_ID = partnerId
      // Nothing here may really reach JYT: every sync below stubs JYT's answer.
      process.env.JYT_LINK_URL = "http://127.0.0.1:9"
    }
    const notConfigured = () => {
      delete process.env.JYT_LINK_PRIVATE_KEY
      delete process.env.JYT_INSTANCE_AUDIENCE
      delete process.env.JYT_LINK_PARTNER_ID
    }

    const job = (ref: string, state: string, extra: Record<string, any> = {}) => ({
      reference_id: ref,
      design_id: `d-${ref}`,
      request_id: `inq-${ref}`,
      state,
      request: { id: `inq-${ref}` },
      ...extra,
    })
    /** A sync whose JYT answer is `jobs`; what it fires lands in `fired` as ref:event:to. */
    const syncer = (fired: string[]) => (jobs: any[], emit?: (list: any[]) => Promise<void>) =>
      syncProductionJobs(getContainer(), {
        fetchStatus: async () => ({ jobs }),
        emit:
          emit ??
          (async (list) => {
            fired.push(...list.map((e: any) => `${e.data.reference_id}:${e.name}:${e.data.to}`))
          }),
      })
    const mirror = async (ref: string) =>
      (await (getContainer().resolve(JYT_NETWORK_MODULE) as any).listNetworkProductionJobs({ reference_id: ref }))[0]

    afterAll(() => {
      for (const k of ENV_KEYS) {
        if (SAVED[k] === undefined) delete process.env[k]
        else process.env[k] = SAVED[k]
      }
    })

    // ── 1. A job drops out of JYT's answer once, then comes back ───────────
    // JYT answered without the job once (a cold read, a list that failed for
    // one design: jyt-link-production.ts linkProductionStatus maps a missing
    // request view to `request: null`). The store marks it gone_on_jyt, then the
    // next answer has it shipped again. The pieces shipped once: the store must
    // not announce "shipped" a second time.
    it("a job that briefly drops out of JYT's answer and comes back does not re-announce steps it already announced", async () => {
      const store = await login("flap-store")
      asStore(store.id)
      const fired: string[] = []
      const sync = syncer(fired)
      const ref = `flap-${tag()}`

      await sync([job(ref, "with_maker")])
      await sync([job(ref, "shipped")])
      expect(fired.filter((f) => f === `${ref}:${PRODUCTION_EVENTS.GOODS_SHIPPED}:shipped`)).toHaveLength(1)

      // One answer where JYT could not show the request: unknown, not gone.
      await sync([job(ref, "shipped", { request: null })])
      expect((await mirror(ref)).state).toBe("shipped")
      expect((await mirror(ref)).missing_count).toBe(1)

      // The next answer is whole again.
      await sync([job(ref, "shipped")])
      expect((await mirror(ref)).state).toBe("shipped")
      expect(fired.filter((f) => f === `${ref}:${PRODUCTION_EVENTS.GOODS_SHIPPED}:shipped`)).toHaveLength(1)
      expect(fired.filter((f) => f === `${ref}:${PRODUCTION_EVENTS.STATUS_CHANGED}:shipped`)).toHaveLength(1)
      expect((await mirror(ref)).missing_count).toBe(0)
    })

    it("a job missing from 3 answers in a row is gone; when it comes back it announces only what is new", async () => {
      const store = await login("gone-store")
      asStore(store.id)
      const fired: string[] = []
      const sync = syncer(fired)
      const ref = `gone-${tag()}`

      await sync([job(ref, "with_maker")])
      await sync([job(ref, "shipped")])
      for (let i = 0; i < GONE_AFTER_MISSES - 1; i++) {
        await sync([job(ref, "shipped", { request: null })])
        expect((await mirror(ref)).state).toBe("shipped")
      }
      await sync([job(ref, "shipped", { request: null })])
      expect((await mirror(ref)).state).toBe("gone_on_jyt")
      expect((await mirror(ref)).state_before_gone).toBe("shipped")

      // Back, at the same step: nothing re-announced.
      await sync([job(ref, "shipped")])
      expect((await mirror(ref)).state).toBe("shipped")
      expect(fired.filter((f) => f === `${ref}:${PRODUCTION_EVENTS.GOODS_SHIPPED}:shipped`)).toHaveLength(1)
      expect(fired.filter((f) => f === `${ref}:${PRODUCTION_EVENTS.STATUS_CHANGED}:shipped`)).toHaveLength(1)

      // Gone again, then back one step further: only the new step is announced.
      for (let i = 0; i < GONE_AFTER_MISSES; i++) await sync([job(ref, "shipped", { request: null })])
      expect((await mirror(ref)).state).toBe("gone_on_jyt")
      await sync([job(ref, "received")])
      expect((await mirror(ref)).state).toBe("received")
      expect(fired.filter((f) => f === `${ref}:${PRODUCTION_EVENTS.GOODS_SHIPPED}:received`)).toHaveLength(0)
      expect(fired.filter((f) => f === `${ref}:${PRODUCTION_EVENTS.GOODS_RECEIVED}:received`)).toHaveLength(1)

      // An explicit cancel from JYT applies at once.
      await sync([job(ref, "cancelled")])
      expect((await mirror(ref)).state).toBe("cancelled")
    })

    // ── 2. The emit fails after the mirror moved ───────────────────────────
    it("an emit that fails is retried by the next sync: the step's events arrive once", async () => {
      const store = await login("emit-store")
      asStore(store.id)
      const fired: string[] = []
      const sync = syncer(fired)
      const ref = `emit-${tag()}`

      await sync([job(ref, "awaiting_payment")])
      const broken = await sync([job(ref, "with_maker")], async () => {
        throw new Error("event bus down")
      }).then(
        () => "resolved",
        () => "rejected"
      )
      expect(["resolved", "rejected"]).toContain(broken)

      // The bus is back. The next sync must deliver what was lost.
      await sync([job(ref, "with_maker")])
      expect(fired.filter((f) => f === `${ref}:${PRODUCTION_EVENTS.STATUS_CHANGED}:with_maker`)).toHaveLength(1)
      // And not again after that.
      await sync([job(ref, "with_maker")])
      expect(fired.filter((f) => f === `${ref}:${PRODUCTION_EVENTS.STATUS_CHANGED}:with_maker`)).toHaveLength(1)
    })

    // ── 3. An order tied after the maker already started ───────────────────
    it("an order tied after the maker started still hears 'in production', once; a re-tie tells the new buyer", async () => {
      const store = await login("tie-store")
      asStore(store.id)
      const c = getContainer()
      process.env.JYT_INSTANCE_PROFILE = "store"
      await installStoreEmailTemplates(c)
      delete process.env.JYT_INSTANCE_PROFILE

      const buyer = `adv-late-${tag()}@buyer.test`
      const order = await (c.resolve(Modules.ORDER) as any).createOrders({
        email: buyer,
        currency_code: "inr",
        items: [{ title: "Late top", quantity: 2, unit_price: 4000 }],
        shipping_address: { first_name: "Late", last_name: "B", address_1: "1 Lake Rd", city: "Goa", postal_code: "403001", country_code: "in" },
      })
      const ref = `tie-${tag()}`
      const bus: any = c.resolve(Modules.EVENT_BUS)
      const sync = (jobs: any[]) =>
        syncProductionJobs(c, { fetchStatus: async () => ({ jobs }), emit: async (list) => bus.emit(list) })

      await sync([job(ref, "awaiting_payment")])
      await sync([job(ref, "with_maker")])
      // The staff notice which order it was for, a moment later.
      const tied = await fail(api.post(`/partners/production/tracking/${ref}/order`, { order_id: order.id }, store.headers))
      expect(tied.status).toBe(200)
      await sync([job(ref, "with_maker")])

      const notifications: any = c.resolve(Modules.NOTIFICATION)
      let told: any[] = []
      for (let i = 0; i < 20; i++) {
        told = (await notifications.listNotifications({ to: buyer })).filter((n: any) => n.template === "order-in-production")
        if (told.length) break
        await sleep(250)
      }
      expect(told).toHaveLength(1)

      // Untie and tie again to the SAME order: still once.
      expect((await fail(api.post(`/partners/production/tracking/${ref}/order`, { order_id: null }, store.headers))).status).toBe(200)
      expect((await fail(api.post(`/partners/production/tracking/${ref}/order`, { order_id: order.id }, store.headers))).status).toBe(200)
      await sleep(1000)
      told = (await notifications.listNotifications({ to: buyer })).filter((n: any) => n.template === "order-in-production")
      expect(told).toHaveLength(1)

      // Re-tied to ANOTHER order: that buyer is told, once.
      const buyer2 = `adv-late2-${tag()}@buyer.test`
      const order2 = await (c.resolve(Modules.ORDER) as any).createOrders({
        email: buyer2,
        currency_code: "inr",
        items: [{ title: "Late top", quantity: 2, unit_price: 4000 }],
        shipping_address: { first_name: "Second", last_name: "B", address_1: "2 Lake Rd", city: "Goa", postal_code: "403001", country_code: "in" },
      })
      expect((await fail(api.post(`/partners/production/tracking/${ref}/order`, { order_id: order2.id }, store.headers))).status).toBe(200)
      await sync([job(ref, "with_maker")])
      let told2: any[] = []
      for (let i = 0; i < 20; i++) {
        told2 = (await notifications.listNotifications({ to: buyer2 })).filter((n: any) => n.template === "order-in-production")
        if (told2.length) break
        await sleep(250)
      }
      expect(told2).toHaveLength(1)
      expect((await notifications.listNotifications({ to: buyer })).filter((n: any) => n.template === "order-in-production")).toHaveLength(1)
    })

    // ── 4. Who reaches the store's routes ──────────────────────────────────
    const ROUTES: Array<["get" | "post", string, any?]> = [
      ["get", "/partners/production"],
      ["get", "/partners/production/makers?technique=stitching&quantity=6"],
      ["post", "/partners/production/sync", {}],
      ["post", "/partners/production/designs", { reference_id: "x", name: "x", description: "x", design_type: "Original", priority: "High" }],
      ["post", "/partners/production/estimate-requests", { reference_id: "x", design_id: "x", maker_ids: ["x"] }],
      ["get", "/partners/production/designs/x/estimate-requests"],
      ["post", "/partners/production/estimate-requests/x/accept", { response_id: "x" }],
      ["post", "/partners/production/estimate-requests/x/withdraw", {}],
      ["post", "/partners/production/bills/x/pay", {}],
      ["post", "/partners/production/tracking/x/order", { order_id: null }],
      ["post", "/partners/production/jobs/x/quality-check", { reference_id: "x", result: "passed" }],
      ["get", "/partners/production/runs/x/send-to"],
      ["post", "/partners/production/runs/x/send-to", { location_id: "x" }],
      ["get", "/partners/production/runs/x/transfers"],
      ["post", "/partners/production/runs/x/transfers/x/receive", { received_quantity: 1 }],
    ]
    const hit = (headers: any, [method, path, body]: (typeof ROUTES)[number]) =>
      fail(method === "get" ? api.get(path, headers) : api.post(path, body, headers)).then((r: any) => `${method.toUpperCase()} ${path.split("?")[0]} → ${r?.status}`)

    it("a partner logged in on the store who is not the store's own gets 404 on every production route", async () => {
      const store = await login("own-store")
      const stranger = await login("stranger")
      asStore(store.id)
      const got: string[] = []
      for (const r of ROUTES) got.push(await hit(stranger.headers, r))
      expect(got).toEqual(ROUTES.map(([m, p]) => `${m.toUpperCase()} ${p.split("?")[0]} → 404`))
      // And nothing of the store's mirror is touched by the stranger's tie attempt.
      expect(await mirror("x")).toBeUndefined()
    })

    it("a store without the link set up answers 404 on every production route, even to its own partner, and its sync does nothing", async () => {
      const store = await login("bare-store")
      asStore(store.id)
      notConfigured()
      const got: string[] = []
      for (const r of ROUTES) got.push(await hit(store.headers, r))
      expect(got).toEqual(ROUTES.map(([m, p]) => `${m.toUpperCase()} ${p.split("?")[0]} → 404`))
      let asked = 0
      const r = await syncProductionJobs(getContainer(), {
        fetchStatus: async () => {
          asked++
          return { jobs: [] }
        },
      })
      expect(r).toMatchObject({ skipped: true, changed: [] })
      expect(asked).toBe(0)
    })
  })
})
