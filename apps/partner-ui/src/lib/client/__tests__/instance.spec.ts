import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { mergeOrderLists, routeFor, SHOP_PARTNER_ROUTES } from "../instance-routes"
import {
  __setInstanceState,
  clearInstance,
  connectInstance,
  getInstanceState,
  INSTANCE_TOKEN_KEY,
  readInstanceToken,
} from "../instance"

describe("which backend answers a partner call (#343)", () => {
  it("sends the shop to the instance", () => {
    for (const p of [
      "/partners/products",
      "/partners/products/prod_1/variants",
      "/partners/stores/store_1/regions",
      "/partners/customers?q=ana",
      "/partners/promotions/promo_1",
      "/partners/campaigns",
      "/partners/campaigns/procamp_1/promotions",
      "/partners/draft-orders/order_1/edit/shipping-methods",
      "/partners/order-edits/order_1/shipping-method",
      "/partners/storefront/website",
      "/partners/inventory-items",
      "/partners/providers",
      "/partners/providers/sp_1",
      "/partners/email-templates",
      "/partners/email-templates/order-placed/preview",
      "/partners/dedicated/status",
    ]) {
      expect([p, routeFor(p)]).toEqual([p, "instance"])
    }
  })

  it("keeps the JYT network, the partner's own account and anything unknown on JYT", () => {
    for (const p of [
      "/partners/designs",
      "/partners/production-runs/run_1",
      "/partners/inventory-orders",
      "/partners/payment-submissions",
      "/partners/billing",
      "/partners/details",
      "/partners/me/instance",
      "/partners/notifications",
      "/partners/uploads",
      // The media library: files, folders, the upload itself, shared folders.
      "/partners/media",
      "/partners/media/media_1/attach",
      "/partners/media-folders/fold_1",
      "/partners/medias/uploads/initiate",
      "/partners/shared-folders",
      "/partners/01ABC/payment-methods",
      "/partners/some-new-route",
      "/auth/partner/emailpass",
      "/admin/campaigns",
      "/partners",
    ]) {
      expect([p, routeFor(p)]).toEqual([p, "jyt"])
    }
  })

  it("asks both for the order lists that hold shop sales (old sales stay on JYT), and JYT alone for work orders", () => {
    expect(routeFor("/partners/orders")).toBe("both")
    expect(routeFor("/partners/orders", { kind: "retail" })).toBe("both")
    expect(routeFor("/partners/orders", { kind: "all" })).toBe("both")
    expect(routeFor("/partners/orders?kind=all")).toBe("both")
    for (const kind of ["design", "inventory", "ship_for_sellers", "incoming"]) {
      expect([kind, routeFor("/partners/orders", { kind })]).toEqual([kind, "jyt"])
    }
  })

  it("tries the instance first for one order, then JYT", () => {
    expect(routeFor("/partners/orders/order_1")).toBe("instance-then-jyt")
    expect(routeFor("/partners/orders/order_1/fulfillments")).toBe("instance-then-jyt")
    expect(routeFor("/partners/orders/changes/ordch_1")).toBe("instance-then-jyt")
  })

  it("never lists a network folder as shop", () => {
    // The backend's NETWORK_PARTNER_ROUTES (lib/instance-profile.ts): the
    // instance answers these with 404, so the portal must never send them there.
    for (const network of [
      "designs", "production-runs", "inventory-orders", "billing", "tasks",
      "assigned-tasks", "quotes", "purchases", "purchase-bills", "payment-submissions",
      "makers", "people", "subscription", "credits", "capabilities", "estimate-jobs",
    ]) {
      expect([network, SHOP_PARTNER_ROUTES.has(network)]).toEqual([network, false])
    }
  })
})

describe("the merged orders list", () => {
  const row = (id: string, at: string) => ({ id, created_at: at })

  it("cuts the page from both sides, newest first, and adds the counts", () => {
    const shop = { orders: [row("s2", "2027-01-03"), row("s1", "2027-01-01")], count: 2 }
    const network = { orders: [row("n2", "2027-01-02"), row("n1", "2026-12-01")], count: 7 }
    const page = mergeOrderLists(shop, network, 0, 3)
    expect(page.orders!.map((o) => o.id)).toEqual(["s2", "n2", "s1"])
    expect(page.count).toBe(9)
    expect(mergeOrderLists(shop, network, 2, 3).orders!.map((o) => o.id)).toEqual(["s1", "n1"])
  })

  it("a side that failed counts as empty", () => {
    const network = { orders: [row("n1", "2026-12-01")], count: 1 }
    expect(mergeOrderLists(null, network, 0, 20)).toMatchObject({ count: 1, orders: [{ id: "n1" }] })
  })
})

describe("connecting to the instance", () => {
  const fetchMock = vi.fn()
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    })
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockReset()
    clearInstance()
  })
  afterEach(() => vi.unstubAllGlobals())

  const jyt = (answer: any, fail?: { status: number }) =>
    vi.fn(async () => {
      if (fail) throw Object.assign(new Error("x"), fail)
      return answer
    })

  it("a partner without an instance stays on JYT, with no call to anyone else", async () => {
    const state = await connectInstance(jyt({ instance: null }) as any)
    expect(state).toEqual({ status: "none" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("swaps the pass at the instance and keeps its token", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ token: "inst-token" }), { status: 200 }))
    const state = await connectInstance(
      jyt({ instance: { api_url: "https://sila-api.example.com/" }, pass: "the-pass" }) as any
    )
    expect(state).toEqual({ status: "connected", api_url: "https://sila-api.example.com" })
    expect(fetchMock).toHaveBeenCalledWith(
      "https://sila-api.example.com/partners/sso/exchange",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ pass: "the-pass" }) })
    )
    expect(readInstanceToken()).toBe("inst-token")
  })

  it("an instance that refuses or does not answer is unreachable, never JYT", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 401 }))
    const answer = { instance: { api_url: "https://sila-api.example.com" }, pass: "p" }
    expect(await connectInstance(jyt(answer) as any)).toEqual({
      status: "unreachable",
      api_url: "https://sila-api.example.com",
    })
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))
    __setInstanceState({ status: "none" })
    expect((await connectInstance(jyt(answer) as any)).status).toBe("unreachable")
  })

  it("a JYT blip keeps what we knew; a JYT without the route means no instance", async () => {
    __setInstanceState({ status: "connected", api_url: "https://sila-api.example.com" })
    expect((await connectInstance(jyt(null, { status: 502 }) as any)).status).toBe("connected")
    expect((await connectInstance(jyt(null, { status: 404 }) as any)).status).toBe("none")
  })

  it("signing out forgets the instance and its token", () => {
    window.localStorage.setItem(INSTANCE_TOKEN_KEY, "t")
    __setInstanceState({ status: "connected", api_url: "https://x.example.com" })
    clearInstance()
    expect(getInstanceState()).toEqual({ status: "none" })
    expect(readInstanceToken()).toBeNull()
  })
})
