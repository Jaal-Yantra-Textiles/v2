import { isAllowedPartnerUrl, themeImageProblems } from "../partner-url-guard"

describe("partner url guard (#3131 follow-up)", () => {
  const OLD_ENV = process.env.PARTNER_MEDIA_URL_BASES
  beforeAll(() => {
    process.env.PARTNER_MEDIA_URL_BASES = "https://cdn.test/p/"
  })
  afterAll(() => {
    process.env.PARTNER_MEDIA_URL_BASES = OLD_ENV
  })

  it("takes our storage or an address already on the record, nothing else", () => {
    expect(isAllowedPartnerUrl("https://cdn.test/p/a.jpg")).toBe(true)
    expect(isAllowedPartnerUrl("https://staff.test/a.jpg", ["https://staff.test/a.jpg"])).toBe(true)
    expect(isAllowedPartnerUrl("https://staff.test/a.jpg")).toBe(false)
    expect(isAllowedPartnerUrl("javascript:alert(1)", ["https://staff.test/a.jpg"])).toBe(false)
    expect(isAllowedPartnerUrl(undefined)).toBe(false)
  })

  it("names every theme image that is new and not ours or an own-site path", () => {
    const existing = { branding: { logo_url: "https://old.test/logo.png" } }
    const incoming = {
      branding: { logo_url: "https://old.test/logo.png", favicon_url: "/favicon.ico" },
      hero: { background_image_url: "https://evil.test/x.jpg" },
      home_sections: {
        lookbook: { items: [{ image_url: "https://cdn.test/p/ok.jpg" }, { image_url: "" }, { image_url: "//evil.test/y.jpg" }] },
        testimonials: { items: [{ avatar_url: "data:image/png;base64,AA" }] },
      },
      footer: { links: [{ href: "https://anything.test" }] },
    }
    expect(themeImageProblems(incoming, existing).sort()).toEqual(
      [
        "hero.background_image_url",
        "home_sections.lookbook.items[2].image_url",
        "home_sections.testimonials.items[0].avatar_url",
      ].sort()
    )
    expect(themeImageProblems({ hero: { background_image_url: "/../x.jpg" } }, {})).toEqual(["hero.background_image_url"])
  })
})
