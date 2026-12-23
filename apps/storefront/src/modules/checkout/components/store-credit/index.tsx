"use client"

import { Button, Heading, Input, Text } from "@medusajs/ui"
import { useParams, useRouter } from "next/navigation"
import React from "react"

import { applyStoreCredit, removeStoreCredit } from "@lib/data/store-credit"
import { convertToLocale } from "@lib/util/money"
import {
  creditBlockState,
  creditMovedNote,
  parseCreditAmount,
  signInHref,
  type CartCreditView,
} from "@lib/util/store-credit"
import StoreCreditCodeSignIn from "@modules/account/components/store-credit-code-sign-in"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { useCartUpdate } from "@modules/checkout/context/cart-update-context"
import ErrorMessage from "../error-message"

type StoreCreditProps = {
  /** The backend's answer for this cart; null for a guest or a failed lookup. */
  view: CartCreditView | null
  signedIn: boolean
  /** The signed-in customer's address, for the "sign in with a code" step. */
  email?: string | null
}

/**
 * Store credit at checkout, beside the promotion code.
 *
 * What to show is decided by `creditBlockState` (pure, tested). This component
 * only draws it and calls the two server actions.
 *
 * `view` is a prop from a SERVER component, so after a change the page is
 * re-fetched (`router.refresh()`): the totals, the payment step and this block
 * must all read the same cart. See the note in `discount-code` (#2194).
 */
const StoreCredit: React.FC<StoreCreditProps> = ({ view, signedIn, email }) => {
  const router = useRouter()
  const { countryCode } = useParams() as { countryCode?: string }
  const { trackCartUpdate } = useCartUpdate()
  const [isBusy, setIsBusy] = React.useState(false)
  const [error, setError] = React.useState("")
  const [showAmount, setShowAmount] = React.useState(false)
  const [amountText, setAmountText] = React.useState("")
  // Only known from the answer to an apply, so it lives here, not in `view`.
  const [movedNote, setMovedNote] = React.useState<string | null>(null)
  const [, startTransition] = React.useTransition()

  const state = creditBlockState(view, signedIn)

  if (state.kind === "hidden") return null

  if (state.kind === "sign_in") {
    return (
      <p className="txt-medium text-ui-fg-subtle" data-testid="store-credit-sign-in">
        Have store credit?{" "}
        <LocalizedClientLink
          href={signInHref(`/${countryCode ?? ""}/checkout`)}
          className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover underline"
          data-testid="store-credit-sign-in-link"
        >
          Sign in to use it
        </LocalizedClientLink>
      </p>
    )
  }

  if (state.kind === "verify_email") {
    return <StoreCreditCodeSignIn email={email} />
  }

  const money = (amount: number) =>
    convertToLocale({ amount, currency_code: state.currency_code })

  const run = async (action: () => ReturnType<typeof applyStoreCredit>) => {
    if (isBusy) return
    setError("")
    setIsBusy(true)
    try {
      // Tracked, so the order summary shows the total as updating meanwhile.
      const result = await trackCartUpdate(action)
      if (!result.ok) {
        setError(result.error)
        setMovedNote(null)
      } else {
        setShowAmount(false)
        setAmountText("")
        setMovedNote(creditMovedNote(result.store_credit))
      }
      startTransition(() => router.refresh())
    } catch {
      setError("Something went wrong. Please try again.")
    } finally {
      setIsBusy(false)
    }
  }

  const useAll = () => run(() => applyStoreCredit(null))
  const remove = () => run(() => removeStoreCredit())
  const useAmount = (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = parseCreditAmount(amountText, state.max)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    void run(() => applyStoreCredit(parsed.amount))
  }

  return (
    <div
      className="w-full flex flex-col rounded-rounded border border-ui-border-base bg-white p-4"
      data-testid="store-credit"
    >
      <div className="txt-medium flex flex-col gap-y-3">
        <Heading level="h2" className="txt-medium-plus">
          Store credit
        </Heading>

        {state.applied > 0 ? (
          <div className="flex flex-col gap-y-1">
            <div className="flex items-center justify-between gap-x-3">
              <Text className="txt-medium text-ui-fg-base" data-testid="store-credit-applied">
                {money(state.applied)} of your credit is on this order
              </Text>
              <button
                type="button"
                onClick={remove}
                disabled={isBusy}
                className="txt-medium text-ui-fg-interactive hover:text-ui-fg-interactive-hover disabled:opacity-50"
                data-testid="store-credit-remove"
              >
                Remove
              </button>
            </div>
            <Text className="txt-small text-ui-fg-subtle" data-testid="store-credit-left-to-pay">
              {state.left_to_pay > 0
                ? `Left to pay: ${money(state.left_to_pay)}`
                : "Nothing left to pay."}
            </Text>
          </div>
        ) : state.available > 0 ? (
          <div className="flex items-center justify-between gap-x-3">
            <Text className="txt-medium text-ui-fg-base" data-testid="store-credit-available">
              You have {money(state.available)} to use in this store.
            </Text>
            {state.can_apply && (
              <Button
                type="button"
                variant="secondary"
                onClick={useAll}
                disabled={isBusy}
                isLoading={isBusy && !showAmount}
                className="flex-none"
                data-testid="store-credit-apply"
              >
                Use my credit
              </Button>
            )}
          </div>
        ) : null}

        {/* The store's own limit, in the backend's words, when it is lower
            than the credit held. */}
        {state.cap_message && (
          <Text className="txt-small text-ui-fg-subtle" data-testid="store-credit-cap">
            {state.cap_message}
          </Text>
        )}

        {state.can_apply && (
          <>
            <button
              type="button"
              onClick={() => {
                setShowAmount(!showAmount)
                setError("")
              }}
              className="txt-small self-start text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
              data-testid="store-credit-amount-toggle"
            >
              {state.applied > 0 ? "Change the amount" : "Use a smaller amount"}
            </button>

            {showAmount && (
              <form onSubmit={useAmount} className="flex w-full gap-x-2">
                <Input
                  className="size-full"
                  name="credit_amount"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={`Amount of credit to use, up to ${money(state.max)}`}
                  placeholder={`Up to ${money(state.max)}`}
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  disabled={isBusy}
                  data-testid="store-credit-amount-input"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="large"
                  disabled={isBusy}
                  isLoading={isBusy}
                  data-testid="store-credit-amount-apply"
                >
                  Apply
                </Button>
              </form>
            )}
          </>
        )}

        {movedNote && state.applied > 0 && (
          <Text className="txt-small text-ui-fg-muted" data-testid="store-credit-moved">
            {movedNote}
          </Text>
        )}

        <ErrorMessage error={error} data-testid="store-credit-error" />

        {state.unusable.length > 0 && (
          <ul className="flex flex-col gap-y-1" data-testid="store-credit-unusable">
            {state.unusable.map((c) => (
              <li key={c.id} className="txt-small text-ui-fg-muted">
                {money(c.remaining)} ({c.where}): {c.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export default StoreCredit
