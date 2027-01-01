import type { CollectionPlan } from "./deposit-collection"
import { isStripeAuProvider } from "./stripe-accounts"

/**
 * Whether this payment session should ask Stripe to keep the buyer's card.
 *
 * ## Only when there is a second half to collect
 *
 * Storing someone's payment method is not free of consequence, so it is not
 * default-on. The single condition is that the collection is a **deposit** —
 * i.e. a balance is owed later and the alternative is emailing a procurement
 * contact a link and hoping. A `full` collection has nothing left to charge, so
 * keeping the card would buy nothing and store something anyway.
 *
 * 🔑 The decision reads `plan.basis`, the same figure that decided how much to
 * charge now. Re-deriving "is this a deposit?" from the schedule a second time
 * is how two answers to one question start to disagree — the plan is already
 * the one place that decision lives.
 *
 * ## Cards only
 *
 * `off_session` reuse works for cards. Our Stripe provider runs with
 * `automatic_payment_methods` enabled, so a session may also offer redirect
 * methods that can never be charged unattended. That is not a reason to refuse
 * the flag — the saved card is a *fast path*, and the balance pay link remains
 * the fallback for every buyer whose method cannot be reused or whose
 * off-session charge is declined.
 */
export const shouldSaveCardForLater = (plan: Pick<CollectionPlan, "basis">) =>
  plan.basis === "deposit"

/**
 * Does a deposit on this session keep the card for CARD payments only?
 *
 * ## Why: Afterpay on an Australian deposit
 *
 * A top-level `setup_future_usage` tells Stripe every method on the intent must
 * be reusable, and Stripe then drops the ones that are not ("when you set
 * setup_future_usage, those payment methods are automatically filtered out").
 * Afterpay is one of them. So an AUD design order paying a deposit was offered
 * a card and nothing else, while the same cart paid in full was offered
 * Afterpay too.
 *
 * Asking for the card under `payment_method_options.card` keeps it exactly as
 * before when the buyer pays by card, and leaves the single-use methods on
 * offer.
 *
 * ## Why only the Australian account in AUD
 *
 * Afterpay is what this is for, and Stripe offers it only on an Australian
 * account charging AUD. Everywhere else the top-level flag stays, so no other
 * region, and no partner's own Stripe or Connect account, is offered a method
 * today that it was not offered yesterday.
 */
export const savesCardPerMethod = (session?: {
  providerId?: string | null
  currencyCode?: string | null
}): boolean =>
  isStripeAuProvider(session?.providerId) &&
  String(session?.currencyCode ?? "").toLowerCase() === "aud"

export type SaveCardSessionData =
  | Record<string, never>
  | { setup_future_usage: "off_session" }
  | { payment_method_options: { card: { setup_future_usage: "off_session" } } }

/**
 * The `data` a Stripe payment session needs in order to keep the card.
 *
 * Returned as a spreadable object so a caller adds nothing at all when the
 * answer is no — an explicit `setup_future_usage: undefined` would still be a
 * key on the intent request, and the provider forwards `extra?.setup_future_usage`
 * straight through to Stripe.
 *
 * `session` says which account and currency the session is for; see
 * `savesCardPerMethod`. Left out, the top-level flag is sent as before.
 */
export const saveCardSessionData = (
  plan: Pick<CollectionPlan, "basis">,
  session?: { providerId?: string | null; currencyCode?: string | null }
): SaveCardSessionData => {
  if (!shouldSaveCardForLater(plan)) return {}
  return savesCardPerMethod(session)
    ? { payment_method_options: { card: { setup_future_usage: "off_session" } } }
    : { setup_future_usage: "off_session" }
}
