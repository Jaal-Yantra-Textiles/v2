import { HttpTypes } from "@medusajs/types"

import { Design } from "@lib/data/designs"
import { convertToLocale } from "@lib/util/money"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import ChevronDown from "@modules/common/icons/chevron-down"
import Thumbnail from "@modules/products/components/thumbnail"

import {
  countOf,
  featuredOrder,
  joinWords,
  orderJourney,
  profileGaps,
  type OrderJourney,
} from "./order-journey"

type OverviewProps = {
  customer: HttpTypes.StoreCustomer | null
  orders: HttpTypes.StoreOrder[] | null
  designs?: Design[]
}

/** What happens next for a made-to-order design, in one line. */
const DESIGN_NEXT: Record<string, string> = {
  Conceptual: "We are reviewing your design.",
  In_Development: "We are working out materials and making.",
  Technical_Review: "Our makers are checking how to make it.",
  Sample_Production: "A sample is being made.",
  Revision: "We are waiting for your changes.",
  Approved: "Approved and ready to be made.",
  Commerce_Ready: "Ready to order.",
  On_Hold: "On hold.",
  Rejected: "We could not take this design forward.",
}

const orderDate = (order: HttpTypes.StoreOrder) =>
  new Date(order.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })

const orderTotal = (order: HttpTypes.StoreOrder) =>
  convertToLocale({ amount: order.total, currency_code: order.currency_code })

/**
 * The thread: one knot per stage, filled as far as the order has come. It is
 * the one drawn thing on the page; everything around it stays plain.
 */
const Thread = ({ journey }: { journey: OrderJourney }) => {
  const reached = journey.steps.filter((s) => s.done).length
  return (
    <ol className="flex w-full items-start" aria-label="Where your order is">
      {journey.steps.map((step, i) => {
        const current = !journey.finished && i === reached
        return (
          <li key={step.label} className="relative flex min-w-0 flex-1 flex-col items-center">
            {i > 0 && (
              <span
                aria-hidden
                className={`absolute right-1/2 top-[7px] h-px w-full ${step.done ? "bg-[#2B3A67]" : "bg-gray-200"}`}
              />
            )}
            <span
              aria-hidden
              className={`relative z-[1] h-[15px] w-[15px] rounded-full border ${
                step.done
                  ? "border-[#2B3A67] bg-[#2B3A67]"
                  : current
                    ? "border-[#2B3A67] bg-white ring-4 ring-[#2B3A67]/10"
                    : "border-gray-300 bg-white"
              }`}
            />
            <span
              className={`mt-2 px-1 text-center text-xs leading-tight ${
                step.done || current ? "text-ui-fg-base" : "text-ui-fg-muted"
              } ${current ? "font-semibold" : ""}`}
            >
              {step.label}
              <span className="sr-only">{step.done ? " (done)" : current ? " (now)" : " (to come)"}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

const FeaturedOrder = ({ order }: { order: HttpTypes.StoreOrder }) => {
  const journey = orderJourney(order)
  const items = order.items ?? []
  const shown = items.slice(0, 4)
  const more = items.length - shown.length
  return (
    <section aria-labelledby="featured-order" className="rounded-2xl border border-ui-border-base p-5 small:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="featured-order" className="text-xl-semi">
          {journey.headline}
        </h2>
        <p className="text-small-regular text-ui-fg-subtle">
          Order{" "}
          <span data-testid="order-id" data-value={order.display_id}>
            #{order.display_id}
          </span>
          , placed <span data-testid="order-created-date">{orderDate(order)}</span>
        </p>
      </div>

      {shown.length > 0 && (
        <ul className="mt-5 flex gap-3">
          {shown.map((item) => (
            <li key={item.id} className="w-20 small:w-24">
              <Thumbnail thumbnail={item.thumbnail} images={[]} size="full" />
              <p className="mt-1.5 truncate text-xs text-ui-fg-subtle" title={item.title ?? undefined}>
                {item.product_title || item.title}
              </p>
            </li>
          ))}
          {more > 0 && (
            <li className="flex w-20 items-center text-small-regular text-ui-fg-subtle small:w-24">and {more} more</li>
          )}
        </ul>
      )}

      <div className="mt-7">
        <Thread journey={journey} />
      </div>

      <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-ui-border-base pt-5">
        <p className="text-base-regular">
          Total <span className="font-semibold" data-testid="order-amount">{orderTotal(order)}</span>
        </p>
        <LocalizedClientLink
          href={`/account/orders/details/${order.id}`}
          className="rounded-full bg-ui-fg-base px-5 py-2 text-small-semi text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B3A67]"
          data-testid="open-order-button"
        >
          View order #{order.display_id}
        </LocalizedClientLink>
      </div>
    </section>
  )
}

/** One plain line that goes somewhere: what it is, and the one fact worth knowing. */
const AccountRow = ({
  href,
  title,
  fact,
  nudge,
  ...rest
}: {
  href: string
  title: string
  fact: string
  /** True when the fact is something the buyer still has to do. */
  nudge?: boolean
  "data-testid"?: string
  "data-value"?: string | number
}) => (
  <li>
    <LocalizedClientLink
      href={href}
      className="group flex items-center justify-between gap-4 py-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2B3A67]"
    >
      <span className="flex min-w-0 flex-col small:flex-row small:items-baseline small:gap-4">
        <span className="text-base-semi small:w-32 small:flex-none">{title}</span>
        <span className={`text-base-regular ${nudge ? "text-ui-fg-base" : "text-ui-fg-subtle"}`} {...rest}>
          {fact}
        </span>
      </span>
      <ChevronDown className="-rotate-90 flex-none text-ui-fg-muted group-hover:text-ui-fg-base" />
    </LocalizedClientLink>
  </li>
)

const Overview = ({ customer, orders, designs }: OverviewProps) => {
  const all = orders ?? []
  const featured = featuredOrder(all)
  const others = all.filter((o) => o.id !== featured?.id).slice(0, 4)
  const recentDesigns = (designs ?? []).slice(0, 3)
  const gaps = profileGaps(customer)
  const addressCount = customer?.addresses?.length || 0
  const completion = getProfileCompletion(customer)

  return (
    <div data-testid="overview-page-wrapper" className="flex flex-col gap-y-10">
      <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h1 className="text-2xl-semi" data-testid="welcome-message" data-value={customer?.first_name}>
          {customer?.first_name ? `Hello ${customer.first_name}` : "Hello"}
        </h1>
        <p className="text-small-regular text-ui-fg-subtle">
          Signed in as{" "}
          <span className="font-semibold text-ui-fg-base" data-testid="customer-email" data-value={customer?.email}>
            {customer?.email}
          </span>
        </p>
      </header>

      {featured ? (
        <div data-testid="orders-wrapper">
          <div data-testid="order-wrapper" data-value={featured.id}>
            <FeaturedOrder order={featured} />
          </div>
        </div>
      ) : (
        <section className="rounded-2xl border border-ui-border-base p-5 small:p-8" data-testid="orders-wrapper">
          <h2 className="text-xl-semi" data-testid="no-orders-message">
            You have not ordered anything yet.
          </h2>
          <p className="mt-2 max-w-prose text-base-regular text-ui-fg-subtle">
            When you do, you can follow it here from the day it is placed to the day it reaches you.
          </p>
          <LocalizedClientLink
            href="/store"
            className="mt-5 inline-block rounded-full bg-ui-fg-base px-5 py-2 text-small-semi text-white hover:opacity-90"
          >
            Browse the store
          </LocalizedClientLink>
        </section>
      )}

      <nav aria-label="Your account">
        <ul className="divide-y divide-ui-border-base border-y border-ui-border-base">
          <AccountRow
            href="/account/orders"
            title="Orders"
            fact={all.length ? countOf(all.length, "order", "orders") : "None yet"}
          />
          <AccountRow
            href="/account/designs"
            title="My designs"
            fact={designs?.length ? countOf(designs.length, "design", "designs") : "Design a piece of your own"}
          />
          <AccountRow
            href="/account/addresses"
            title="Addresses"
            fact={addressCount ? `${countOf(addressCount, "address", "addresses")} saved` : "Add one for a quicker checkout"}
            nudge={!addressCount}
            data-testid="addresses-count"
            data-value={addressCount}
          />
          <AccountRow
            href="/account/profile"
            title="Profile"
            fact={gaps.length ? `Add ${joinWords(gaps)}` : "Complete"}
            nudge={gaps.length > 0}
            data-testid="customer-profile-completion"
            data-value={completion}
          />
        </ul>
      </nav>

      {recentDesigns.length > 0 && (
        <section aria-labelledby="recent-designs">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 id="recent-designs" className="text-large-semi">
              Your designs
            </h2>
            <LocalizedClientLink href="/account/designs" className="text-small-regular underline text-ui-fg-subtle hover:text-ui-fg-base">
              See all designs
            </LocalizedClientLink>
          </div>
          <ul className="flex flex-col divide-y divide-ui-border-base">
            {recentDesigns.map((design) => (
              <li key={design.id} className="flex items-center gap-4 py-3">
                {design.thumbnail_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={design.thumbnail_url} alt="" className="h-14 w-14 flex-none rounded-lg border border-ui-border-base object-cover" />
                ) : (
                  <span aria-hidden className="h-14 w-14 flex-none rounded-lg border border-dashed border-ui-border-base" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-base-semi">{design.name}</p>
                  <p className="text-small-regular text-ui-fg-subtle">
                    {DESIGN_NEXT[design.status || "Conceptual"] ?? (design.status || "").replace(/_/g, " ")}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {others.length > 0 && (
        <section aria-labelledby="other-orders">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 id="other-orders" className="text-large-semi">
              Other orders
            </h2>
            <LocalizedClientLink href="/account/orders" className="text-small-regular underline text-ui-fg-subtle hover:text-ui-fg-base">
              See all orders
            </LocalizedClientLink>
          </div>
          <ul className="divide-y divide-ui-border-base">
            {others.map((order) => (
              <li key={order.id}>
                <LocalizedClientLink
                  href={`/account/orders/details/${order.id}`}
                  className="group flex items-center justify-between gap-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2B3A67]"
                >
                  <span className="min-w-0">
                    <span className="block text-base-semi">
                      #{order.display_id}, {orderDate(order)}
                    </span>
                    <span className="block truncate text-small-regular text-ui-fg-subtle">{orderJourney(order).headline}</span>
                  </span>
                  <span className="flex flex-none items-center gap-3">
                    <span className="text-base-regular">{orderTotal(order)}</span>
                    <ChevronDown className="-rotate-90 text-ui-fg-muted group-hover:text-ui-fg-base" />
                  </span>
                </LocalizedClientLink>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

const getProfileCompletion = (customer: HttpTypes.StoreCustomer | null) => {
  if (!customer) return 0
  let count = 0
  if (customer.email) count++
  if (customer.first_name && customer.last_name) count++
  if (customer.phone) count++
  if (customer.addresses?.find((addr) => addr.is_default_billing)) count++
  return (count / 4) * 100
}

export default Overview
