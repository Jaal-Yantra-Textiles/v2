import { PARTNER_ONBOARDING_PROFILE_MODULE } from "../../modules/partner-onboarding-profile"
import {
  commissionPct,
  emailMakerEstimateAsked,
  emailProducerEstimateAnswered,
  estimateAnswerChanged,
  type EstimateAnsweredFacts,
  type EstimateAskedFacts,
} from "../estimate-emails"

const asked = (over: Partial<EstimateAskedFacts> = {}): EstimateAskedFacts => ({
  inquiry_id: "dinq_1",
  design_name: "Kantha shawl",
  facets: { technique: "hand_embroidery", quantity: 12, material: "Merino wool", size: "200 × 70 cm" },
  note: null,
  photo_url: "https://media.jyt.test/shawl.jpg",
  price_filled_in: true,
  ...over,
})
const answered = (over: Partial<EstimateAnsweredFacts> = {}): EstimateAnsweredFacts => ({
  design_id: "design_1",
  design_name: "Kantha shawl",
  maker_name: "Test Weavers",
  verdict: "can_make",
  changed: false,
  currency_code: "inr",
  unit: "piece",
  unit_price: 950,
  quantity: 12,
  setup_fee: 400,
  total: 11800,
  lead_time_days: 20,
  firm_until: "2027-01-12T10:00:00Z",
  note: null,
  ...over,
})
const ids = { inquiry_id: "dinq_1", response_id: "dires_1", submitted_at: new Date("2026-12-29T10:00:00Z") }

const setup = (o: { admins?: any[]; row?: any; send?: jest.Mock; graph?: jest.Mock; profile?: jest.Mock } = {}) => {
  const send = o.send ?? jest.fn()
  const warn = jest.fn()
  const admins = o.admins ?? [{ email: "Owner@x.test", first_name: "Meera", role: "owner" }]
  const container = {
    resolve: (key: string) => {
      if (key === "logger") return { warn }
      if (key === "query") return { graph: o.graph ?? jest.fn().mockResolvedValue({ data: [{ id: "p1", admins }] }) }
      if (key === "notification") return { createNotifications: send }
      if (key === PARTNER_ONBOARDING_PROFILE_MODULE) return { findByPartner: o.profile ?? jest.fn().mockResolvedValue(null) }
      return {
        getTemplateByKey: async () => {
          if (!o.row) throw new Error("no template row")
          return o.row
        },
      }
    },
  }
  return { container, send, warn }
}
const mail = (send: jest.Mock, i = 0) => {
  const n = send.mock.calls[i][0]
  return { ...n, subject: n.data._template_subject as string, html: n.data._template_html_content as string }
}

describe("email to the maker", () => {
  const send1 = async (f: EstimateAskedFacts) => {
    const s = setup()
    await emailMakerEstimateAsked(s.container, "maker_1", "dires_1", f)
    return mail(s.send)
  }

  it("shows the design, its photo, the pieces and a link to answer", async () => {
    const m = await send1(asked({ note: "Needed before spring" }))
    expect(m.to).toBe("owner@x.test")
    expect(m.subject).toBe("A producer would like your price for Kantha shawl")
    for (const t of ["Hello Meera", "Kantha shawl", "Hand embroidery", ">12<", "Merino wool", "Needed before spring"]) expect(m.html).toContain(t)
    expect(m.html).toContain('src="https://media.jyt.test/shawl.jpg"')
    expect(m.html).toContain('href="https://partner.jaalyantra.com/inquiries/dinq_1"')
  })

  it("speaks of a filled-in price only when the maker has a saved rate", async () => {
    const yes = (await send1(asked())).html
    const no = (await send1(asked({ price_filled_in: false }))).html
    expect(yes).toContain("filled in a price from your saved rate")
    expect(yes).not.toContain("Please enter your price")
    expect(no).toContain("Please enter your price per piece")
    expect(no).not.toMatch(/filled in|saved rate/)
  })

  it("leaves out what the producer did not give: no empty rows, no broken picture", async () => {
    const m = await send1(asked({ photo_url: null, facets: { technique: "weaving", quantity: 1 } }))
    expect(m.html).not.toMatch(/<img|Material|Size|Their note/)
    expect((await send1(asked({ photo_url: "javascript:alert(1)" }))).html).not.toContain("<img")
  })

  it("a design name with markup is text in the email and one line in the subject", async () => {
    const m = await send1(asked({ design_name: '<script>x</script>\r\nBcc: a@b.test "R&D"', note: "<b>hi</b>" }))
    expect(m.html).not.toMatch(/<script>|<b>hi/)
    expect(m.subject).toBe('A producer would like your price for <script>x</script> Bcc: a@b.test "R&D"')
  })
})

describe("what JYT keeps, in the maker's email", () => {
  const LINE = "of your price. You will see exactly what you receive before you send it."
  const saved = process.env.PLATFORM_COMMISSION_FEE_BPS
  beforeEach(() => void delete process.env.PLATFORM_COMMISSION_FEE_BPS)
  afterAll(() => void (saved === undefined ? null : (process.env.PLATFORM_COMMISSION_FEE_BPS = saved)))
  const html = async (profile?: jest.Mock) => {
    const s = setup({ profile })
    expect(await emailMakerEstimateAsked(s.container, "maker_1", "dires_1", asked())).toEqual(["owner@x.test"])
    if (profile) expect(profile).toHaveBeenCalledWith("maker_1")
    return mail(s.send).html
  }

  it("the usual 15%, right above the button", async () => {
    const m = await html()
    expect(m).toContain(`JYT keeps 15% ${LINE}`)
    expect(m).toMatch(/before you send it\.<\/p><p[^>]*><a [^>]*>Give your price/)
  })

  it("the maker's own agreed rate, half percents too", async () => {
    expect(await html(jest.fn().mockResolvedValue({ commission_bps: 1250 }))).toContain(`JYT keeps 12.5% ${LINE}`)
    expect([1500, 1250, 1000, 0, null, undefined, NaN].map((b) => commissionPct(b as any))).toEqual(["15", "12.5", "10", "", "", "", ""])
  })

  it("nothing is said when JYT keeps nothing, or the rate cannot be read; the email still goes", async () => {
    expect(await html(jest.fn().mockResolvedValue({ commission_bps: 0 }))).not.toMatch(/JYT keeps/)
    expect(await html(jest.fn().mockRejectedValue(new Error("db")))).not.toMatch(/JYT keeps/)
  })

  it("no email to the producer mentions it", async () => {
    for (const verdict of ["can_make", "with_changes", "cannot_make"] as const) {
      const s = setup({ profile: jest.fn().mockResolvedValue({ commission_bps: 1250 }) })
      await emailProducerEstimateAnswered(s.container, "producer_1", ids, answered({ verdict }))
      expect(JSON.stringify(s.send.mock.calls)).not.toMatch(/commission|JYT keeps|12\.5/i)
    }
  })
})

describe("email to the producer", () => {
  const send1 = async (f: EstimateAnsweredFacts) => {
    const s = setup()
    await emailProducerEstimateAnswered(s.container, "producer_1", ids, f)
    return mail(s.send)
  }

  it("a price: who, per piece, setup fee, total, days, and how long it holds", async () => {
    const m = await send1(answered({ note: "Dyeing included" }))
    expect(m.subject).toBe("Test Weavers sent a price for Kantha shawl: ₹11,800")
    for (const t of ["₹950", "₹400", "₹11,800", ">20<", "12 January 2027", "Dyeing included"]) expect(m.html).toContain(t)
    expect(m.html).toContain('href="https://partner.jaalyantra.com/designs/design_1"')
    expect(m.html).not.toMatch(/some changes|can&#x27;t make/)
  })

  it("a changed price says so; a price in another currency keeps it; no setup fee, no row", async () => {
    const m = await send1(answered({ changed: true, currency_code: "aud", setup_fee: 0, total: 480, unit_price: 40 }))
    expect(m.subject).toBe("Test Weavers changed their price for Kantha shawl: 480 AUD")
    expect(m.html).not.toMatch(/₹|Setup fee/)
  })

  it("a no carries the reason and no price", async () => {
    const m = await send1(answered({ verdict: "cannot_make", changed: true, total: null, note: "No looms free" }))
    expect(m.subject).toBe("Test Weavers can't make Kantha shawl")
    expect(m.html).toContain("No looms free")
    expect(m.html).not.toMatch(/₹|Total|holds until|See the price/)
  })

  it("with changes: asks the producer to read the note", async () => {
    expect((await send1(answered({ verdict: "with_changes" }))).html).toContain("with some changes")
  })
})

describe("who is mailed", () => {
  it("each active admin once, owner first; never someone switched off", async () => {
    const s = setup({
      admins: [
        { email: "staff@x.test", first_name: "Ravi", role: "admin" },
        { email: "OWNER@x.test", first_name: "Meera", role: "owner" },
        { email: "owner@x.test ", role: "admin" },
        { email: "gone@x.test", is_active: false },
      ],
    })
    const to = await emailMakerEstimateAsked(s.container, "maker_1", "dires_1", asked())
    expect(to).toEqual(["owner@x.test", "staff@x.test"])
    expect(mail(s.send).html).toContain("Hello Meera")
    // The bell lists rows by receiver_id; an email row must not become a blank bell entry.
    expect(s.send.mock.calls.every(([n]) => n.receiver_id === undefined)).toBe(true)
  })

  it("no login email: nothing is sent and nothing breaks", async () => {
    const s = setup({ admins: [] })
    expect(await emailMakerEstimateAsked(s.container, "m", "r", asked())).toEqual([])
    expect(s.send).not.toHaveBeenCalled()
  })

  it("never throws: mail service down, or the partner cannot be read", async () => {
    const down = setup({ send: jest.fn().mockRejectedValue(new Error("mail down")) })
    expect(await emailProducerEstimateAnswered(down.container, "p", ids, answered())).toEqual([])
    expect(down.warn).toHaveBeenCalled()
    const noDb = setup({ graph: jest.fn().mockRejectedValue(new Error("db")) })
    expect(await emailMakerEstimateAsked(noDb.container, "m", "r", asked())).toEqual([])
  })

  it("wording saved in the admin wins over the built-in", async () => {
    const s = setup({ row: { subject: "Hi {{greet_name}}", html_content: "<p>{{design_name}}</p>" } })
    await emailMakerEstimateAsked(s.container, "m", "r", asked())
    expect(mail(s.send)).toMatchObject({ subject: "Hi Meera", html: "<p>Kantha shawl</p>" })
  })

  it("the same ask has one key; two submissions have two", async () => {
    const s = setup()
    await emailMakerEstimateAsked(s.container, "m", "dires_1", asked())
    await emailMakerEstimateAsked(s.container, "m", "dires_1", asked())
    await emailProducerEstimateAnswered(s.container, "p", ids, answered())
    await emailProducerEstimateAnswered(s.container, "p", { ...ids, submitted_at: new Date("2026-12-29T11:00:00Z") }, answered())
    const keys = s.send.mock.calls.map(([n]) => n.idempotency_key)
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[3])
  })
})

describe("estimateAnswerChanged", () => {
  const saved = { submitted_at: "2026-12-29", verdict: "can_make", unit_price: "950", quantity: "12", setup_fee: "0", lead_time_days: 20, notes: null }
  const same = { verdict: "can_make", unit_price: 950, quantity: 12, setup_fee: 0, lead_time_days: 20, notes: null }
  it("the first answer is news; the same answer again is not", () => {
    expect(estimateAnswerChanged({ submitted_at: null, verdict: null }, same)).toBe(true)
    expect(estimateAnswerChanged(saved, same)).toBe(false)
  })
  it.each([{ unit_price: 500 }, { verdict: "cannot_make" }, { lead_time_days: 25 }, { setup_fee: 100 }, { quantity: 10 }, { notes: "x" }])(
    "%p is news",
    (over) => expect(estimateAnswerChanged(saved, { ...same, ...over })).toBe(true)
  )
})
