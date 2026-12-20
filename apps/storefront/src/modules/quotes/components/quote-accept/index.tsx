"use client"

import { Button, Checkbox, Input, Text, clx } from "@medusajs/ui"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { convertToLocale } from "@lib/util/money"
import { acceptQuote } from "@lib/data/quotes"
import type { QuoteAcceptance } from "@lib/data/quotes"
import {
  basketPieces,
  buildAcceptExtras,
  extraLineTotal,
  extraPerText,
  ticksTotal,
  type ExtraTicks,
  type QuoteExtraAccepted,
  type QuoteExtraOffer,
} from "@lib/util/quote-lines"

/**
 * Accept the quote and go to checkout (#1439 S11).
 *
 * ## The conventional route
 *
 * There is no bespoke payment screen here. Accepting builds a real Medusa cart
 * — the buyer's own customer, their price list, a freight option minted in the
 * lane the quote was rated in — and hands them to the storefront's normal
 * checkout. Every provider, every totals rule and every completion path is then
 * the one the shop already uses and already tests.
 *
 * ## Two refusals worth reading
 *
 * 🔴 `can_accept` is the BACKEND's verdict, not a guess made here. A quote
 * whose freight was named by hand on a lane that rated nothing has no shipping
 * option to carry into the cart, so it can be quoted and cannot be accepted.
 * Rendering a button that 500s on click is how a buyer decides the supplier is
 * not serious — the reason is shown instead.
 *
 * 🔴 The redirect happens only after the server action returns. The cart cookie
 * is written inside that response, so navigating first lands the buyer on a
 * checkout with an empty cart — the same trap as add-to-cart.
 */
const QuoteAcceptPanel = ({
  token,
  acceptance,
  countryCode,
  lines,
  extras = [],
  acceptedExtras = null,
  className,
}: {
  token: string
  acceptance: QuoteAcceptance
  /**
   * 🔴 The QUOTE's destination country, not the route segment (#1787). The
   * caller resolves it; this panel must not fall back to `useParams`. Pushing
   * to the segment the buyer happens to be under sent an AU buyer to
   * `/in/checkout`, where payment providers resolve from India (PayU, never
   * Stripe) and the address form's country select — scoped to the region —
   * offered only `in` against her `au` address and silently refused to submit.
   */
  countryCode: string
  /**
   * Outer spacing, owned by the LAYOUT rather than by this panel (#1439 S14).
   *
   * It used to hardcode `mt-10`, which is right when it sits under the totals
   * in a single column and wrong in the sticky right rail, where that margin
   * pushes it away from the top the rail is pinned to. The panel should not
   * have an opinion about where the page puts it.
   */
  className?: string
  /**
   * The basket as the server priced it, passed straight through to the accept
   * call (#1439 S13). Not read from the URL and not recomputed here — the
   * numbers above this button were rendered from these exact lines, so these
   * are the ones the buyer is agreeing to.
   */
  lines: Array<{ variant_id: string; quantity: number }>
  /**
   * Optional extras the supplier offered (#2981). The buyer ticks them here;
   * none is in `acceptance.total_due`, so the panel states what they add
   * separately rather than pretending to re-price the order.
   */
  extras?: QuoteExtraOffer[]
  /** What was picked at accept; shown read-only once accepted. */
  acceptedExtras?: QuoteExtraAccepted[] | null
}) => {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // Ticked extras (id → count). Nothing is ticked by default.
  const [ticks, setTicks] = useState<ExtraTicks>({})
  const pieces = basketPieces(lines)
  const extrasAdded = ticksTotal(extras, ticks, pieces)

  // `mt-10` only when the caller has no opinion — the single-column fallback.
  const wrapper = clx(
    "rounded-lg border border-ui-border-base p-6",
    className ?? "mt-10"
  )

  const money = (amount: number | null) =>
    amount === null
      ? "—"
      : convertToLocale({ amount, currency_code: acceptance.currency_code })

  const go = () => {
    setError(null)
    startTransition(async () => {
      const { cart_id, error } = await acceptQuote(
        token,
        lines,
        buildAcceptExtras(extras, ticks)
      )
      if (!cart_id) {
        setError(error ?? "The order could not be started.")
        return
      }
      // `refresh` first: the quote is now accepted, and the server component
      // above should not keep rendering an un-accepted document behind us.
      router.refresh()
      router.push(`/${countryCode}/checkout?step=address`)
    })
  }

  if (acceptance.accepted) {
    return (
      <div className={clx(wrapper, "bg-ui-bg-subtle")}>
        <Text className="txt-medium-plus text-ui-fg-base">
          You have accepted this quote
        </Text>
        <Text className="txt-small text-ui-fg-subtle mt-1">
          Your order is waiting at checkout with these prices held. Opening it
          again will not create a second order.
        </Text>
        {acceptedExtras?.length ? (
          <div className="mt-4 border-t border-ui-border-base pt-3">
            <Text className="txt-small-plus text-ui-fg-base">
              Extras you added
            </Text>
            <dl className="mt-2 flex flex-col gap-y-2">
              {acceptedExtras.map((x) => (
                <div
                  key={x.id}
                  className="flex items-center justify-between gap-x-4"
                >
                  <dt className="txt-small text-ui-fg-subtle">
                    {x.label}
                    {x.per === "each" && x.count ? ` × ${x.count}` : ""}
                    {x.per === "piece" ? ` × ${x.quantity}` : ""}
                  </dt>
                  <dd className="txt-small text-ui-fg-base">
                    +{money(x.total)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
        <Button
          variant="secondary"
          className="mt-4"
          onClick={() => router.push(`/${countryCode}/checkout?step=address`)}
        >
          Continue to checkout
        </Button>
      </div>
    )
  }

  if (!acceptance.can_accept) {
    return (
      <div className={clx(wrapper, "bg-ui-bg-subtle")}>
        <Text className="txt-medium-plus text-ui-fg-base">
          This quote cannot be ordered online
        </Text>
        <Text className="txt-small text-ui-fg-subtle mt-1">
          {acceptance.blocked_reason}
        </Text>
      </div>
    )
  }

  return (
    <div className={wrapper}>
      <Text className="txt-medium-plus text-ui-fg-base">Ready to order?</Text>

      {/* The split is stated BEFORE the button, not on the next screen. The one
          thing a buyer must not discover at a payment page is how much of the
          total is being asked for now. */}
      <dl className="mt-4 flex flex-col gap-y-2">
        <div className="flex items-center justify-between">
          <dt className="txt-small text-ui-fg-subtle">
            Pay now — {acceptance.deposit_pct}% deposit
          </dt>
          <dd className="txt-medium-plus text-ui-fg-base">
            {money(acceptance.deposit_amount)}
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="txt-small text-ui-fg-subtle">
            Balance, before dispatch
          </dt>
          <dd className="txt-medium text-ui-fg-subtle">
            {money(acceptance.balance_amount)}
          </dd>
        </div>
        <div className="flex items-center justify-between border-t border-ui-border-base pt-2">
          <dt className="txt-small-plus text-ui-fg-base">Order total</dt>
          <dd className="txt-medium-plus text-ui-fg-base">
            {money(acceptance.total_due)}
          </dd>
        </div>
      </dl>

      {extras.length ? (
        <div className="mt-5 flex flex-col gap-y-3 border-t border-ui-border-base pt-4">
          <Text className="txt-small-plus text-ui-fg-base">
            Extras, pick any you want
          </Text>
          {extras.map((x) => {
            const ticked = x.id in ticks
            const inputId = `quote-extra-${x.id}`
            return (
              <div key={x.id} className="flex items-start gap-x-3">
                <Checkbox
                  id={inputId}
                  className="mt-0.5"
                  checked={ticked}
                  onCheckedChange={(v) =>
                    setTicks((prev) => {
                      const next = { ...prev }
                      if (v === true) next[x.id] = prev[x.id] ?? 1
                      else delete next[x.id]
                      return next
                    })
                  }
                />
                <label
                  htmlFor={inputId}
                  className="flex min-w-0 flex-1 flex-col"
                >
                  <span className="txt-small text-ui-fg-base break-words">
                    {x.label}
                  </span>
                  <span className="txt-xsmall text-ui-fg-subtle">
                    +{money(x.amount)} {extraPerText(x, pieces)}
                    {x.note ? ` · ${x.note}` : ""}
                  </span>
                </label>
                {ticked && x.per === "each" ? (
                  <Input
                    type="number"
                    min={1}
                    size="small"
                    className="w-16"
                    aria-label={`How many ${x.each_label || "unit"}s`}
                    value={ticks[x.id] ?? 1}
                    onChange={(e) =>
                      setTicks((prev) => ({
                        ...prev,
                        [x.id]: Math.max(
                          1,
                          Math.floor(Number(e.target.value) || 1)
                        ),
                      }))
                    }
                  />
                ) : null}
                <span className="txt-small text-ui-fg-base shrink-0">
                  {ticked
                    ? `+${money(extraLineTotal(x, ticks[x.id], pieces))}`
                    : ""}
                </span>
              </div>
            )
          })}
          <div className="flex items-center justify-between">
            <Text className="txt-small text-ui-fg-subtle">
              Extras you picked
            </Text>
            <Text className="txt-small-plus text-ui-fg-base">
              {extrasAdded > 0 ? `+${money(extrasAdded)}` : money(0)}
            </Text>
          </div>
          {extrasAdded > 0 ? (
            <Text className="txt-xsmall text-ui-fg-muted">
              Added to your order at checkout, on top of the order total above.
              Tax applies to them as it does to the goods.
            </Text>
          ) : null}
        </div>
      ) : null}

      <Button
        className="mt-5 w-full"
        isLoading={pending}
        disabled={pending}
        onClick={go}
      >
        Accept and order
      </Button>

      <Text className="txt-small text-ui-fg-muted mt-3">
        Accepting holds these prices for your order. You will confirm your
        delivery address and pay the deposit at checkout.
      </Text>

      {error ? (
        <div className="mt-4 rounded-md border border-ui-tag-red-border bg-ui-tag-red-bg p-3">
          <Text className="txt-small text-ui-tag-red-text">{error}</Text>
        </div>
      ) : null}
    </div>
  )
}

export default QuoteAcceptPanel
