import { Heading, Text } from "@medusajs/ui"
import type { Metadata } from "next"

import { prepareBalance } from "@lib/data/balance-payments"
import { convertToLocale } from "@lib/util/money"
import PayCollectionWrapper from "@modules/checkout/components/payment-collection/pay-collection-wrapper"

/**
 * `/pay/balance/:id` — the buyer pays the BALANCE of a deposit order on the
 * shop they bought from. `:id` is the payment schedule id from the balance
 * email; it is the credential, as on every payment link.
 *
 * Replaces `v3.jaalyantra.com/stripe/pay/balance/:id` for new links. That page
 * stays up for links already sent; both pay the same Stripe session.
 *
 * After paying, Stripe returns the buyer to this same page. The backend
 * reconciles first, so the reload shows "Balance paid", not the form again.
 */
export const metadata: Metadata = {
  title: "Pay the balance of your order",
  robots: { index: false, follow: false },
}

// Money is live and a stale "unpaid" page invites a second payment.
export const dynamic = "force-dynamic"

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="content-container flex justify-center py-12">
      <div className="w-full max-w-2xl flex flex-col gap-y-8">{children}</div>
    </div>
  )
}

function Message({ title, body }: { title: string; body: string }) {
  return (
    <Shell>
      <Heading level="h1" className="text-2xl-semi">
        {title}
      </Heading>
      <Text className="text-ui-fg-subtle">{body}</Text>
    </Shell>
  )
}

export default async function BalancePaymentPage(props: {
  params: Promise<{ id: string; countryCode: string }>
}) {
  const { id } = await props.params
  const result = await prepareBalance(id)

  if (result.state === "unavailable") {
    return (
      <Message
        title="We can't load this payment right now"
        body="Something on our side is not responding. Your link is fine and nothing has been charged. Please refresh this page in a few minutes; if it still won't load, reply to your order email and we will sort it out."
      />
    )
  }
  if (result.state === "not_found") {
    return (
      <Message
        title="Payment link"
        body="This payment link is not valid. If you were sent it recently, please reply to your order email and we will send a new one."
      />
    )
  }

  const { state, balance, order, payment_session } = result.prepared
  const currency = balance.currency_code ?? order?.currency_code ?? ""
  const fmt = (v: number) => convertToLocale({ amount: Number(v) || 0, currency_code: currency })
  const amountLabel = fmt(balance.amount)
  const orderRef = order?.display_id ? ` on order #${order.display_id}` : ""

  if (state === "paid") {
    return (
      <Message
        title="Balance paid"
        body={`The balance${orderRef} has been paid. There is nothing more to do; you can close this window.`}
      />
    )
  }
  if (state === "waived") {
    return (
      <Message
        title="Nothing to pay"
        body={`The balance${orderRef} was waived. There is nothing more to pay.`}
      />
    )
  }
  if (state === "not_due") {
    return (
      <Message
        title="Not due yet"
        body="The balance on this order is not due yet. We will send you a link when your order is ready."
      />
    )
  }
  if (state === "unavailable" || !payment_session?.client_secret) {
    return (
      <Message
        title="Payment link"
        body="This payment link cannot be opened just now. Please reply to your order email and we will send a new one."
      />
    )
  }

  // Show total and deposit only when they explain the amount due. A credit or
  // an edit can move the balance, and three figures that do not add up on a
  // payment page make a buyer think they are being overcharged.
  const breakdownAddsUp =
    balance.total_due > 0 &&
    balance.deposit_amount > 0 &&
    Math.round((balance.total_due - balance.deposit_amount) * 100) ===
      Math.round(balance.amount * 100)

  const orderDate = order?.created_at
    ? new Date(order.created_at).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null

  return (
    <Shell>
      <div>
        <Heading level="h1" className="text-2xl-semi mb-2">
          Pay the balance of your order
        </Heading>
        <Text className="text-ui-fg-subtle">
          {order?.display_id
            ? `Order #${order.display_id}${orderDate ? ` · placed ${orderDate}` : ""}`
            : "Outstanding balance"}
        </Text>
      </div>

      <div className="rounded-lg border border-ui-border-base bg-ui-bg-subtle p-4">
        <Text className="txt-medium-plus text-ui-fg-base mb-1">
          Your deposit is paid. This is the rest.
        </Text>
        <Text className="txt-small text-ui-fg-subtle">
          You paid a deposit when you ordered. Only the remaining {amountLabel} is
          due now; nothing you have already paid is charged again.
        </Text>
      </div>

      {order && order.items.length > 0 && (
        <div className="rounded-lg border border-ui-border-base divide-y divide-ui-border-base">
          <div className="px-4 py-3">
            <Text className="txt-small-plus text-ui-fg-base">What is in your order</Text>
          </div>
          {order.items.map((item) => (
            <div key={item.id} className="flex items-center gap-x-4 p-4">
              {item.thumbnail && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.thumbnail}
                  alt=""
                  className="h-14 w-14 rounded object-cover bg-ui-bg-subtle"
                />
              )}
              <div className="flex-1 min-w-0">
                <Text className="txt-medium-plus text-ui-fg-base truncate">{item.title}</Text>
                {item.variant_title && (
                  <Text className="txt-small text-ui-fg-subtle truncate">
                    {item.variant_title}
                  </Text>
                )}
              </div>
              <Text className="txt-small text-ui-fg-subtle shrink-0">× {item.quantity}</Text>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-y-2 border-t border-ui-border-base pt-4">
        {breakdownAddsUp && (
          <div className="flex items-center justify-between">
            <Text className="txt-small text-ui-fg-subtle">Order total</Text>
            <Text className="txt-small text-ui-fg-subtle">{fmt(balance.total_due)}</Text>
          </div>
        )}
        {breakdownAddsUp && (
          <div className="flex items-center justify-between">
            <Text className="txt-small text-ui-fg-subtle">Deposit paid</Text>
            <Text className="txt-small text-ui-fg-subtle">− {fmt(balance.deposit_amount)}</Text>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-ui-border-base pt-2 mt-1">
          <Text className="txt-medium-plus text-ui-fg-base">Amount due now</Text>
          <Text className="txt-medium-plus text-ui-fg-base">{amountLabel}</Text>
        </div>
      </div>

      <PayCollectionWrapper clientSecret={payment_session.client_secret} amountLabel={amountLabel} providerId={payment_session.provider_id} connectAccountId={payment_session.connect_account_id} />
    </Shell>
  )
}
