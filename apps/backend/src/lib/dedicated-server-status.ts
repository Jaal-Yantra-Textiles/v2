/**
 * JYT side: what a partner (and JYT staff) see about the partner's dedicated
 * server: is it answering, which version runs, does the shop's address use it,
 * and what is still needed to make things on JYT from it.
 *
 * Two rules:
 *  - Nothing here names a host, an address, a digest, a key or an env value.
 *    The answer is built field by field from the types below.
 *  - Nothing is guessed. What could not be read is `null` / "not known" /
 *    "Not checked", and a set-up part whose last real use failed is not Ready.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import type { BuildInfo } from "./build-info"
import { lastUpdateShown, type ServerUpdate } from "./dedicated-server-update"
import { dedicatedInstanceFor, storefrontHostMoves, type DedicatedInstance } from "./instance-pass"
import { linkInstances } from "./jyt-link"
import { containerMakerOrderDeps, depositStatement } from "./jyt-link-maker-orders"
import type { LinkArea, SyncPart, SyncResult } from "./jyt-link-server"
import { resolveLinkShipFrom } from "./jyt-link-shipping"
import { openMakers } from "./maker-search"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "./partner-plan-features"
import { isDeliverable } from "./partner-delivery-address"
import { partnerOwnLocationIds } from "./producer-run-access"
import { latestStoreImage } from "./store-image"
import { JYT_LINK_MODULE } from "../modules/jyt_link"

/** The oldest `LINK_SERVER_VERSION` that can make things on JYT. */
export const LINK_VERSION_NEEDED = 1
/** A server reports at least hourly; older than this and its word is not today's. */
export const REPORT_FRESH_MS = 3 * 60 * 60 * 1000
/** A server too old to report still sends its network switches every 12 hours. */
export const OLD_SERVER_FRESH_MS = 26 * 60 * 60 * 1000
const PROBE_TIMEOUT_MS = 3000

export type CheckState = "ready" | "needs_you" | "needs_jyt" | "not_checked"
export type CheckItem = {
  key: string
  state: CheckState
  title: string
  /** One line: where it stands, or what to do. */
  detail: string
  /** When the thing it speaks of happened (a failed try, a last word), if there is a time. */
  at: string | null
  /** A partner portal screen that fixes it, when there is one. */
  action: { label: string; to: string } | null
}

type Call = { ok: boolean; at: string }
/** What was read. `null` anywhere = could not be read, or never happened. */
export type Facts = {
  now: Date
  /** JYT holds this server's public key, and no other server claims the same name. */
  link_key: boolean
  answering: boolean
  partner_active: boolean | null
  report: {
    commit: string | null
    built_at: string | null
    link_version: number | null
    sync: Partial<Record<SyncPart, SyncResult>>
    maker_products: number | null
    reported_at: string
  } | null
  /** The last time JYT got a properly signed word from it, of any kind. */
  heard_at: string | null
  calls: Partial<Record<LinkArea, Call>>
  producer_plan: boolean | null
  open_makers: number | null
  agreements: number | null
  designs: number | null
  designs_with_material: number | null
  warehouses: { total: number; complete: number } | null
  ship_from: boolean | null
  payu_ready: boolean
  balance: { house: boolean; waiting: number; available: number } | null
}

const age = (f: Facts, at: string | null | undefined) => (at ? f.now.getTime() - Date.parse(at) : Infinity)

/** The report, while it is recent enough to speak for the server now. */
export const freshReport = (f: Facts) =>
  f.report && age(f, f.report.reported_at) <= REPORT_FRESH_MS ? f.report : null

/** Heard from lately? A server that reports is held to the hour; an old one to its 12-hour word. */
const linkAlive = (f: Facts) =>
  f.link_key && age(f, f.heard_at) <= (f.report ? REPORT_FRESH_MS : OLD_SERVER_FRESH_MS)

/** PURE: what is needed to make on JYT from this server, in the order a job goes through it. */
export function makeChecklist(f: Facts): CheckItem[] {
  const items: CheckItem[] = []
  const add = (
    key: string,
    title: string,
    state: CheckState,
    detail: string,
    extra: { at?: string | null; action?: CheckItem["action"] } = {}
  ) => items.push({ key, title, state, detail, at: extra.at ?? null, action: extra.action ?? null })
  const alive = linkAlive(f)
  const report = freshReport(f)
  const failed = (area: LinkArea) => (f.calls[area]?.ok === false ? f.calls[area]! : null)
  const askJyt = "Please ask JYT."

  // 1. The signed connection.
  const link = "Server connected to JYT"
  if (!f.link_key) add("link", link, "needs_jyt", `JYT has not connected your server yet. ${askJyt}`)
  else if (alive) add("link", link, "ready", "Your server is talking to JYT.", { at: f.heard_at })
  else if (f.heard_at) add("link", link, "needs_jyt", `JYT has not heard from your server lately. ${askJyt}`, { at: f.heard_at })
  else add("link", link, "needs_jyt", `Your server has never reached JYT. ${askJyt}`)

  // 2. Whose server it is. Every signed word names the partner, so one that
  //    got through proves the match; a set-up entry alone does not.
  const who = "Your account matched"
  if (f.partner_active === false) add("partner", who, "needs_jyt", `Your JYT account is switched off. ${askJyt}`)
  else if (f.partner_active === null || !alive) add("partner", who, "not_checked", "Checked once your server reaches JYT.")
  else add("partner", who, "ready", "Your server signs in to JYT as you.")

  // 3. Version.
  const version = "Server version"
  if (report?.link_version != null) {
    if (report.link_version >= LINK_VERSION_NEEDED) add("version", version, "ready", "New enough to make on JYT.")
    else add("version", version, "needs_jyt", "Too old to make on JYT. JYT updates it.")
  } else if (alive || f.answering) {
    add("version", version, "needs_jyt", "Too old to say what it can do. JYT updates it.")
  } else add("version", version, "not_checked", "Checked once your server reaches JYT.")

  // 4. The plan that lets a partner hire makers.
  const plan = "Plan with makers"
  if (f.producer_plan === null) add("plan", plan, "not_checked", "Could not read your plan just now.")
  else if (f.producer_plan) add("plan", plan, "ready", "Your plan lets you hire makers.")
  else
    add("plan", plan, "needs_you", "Choose a plan that includes hiring makers.", {
      action: { label: "See plans", to: "/settings/plan?for=producer" },
    })

  // 5. Someone to make it.
  const makers = "Makers"
  if (f.open_makers === null && f.agreements === null) add("makers", makers, "not_checked", "Could not read the makers just now.")
  else if ((f.agreements ?? 0) > 0)
    add("makers", makers, "ready", f.agreements === 1 ? "You have an agreement with a maker." : `You have ${f.agreements} maker agreements.`)
  else if ((f.open_makers ?? 0) > 0)
    add("makers", makers, "ready", f.open_makers === 1 ? "One maker is taking work." : `${f.open_makers} makers are taking work.`)
  else add("makers", makers, "needs_jyt", `No maker is taking work right now. ${askJyt}`)

  // 6. Something to make, and that sending it last worked.
  const designs = "Designs on JYT"
  const openDesigns = { label: "Open designs", to: "/designs" }
  const sendFailed = failed("production")
  if (f.designs === null) add("designs", designs, "not_checked", "Could not read your designs just now.")
  else if (sendFailed)
    add("designs", designs, "needs_jyt", `The last job your server sent did not go through. ${askJyt}`, { at: sendFailed.at })
  else if (f.designs === 0)
    add("designs", designs, "needs_you", "Add the first design you want made.", { action: openDesigns })
  else add("designs", designs, "ready", f.designs === 1 ? "1 design is ready to send to makers." : `${f.designs} designs are ready to send to makers.`)

  // 6b. Only for a shop with maker agreements: products the maker ships.
  if ((f.agreements ?? 0) > 0) {
    const products = "Products a maker ships"
    const orderFailed = failed("maker_orders")
    if (orderFailed || report?.sync.maker_orders === "failed")
      add("products", products, "needs_jyt", `The last order for a maker did not go through. ${askJyt}`, { at: orderFailed?.at })
    else if (!report || report.maker_products === null) add("products", products, "not_checked", "Your server has not said which products a maker makes.")
    else if (report.maker_products > 0)
      add("products", products, "ready", report.maker_products === 1 ? "1 product is made by a JYT maker." : `${report.maker_products} products are made by a JYT maker.`)
    else
      add("products", products, "needs_you", "Mark which products your maker makes, on each product's page.", {
        action: { label: "Open products", to: "/products" },
      })
  }

  // 7. Fabric. Who brings it is agreed in each estimate, so an empty list is not a fault.
  const materials = "Materials"
  if ((f.designs_with_material ?? 0) > 0) add("materials", materials, "ready", "Your designs say which material they use.")
  else
    add("materials", materials, "not_checked", "You and the maker agree who brings the fabric in each estimate. Add it to the design if you send your own.", {
      action: f.designs ? openDesigns : null,
    })

  // 8. Where finished pieces go. Kept on JYT, and theirs to add and change.
  const address = "Delivery address on JYT"
  const addressAction = (label: string) => ({ label, to: "/settings/dedicated/delivery-address" })
  if (!f.warehouses) add("address", address, "not_checked", "Could not read your addresses just now.")
  else if (f.warehouses.complete > 0) add("address", address, "ready", "Finished pieces can be sent to you.", { action: addressAction("Change") })
  else if (f.warehouses.total > 0)
    add("address", address, "needs_you", "Your address on JYT is missing its street, city, state, PIN code or phone.", { action: addressAction("Complete") })
  else add("address", address, "needs_you", "Add the address makers send your finished pieces to.", { action: addressAction("Add") })

  // 9. Paying for the job.
  const pay = "Payments"
  const payFailed = failed("payments")
  const topUp = { label: "Add money", to: "/settings/jyt-balance" }
  if (!f.balance) add("payments", pay, "not_checked", "Could not read your JYT balance just now.")
  else if (f.balance.house) add("payments", pay, "ready", "Charged to JYT's house account. Nothing to pay up front.")
  else if (f.balance.waiting > 0)
    add("payments", pay, "needs_you", f.balance.waiting === 1 ? "1 order waits for money in your JYT balance." : `${f.balance.waiting} orders wait for money in your JYT balance.`, { action: topUp })
  else if (payFailed) add("payments", pay, "needs_jyt", `The last payment try did not go through. ${askJyt}`, { at: payFailed.at })
  else if (!f.payu_ready) add("payments", pay, "needs_jyt", `JYT cannot take payments for jobs right now. ${askJyt}`)
  else if ((f.agreements ?? 0) > 0 && f.balance.available <= 0)
    add("payments", pay, "needs_you", "Add money to your JYT balance: it pays the courier for maker orders.", { action: topUp })
  else add("payments", pay, "ready", "You pay for each job by a PayU link.")

  // 10. Couriers through JYT.
  const couriers = "Couriers through JYT"
  const bookFailed = failed("couriers")
  if (f.ship_from === null) add("couriers", couriers, "not_checked", "Could not read your pickup address just now.")
  else if (!f.ship_from) add("couriers", couriers, "needs_jyt", `JYT has no full pickup address for your shop. ${askJyt}`)
  else if (bookFailed) add("couriers", couriers, "needs_jyt", `The last courier booking did not go through. ${askJyt}`, { at: bookFailed.at })
  else if (!alive) add("couriers", couriers, "not_checked", "Checked once your server reaches JYT.")
  else add("couriers", couriers, "ready", "Parcels can be booked on JYT's courier accounts.")

  // 11. News from the maker reaching the server: it asks JYT every 10 minutes.
  const updates = "Updates back to your server"
  const pulled = f.calls.updates
  if (pulled?.ok === false || (report && report.sync.production === "failed"))
    add("updates", updates, "needs_jyt", `Your server's last check for news did not work. ${askJyt}`, { at: pulled?.at })
  else if (pulled && age(f, pulled.at) <= REPORT_FRESH_MS)
    add("updates", updates, "ready", "Your server hears from JYT every 10 minutes.", { at: pulled.at })
  else if (pulled) add("updates", updates, "needs_jyt", `Your server stopped asking JYT for news. ${askJyt}`, { at: pulled.at })
  else if (alive) add("updates", updates, "needs_jyt", "Your server does not ask JYT for news yet. JYT updates it.")
  else add("updates", updates, "not_checked", "Checked once your server reaches JYT.")

  return items
}

export type UpdateState = "up_to_date" | "update_available" | "not_known"

/** PURE: running against the newest build checked for dedicated servers. */
export function updateState(running: BuildInfo | null, latest: BuildInfo | null): UpdateState {
  if (!running?.commit || !latest?.commit) return "not_known"
  const [a, b] = [running.commit, latest.commit]
  if (a.startsWith(b) || b.startsWith(a)) return "up_to_date"
  if (!running.built_at || !latest.built_at) return "not_known"
  return Date.parse(latest.built_at) > Date.parse(running.built_at) ? "update_available" : "up_to_date"
}

export type ShopOn = "jyt" | "dedicated" | "both"

/**
 * PURE: which server the shop's own addresses are answered from, by the same
 * switch the storefront lookup uses (`applyDedicatedStorefront`).
 */
export function shopOn(instance: DedicatedInstance, hosts: string[]): ShopOn {
  const key = instance.storefront_publishable_key
  if (typeof key !== "string" || !key.startsWith("pk_")) return "jyt"
  if (!instance.storefront_hosts?.length) return "dedicated"
  const moved = hosts.filter((host) => storefrontHostMoves(instance, { host })).length
  if (moved === 0) return "jyt"
  return moved === hosts.length ? "dedicated" : "both"
}

export type DedicatedServerStatus =
  | { plan: "shared"; server: null; checklist: [] }
  | {
      plan: "dedicated"
      server: {
        answering: boolean
        checked_at: string
        shop_on: ShopOn
        /** Null = not known: it does not answer, or is too old to say. */
        version: { commit: string; built_at: string | null } | null
        latest: { commit: string; built_at: string | null } | null
        update: UpdateState
        /** How the last nightly update ended. Null: none yet, or it was updated by hand since. */
        last_update: { result: ServerUpdate["result"]; at: string } | null
        last_heard_at: string | null
      }
      checklist: CheckItem[]
    }

/** Ask the server itself, briefly. Its answer's content is never read or passed on. */
export async function probeServer(apiUrl: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl(`${apiUrl.replace(/\/+$/, "")}/health`, {
      redirect: "manual",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    await res.body?.cancel().catch(() => undefined)
    return res.status === 200
  } catch {
    return false
  }
}

const short = (b: BuildInfo | null) => (b?.commit ? { commit: b.commit.slice(0, 7), built_at: b.built_at } : null)
const iso = (v: unknown): string | null => {
  const t = v ? new Date(v as any).getTime() : NaN
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** One read that may fail on its own: the item then says "Not checked". */
async function attempt<T>(container: MedusaContainer, what: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch (e: any) {
    ;(container.resolve(ContainerRegistrationKeys.LOGGER) as any)?.warn?.(
      `[dedicated-server] could not read ${what}: ${e?.message || e}`
    )
    return null
  }
}

async function readFacts(
  container: MedusaContainer,
  partnerId: string,
  instance: DedicatedInstance,
  probe: (apiUrl: string) => Promise<boolean>,
  now: Date
): Promise<{ facts: Facts; hosts: string[]; lastUpdate: ServerUpdate | null }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const link: any = container.resolve(JYT_LINK_MODULE)
  const graph = async (entity: string, fields: string[], filters: Record<string, unknown>) =>
    ((await query.graph({ entity, fields, filters })).data ?? []) as any[]

  const [answering, partner, row, account, producer_plan, open_makers, agreements, designs, warehouses, ship_from, balance] =
    await Promise.all([
      probe(instance.api_url),
      attempt(container, "the partner", async () =>
        (await graph("partners", ["id", "status", "handle", "storefront_domain", "custom_domain", "website_id"], { id: partnerId }))[0]
      ),
      attempt(container, "the server's report", async () => (await link.listLinkServers({ partner_id: partnerId }, { take: 1 }))[0]),
      attempt(container, "the link account", async () => (await link.listLinkAccounts({ partner_id: partnerId }, { take: 1 }))[0]),
      attempt(container, "the plan", () => partnerHasPlanFeature(container, partnerId, PLAN_FEATURE_PRODUCER)),
      attempt(container, "the makers", async () => {
        const ids = (await graph("partners", ["id"], { status: "active" })).map((p) => p.id).filter((id) => id !== partnerId)
        return (await openMakers(container as any, ids)).size
      }),
      attempt(container, "the maker agreements", async () =>
        (await link.listLinkMakerItems({ partner_id: partnerId, status: "active" }, { take: 1000, select: ["id"] })).length
      ),
      attempt(container, "the designs", () => graph("design", ["id", "inventory_items.id"], { owner_partner_id: partnerId })),
      attempt(container, "the warehouses", async () => {
        const ids = await partnerOwnLocationIds(container, partnerId)
        if (!ids.length) return { total: 0, complete: 0 }
        const rows = await graph("stock_location", ["id", "address.*"], { id: ids })
        return { total: ids.length, complete: rows.filter((l) => isDeliverable(l.address)).length }
      }),
      attempt(container, "the pickup address", async () => !!(await resolveLinkShipFrom(container, partnerId))),
      attempt(container, "the JYT balance", async () => {
        const s = await depositStatement(containerMakerOrderDeps(container), partnerId)
        return { house: s.deposit.house, waiting: s.waiting.length, available: s.deposit.available }
      }),
    ])

  const aliases = partner?.website_id
    ? ((await attempt(container, "the shop addresses", () => graph("website_domain", ["domain"], { website: { id: partner.website_id } }))) ?? [])
    : []
  const hosts = [
    ...new Set(
      [partner?.storefront_domain, partner?.custom_domain, ...aliases.map((d: any) => d.domain)]
        .filter((h): h is string => typeof h === "string" && !!h.trim())
        // `www.shop.example` and `shop.example` are one address to the lookup.
        .map((h) => h.trim().toLowerCase().replace(/^www\./, ""))
    ),
  ]

  const calls = (row?.last_calls ?? {}) as Facts["calls"]
  const words = [row?.reported_at, account?.network_reported_at, ...Object.values(calls).map((c) => c?.at)]
    .map(iso)
    .filter((x): x is string => !!x)
    .sort()
  const reportedAt = iso(row?.reported_at)
  const mine = linkInstances().filter((e) => e.audience === instance.audience)
  return {
    hosts,
    lastUpdate: row?.last_update ?? null,
    facts: {
      now,
      link_key: mine.length === 1 && mine[0].partner_id === partnerId,
      answering,
      partner_active: partner ? partner.status !== "inactive" : null,
      report: reportedAt
        ? {
            commit: row.commit ?? null,
            built_at: iso(row.built_at),
            link_version: row.link_version ?? null,
            sync: row.sync ?? {},
            maker_products: row.maker_products ?? null,
            reported_at: reportedAt,
          }
        : null,
      heard_at: words[words.length - 1] ?? null,
      calls,
      producer_plan,
      open_makers,
      agreements,
      designs: designs ? designs.length : null,
      designs_with_material: designs ? designs.filter((d) => (d.inventory_items ?? []).some((i: any) => i?.id)).length : null,
      warehouses,
      ship_from,
      payu_ready: ["PAYU_CLIENT_ID", "PAYU_CLIENT_SECRET", "PAYU_MERCHANT_ID"].every((k) => !!process.env[k]),
      balance,
    },
  }
}

export async function dedicatedServerStatus(
  container: MedusaContainer,
  partnerId: string,
  deps: { probe?: (apiUrl: string) => Promise<boolean>; latest?: () => Promise<BuildInfo | null>; now?: Date } = {}
): Promise<DedicatedServerStatus> {
  const instance = dedicatedInstanceFor(partnerId)
  if (!instance) return { plan: "shared", server: null, checklist: [] }

  const now = deps.now ?? new Date()
  const [{ facts, hosts, lastUpdate }, latest] = await Promise.all([
    readFacts(container, partnerId, instance, deps.probe ?? probeServer, now),
    (deps.latest ?? latestStoreImage)(),
  ])
  // A version is said only while the server answers AND said so itself lately.
  const report = facts.answering ? freshReport(facts) : null
  const running = report ? { commit: report.commit, built_at: report.built_at } : null
  return {
    plan: "dedicated",
    server: {
      answering: facts.answering,
      checked_at: now.toISOString(),
      shop_on: shopOn(instance, hosts),
      version: short(running),
      latest: short(latest),
      update: updateState(running, latest),
      last_update: lastUpdateShown(lastUpdate, facts.report?.commit ?? null),
      last_heard_at: facts.heard_at,
    },
    checklist: makeChecklist(facts),
  }
}
