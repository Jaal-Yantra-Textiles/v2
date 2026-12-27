import { jytReferralCodeFor, jytStorefrontLink, placeLabel, withJytRef } from "../jyt-storefront-link"

const INSTANCE = JSON.stringify([
  { partner_id: "partner_sila", audience: "sila", api_url: "https://sila-api.jaalyantra.com" },
])

function scope(rows: any[] = []) {
  const created: any[] = []
  const svc = {
    listLinkReferrals: jest.fn(async (filter: any) =>
      [...rows, ...created].filter((r) => r.partner_id === filter.partner_id && !r.revoked_at)
    ),
    createLinkReferrals: jest.fn(async (input: any) => {
      const row = { id: `lref_${created.length + 1}`, ...input }
      created.push(row)
      return row
    }),
  }
  const locking = { execute: jest.fn(async (_k: string, fn: () => any) => fn()) }
  const container: any = {
    resolve: (k: string) => (k === "locking" ? locking : svc),
  }
  return { container, svc, created }
}

describe("withJytRef", () => {
  it("adds ref to a full URL, a path and a query", () => {
    expect(withJytRef("https://sila.you", "jyt-abc")).toBe("https://sila.you/?ref=jyt-abc")
    expect(withJytRef("https://sila.you/products/x?y=1", "jyt-abc")).toBe(
      "https://sila.you/products/x?y=1&ref=jyt-abc"
    )
  })
  it("replaces a ref already there", () => {
    expect(withJytRef("https://sila.you/?ref=old", "jyt-new")).toBe("https://sila.you/?ref=jyt-new")
  })
  it("keeps a bare host bare", () => {
    expect(withJytRef("sila.you", "jyt-abc")).toBe("sila.you/?ref=jyt-abc")
  })
  it("leaves the link alone with no code", () => {
    expect(withJytRef("https://sila.you", null)).toBe("https://sila.you")
  })
})

describe("placeLabel", () => {
  it("names fixed places and campaign/ad places", () => {
    expect(placeLabel("quote-page")).toMatch(/quote page/i)
    expect(placeLabel("campaign:cmp_1", "Diwali silk")).toBe("Campaign: Diwali silk")
    expect(placeLabel("ad:ad_9")).toBe("Ad: ad_9")
  })
})

describe("jytReferralCodeFor", () => {
  const before = process.env.JYT_DEDICATED_INSTANCES
  beforeEach(() => {
    process.env.JYT_DEDICATED_INSTANCES = INSTANCE
  })
  afterAll(() => {
    process.env.JYT_DEDICATED_INSTANCES = before
  })

  it("gives nothing for a store on the shared server", async () => {
    const { container, svc } = scope()
    expect(await jytReferralCodeFor(container, "partner_shared", "quote-page")).toBeNull()
    expect(svc.createLinkReferrals).not.toHaveBeenCalled()
  })

  it("makes one code per (seller, place) and reuses it", async () => {
    const { container, svc } = scope()
    const a = await jytReferralCodeFor(container, "partner_sila", "quote-page")
    const b = await jytReferralCodeFor(container, "partner_sila", "quote-page")
    expect(a).toMatch(/^jyt-[a-z2-9]{10}$/)
    expect(b).toBe(a)
    expect(svc.createLinkReferrals).toHaveBeenCalledTimes(1)
    expect(svc.createLinkReferrals.mock.calls[0][0]).toMatchObject({
      partner_id: "partner_sila",
      created_by: "system:auto",
      metadata: { place: "quote-page", auto: true },
    })
  })

  it("keeps places apart", async () => {
    const { container } = scope()
    const q = await jytReferralCodeFor(container, "partner_sila", "quote-page")
    const s = await jytReferralCodeFor(container, "partner_sila", "cicilabel-showcase")
    expect(q).not.toBe(s)
  })

  it("makes a new code when the place's code was revoked", async () => {
    const { container, svc } = scope([
      { partner_id: "partner_sila", code: "jyt-old0000000", revoked_at: new Date(), metadata: { place: "quote-page" } },
    ])
    const code = await jytReferralCodeFor(container, "partner_sila", "quote-page")
    expect(code).not.toBe("jyt-old0000000")
    expect(svc.createLinkReferrals).toHaveBeenCalledTimes(1)
  })

  it("never breaks the link when the lookup fails", async () => {
    const container: any = { resolve: () => ({ listLinkReferrals: async () => { throw new Error("db down") } }) }
    expect(await jytStorefrontLink(container, "partner_sila", "https://sila.you", "quote-page")).toBe("https://sila.you")
  })

  it("adds the code to a dedicated store's link", async () => {
    const { container } = scope()
    const url = await jytStorefrontLink(container, "partner_sila", "https://sila.you", "jyt-brands")
    expect(url).toMatch(/^https:\/\/sila\.you\/\?ref=jyt-[a-z2-9]{10}$/)
  })
})
