import { setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120 * 1000)

const status = async (api: any, domain: string) => {
  try {
    const res = await api.get("/web/storefront/apex-allowed", { params: { domain } })
    return res.status
  } catch (err: any) {
    return err.response?.status
  }
}

setupSharedTestSuite(({ api, getContainer }) => {
  describe("GET /web/storefront/apex-allowed (#2636 bare-domain box ask)", () => {
    test("allows a partner's connected custom domain, stored bare or as www", async () => {
      const container = await getContainer()
      const partners: any = container.resolve("partner")
      const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
      const bare = `apex-${unique}.example.com`
      const wwwStored = `apexw-${unique}.example.com`

      await partners.createPartners([
        { name: `Apex ${unique}`, handle: `apex-${unique}`, custom_domain: bare },
        { name: `ApexW ${unique}`, handle: `apexw-${unique}`, custom_domain: `www.${wwwStored}` },
      ])

      expect(await status(api, bare)).toBe(200)
      expect(await status(api, wwwStored)).toBe(200)
    })

    test("allows a website_domain alias", async () => {
      const container = await getContainer()
      const websites: any = container.resolve("websites")
      const unique = Date.now()
      const website = await websites.createWebsites({ domain: `site-${unique}.example.org`, name: "Apex alias site" })
      const alias = `alias-${unique}.example.org`
      await websites.createWebsiteDomains({ domain: alias, is_primary: false, website_id: website.id })

      expect(await status(api, alias)).toBe(200)
    })

    test("refuses an unknown domain, our own zones and a www host", async () => {
      expect(await status(api, `nobody-${Date.now()}.example.com`)).toBe(404)
      expect(await status(api, "shop.cicilabel.com")).toBe(404)
      expect(await status(api, "www.example.com")).toBe(404)
      expect(await status(api, "")).toBe(404)
    })
  })
})
