import { Metadata } from "next"

import { retrieveCustomer } from "@lib/data/customer"
import { retrieveStoreCredits } from "@lib/data/store-credit"
import StoreCreditOverview from "@modules/account/components/store-credit-overview"

export const metadata: Metadata = {
  title: "Store credit",
  description: "Your store credit and where you can spend it.",
  robots: { index: false, follow: false },
}

export default async function StoreCreditPage() {
  const [credits, customer] = await Promise.all([
    retrieveStoreCredits(),
    retrieveCustomer().catch(() => null),
  ])

  return (
    <div className="w-full" data-testid="store-credit-page-wrapper">
      <div className="mb-8 flex flex-col gap-y-4">
        <h1 className="text-2xl-semi">Store credit</h1>
        <p className="text-base-regular">
          Credit you have been given. Use it at checkout: it comes off what you
          pay.
        </p>
      </div>
      <StoreCreditOverview credits={credits} email={customer?.email} />
    </div>
  )
}
