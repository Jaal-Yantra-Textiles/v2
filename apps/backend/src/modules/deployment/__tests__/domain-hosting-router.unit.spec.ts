import { pickRouterAccount } from "../providers/resolve-partner-provider"

/**
 * The three deployment accounts on prod (2026-12-27), settings names as stored.
 * Stores moved off Vercel (#2636): new partner domains must go to the
 * Cloudflare store router, not to Vercel's `storefront-shared`.
 */
const ROUTER = {
  id: "acct_router",
  provider: "cloudflare",
  status: "active",
  priority: 0,
  api_config: {
    account_id: "c",
    zone_id: "z",
    zone_name: "cicilabel.com",
    saas_fallback_origin: "mt.cicilabel.com",
    shared_worker_name: "jyt-sf-router",
  },
}
const VERCEL = {
  id: "acct_vercel",
  provider: "vercel",
  status: "inactive",
  api_config: { shared_project_id: "prj_x", shared_project_name: "storefront-shared" },
}
const NETLIFY = { id: "acct_netlify", provider: "netlify", status: "inactive", api_config: {} }

describe("pickRouterAccount", () => {
  it("picks the active Cloudflare router account and its worker", () => {
    expect(pickRouterAccount([NETLIFY, ROUTER, VERCEL])).toEqual({
      id: "acct_router",
      workerName: "jyt-sf-router",
    })
  })

  it("ignores the router when it is not active", () => {
    expect(pickRouterAccount([{ ...ROUTER, status: "inactive" }, VERCEL])).toBeNull()
  })

  it("ignores a Cloudflare account with no fallback origin (not the router)", () => {
    const { saas_fallback_origin, ...rest } = ROUTER.api_config
    expect(pickRouterAccount([{ ...ROUTER, api_config: rest }])).toBeNull()
  })

  it("ignores a Cloudflare account with no shared worker", () => {
    const { shared_worker_name, ...rest } = ROUTER.api_config
    expect(pickRouterAccount([{ ...ROUTER, api_config: rest }])).toBeNull()
  })

  it("never picks Vercel, even when it is the only account", () => {
    expect(pickRouterAccount([{ ...VERCEL, status: "active" }])).toBeNull()
  })

  it("prefers the higher-priority router when there are two", () => {
    const b = { ...ROUTER, id: "acct_b", priority: 5, api_config: { ...ROUTER.api_config, shared_worker_name: "router-b" } }
    expect(pickRouterAccount([ROUTER, b])?.workerName).toBe("router-b")
  })
})
