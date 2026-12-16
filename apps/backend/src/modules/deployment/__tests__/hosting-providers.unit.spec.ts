import {
  sanitizeProjectName,
  isApexDomain,
  dnsHostLabel,
  cnameInstruction,
} from "../providers/types"
import {
  partnerHostingProviderName,
  partnerProjectRef,
} from "../providers/resolve-partner-provider"
import {
  createHostingProvider,
  hostingProviderForAccount,
  resolveAccountCredentials,
  type DeploymentApiConfig,
} from "../providers/registry"
import { VercelHostingProvider } from "../providers/vercel-provider"
import { CloudflareWorkersProvider } from "../providers/cloudflare-workers-provider"
import type { EncryptedData } from "../../encryption/service"

const enc = (s: string): EncryptedData => ({
  encrypted: s,
  iv: "iv",
  authTag: "tag",
  keyVersion: 1,
})

// Fake decryptor: round-trips the fake `enc()` above.
const decryptor = { decrypt: (d: EncryptedData) => d.encrypted }

describe("sanitizeProjectName", () => {
  it("lowercases, replaces unsafe chars, collapses/trims dashes", () => {
    expect(sanitizeProjectName("Storefront For ACME Ltd.")).toBe("storefront-for-acme-ltd")
    expect(sanitizeProjectName("--weird__name!!")).toBe("weird-name")
  })
  it("caps length at 58 (Cloudflare Pages ceiling)", () => {
    expect(sanitizeProjectName("a".repeat(80)).length).toBe(58)
  })
})

describe("resolveAccountCredentials", () => {
  it("decrypts token_encrypted with the decryptor", () => {
    const cfg: DeploymentApiConfig = { token_encrypted: enc("secret-tok"), team_id: "team_1" }
    const creds = resolveAccountCredentials(cfg, decryptor)
    expect(creds).toEqual({ token: "secret-tok", teamId: "team_1", accountId: undefined })
  })
  it("tolerates a plaintext token fallback (local/dev)", () => {
    const creds = resolveAccountCredentials({ token: "plain", account_id: "acc_1" }, undefined)
    expect(creds).toEqual({ token: "plain", teamId: undefined, accountId: "acc_1" })
  })
  it("throws when encrypted but no decryptor", () => {
    expect(() => resolveAccountCredentials({ token_encrypted: enc("x") })).toThrow(/no decryptor/)
  })
  it("throws when there is no token at all", () => {
    expect(() => resolveAccountCredentials({ team_id: "t" })).toThrow(/no token/)
  })
})

describe("createHostingProvider", () => {
  it("builds a Vercel provider", () => {
    const p = createHostingProvider("vercel", { token: "t" })
    expect(p).toBeInstanceOf(VercelHostingProvider)
    expect(p.provider).toBe("vercel")
  })
  it("builds a Cloudflare Pages provider", () => {
    const p = createHostingProvider("cloudflare", { token: "t", accountId: "acc" })
    expect(p).toBeInstanceOf(CloudflareWorkersProvider)
    expect(p.provider).toBe("cloudflare")
  })
  it("builds Netlify + Render providers (S5)", () => {
    expect(
      createHostingProvider("netlify", { token: "t", accountId: "a", extra: { github_installation_id: "1" } })
        .provider
    ).toBe("netlify")
    expect(
      createHostingProvider("render", { token: "t", extra: { owner_id: "tea_1" } }).provider
    ).toBe("render")
  })
  it("throws for an unknown provider", () => {
    expect(() => createHostingProvider("fly" as any, { token: "t" })).toThrow(/Unknown hosting provider/)
  })
})

describe("provider constructors validate creds", () => {
  it("Vercel requires a token", () => {
    expect(() => new VercelHostingProvider({ token: "" })).toThrow(/token/)
  })
  it("Cloudflare requires token + accountId", () => {
    expect(() => new CloudflareWorkersProvider({ token: "t" })).toThrow(/accountId/)
    expect(() => new CloudflareWorkersProvider({ token: "", accountId: "a" })).toThrow(/token/)
  })
})

describe("dnsTarget", () => {
  it("Vercel points at the generic CNAME", () => {
    const p = new VercelHostingProvider({ token: "t" })
    expect(p.dnsTarget({ id: "prj", name: "prj" })).toBe("cname.vercel-dns.com")
  })
  it("Cloudflare Workers points at <project>.<accountId>.workers.dev, preferring the API originHost", () => {
    const p = new CloudflareWorkersProvider({ token: "t", accountId: "a" })
    expect(p.dnsTarget({ id: "shop", name: "shop" })).toBe("shop.a.workers.dev")
    expect(p.dnsTarget({ id: "shop", name: "shop", originHost: "custom.workers.dev" })).toBe(
      "custom.workers.dev"
    )
  })
})

describe("DNS instruction helpers", () => {
  it("isApexDomain distinguishes apex from subdomains", () => {
    expect(isApexDomain("example.com")).toBe(true)
    expect(isApexDomain("shop.example.com")).toBe(false)
    expect(isApexDomain("www.example.com")).toBe(false)
  })
  it("dnsHostLabel yields @ for apex, else the subdomain part", () => {
    expect(dnsHostLabel("example.com")).toBe("@")
    expect(dnsHostLabel("shop.example.com")).toBe("shop")
    expect(dnsHostLabel("a.b.example.com")).toBe("a.b")
  })
  it("cnameInstruction builds a CNAME record for the host label", () => {
    expect(cnameInstruction("shop.example.com", "foo.pages.dev")).toEqual({
      type: "CNAME",
      host: "shop",
      value: "foo.pages.dev",
    })
  })
})

describe("resolve-partner-provider selection (pure)", () => {
  it("defaults to vercel for pre-#884 partners, honours hosting_provider when set", () => {
    expect(partnerHostingProviderName({})).toBe("vercel")
    expect(partnerHostingProviderName({ vercel_project_id: "prj_1" })).toBe("vercel")
    expect(partnerHostingProviderName({ hosting_provider: "cloudflare" })).toBe("cloudflare")
    expect(partnerHostingProviderName({ metadata: { hosting_provider: "render" } })).toBe("render")
    expect(partnerHostingProviderName({ hosting_provider: "bogus" })).toBe("vercel")
  })
  it("picks the project id for Vercel and the project name for Cloudflare Pages", () => {
    const partner = {
      vercel_project_id: "prj_abc",
      vercel_project_name: "storefront-acme",
    }
    expect(partnerProjectRef(partner, "vercel")).toBe("prj_abc")
    expect(partnerProjectRef(partner, "cloudflare")).toBe("storefront-acme")
  })
  it("falls back to metadata for legacy records", () => {
    expect(
      partnerProjectRef({ metadata: { vercel_project_id: "prj_meta" } }, "vercel")
    ).toBe("prj_meta")
  })
})

describe("hostingProviderForAccount", () => {
  it("resolves creds and builds the matching provider", () => {
    const p = hostingProviderForAccount(
      { provider: "cloudflare", api_config: { token_encrypted: enc("cf-tok"), account_id: "acc_9" } },
      decryptor
    )
    expect(p).toBeInstanceOf(CloudflareWorkersProvider)
  })
})

// ─── S5 providers: Netlify + Render ──────────────────────────────────────────

import { NetlifyProvider } from "../providers/netlify-provider"
import { RenderProvider } from "../providers/render-provider"

describe("resolveAccountCredentials — extra passthrough (S5)", () => {
  it("carries provider-specific non-secret config into `extra`", () => {
    const creds = resolveAccountCredentials(
      {
        token_encrypted: enc("nf-tok"),
        account_id: "acct_1",
        github_installation_id: "999",
        github_repo_id: 12345,
        region: "oregon",
      } as DeploymentApiConfig,
      decryptor
    )
    expect(creds.token).toBe("nf-tok")
    expect(creds.accountId).toBe("acct_1")
    expect(creds.extra).toEqual({
      github_installation_id: "999",
      github_repo_id: "12345",
      region: "oregon",
    })
  })
})

describe("NetlifyProvider", () => {
  const p = new NetlifyProvider({
    token: "nf",
    accountId: "acct_1",
    extra: { github_installation_id: "42" },
  })
  it("has provider name netlify", () => expect(p.provider).toBe("netlify"))
  it("dnsTarget prefers originHost, else <name>.netlify.app", () => {
    expect(p.dnsTarget({ id: "s1", name: "Storefront ACME" })).toBe("storefront-acme.netlify.app")
    expect(p.dnsTarget({ id: "s1", name: "x", originHost: "custom.netlify.app" })).toBe(
      "custom.netlify.app"
    )
  })
  it("requires a token", () => {
    expect(() => new NetlifyProvider({ token: "" } as any)).toThrow(/requires a token/)
  })
  it("createProject requires github_installation_id", async () => {
    const noInstall = new NetlifyProvider({ token: "nf", accountId: "a" })
    await expect(
      noInstall.createProject({ name: "s", gitRepo: "o/r" })
    ).rejects.toThrow(/github_installation_id/)
  })
  it("is built by createHostingProvider('netlify')", () => {
    expect(createHostingProvider("netlify", { token: "t", accountId: "a", extra: { github_installation_id: "1" } }))
      .toBeInstanceOf(NetlifyProvider)
  })
})

describe("RenderProvider", () => {
  const p = new RenderProvider({ token: "rd", extra: { owner_id: "tea_1" } })
  it("has provider name render", () => expect(p.provider).toBe("render"))
  it("dnsTarget prefers originHost, else <name>.onrender.com", () => {
    expect(p.dnsTarget({ id: "s1", name: "Shop One" })).toBe("shop-one.onrender.com")
    expect(p.dnsTarget({ id: "s1", name: "x", originHost: "svc.onrender.com" })).toBe(
      "svc.onrender.com"
    )
  })
  it("createProject requires owner_id", async () => {
    const noOwner = new RenderProvider({ token: "rd" })
    await expect(noOwner.createProject({ name: "s", gitRepo: "o/r" })).rejects.toThrow(/owner_id/)
  })
  it("is built by createHostingProvider('render')", () => {
    expect(createHostingProvider("render", { token: "t", extra: { owner_id: "tea_1" } }))
      .toBeInstanceOf(RenderProvider)
  })
})

// #345 teardown: every adapter can delete its project/site via the provider API,
// so `DELETE /partners/storefront` fully auto-cleans (no dashboard step). A 404
// is treated as already-deleted; any other non-2xx throws.
describe("deleteProject (teardown)", () => {
  const realFetch = global.fetch
  let calls: Array<{ url: string; method?: string }>
  const mockFetch = (status: number) => {
    calls = []
    global.fetch = ((url: any, init: any) => {
      calls.push({ url: String(url), method: init?.method })
      return Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        text: () => Promise.resolve(status >= 400 ? "boom" : ""),
      } as any)
    }) as any
  }
  afterEach(() => {
    global.fetch = realFetch
  })

  const providers = (): Array<[string, { deleteProject?: (id: string) => Promise<void> }]> => [
    ["vercel", new VercelHostingProvider({ token: "v", teamId: "team_1" })],
    ["cloudflare", new CloudflareWorkersProvider({ token: "c", accountId: "acct_1" })],
    ["netlify", new NetlifyProvider({ token: "n", accountId: "a", extra: { github_installation_id: "1" } })],
    ["render", new RenderProvider({ token: "r", extra: { owner_id: "tea_1" } })],
  ]

  it("issues a DELETE and resolves on 200", async () => {
    for (const [name, p] of providers()) {
      mockFetch(200)
      await expect(p.deleteProject!("proj_1")).resolves.toBeUndefined()
      expect(calls[0]?.method).toBe("DELETE")
      expect(calls[0]?.url).toContain("proj_1")
      expect(name).toBeTruthy()
    }
  })

  it("treats 404 as already-deleted (no throw)", async () => {
    for (const [, p] of providers()) {
      mockFetch(404)
      await expect(p.deleteProject!("proj_1")).resolves.toBeUndefined()
    }
  })

  it("throws on other failures (e.g. 500)", async () => {
    for (const [, p] of providers()) {
      mockFetch(500)
      await expect(p.deleteProject!("proj_1")).rejects.toThrow(/deleteProject failed \(500\)/)
    }
  })
})

// Router mode (jyt#2636): with a SaaS fallback origin configured, an IN-ZONE
// host (<shop>.cicilabel.com) is attached as a proxied CNAME to the fallback
// origin + a scoped Worker Route to the shared router — zone permissions only,
// never the account-level Workers Custom Domains API.
describe("CloudflareWorkersProvider — router mode", () => {
  const realFetch = global.fetch
  type Rec = { id: string; type: string; name: string; content: string; proxied?: boolean }
  let dns: Rec[]
  let routes: Array<{ id: string; pattern: string; script: string }>
  let customHostnames: Array<{ id: string; hostname: string; status: string }>
  let calls: Array<{ method: string; url: string }>
  let n = 0

  const ok = (result: any) =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ success: true, result }), text: () => Promise.resolve("") } as any)

  beforeEach(() => {
    dns = []
    routes = []
    customHostnames = []
    calls = []
    global.fetch = ((url: any, init: any = {}) => {
      const u = new URL(String(url))
      const method = (init.method || "GET").toUpperCase()
      const body = init.body ? JSON.parse(init.body) : null
      calls.push({ method, url: u.pathname })
      const p = u.pathname.replace("/client/v4/zones/zone_1", "")
      if (p === "/dns_records" && method === "GET")
        return ok(dns.filter((r) => r.name === u.searchParams.get("name")))
      if (p === "/dns_records" && method === "POST") {
        const r = { id: `dns_${++n}`, ...body }
        dns.push(r)
        return ok(r)
      }
      if (p.startsWith("/dns_records/") && method === "DELETE") {
        dns = dns.filter((r) => r.id !== p.split("/").pop())
        return ok({})
      }
      if (p === "/workers/routes" && method === "GET") return ok(routes)
      if (p === "/workers/routes" && method === "POST") {
        const r = { id: `rt_${++n}`, ...body }
        routes.push(r)
        return ok(r)
      }
      if (p.startsWith("/workers/routes/") && method === "DELETE") {
        routes = routes.filter((r) => r.id !== p.split("/").pop())
        return ok({})
      }
      if (p === "/custom_hostnames" && method === "GET")
        return ok(customHostnames.filter((c) => c.hostname === u.searchParams.get("hostname")))
      if (p === "/custom_hostnames" && method === "POST") {
        const c = { id: `ch_${++n}`, hostname: body.hostname, status: "pending" }
        customHostnames.push(c)
        return ok(c)
      }
      // Anything account-level (workers/domains, subdomain) is forbidden to a
      // zone-scoped token: answer like Cloudflare does.
      return Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ success: false, errors: [{ code: 10000, message: "Authentication error" }] }), text: () => Promise.resolve("") } as any)
    }) as any
  })
  afterEach(() => {
    global.fetch = realFetch
  })

  const provider = (fallback: string | null = "mt.cicilabel.com") =>
    new CloudflareWorkersProvider({
      token: "t",
      accountId: "acct_1",
      extra: { zone_id: "zone_1", zone_name: "cicilabel.com", ...(fallback ? { saas_fallback_origin: fallback } : {}) },
    })

  it("attaches an in-zone host as a proxied CNAME + route to the router", async () => {
    const d = await provider().addDomain("jyt-sf-router", "newshop.cicilabel.com")
    expect(d).toMatchObject({ name: "newshop.cicilabel.com", verified: true })
    expect(d.error).toBeUndefined()
    expect(dns).toEqual([
      expect.objectContaining({ type: "CNAME", name: "newshop.cicilabel.com", content: "mt.cicilabel.com", proxied: true }),
    ])
    expect(routes).toEqual([expect.objectContaining({ pattern: "newshop.cicilabel.com/*", script: "jyt-sf-router" })])
    expect(calls.some((c) => c.url.includes("/workers/domains"))).toBe(false)
  })

  it("is idempotent: a second attach adds nothing", async () => {
    const p = provider()
    await p.addDomain("jyt-sf-router", "newshop.cicilabel.com")
    await p.addDomain("jyt-sf-router", "newshop.cicilabel.com")
    expect(dns).toHaveLength(1)
    expect(routes).toHaveLength(1)
  })

  it("refuses to take over a host that already has someone else's record", async () => {
    dns.push({ id: "dns_x", type: "CNAME", name: "taken.cicilabel.com", content: "cname.vercel-dns.com", proxied: false })
    const d = await provider().addDomain("jyt-sf-router", "taken.cicilabel.com")
    expect(d.verified).toBe(false)
    expect(d.error).toMatch(/already has a CNAME record \(cname\.vercel-dns\.com\)/)
    expect(dns).toHaveLength(1)
    expect(dns[0].content).toBe("cname.vercel-dns.com")
    expect(routes).toHaveLength(0)
  })

  it("still attaches a partner-owned domain as a SaaS custom hostname", async () => {
    const d = await provider().addDomain("jyt-sf-router", "partnershop.in")
    expect(customHostnames.map((c) => c.hostname)).toEqual(["partnershop.in"])
    expect(routes).toEqual([expect.objectContaining({ pattern: "partnershop.in/*", script: "jyt-sf-router" })])
    expect(dns).toHaveLength(0)
    expect(d.verified).toBe(false) // pending until the partner's CNAME validates
  })

  it("reads the router worker from the zone's routes when the token cannot list account Workers", async () => {
    const p = provider()
    await expect(p.getProject("jyt-sf-router")).rejects.toThrow(/\(404\)/)
    await p.addDomain("jyt-sf-router", "newshop.cicilabel.com")
    await expect(p.getProject("jyt-sf-router")).resolves.toMatchObject({ id: "jyt-sf-router", name: "jyt-sf-router" })
  })

  it("still surfaces a 403 when no fallback origin is configured", async () => {
    await expect(provider(null).getProject("jyt-sf-router")).rejects.toThrow(/\(403\)/)
  })

  it("verifies an in-zone host by its route, not the Workers Domains API", async () => {
    const p = provider()
    expect((await p.verifyDomain("jyt-sf-router", "newshop.cicilabel.com")).verified).toBe(false)
    await p.addDomain("jyt-sf-router", "newshop.cicilabel.com")
    expect((await p.verifyDomain("jyt-sf-router", "newshop.cicilabel.com")).verified).toBe(true)
  })

  it("removes only our CNAME and the route", async () => {
    const p = provider()
    await p.addDomain("jyt-sf-router", "newshop.cicilabel.com")
    dns.push({ id: "dns_txt", type: "TXT", name: "newshop.cicilabel.com", content: "keep-me" })
    await p.removeDomain("jyt-sf-router", "newshop.cicilabel.com")
    expect(routes).toHaveLength(0)
    expect(dns.map((r) => r.id)).toEqual(["dns_txt"])
  })

  it("without a fallback origin keeps the Workers Custom Domains path", async () => {
    const d = await provider(null).addDomain("some-worker", "newshop.cicilabel.com")
    expect(calls.some((c) => c.method === "PUT" && c.url.includes("/workers/domains"))).toBe(true)
    expect(d.verified).toBe(false)
    expect(dns).toHaveLength(0)
  })
})
