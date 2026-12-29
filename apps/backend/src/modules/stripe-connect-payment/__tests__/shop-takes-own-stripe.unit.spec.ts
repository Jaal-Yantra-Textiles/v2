/** Whose Stripe a shop's buyers pay is decided by the shop, never by its region. */
import { shopTakesOwnStripe } from "../lib/resolve-connect"

const ready = (id: string) => ({ connect_account_id: id, connect_charges_enabled: true })
const CONFIGS: Record<string, any> = {
  partner_a: ready("acct_a"),
  partner_b: ready("acct_b"),
  partner_unfinished: { connect_account_id: "acct_u", connect_charges_enabled: false },
  partner_none: undefined,
}
const SHOPS: Record<string, string> = { sc_a: "partner_a", sc_a2: "partner_a", sc_b: "partner_b", sc_u: "partner_unfinished", sc_n: "partner_none" }

const scope = (over: { throws?: boolean } = {}) => {
  const asked: string[] = []
  return {
    asked,
    resolve: (k: string) =>
      k === "partner_payment_config"
        ? {
            listPartnerPaymentConfigs: async (f: any) => {
              if (over.throws) throw new Error("db down")
              return CONFIGS[f.partner_id] ? [CONFIGS[f.partner_id]] : []
            },
          }
        : {
            graph: async ({ entity, filters }: any) => {
              asked.push(entity)
              const partner = SHOPS[filters?.default_sales_channel_id]
              return { data: entity === "store" && partner ? [{ id: "store", partner: { id: partner } }] : [] }
            },
          },
  } as any
}

describe("shopTakesOwnStripe", () => {
  it.each([
    [["sc_a"], true], [["sc_b"], true], [["sc_a", "sc_a2"], true], [["sc_a", null, undefined, "sc_a"], true],
    [["sc_u"], false], [["sc_n"], false], [["sc_jyt"], false], [[], false], [[null], false],
    // A key opened to two shops: no single account is right.
    [["sc_a", "sc_b"], false], [["sc_a", "sc_n"], false], [["sc_jyt", "sc_a"], false],
  ])("%j → %s", async (channels, want) => {
    const s = scope()
    expect(await shopTakesOwnStripe(s, channels as any)).toBe(want)
    expect(s.asked).not.toContain("partner_region")
  })
  it("a failed lookup is a no: JYT's Stripe, as before", async () => {
    expect(await shopTakesOwnStripe(scope({ throws: true }), ["sc_a"])).toBe(false)
  })
})
