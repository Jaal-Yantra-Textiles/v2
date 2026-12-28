import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

const TEST_PARTNER_PASSWORD = "supersecret"

jest.setTimeout(90 * 1000)

// Our storage in this suite: a partner theme image must be a file there
// (#3131 follow-up), so the section images below live under this base.
process.env.PARTNER_MEDIA_URL_BASES = "https://x.test/"

/**
 * Style kits (jyt#2636): a partner (or an operator) picks a ready-made look.
 * Only style keys change; the shop's own words, photos and links stay.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Theme kits", () => {
    let partnerHeaders: Record<string, string>
    let adminHeaders: { headers: Record<string, string> }
    let partnerId: string

    // The shop's own content, saved before any kit is applied.
    const ownContent = {
      branding: { store_name: "Kamla Weaves" },
      hero: { title: "Handwoven in Bhagalpur", subtitle: "Since 1962", layout: "left" },
      navigation: {
        sticky: false,
        links: [
          {
            label: "Sarees",
            href: "/categories/sarees",
            children: [{ label: "Silk", href: "/categories/silk" }],
          },
          { label: "About", href: "/about" },
        ],
      },
    }

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)

      const unique = Date.now()
      const partnerEmail = `partner-kits-${unique}@medusa-test.com`
      const domain = `kits-test-${unique}.test.com`

      await api.post("/auth/partner/emailpass/register", {
        email: partnerEmail,
        password: TEST_PARTNER_PASSWORD,
      })
      const login1 = await api.post("/auth/partner/emailpass", {
        email: partnerEmail,
        password: TEST_PARTNER_PASSWORD,
      })
      partnerHeaders = { Authorization: `Bearer ${login1.data.token}` }

      const createRes = await api.post(
        "/partners",
        {
          name: `Kits Test ${unique}`,
          handle: `kits-test-${unique}`,
          admin: { email: partnerEmail, first_name: "Kits", last_name: "Tester" },
        },
        { headers: partnerHeaders }
      )
      partnerId = createRes.data.partner.id

      const login2 = await api.post("/auth/partner/emailpass", {
        email: partnerEmail,
        password: TEST_PARTNER_PASSWORD,
      })
      partnerHeaders = { Authorization: `Bearer ${login2.data.token}` }

      const websiteService = container.resolve("websites") as any
      const website = await websiteService.createWebsites({
        domain,
        name: `Kits Test Site ${unique}`,
      })
      const partnerService = container.resolve("partner") as any
      await partnerService.updatePartners({
        selector: { id: partnerId },
        data: { storefront_domain: domain, website_id: website.id },
      })

      const put = await api.put("/partners/storefront/website/theme", ownContent, {
        headers: partnerHeaders,
      })
      expect(put.status).toBe(200)
    })

    const readTheme = async () => {
      const res = await api.get("/partners/storefront/website/theme", {
        headers: partnerHeaders,
      })
      expect(res.status).toBe(200)
      return res.data.theme
    }

    const expectOwnContentKept = (theme: any) => {
      expect(theme.branding.store_name).toBe("Kamla Weaves")
      expect(theme.hero.title).toBe("Handwoven in Bhagalpur")
      expect(theme.hero.subtitle).toBe("Since 1962")
      expect(theme.navigation.links).toEqual(ownContent.navigation.links)
      expect(theme.navigation.sticky).toBe(false)
    }

    it("lists the kits for the picker", async () => {
      const res = await api.get("/partners/storefront/website/theme/kits", {
        headers: partnerHeaders,
      })
      expect(res.status).toBe(200)
      const ids = res.data.kits.map((k: any) => k.id)
      expect(ids).toEqual(expect.arrayContaining(["heritage", "atelier", "editorial"]))
      for (const k of res.data.kits) {
        expect(k.name).toBeTruthy()
        expect(k.colors.primary).toMatch(/^#/)
      }
    })

    it("partner applies a kit: look changes, words and links stay (read back)", async () => {
      const res = await api.post(
        "/partners/storefront/website/theme/kits/heritage",
        {},
        { headers: partnerHeaders }
      )
      expect(res.status).toBe(200)
      expect(res.data.kit).toBe("heritage")

      // Judge by what was stored, not by the response.
      const theme = await readTheme()
      expect(theme.kit).toBe("heritage")
      expect(theme.layout.header).toBe("stacked")
      expect(theme.colors.primary).toBe("#8B3A1E")
      expect(theme.typography.heading_font_family).toBe("Cormorant Garamond")
      expect(theme.hero.layout).toBe("center")
      expectOwnContentKept(theme)
    })

    it("partner can switch kits", async () => {
      await api.post("/partners/storefront/website/theme/kits/heritage", {}, {
        headers: partnerHeaders,
      })
      await api.post("/partners/storefront/website/theme/kits/atelier", {}, {
        headers: partnerHeaders,
      })

      const theme = await readTheme()
      expect(theme.kit).toBe("atelier")
      expect(theme.layout.header).toBe("minimal")
      expect(theme.colors.primary).toBe("#111111")
      expect(theme.typography.font_family).toBe("Inter")
      expectOwnContentKept(theme)
    })

    it("an unknown kit is a 404 and changes nothing", async () => {
      const before = await readTheme()
      const res = await api
        .post("/partners/storefront/website/theme/kits/not-a-kit", {}, {
          headers: partnerHeaders,
        })
        .catch((e) => e.response)
      expect(res.status).toBe(404)
      expect(await readTheme()).toEqual(before)
    })

    it("needs a partner login", async () => {
      const res = await api
        .post("/partners/storefront/website/theme/kits/heritage", {})
        .catch((e) => e.response)
      expect(res.status).toBe(401)
    })

    it("operator applies a kit to a partner's shop", async () => {
      const res = await api.post(
        `/admin/partners/${partnerId}/storefront/website/theme/kits/editorial`,
        {},
        adminHeaders
      )
      expect(res.status).toBe(200)

      const theme = await readTheme()
      expect(theme.kit).toBe("editorial")
      expect(theme.layout.header).toBe("inline")
      expect(theme.buttons.border_radius).toBe("999px")
      expectOwnContentKept(theme)
    })

    // Removals: the stored theme must END UP as the merged result, not as that
    // result merged AGAIN into the old row (Medusa's update() assigns JSON
    // with mergeObjectProperties, so a dropped key/array item can survive).
    describe("removing things actually removes them", () => {
      const put = (body: any) =>
        api.put("/partners/storefront/website/theme", body, {
          headers: partnerHeaders,
        })

      it("a deleted menu link is gone", async () => {
        await put({ navigation: { links: [{ label: "About", href: "/about" }] } })
        const theme = await readTheme()
        expect(theme.navigation.links).toEqual([{ label: "About", href: "/about" }])
      })

      it("a deleted sub-link is gone", async () => {
        await put({
          navigation: {
            links: [{ label: "Sarees", href: "/categories/sarees" }, { label: "About", href: "/about" }],
          },
        })
        const theme = await readTheme()
        expect(theme.navigation.links[0]).toEqual({ label: "Sarees", href: "/categories/sarees" })
        expect(theme.navigation.links[0].children).toBeUndefined()
      })

      it("null removes a key; leaving it out keeps it (RFC 7386)", async () => {
        await put({ hero: { subtitle: null } })
        let theme = await readTheme()
        expect(theme.hero).toEqual({ title: "Handwoven in Bhagalpur", layout: "left" })

        await put({ hero: { layout: "center" } })
        theme = await readTheme()
        expect(theme.hero).toEqual({ title: "Handwoven in Bhagalpur", layout: "center" })
      })

      it("null removes a whole section, and the header back to default", async () => {
        await put({ layout: { header: "stacked" } })
        await put({ layout: { header: null }, branding: null })
        const theme = await readTheme()
        expect(theme.layout).toEqual({})
        expect(theme.branding).toBeUndefined()
        expect(theme.hero.title).toBe("Handwoven in Bhagalpur")
      })

      it("nested sections merge at every level (a patch to one banner field keeps the rest)", async () => {
        await put({
          home_sections: { banner: { title: "Monsoon sale", description: "Till June" } },
        })
        await put({ home_sections: { banner: { title: "Winter sale" } } })
        const theme = await readTheme()
        expect(theme.home_sections.banner).toEqual({
          title: "Winter sale",
          description: "Till June",
        })
      })

      it("operator PUT removes with null too", async () => {
        const res = await api.put(
          `/admin/partners/${partnerId}/storefront/website/theme`,
          { hero: { subtitle: null } },
          adminHeaders
        )
        expect(res.status).toBe(200)
        expect((await readTheme()).hero.subtitle).toBeUndefined()
      })

      it("other sections are kept", async () => {
        await put({ hero: { title: "New" } })
        const theme = await readTheme()
        expect(theme.branding.store_name).toBe("Kamla Weaves")
        expect(theme.navigation.links).toEqual(ownContent.navigation.links)
      })
    })

    it("the theme PUT accepts header layout and sub-links, and refuses a bad layout", async () => {
      const ok = await api.put(
        "/partners/storefront/website/theme",
        { layout: { header: "inline" } },
        { headers: partnerHeaders }
      )
      expect(ok.status).toBe(200)
      expect((await readTheme()).layout.header).toBe("inline")

      const bad = await api
        .put(
          "/partners/storefront/website/theme",
          { layout: { header: "fancy" } },
          { headers: partnerHeaders }
        )
        .catch((e) => e.response)
      expect(bad.status).toBe(400)
      expect((await readTheme()).layout.header).toBe("inline")
    })

    it("the four new home sections save, read back, and keep their limits", async () => {
      const put = (body: any) =>
        api
          .put("/partners/storefront/website/theme", body, { headers: partnerHeaders })
          .catch((e) => e.response)

      const sections = {
        sections_order: ["hero", "process_steps", "makers", "lookbook", "faq"],
        process_steps: {
          heading: "How it's made",
          items: [{ title: "Designed" }, { title: "Woven", description: "By hand", image_url: "https://x.test/a.jpg" }, {}],
        },
        makers: {
          heading: "Meet the makers",
          items: [{ name: "Rehana Begum", place: "Murshidabad", craft: "Kantha", link: "/store" }],
        },
        faq: { heading: "Questions", items: [{ question: "How long?", answer: "Three weeks." }, {}] },
        lookbook: { items: [{ image_url: "https://x.test/b.jpg", caption: "Worn", link: "/store" }] },
      }
      const ok = await put({ home_sections: sections })
      expect(ok.status).toBe(200)
      const hs = (await readTheme()).home_sections
      expect(hs.sections_order).toEqual(sections.sections_order)
      expect(hs.process_steps).toEqual(sections.process_steps)
      expect(hs.makers).toEqual(sections.makers)
      expect(hs.faq).toEqual(sections.faq)
      expect(hs.lookbook).toEqual(sections.lookbook)

      // An empty card (fresh from "+ Add") must not block the save: the {} above passed.
      // Over the limits is a 400 and changes nothing.
      const tooMany = await put({
        home_sections: { process_steps: { items: Array.from({ length: 7 }, () => ({ title: "x" })) } },
      })
      expect(tooMany.status).toBe(400)
      const badOrder = await put({ home_sections: { sections_order: ["hero", "gallery"] } })
      expect(badOrder.status).toBe(400)
      expect((await readTheme()).home_sections.process_steps.items).toHaveLength(3)
    })
  })
})
