import { createFixedWindowLimiter } from "../../design-access/rate-limits"
import { ELEMENT_CATALOGUE } from "../../storefront-shell/catalogue"
import {
  csvCell,
  isBotSignup,
  likePattern,
  recordSignup,
  listSignups,
  unsubscribeSignup,
  SIGNUP_ACCEPTED,
  SIGNUP_LIMIT_PER_IP,
  signupFiltersOf,
  signupInputOf,
  signupsCsv,
  signupView,
  websiteSignupSchema,
} from ".."

/** The website module's generated methods, over an array, with the unique index. */
const fakeContainer = (opts: { raceOnce?: boolean } = {}) => {
  const rows: any[] = []
  let raced = false
  const service = {
    listWebsiteSignups: async (where: any, cfg: any = {}) =>
      rows
        .filter((r) => r.website_id === where.website_id && (!where.email || r.email === where.email))
        .slice(0, cfg.take ?? rows.length),
    listAndCountWebsiteSignups: async (where: any, cfg: any = {}) => {
      const hit = rows
        .filter(
          (r) =>
            r.website_id === where.website_id &&
            (!where.status || r.status === where.status) &&
            (!where.interest || r.interest === where.interest)
        )
        .sort((a, b) => +b.created_at - +a.created_at)
      return [hit.slice(cfg.skip ?? 0, (cfg.skip ?? 0) + (cfg.take ?? hit.length)), hit.length]
    },
    createWebsiteSignups: async (data: any) => {
      if (opts.raceOnce && !raced) {
        // Another request saved the same address a moment ago.
        raced = true
        rows.push({ ...data, id: `wsu_${rows.length + 1}`, created_at: new Date(), unsubscribed_at: null })
      }
      if (rows.some((r) => r.website_id === data.website_id && r.email === data.email)) {
        throw new Error("duplicate key value violates unique constraint")
      }
      const row = { ...data, id: `wsu_${rows.length + 1}`, created_at: new Date(), unsubscribed_at: null }
      rows.push(row)
      return row
    },
    updateWebsiteSignups: async (data: any) => {
      const row = rows.find((r) => r.id === data.id)
      Object.assign(row, data)
      return row
    },
  }
  return { container: { resolve: () => service } as any, rows }
}

const input = (email: string, extra: Record<string, unknown> = {}) =>
  signupInputOf(websiteSignupSchema.parse({ email, ...extra }))

describe("store sign-ups: what is accepted", () => {
  it("normalises the email and fills the default source", () => {
    expect(input("  Asha@Example.COM ")).toEqual({
      email: "asha@example.com",
      source: "home_signup",
      interest: null,
      page_url: null,
    })
  })

  it("keeps a source and an interest tag", () => {
    expect(input("a@b.co", { source: "footer_signup", interest: "pre_order" })).toMatchObject({
      source: "footer_signup",
      interest: "pre_order",
    })
  })

  it.each([
    ["no email", {}],
    ["not an email", { email: "asha" }],
    ["two addresses", { email: "a@b.co, c@d.co" }],
    ["an email with a newline (header injection)", { email: "a@b.co\nBcc: x@y.co" }],
    ["an over-long email", { email: `${"a".repeat(250)}@b.co` }],
    ["an email given as an object", { email: { $ne: "" } }],
    ["an email given as a list", { email: ["a@b.co"] }],
    ["an interest with markup", { email: "a@b.co", interest: "<script>" }],
    ["an interest with spaces", { email: "a@b.co", interest: "pre order" }],
    ["a source that is a sentence", { email: "a@b.co", source: "x".repeat(41) }],
    ["a huge page_url", { email: "a@b.co", page_url: "x".repeat(501) }],
  ])("refuses %s", (_name, body) => {
    expect(websiteSignupSchema.safeParse(body).success).toBe(false)
  })

  it("drops fields a caller invents (website_id, status, signup_count)", () => {
    const parsed = websiteSignupSchema.parse({
      email: "a@b.co",
      website_id: "someone_elses",
      status: "unsubscribed",
      signup_count: 999,
    })
    expect(Object.keys(parsed).sort()).toEqual(["email"])
  })
})

describe("store sign-ups: the hidden field", () => {
  it("an empty or absent hidden field is a person", () => {
    expect(isBotSignup({ email: "a@b.co" })).toBe(false)
    expect(isBotSignup({ email: "a@b.co", company: "" })).toBe(false)
    expect(isBotSignup({ email: "a@b.co", company: "   " })).toBe(false)
    expect(isBotSignup(null)).toBe(false)
  })

  it("a filled hidden field is a script, whatever it was filled with", () => {
    expect(isBotSignup({ company: "Acme" })).toBe(true)
    expect(isBotSignup({ company: 1 })).toBe(true)
    expect(isBotSignup({ company: ["x"] })).toBe(true)
    expect(isBotSignup({ company: false })).toBe(true)
  })

  it("a filled hidden field still passes validation, so the bot is not told", () => {
    expect(websiteSignupSchema.safeParse({ email: "a@b.co", company: "Acme" }).success).toBe(true)
  })
})

describe("store sign-ups: saving", () => {
  it("saves a first sign-up on the website it was left on", async () => {
    const { container, rows } = fakeContainer()
    expect(await recordSignup(container, "web_A", input("a@b.co", { interest: "pre_order" }))).toBe("created")
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      website_id: "web_A",
      email: "a@b.co",
      status: "subscribed",
      source: "home_signup",
      interest: "pre_order",
      signup_count: 1,
    })
  })

  it("a repeat is one row, counted, in any letter case", async () => {
    const { container, rows } = fakeContainer()
    await recordSignup(container, "web_A", input("a@b.co"))
    expect(await recordSignup(container, "web_A", input("A@B.CO"))).toBe("updated")
    expect(rows).toHaveLength(1)
    expect(rows[0].signup_count).toBe(2)
  })

  it("the same address on two stores is two rows, one each", async () => {
    const { container, rows } = fakeContainer()
    await recordSignup(container, "web_A", input("a@b.co"))
    expect(await recordSignup(container, "web_B", input("a@b.co"))).toBe("created")
    expect(rows.map((r) => r.website_id).sort()).toEqual(["web_A", "web_B"])
  })

  it("a later general sign-up does not wipe the pre-order tag; a new tag replaces it", async () => {
    const { container, rows } = fakeContainer()
    await recordSignup(container, "web_A", input("a@b.co", { interest: "pre_order" }))
    await recordSignup(container, "web_A", input("a@b.co"))
    expect(rows[0].interest).toBe("pre_order")
    await recordSignup(container, "web_A", input("a@b.co", { interest: "restock" }))
    expect(rows[0].interest).toBe("restock")
  })

  it("signing up again brings an unsubscribed address back", async () => {
    const { container, rows } = fakeContainer()
    await recordSignup(container, "web_A", input("a@b.co"))
    expect(await unsubscribeSignup(container, "web_A", "A@b.co")).toBe(true)
    expect(rows[0]).toMatchObject({ status: "unsubscribed" })
    expect(rows[0].unsubscribed_at).toBeInstanceOf(Date)
    await recordSignup(container, "web_A", input("a@b.co"))
    expect(rows[0]).toMatchObject({ status: "subscribed", unsubscribed_at: null })
  })

  it("two requests at once for one address end as one row, not an error", async () => {
    const { container, rows } = fakeContainer({ raceOnce: true })
    expect(await recordSignup(container, "web_A", input("a@b.co"))).toBe("updated")
    expect(rows).toHaveLength(1)
    expect(rows[0].signup_count).toBe(2)
  })

  it("a save that fails for another reason is not swallowed", async () => {
    const { container } = fakeContainer()
    ;(container.resolve() as any).createWebsiteSignups = async () => {
      throw new Error("database is down")
    }
    await expect(recordSignup(container, "web_A", input("a@b.co"))).rejects.toThrow("database is down")
  })
})

describe("store sign-ups: one store never sees another's", () => {
  it("lists only the asked website's rows", async () => {
    const { container } = fakeContainer()
    await recordSignup(container, "web_A", input("a@b.co"))
    await recordSignup(container, "web_B", input("secret@b.co"))
    const { signups, count } = await listSignups(container, "web_A", {}, { limit: 50, offset: 0 })
    expect(count).toBe(1)
    expect(signups.map((s) => s.email)).toEqual(["a@b.co"])
    expect(JSON.stringify(signups)).not.toContain("web_")
  })

  it("unsubscribing on one store leaves the other store's row alone", async () => {
    const { container, rows } = fakeContainer()
    await recordSignup(container, "web_A", input("a@b.co"))
    await recordSignup(container, "web_B", input("a@b.co"))
    await unsubscribeSignup(container, "web_A", "a@b.co")
    expect(rows.find((r) => r.website_id === "web_B").status).toBe("subscribed")
  })

  it("unsubscribing an address that is not on the list, or already off, changes nothing", async () => {
    const { container } = fakeContainer()
    expect(await unsubscribeSignup(container, "web_A", "nobody@b.co")).toBe(false)
    await recordSignup(container, "web_A", input("a@b.co"))
    await unsubscribeSignup(container, "web_A", "a@b.co")
    expect(await unsubscribeSignup(container, "web_A", "a@b.co")).toBe(false)
  })

  it("the filters cannot be used to widen the read", () => {
    expect(signupFiltersOf({ website_id: "web_B", status: "all", interest: "a b", q: "  " })).toEqual({})
    expect(signupFiltersOf({ status: "unsubscribed", interest: "Pre_Order", q: " A@B " })).toEqual({
      status: "unsubscribed",
      interest: "pre_order",
      search: "a@b",
    })
    expect(signupFiltersOf({ status: ["subscribed"], interest: { $ne: null } })).toEqual({})
  })

  it("wildcards typed into the search are text", () => {
    expect(likePattern("%")).toBe("%\\%%")
    expect(likePattern("a_b")).toBe("%a\\_b%")
  })
})

describe("store sign-ups: the public answer gives nothing away", () => {
  it("is one fixed object with no row data in it", () => {
    expect(SIGNUP_ACCEPTED).toEqual({ ok: true, message: "You're on the list." })
    expect(Object.isFrozen(SIGNUP_ACCEPTED)).toBe(true)
  })
})

describe("store sign-ups: the rate limit", () => {
  it("lets a person through and stops a script, then recovers", () => {
    let t = 0
    const limiter = createFixedWindowLimiter(SIGNUP_LIMIT_PER_IP, () => t)
    for (let i = 0; i < SIGNUP_LIMIT_PER_IP.max; i++) expect(limiter.hit("ip:1").allowed).toBe(true)
    expect(limiter.hit("ip:1").allowed).toBe(false)
    expect(limiter.hit("ip:2").allowed).toBe(true)
    t += SIGNUP_LIMIT_PER_IP.windowMs + 1
    expect(limiter.hit("ip:1").allowed).toBe(true)
  })
})

describe("store sign-ups: the file a partner downloads", () => {
  const row = (email: string, extra: Record<string, unknown> = {}) =>
    signupView({
      id: "wsu_1",
      website_id: "web_A",
      email,
      status: "subscribed",
      source: "home_signup",
      interest: "pre_order",
      page_url: null,
      signup_count: 1,
      last_signup_at: "2026-12-29T10:00:00.000Z",
      unsubscribed_at: null,
      created_at: "2026-12-29T10:00:00.000Z",
      ...extra,
    } as any)

  it("has a header and one line per sign-up, without internal ids", () => {
    const csv = signupsCsv([row("a@b.co")])
    expect(csv.split("\r\n")).toEqual([
      "email,status,source,interest,signed_up_at,last_signup_at,unsubscribed_at,signup_count,page_url",
      "a@b.co,subscribed,home_signup,pre_order,2026-12-29T10:00:00.000Z,2026-12-29T10:00:00.000Z,,1,",
      "",
    ])
    expect(csv).not.toContain("web_A")
    expect(csv).not.toContain("wsu_1")
  })

  it("an address that would run as a spreadsheet formula is defused", () => {
    expect(csvCell("=cmd|x@b.co")).toBe("'=cmd|x@b.co")
    expect(csvCell("+1@b.co")).toBe("'+1@b.co")
    expect(csvCell("-a@b.co")).toBe("'-a@b.co")
    expect(csvCell("@a.co")).toBe("'@a.co")
    expect(signupsCsv([row("=1+1@b.co")])).toContain("\r\n'=1+1@b.co,")
  })

  it("commas, quotes and line breaks cannot add columns or rows", () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"')
    const csv = signupsCsv([row("a@b.co", { page_url: "/x,y\r\nevil@b.co,subscribed" })])
    // The whole value stays inside ONE quoted cell: a sheet reads 2 rows, not 3.
    expect(csv).toContain(',1,"/x,y\r\nevil@b.co,subscribed"\r\n')
    expect((csv.match(/"/g) || []).length).toBe(2)
  })
})

describe("the newsletter block accepts the two new settings", () => {
  const newsletter = ELEMENT_CATALOGUE.newsletter as any

  it("takes success_text and an interest tag", () => {
    expect(
      newsletter.settings.safeParse({ success_text: "We'll write when pre-orders open.", interest: "pre_order" })
        .success
    ).toBe(true)
  })

  it("refuses an interest that is not a tag, and still refuses unknown settings", () => {
    expect(newsletter.settings.safeParse({ interest: "Pre Order!" }).success).toBe(false)
    expect(newsletter.settings.safeParse({ success_text: "x".repeat(161) }).success).toBe(false)
    expect(newsletter.settings.safeParse({ redirect_to: "https://evil.example" }).success).toBe(false)
  })
})
