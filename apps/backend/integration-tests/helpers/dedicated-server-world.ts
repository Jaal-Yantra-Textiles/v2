/**
 * Two sellers on dedicated servers and one on JYT, in one process that plays
 * both sides, plus a small web server standing in for (a) each dedicated
 * server's own /health and (b) the public image registry.
 */
import { generateKeyPairSync } from "node:crypto"
import http from "node:http"
import type { AddressInfo } from "node:net"

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "./create-admin-user"
import { ensureHouseStoreRegion } from "./ensure-house-store-region"
import { __resetLinkJtis } from "../../src/lib/jyt-link"
import { __resetServerReport } from "../../src/lib/jyt-server-report"
import { __resetStoreImage } from "../../src/lib/store-image"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"

export const OLD = { commit: "a".repeat(40), at: "2026-12-20T10:00:00Z" }
export const NEW = { commit: "b".repeat(40), at: "2026-12-28T10:00:00Z" }

const ENV_KEYS = [
  "JYT_INSTANCE_PROFILE", "JYT_DEDICATED_INSTANCES", "JYT_LINK_PRIVATE_KEY", "JYT_INSTANCE_AUDIENCE",
  "JYT_LINK_PARTNER_ID", "JYT_LINK_URL", "JYT_STORE_IMAGE_REGISTRY", "JYT_BUILD_COMMIT", "JYT_BUILD_TIME",
] as const
const SAVED = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))

export type Keys = { privateKey: string; publicKey: string }
export const keyPair = (): Keys => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  return {
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
  }
}

/** What the stand-in web server does next. */
export type Net = { health: (res: http.ServerResponse) => void; latest: typeof NEW | null; close: () => Promise<void>; url: string }
export async function startNet(): Promise<Net> {
  const net = { health: (res: http.ServerResponse) => res.end("OK"), latest: NEW } as unknown as Net
  const server = http.createServer((req, res) => {
    const url = req.url ?? ""
    const json = (body: unknown) => {
      res.setHeader("content-type", "application/json")
      res.end(JSON.stringify(body))
    }
    if (url === "/health") return net.health(res)
    if (url.startsWith("/token")) return json({ token: "anon" })
    if (url.endsWith("/manifests/store-stable-arm64") && net.latest) return json({ config: { digest: "sha256:cfg" } })
    if (url.endsWith("/blobs/sha256:cfg") && net.latest) {
      return json({ config: { Env: [`JYT_BUILD_COMMIT=${net.latest.commit}`, `JYT_BUILD_TIME=${net.latest.at}`] } })
    }
    res.statusCode = 404
    res.end()
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  net.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  net.close = () =>
    new Promise((r) => {
      server.closeAllConnections()
      server.close(() => r())
    })
  return net
}

export function resetDedicatedEnv() {
  for (const k of ENV_KEYS) {
    if (SAVED[k] === undefined) delete process.env[k]
    else process.env[k] = SAVED[k]
  }
  __resetLinkJtis()
  __resetServerReport()
  __resetStoreImage()
}

export async function dedicatedWorld(api: any, container: any, net: Net) {
  resetDedicatedEnv()
  await ensureHouseStoreRegion(container)
  await createAdminUser(container)
  const admin = await getAuthHeaders(api)

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `ded-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Shop ${unique}`, handle: `ded-${unique}`, admin: { email, first_name: "P", last_name: tag } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const id = res.data.partner.id as string
    await container.resolve(PARTNER_MODULE).updatePartners({ id, status: "active" })
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }
  const [seller, other, shared] = [await login("seller"), await login("other"), await login("shared")]
  const keys = { seller: keyPair(), other: keyPair() }
  const audience = { seller: `seller-${seller.id}.test`, other: `other-${other.id}.test` }

  const registry = (sellerOver: Record<string, unknown> = {}) => {
    process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
      { partner_id: seller.id, audience: audience.seller, api_url: net.url, instance_public_key: keys.seller.publicKey, ...sellerOver },
      { partner_id: other.id, audience: audience.other, api_url: net.url, instance_public_key: keys.other.publicKey },
    ])
  }
  registry()
  process.env.JYT_STORE_IMAGE_REGISTRY = net.url
  process.env.JYT_LINK_URL = api.defaults?.baseURL ?? process.env.JYT_LINK_URL

  /** From now on this process speaks as that dedicated server, running that build. */
  const speakAs = (who: "seller" | "other", build: typeof OLD | null = OLD) => {
    process.env.JYT_LINK_PRIVATE_KEY = keys[who].privateKey
    process.env.JYT_INSTANCE_AUDIENCE = audience[who]
    process.env.JYT_LINK_PARTNER_ID = (who === "seller" ? seller : other).id
    process.env.JYT_BUILD_COMMIT = build?.commit ?? ""
    process.env.JYT_BUILD_TIME = build?.at ?? ""
    __resetServerReport()
  }
  speakAs("seller")

  const status = async (who: { headers: any }) => (await api.get("/partners/me/instance/status", who.headers)).data
  const check = async (key: string) => (await status(seller)).checklist.find((i: any) => i.key === key)

  const producerPlan = async (partnerId: string) => {
    const plans: any = container.resolve(PARTNER_PLAN_MODULE)
    const tail = Math.random().toString(36).slice(2, 8)
    const plan = await plans.createPartnerPlans({
      name: `Producer ${tail}`, slug: `producer-${tail}`, price: 2000, currency_code: "inr", features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
  }
  const warehouse = async (partnerId: string, address?: Record<string, string>) => {
    const loc = await container.resolve(Modules.STOCK_LOCATION).createStockLocations({
      name: `Home ${partnerId.slice(-6)} ${Math.random().toString(36).slice(2, 6)}`,
      ...(address ? { address } : {}),
    })
    await container.resolve(ContainerRegistrationKeys.LINK).create([
      { [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: loc.id } },
    ])
    return loc.id as string
  }
  return { admin, seller, other, shared, keys, audience, registry, speakAs, status, check, producerPlan, warehouse }
}
