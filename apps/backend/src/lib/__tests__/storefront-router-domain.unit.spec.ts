import { describeRouterDomain, type DnsLookup } from "../storefront-router-domain"

/** Fake DNS from a table: host → { cname?, a? }. */
const fakeDns = (table: Record<string, { cname?: string[]; a?: string[] }>): DnsLookup => ({
  cname: async (h) => table[h]?.cname ?? [],
  a: async (h) => table[h]?.a ?? [],
})

// Shapes as read live on 2026-12-24.
const CF = ["172.67.135.157", "104.21.26.74"]

describe("store router domain status (#2636)", () => {
  it("a moved partner domain with both records right is active, with the router's records", async () => {
    const s = await describeRouterDomain(
      ["www.aurumkashmir.com", "aurumkashmir.com"],
      fakeDns({
        "www.aurumkashmir.com": { cname: ["mt.cicilabel.com."], a: CF },
        "aurumkashmir.com": { a: ["161.33.87.30"] },
      })
    )
    expect(s).toEqual({
      managed_by_jyt: false,
      misconfigured: false,
      configuredBy: "CNAME",
      dnsRecords: [
        { type: "CNAME", host: "www", value: "mt.cicilabel.com" },
        { type: "A", host: "@", value: "161.33.87.30" },
      ],
    })
  })

  it("www on the router but the bare domain not yet moved: pending, and says what to set", async () => {
    const s = await describeRouterDomain(
      ["www.devnathloom.in", "devnathloom.in"],
      fakeDns({
        "www.devnathloom.in": { cname: ["mt.cicilabel.com"] },
        "devnathloom.in": { a: ["76.76.21.21"] },
      })
    )
    expect(s?.misconfigured).toBe(true)
    expect(s?.dnsRecords).toContainEqual({ type: "A", host: "@", value: "161.33.87.30" })
  })

  it("a domain in a zone JYT runs (sila.you) needs nothing from the partner", async () => {
    const s = await describeRouterDomain(
      ["sila.you", "www.sila.you"],
      fakeDns({ "sila.you": { a: ["172.67.130.241"] }, "www.sila.you": { a: ["172.67.130.241"] } })
    )
    expect(s).toEqual({ managed_by_jyt: true, misconfigured: false, configuredBy: null, dnsRecords: [] })
  })

  it("a store still on Vercel, or a domain not pointed anywhere yet, is left to the hosting provider", async () => {
    expect(
      await describeRouterDomain(
        ["tangaliyahouse.com", "www.tangaliyahouse.com"],
        fakeDns({
          "tangaliyahouse.com": { a: ["216.198.79.1"] },
          "www.tangaliyahouse.com": { cname: ["e63093682318c0dc.vercel-dns-017.com."] },
        })
      )
    ).toBeNull()
    expect(await describeRouterDomain(["shop.example.com", null], fakeDns({}))).toBeNull()
    expect(await describeRouterDomain([], fakeDns({}))).toBeNull()
  })

  it("a lookalike origin does not count as the router", async () => {
    expect(
      await describeRouterDomain(
        ["www.example.com"],
        fakeDns({ "www.example.com": { cname: ["mt.cicilabel.com.evil.net"] } })
      )
    ).toBeNull()
  })
})
