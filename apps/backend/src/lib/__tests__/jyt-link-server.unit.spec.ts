import { buildInfo, cleanBuildInfo } from "../build-info"
import { linkAreaOf, linkCallOutcome } from "../jyt-link-server"
import { __resetStoreImage, latestStoreImage, readStoreImage } from "../store-image"
import { LinkServerReportSchema } from "../../api/link/server/validators"

const COMMIT = "0123456789abcdef0123456789abcdef01234567"

describe("the build a process runs", () => {
  it("is read from the image, and null when the image does not say", () => {
    expect(buildInfo({ JYT_BUILD_COMMIT: COMMIT, JYT_BUILD_TIME: "2026-12-29T04:01:44Z" })).toEqual({
      commit: COMMIT,
      built_at: "2026-12-29T04:01:44.000Z",
    })
    expect(buildInfo({ JYT_BUILD_COMMIT: "", JYT_BUILD_TIME: "" })).toEqual({ commit: null, built_at: null })
    expect(buildInfo({})).toEqual({ commit: null, built_at: null })
  })
  it("anything that is not a commit or a date is dropped", () => {
    expect(cleanBuildInfo({ commit: "ghcr.io/x@sha256:aa", built_at: "yesterday" })).toEqual({ commit: null, built_at: null })
    expect(cleanBuildInfo({ commit: 12, built_at: {} })).toEqual({ commit: null, built_at: null })
  })
})

describe("what a server may say", () => {
  const ok = { commit: COMMIT, built_at: "2026-12-29T04:01:44.000Z", link_version: 1, sync: { production: "ok" }, maker_products: 0 }
  it("takes a report, with or without a known build", () => {
    expect(LinkServerReportSchema.safeParse(ok).success).toBe(true)
    expect(LinkServerReportSchema.safeParse({ ...ok, commit: null, built_at: null }).success).toBe(true)
  })
  it.each([
    ["a partner id", { ...ok, partner_id: "someone_else" }],
    ["markup as a commit", { ...ok, commit: "<b>x</b>" }],
    ["an error text in a part", { ...ok, sync: { production: "connect ECONNREFUSED 10.0.0.1" } }],
    ["a part we do not know", { ...ok, sync: { secrets: "ok" } }],
    ["a version of 0", { ...ok, link_version: 0 }],
    ["a bad date", { ...ok, built_at: "soon" }],
  ])("refuses %s", (_w, body) => expect(LinkServerReportSchema.safeParse(body).success).toBe(false))
})

describe("which calls count, and how they ended", () => {
  it.each([
    ["POST", "/link/shipping/book", "couriers"],
    ["POST", "/link/shipping/rates", null],
    ["POST", "/link/production/bills/b_1/pay", "payments"],
    ["POST", "/link/payu/session", "payments"],
    ["POST", "/link/production/estimate-requests", "production"],
    ["POST", "/link/production/estimate-requests/r_1/accept", "production"],
    ["POST", "/link/maker-orders", "maker_orders"],
    ["GET", "/link/maker-orders/x", null],
    ["GET", "/link/production/status?limit=200", "updates"],
    ["POST", "/link/production/status", null],
    ["POST", "/link/server", null],
  ])("%s %s → %s", (method, url, area) => expect(linkAreaOf(method, url)).toBe(area))
  it("a repeat or a missing thing says nothing about whether it works", () => {
    expect([200, 201, 400, 500, 401, 404, 409].map(linkCallOutcome)).toEqual([true, true, false, false, null, null, null])
  })
})

describe("the newest image for dedicated servers", () => {
  const ARM = "sha256:" + "a".repeat(64)
  const CFG = "sha256:" + "c".repeat(64)
  const registry = (env: string[]) => async (url: string) => {
    if (url.includes("/token?")) return { token: "anon" }
    if (url.endsWith("/manifests/store-stable-arm64"))
      return { manifests: [{ digest: "sha256:x", platform: { architecture: "unknown" } }, { digest: ARM, platform: { architecture: "arm64" } }] }
    if (url.endsWith(ARM)) return { config: { digest: CFG } }
    if (url.endsWith(CFG)) return { config: { Env: env } }
    throw new Error(`404 ${url}`)
  }
  beforeEach(__resetStoreImage)

  it("reads the build out of the image itself", async () => {
    const env = ["PATH=/bin", `JYT_BUILD_COMMIT=${COMMIT}`, "JYT_BUILD_TIME=2026-12-29T04:01:44Z"]
    expect(await readStoreImage(registry(env))).toEqual({ commit: COMMIT, built_at: "2026-12-29T04:01:44.000Z" })
  })
  it("an image that does not say is not known, not guessed", async () => {
    expect(await readStoreImage(registry(["PATH=/bin"]))).toBeNull()
  })
  it("no tag yet or registry down: null, and asked again after a minute, not on every page view", async () => {
    const get = jest.fn(async () => { throw new Error("404") })
    expect(await latestStoreImage(get as any, 0)).toBeNull()
    expect(await latestStoreImage(get as any, 30_000)).toBeNull()
    expect(get).toHaveBeenCalledTimes(1)
    await latestStoreImage(get as any, 61_000)
    expect(get).toHaveBeenCalledTimes(2)
  })
})
