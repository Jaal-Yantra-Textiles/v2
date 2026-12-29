/**
 * What a partner is told about their dedicated server. Every state of every
 * checklist line, and the rule under all of them: a thing that could not be
 * read is "Not checked" / "not known", never Ready.
 */
import {
  LINK_VERSION_NEEDED,
  makeChecklist,
  probeServer,
  shopOn,
  updateState,
  type CheckState,
  type Facts,
} from "../dedicated-server-status"

const NOW = new Date("2026-12-29T12:00:00.000Z")
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()

/** A shop where everything works. */
const good = (over: Partial<Facts> = {}): Facts => ({
  now: NOW,
  link_key: true,
  answering: true,
  partner_active: true,
  report: {
    commit: "a".repeat(40),
    built_at: ago(600),
    link_version: LINK_VERSION_NEEDED,
    sync: { production: "ok", maker_orders: "ok" },
    maker_products: 2,
    reported_at: ago(10),
  },
  heard_at: ago(5),
  calls: { updates: { ok: true, at: ago(5) } },
  producer_plan: true,
  open_makers: 4,
  agreements: 1,
  designs: 3,
  designs_with_material: 1,
  warehouses: { total: 1, complete: 1 },
  ship_from: true,
  payu_ready: true,
  balance: { house: false, waiting: 0, available: 500 },
  ...over,
})
const report = (over: Partial<NonNullable<Facts["report"]>>) => ({ ...good().report!, ...over })
const line = (f: Facts, key: string) => {
  const item = makeChecklist(f).find((i) => i.key === key)
  if (!item) throw new Error(`no line ${key}`)
  return item
}
const dead: Partial<Facts> = { answering: false, report: null, heard_at: null, calls: {} }

describe("the checklist", () => {
  it("everything works: every line Ready, in the order a job goes", () => {
    const items = makeChecklist(good())
    expect(items.map((i) => i.key)).toEqual([
      "link", "partner", "version", "plan", "makers", "designs", "products", "materials", "address", "payments", "couriers", "updates",
    ])
    expect(items.filter((i) => i.state !== "ready")).toEqual([])
  })

  const cases: Array<[string, string, Partial<Facts>, CheckState]> = [
    ["link", "no key on JYT", { link_key: false }, "needs_jyt"],
    ["link", "key, but never heard", dead, "needs_jyt"],
    ["link", "a reporting server silent for 4 hours", { report: report({ reported_at: ago(240) }), heard_at: ago(240) }, "needs_jyt"],
    ["link", "an old server, heard 11 hours ago (its 12-hour word)", { report: null, heard_at: ago(660) }, "ready"],
    ["link", "an old server, silent for 27 hours", { report: null, heard_at: ago(1620) }, "needs_jyt"],

    ["partner", "switched off", { partner_active: false }, "needs_jyt"],
    ["partner", "server never heard", dead, "not_checked"],
    ["partner", "could not be read", { partner_active: null }, "not_checked"],

    ["version", "too old for the link", { report: report({ link_version: 0 }) }, "needs_jyt"],
    ["version", "answers but cannot say", { report: null }, "needs_jyt"],
    ["version", "neither answers nor heard", dead, "not_checked"],

    ["plan", "plan without makers", { producer_plan: false }, "needs_you"],
    ["plan", "could not be read", { producer_plan: null }, "not_checked"],

    ["makers", "none open, no agreement", { open_makers: 0, agreements: 0 }, "needs_jyt"],
    ["makers", "open makers, no agreement", { agreements: 0 }, "ready"],
    ["makers", "an agreement, nobody else open", { open_makers: 0 }, "ready"],
    ["makers", "could not be read", { open_makers: null, agreements: null }, "not_checked"],

    ["designs", "none yet", { designs: 0 }, "needs_you"],
    ["designs", "there, but the last job failed", { calls: { production: { ok: false, at: ago(30) } } }, "needs_jyt"],
    ["designs", "could not be read", { designs: null }, "not_checked"],

    ["products", "agreement, nothing marked", { report: report({ maker_products: 0 }) }, "needs_you"],
    ["products", "the last maker order failed", { calls: { maker_orders: { ok: false, at: ago(30) } } }, "needs_jyt"],
    ["products", "the server says its maker orders fail", { report: report({ sync: { maker_orders: "failed" } }) }, "needs_jyt"],
    ["products", "the server did not say", { report: null }, "not_checked"],

    ["materials", "no design names one", { designs_with_material: 0 }, "not_checked"],
    ["materials", "could not be read", { designs_with_material: null }, "not_checked"],

    ["address", "none", { warehouses: { total: 0, complete: 0 } }, "needs_you"],
    ["address", "one with no street", { warehouses: { total: 1, complete: 0 } }, "needs_you"],
    ["address", "could not be read", { warehouses: null }, "not_checked"],

    ["payments", "JYT's own store", { payu_ready: false, balance: { house: true, waiting: 0, available: 0 } }, "ready"],
    ["payments", "orders wait for money", { balance: { house: false, waiting: 2, available: 0 } }, "needs_you"],
    ["payments", "empty balance with a maker agreement", { balance: { house: false, waiting: 0, available: 0 } }, "needs_you"],
    ["payments", "empty balance, paid job by job", { agreements: 0, balance: { house: false, waiting: 0, available: 0 } }, "ready"],
    ["payments", "set up, but the last try failed", { calls: { payments: { ok: false, at: ago(30) } } }, "needs_jyt"],
    ["payments", "JYT cannot take money", { payu_ready: false }, "needs_jyt"],
    ["payments", "could not be read", { balance: null }, "not_checked"],

    ["couriers", "no pickup address", { ship_from: false }, "needs_jyt"],
    ["couriers", "address there, last booking failed", { calls: { couriers: { ok: false, at: ago(30) } } }, "needs_jyt"],
    ["couriers", "address there, server never heard", dead, "not_checked"],
    ["couriers", "could not be read", { ship_from: null }, "not_checked"],

    ["updates", "the last check failed", { calls: { updates: { ok: false, at: ago(5) } } }, "needs_jyt"],
    ["updates", "JYT answered, the server could not use it", { report: report({ sync: { production: "failed" } }) }, "needs_jyt"],
    ["updates", "stopped yesterday", { calls: { updates: { ok: true, at: ago(1440) } } }, "needs_jyt"],
    ["updates", "an old server that never asks", { calls: {} }, "needs_jyt"],
    ["updates", "server never heard", dead, "not_checked"],
  ]
  it.each(cases)("%s: %s", (key, _why, over, state) => {
    const item = line(good(over), key)
    expect(item.state).toBe(state)
    expect(item.detail.length).toBeGreaterThan(10)
    if (item.state === "needs_you") expect(item.action?.to).toMatch(/^\//)
  })

  it("the products line is only there for a shop with maker agreements", () => {
    expect(makeChecklist(good({ agreements: 0 })).map((i) => i.key)).not.toContain("products")
  })

  it("without JYT's key for it, an earlier word from the server does not count", () => {
    const item = line(good({ link_key: false }), "link")
    expect(item.detail).toContain("has not connected your server")
    expect(line(good({ link_key: false }), "partner").state).toBe("not_checked")
  })

  it("a failed try that was followed by a good one is Ready again", () => {
    expect(line(good({ calls: { couriers: { ok: true, at: ago(1) }, updates: { ok: true, at: ago(5) } } }), "couriers").state).toBe("ready")
  })

  it("when nothing at all can be read, nothing is Ready", () => {
    const blind = good({
      ...dead, partner_active: null, producer_plan: null, open_makers: null, agreements: null, designs: null,
      designs_with_material: null, warehouses: null, ship_from: null, balance: null,
    })
    expect(makeChecklist(blind).filter((i) => i.state === "ready")).toEqual([])
  })
})

describe("update available?", () => {
  const build = (commit: string | null, built_at: string | null = null) => ({ commit, built_at })
  it.each([
    ["same commit", build("abc1234def"), build("abc1234def"), "up_to_date"],
    ["same commit, one short", build("abc1234"), build("abc1234def"), "up_to_date"],
    ["newer one ready", build("aaaaaaa", ago(100)), build("bbbbbbb", ago(10)), "update_available"],
    ["running is the newer one", build("aaaaaaa", ago(10)), build("bbbbbbb", ago(100)), "up_to_date"],
    ["different, no dates", build("aaaaaaa"), build("bbbbbbb", ago(10)), "not_known"],
    ["running not known", null, build("bbbbbbb", ago(10)), "not_known"],
    ["running without a commit", build(null, ago(10)), build("bbbbbbb", ago(10)), "not_known"],
    ["newest not known", build("aaaaaaa", ago(10)), null, "not_known"],
  ])("%s", (_w, running, latest, want) => expect(updateState(running as any, latest as any)).toBe(want))
})

describe("which server the shop's address uses", () => {
  const instance = (over: object) => ({ partner_id: "p", audience: "a", api_url: "https://x.example", ...over })
  const hosts = ["shop.example", "demo.stores.example"]
  it.each([
    ["no storefront key: still JYT, whatever hosts are listed", { storefront_hosts: ["shop.example"] }, "jyt"],
    ["key, no list: all of them", { storefront_publishable_key: "pk_1" }, "dedicated"],
    ["key, one of two", { storefront_publishable_key: "pk_1", storefront_hosts: ["demo.stores.example"] }, "both"],
    ["key, both", { storefront_publishable_key: "pk_1", storefront_hosts: hosts }, "dedicated"],
    ["key, somebody else's address only", { storefront_publishable_key: "pk_1", storefront_hosts: ["other.example"] }, "jyt"],
  ])("%s", (_w, over, want) => expect(shopOn(instance(over) as any, hosts)).toBe(want))
  it("a shop with no known address is not called switched on by a list", () => {
    expect(shopOn(instance({ storefront_publishable_key: "pk_1", storefront_hosts: ["shop.example"] }) as any, [])).toBe("jyt")
  })
})

describe("asking the server itself", () => {
  const answer = (status: number) => (async () => new Response(null, { status })) as any
  it("200 is answering; an error, a redirect or no answer is not", async () => {
    expect(await probeServer("https://x.example/", answer(200))).toBe(true)
    expect(await probeServer("https://x.example", answer(502))).toBe(false)
    expect(await probeServer("https://x.example", answer(302))).toBe(false)
    expect(await probeServer("https://x.example", (async () => { throw new Error("down") }) as any)).toBe(false)
  })
})
