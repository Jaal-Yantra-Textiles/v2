import {
  buildResetUrl,
  cleanStoreHost,
  customerResetOrigin,
  ownStoreOrigin,
  resolveCustomerResetOrigin,
} from "../customer-reset-link"

/**
 * A customer's reset link goes back to the store they asked from.
 *
 * The rule these pin down: the host in the request only SELECTS a store we
 * already know. It is never written into the link, so a made-up host cannot
 * put the reset token on somebody else's website.
 */

const MAIN = "https://cicilabel.com"
const ROOT = "cicilabel.com"

/** A fake `query.graph` over a tiny partner table. Records every call. */
const fakeContainer = (partners: any[], opts: { fail?: boolean } = {}) => {
  const calls: any[] = []
  const query = {
    graph: async (cfg: any) => {
      calls.push(cfg)
      if (opts.fail) throw new Error("db down")
      if (cfg.entity !== "partners") return { data: [] }
      const f = cfg.filters ?? {}
      const data = partners.filter((p) =>
        Object.entries(f).every(([k, v]) =>
          Array.isArray(v) ? v.includes(p[k]) : p[k] === v
        )
      )
      return { data }
    },
  }
  return {
    calls,
    container: {
      resolve: (key: string) => (key === "query" ? query : { warn: () => {} }),
    },
  }
}

const provisioned = {
  id: "partner_a",
  name: "Hill Weavers",
  handle: "hillweavers",
  storefront_domain: "hillweavers.cicilabel.com",
  custom_domain: null,
  custom_domain_verified: false,
}
const ownDomain = {
  id: "partner_b",
  name: "Loom House",
  handle: "loomhouse",
  storefront_domain: "loomhouse.cicilabel.com",
  custom_domain: "loomhouse.example",
  custom_domain_verified: true,
}

describe("cleanStoreHost: only a bare hostname gets through", () => {
  it("accepts a hostname, lowercases it and drops the port", () => {
    expect(cleanStoreHost("Shop.Example.com")).toBe("shop.example.com")
    expect(cleanStoreHost("shop.example.com:8000")).toBe("shop.example.com")
  })

  it("refuses anything that is more than a hostname", () => {
    for (const bad of [
      "https://evil.example",
      "evil.example/reset-password",
      "evil.example?x=1",
      "user@evil.example",
      "evil.example#frag",
      "evil example.com",
      "evil.example\\@cicilabel.com",
      "localhost",
      "",
      "   ",
      null,
      undefined,
      42,
      { host: "evil.example" },
      "a".repeat(300) + ".com",
    ]) {
      expect(cleanStoreHost(bad)).toBeNull()
    }
  })
})

describe("customerResetOrigin: a known store's address on OUR domain, else the main store", () => {
  it("uses the partner's provisioned address", () => {
    expect(customerResetOrigin({ store: provisioned, mainOrigin: MAIN, rootDomain: ROOT })).toEqual({
      origin: "https://hillweavers.cicilabel.com",
      source: "partner",
      store_name: "Hill Weavers",
    })
  })

  it("custom domain present, verified or not: the link is on our subdomain, never on theirs", () => {
    // The takeover this blocks: a partner who holds the DNS of their own
    // domain names their store for ANY customer's email and reads the token.
    for (const verified of [true, false]) {
      // A full partner row, as the database returns it: the custom-domain
      // columns are there and must be ignored.
      const row = { ...ownDomain, custom_domain_verified: verified }
      const res = customerResetOrigin({ store: row, mainOrigin: MAIN, rootDomain: ROOT })
      expect(res.origin).toBe("https://loomhouse.cicilabel.com")
      expect(res.origin).not.toContain("loomhouse.example")
    }
  })

  it("subdomain not on our domain: main store", () => {
    for (const storefront_domain of [
      "loomhouse.example", // a custom domain that ended up in the column
      "shop.loomhouse.example",
      "cicilabel.com.evil.example", // our name as a prefix, not the suffix
      "evilcicilabel.com", // suffix match without the dot
      "a.b.cicilabel.com", // deeper than provisioning ever writes
      "cicilabel.com", // the bare root is the main store, not a partner's
      "localhost", // the dev bypass value
      "https://x.cicilabel.com/y",
      "",
      null,
    ]) {
      expect(
        customerResetOrigin({
          store: { name: "X", storefront_domain },
          mainOrigin: MAIN,
          rootDomain: ROOT,
        })
      ).toEqual({ origin: MAIN, source: "main", store_name: null })
    }
  })

  it("follows the configured root domain, and trusts nothing when it is unusable", () => {
    const store = { name: "X", storefront_domain: "x.shops.example" }
    expect(ownStoreOrigin(store, "shops.example")).toBe("https://x.shops.example")
    expect(ownStoreOrigin(store, "cicilabel.com")).toBeNull()
    expect(ownStoreOrigin(store, "")).toBeNull()
  })

  it("falls back to the main store with no store", () => {
    expect(customerResetOrigin({ store: null, mainOrigin: `${MAIN}/`, rootDomain: ROOT })).toEqual({
      origin: MAIN,
      source: "main",
      store_name: null,
    })
  })
})

describe("resolveCustomerResetOrigin: the request's host only selects a known store", () => {
  const prev = { STORE_URL: process.env.STORE_URL, ROOT_DOMAIN: process.env.ROOT_DOMAIN }
  beforeEach(() => {
    delete process.env.STORE_URL
    delete process.env.ROOT_DOMAIN
  })
  afterAll(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })

  it("partner store: the link goes to that store", async () => {
    const { container } = fakeContainer([provisioned, ownDomain])
    const res = await resolveCustomerResetOrigin(container, {
      store_host: "hillweavers.cicilabel.com",
    })
    expect(res).toEqual({
      origin: "https://hillweavers.cicilabel.com",
      source: "partner",
      store_name: "Hill Weavers",
    })
  })

  it("partner store asked on its custom domain: the link is on our subdomain for that store", async () => {
    const { container, calls } = fakeContainer([provisioned, ownDomain])
    const res = await resolveCustomerResetOrigin(container, {
      store_host: "WWW.loomhouse.example:443",
    })
    expect(res.origin).toBe("https://loomhouse.cicilabel.com")
    expect(res.source).toBe("partner")
    // The custom domain is not even read for the link.
    for (const c of calls) expect(c.fields.join(",")).not.toContain("custom_domain")
  })

  it("a store whose saved address is not on our domain gets the main store", async () => {
    const { container } = fakeContainer([
      { ...ownDomain, storefront_domain: "loomhouse.example" },
    ])
    const res = await resolveCustomerResetOrigin(container, {
      store_host: "loomhouse.example",
    })
    expect(res).toEqual({ origin: MAIN, source: "main", store_name: null })
  })

  it("main store: no host, or the main store's own host, gets the main store", async () => {
    const { container } = fakeContainer([provisioned, ownDomain])
    expect((await resolveCustomerResetOrigin(container, {})).origin).toBe(MAIN)
    expect((await resolveCustomerResetOrigin(container, null)).origin).toBe(MAIN)
    expect(
      (await resolveCustomerResetOrigin(container, { store_host: "cicilabel.com" })).origin
    ).toBe(MAIN)
  })

  it("main store follows STORE_URL when it is set", async () => {
    process.env.STORE_URL = "http://localhost:8000"
    const { container } = fakeContainer([])
    expect((await resolveCustomerResetOrigin(container, {})).origin).toBe(
      "http://localhost:8000"
    )
  })

  it("unknown address: falls back to the main store and never appears in the link", async () => {
    const { container } = fakeContainer([provisioned, ownDomain])
    const res = await resolveCustomerResetOrigin(container, {
      store_host: "evil.example",
    })
    expect(res).toEqual({ origin: MAIN, source: "main", store_name: null })
    expect(buildResetUrl(res.origin, "tok", "a@b.co")).not.toContain("evil")
  })

  it("a value that is not a hostname is not even looked up", async () => {
    const { container, calls } = fakeContainer([provisioned])
    const res = await resolveCustomerResetOrigin(container, {
      store_host: "https://evil.example/reset-password?x=",
    })
    expect(res.origin).toBe(MAIN)
    expect(calls).toHaveLength(0)
  })

  it("a look-alike of a partner's handle selects that partner's saved address only", async () => {
    // `hillweavers.evil.example` matches the handle-subdomain path of the
    // shared lookup. That is fine ONLY because the link is built from the
    // partner row, never from the host that was sent.
    const { container } = fakeContainer([provisioned])
    const res = await resolveCustomerResetOrigin(container, {
      store_host: "hillweavers.evil.example",
    })
    expect(res.origin).toBe("https://hillweavers.cicilabel.com")
    expect(res.origin).not.toContain("evil")
  })

  it("two partners answering to one host: main store, not whichever sorted first", async () => {
    const twin = { ...provisioned, id: "partner_c", name: "Twin" }
    const { container } = fakeContainer([provisioned, twin])
    const res = await resolveCustomerResetOrigin(container, {
      store_host: "hillweavers.cicilabel.com",
    })
    expect(res.source).toBe("main")
  })

  it("a failed lookup still gives a link (main store)", async () => {
    const { container } = fakeContainer([provisioned], { fail: true })
    const res = await resolveCustomerResetOrigin(container, {
      store_host: "hillweavers.cicilabel.com",
    })
    expect(res.origin).toBe(MAIN)
  })
})

describe("buildResetUrl", () => {
  it("lands on /reset-password with the token and email encoded", () => {
    expect(buildResetUrl("https://loomhouse.example/", "a.b-c_d", "first+tag@example.com")).toBe(
      "https://loomhouse.example/reset-password?token=a.b-c_d&email=first%2Btag%40example.com"
    )
  })
})
