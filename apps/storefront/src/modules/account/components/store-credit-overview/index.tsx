import { convertToLocale } from "@lib/util/money"
import {
  accountCreditRows,
  accountCreditTotals,
  accountNeedsCodeSignIn,
  creditExpiryText,
  type AccountCredits,
} from "@lib/util/store-credit"
import StoreCreditCodeSignIn from "@modules/account/components/store-credit-code-sign-in"

/**
 * The customer's store credit: what is left to spend, then every credit they
 * were given and where it works. Rows and totals come from pure helpers
 * (`@lib/util/store-credit`, tested).
 */
const StoreCreditOverview = ({
  credits,
  email,
}: {
  credits: AccountCredits | null
  /** The signed-in customer's address, for the "sign in with a code" step. */
  email?: string | null
}) => {
  if (!credits) {
    return (
      <p className="text-base-regular text-ui-fg-subtle" data-testid="store-credit-unavailable">
        We could not load your store credit. Please try again in a moment.
      </p>
    )
  }

  // Signed in by password: the backend lists no credit for this session,
  // whatever the address has. "You have no store credit" would be untrue.
  if (accountNeedsCodeSignIn(credits)) {
    return <StoreCreditCodeSignIn email={email} />
  }

  const rows = accountCreditRows(credits.store_credits)
  const totals = accountCreditTotals(credits.balances)

  if (!rows.length) {
    return (
      <p className="text-base-regular text-ui-fg-subtle" data-testid="store-credit-empty">
        You have no store credit.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-y-8">
      {totals.length > 0 && (
        <div className="flex flex-col gap-y-4" data-testid="store-credit-totals">
          {totals.map((t) => {
            const money = (amount: number) =>
              convertToLocale({ amount, currency_code: t.currency_code })
            return (
              <div
                key={t.currency_code}
                className="flex flex-col gap-y-2 border-b border-gray-200 pb-4"
              >
                <div className="flex items-end justify-between">
                  <span className="text-large-semi">Left to spend</span>
                  <span className="text-xl-semi" data-testid="store-credit-total">
                    {money(t.total)}
                  </span>
                </div>
                {t.network > 0 && (
                  <div className="flex items-center justify-between text-base-regular text-ui-fg-subtle">
                    <span>Any JYT store</span>
                    <span>{money(t.network)}</span>
                  </div>
                )}
                {t.partner_stores > 0 && (
                  <div className="flex items-center justify-between text-base-regular text-ui-fg-subtle">
                    <span>One store only</span>
                    <span>{money(t.partner_stores)}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <ul className="flex flex-col gap-y-4" data-testid="store-credit-list">
        {rows.map((row) => {
          const money = (amount: number) =>
            convertToLocale({ amount, currency_code: row.currency_code })
          const expiry = creditExpiryText(row.expires_at)
          return (
            <li
              key={row.id}
              className="flex flex-col gap-y-1 border-b border-gray-200 pb-4"
              data-testid="store-credit-row"
            >
              <div className="flex items-start justify-between gap-x-4">
                <span className="text-base-semi">
                  {row.url ? (
                    <a
                      href={row.url}
                      className="underline hover:text-ui-fg-interactive"
                      data-testid="store-credit-store-link"
                    >
                      {row.where}
                    </a>
                  ) : (
                    row.where
                  )}
                </span>
                <span className="text-base-regular text-end" data-testid="store-credit-amounts">
                  {row.active
                    ? `${money(row.remaining)} left of ${money(row.amount)}`
                    : `${row.state} · ${money(row.amount)}`}
                </span>
              </div>
              {row.active && expiry && (
                <span className="text-small-regular text-ui-fg-subtle">
                  Use by {expiry}
                </span>
              )}
              {row.note && (
                <span className="text-small-regular text-ui-fg-subtle">
                  {row.note}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default StoreCreditOverview
