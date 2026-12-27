import {
  isStripeAuProvider,
  stripePublishableKeyFor,
  STRIPE_AU_PROVIDER_ID,
} from "../stripe-accounts"
import { pickStripeProviderId } from "../ensure-stripe-session"
import { dedupeStripeProviders } from "../../../modules/stripe-connect-payment/lib/resolve-connect"

const STANDARD = "pp_stripe_stripe"
const CONNECT = "pp_stripe-connect_stripe-connect"
const SYSTEM = "pp_system_default"
const AU = STRIPE_AU_PROVIDER_ID

const ENV = {
  STRIPE_PUBLISHABLE_KEY: "pk_main",
  STRIPE_AU_PUB_KEY: "pk_au",
}

describe("Stripe AU account", () => {
  it("recognises the AU provider and its method variants only", () => {
    expect(isStripeAuProvider("pp_stripe_stripe-au")).toBe(true)
    expect(isStripeAuProvider("pp_stripe-ideal_stripe-au")).toBe(true)
    expect(isStripeAuProvider(STANDARD)).toBe(false)
    expect(isStripeAuProvider(CONNECT)).toBe(false)
    expect(isStripeAuProvider(null)).toBe(false)
  })

  /**
   * 🔴 A PaymentIntent made on the AU account cannot be confirmed with the main
   * account's publishable key ("No such payment_intent"). The page key follows
   * the session, not a global env var.
   */
  it("gives an AU session the AU publishable key, everything else the main one", () => {
    expect(stripePublishableKeyFor(AU, ENV)).toBe("pk_au")
    expect(stripePublishableKeyFor(STANDARD, ENV)).toBe("pk_main")
    expect(stripePublishableKeyFor(CONNECT, ENV)).toBe("pk_main")
    expect(stripePublishableKeyFor(undefined, ENV)).toBe("pk_main")
  })

  it("never falls back to the main key for an AU session", () => {
    expect(stripePublishableKeyFor(AU, { STRIPE_PUBLISHABLE_KEY: "pk_main" })).toBeNull()
  })

  it("opens AU sessions on the AU account when the region enables both", () => {
    expect(pickStripeProviderId([SYSTEM, STANDARD, AU], false)).toBe(AU)
    expect(pickStripeProviderId([SYSTEM, AU], false)).toBe(AU)
  })

  it("still prefers Connect for an onboarded partner", () => {
    expect(pickStripeProviderId([STANDARD, CONNECT, AU], true)).toBe(CONNECT)
  })

  it("shows the buyer one Stripe entry: AU where the region has it", () => {
    const ids = (l: { id: string }[]) => l.map((p) => p.id)
    expect(
      ids(dedupeStripeProviders([{ id: STANDARD }, { id: AU }, { id: SYSTEM }], false))
    ).toEqual([AU, SYSTEM])
    expect(
      ids(dedupeStripeProviders([{ id: STANDARD }, { id: CONNECT }, { id: AU }], false))
    ).toEqual([AU])
    // Connected partner: Connect wins, unchanged behaviour.
    expect(
      ids(dedupeStripeProviders([{ id: STANDARD }, { id: CONNECT }], true))
    ).toEqual([CONNECT])
  })
})
