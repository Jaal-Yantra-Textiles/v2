import * as Handlebars from "handlebars"

import { SELLER_TERMS_VERSION, SUPPLY_TERMS_VERSION } from "../seller-terms"
import { TERMS_NOTICE_TEMPLATE, noticeKey, owedTerms, termsNoticeData, unnotified } from "../partner-terms-notice"

const accepted = (version: string) => ({ version, accepted_at: "2026-12-08T00:00:00.000Z" })

describe("terms email (#2732)", () => {
  it("owes the seller terms to everyone, and the supply terms only to partners JYT sends work to", () => {
    expect(owedTerms({}, false).map((d) => d.kind)).toEqual(["seller"])
    expect(owedTerms({}, true).map((d) => d.kind)).toEqual(["seller", "supply"])
    expect(owedTerms({ terms_acceptance: accepted(SELLER_TERMS_VERSION) }, true).map((d) => d.kind)).toEqual(["supply"])
    expect(
      owedTerms(
        {
          terms_acceptance: accepted(SELLER_TERMS_VERSION),
          supply_terms_acceptance: accepted(SUPPLY_TERMS_VERSION),
        },
        true
      )
    ).toEqual([])
  })

  it("marks a never-accepted document new and an older acceptance updated", () => {
    const [seller] = owedTerms({ terms_acceptance: accepted("2026-01-01") }, false)
    expect(seller.first).toBe(false)
    expect(owedTerms({}, false)[0].first).toBe(true)
  })

  it("mails each document version once", () => {
    const owed = owedTerms({}, true)
    const meta = { terms_notices: { [noticeKey(owed[0])]: "2026-12-09T00:00:00.000Z" } }
    expect(unnotified(meta, owed).map((d) => d.kind)).toEqual(["supply"])
    // A new version of the same document is a fresh notice.
    expect(unnotified({ terms_notices: { "seller@2020-01-01": "x" } }, owed)).toHaveLength(2)
  })

  it("renders a link to Settings → Terms and the supply paragraph only when it applies", () => {
    const render = (supply: boolean) => {
      const data = termsNoticeData(owedTerms({}, supply), { name: "Ravi Looms", first_name: "Ravi" }, "https://partner.jaalyantra.com/")
      return Handlebars.compile(TERMS_NOTICE_TEMPLATE.html_content)(data)
    }
    const both = render(true)
    expect(both).toContain("Hi Ravi,")
    expect(both).toContain('href="https://partner.jaalyantra.com/settings/terms"')
    expect(both).toContain("Seller and maker terms</a> (new)")
    expect(both).toContain("pay within 15 days")
    expect(render(false)).not.toContain("pay within 15 days")
  })

  it("says what changed only to a partner who accepted an older seller terms version", () => {
    const render = (metadata: any) =>
      Handlebars.compile(TERMS_NOTICE_TEMPLATE.html_content)(
        termsNoticeData(owedTerms(metadata, false), { name: "Ravi Looms" }, "https://partner.jaalyantra.com")
      )
    const updated = render({ terms_acceptance: accepted("2026-12-07") })
    expect(updated).toContain("Seller and maker terms</a> (updated)")
    expect(updated).toContain("What changed in the seller terms")
    expect(updated).toContain("5 parcels a month through JYT are included, each up to 1 kg")
    expect(render({})).not.toContain("What changed")
  })
})
