import { Button, Drawer, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { CardQuote, PurchaseBill, usePayPurchaseBillByCard } from "../../hooks/api/partner-purchases"

type Page = CardQuote & { url: string; expires_at: string }

const money = (amount: number, currency: string) => {
  const code = (currency || "inr").toUpperCase()
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: code }).format(Number(amount) || 0)
  } catch {
    return `${code} ${(Number(amount) || 0).toFixed(2)}`
  }
}
const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

/** The one line a partner reads before paying: the charge, the rupees it stands for, the rate and its day. */
export const cardLine = (q: CardQuote) =>
  `You pay ${money(q.charged_amount, q.charge_currency)} (${money(q.amount_inr, "inr")} at ${q.fx_rate}, ECB rate of ${day(q.fx_rate_date)}).`

/**
 * "Pay by international card" on a rupee bill, for a store that does not sell
 * in rupees. Pressing it asks the server for the price (the page never sets
 * it), then shows that price on top before the partner goes to the card page.
 */
export const CardPayButton = ({ bill }: { bill: PurchaseBill }) => {
  const [page, setPage] = useState<Page | null>(null)
  const { mutateAsync, isPending } = usePayPurchaseBillByCard(bill.id)

  const open = async () => {
    const live = bill.card_page
    if (live && new Date(live.expires_at).getTime() - Date.now() > 60 * 1000) {
      setPage(live)
      return
    }
    await mutateAsync(undefined, {
      onSuccess: ({ card }) => setPage({ ...card.quote, url: card.url, expires_at: card.expires_at }),
      onError: (e) => toast.error(e.message),
    })
  }

  return (
    <>
      <Button size="small" isLoading={isPending} onClick={open} type="button">
        Pay by international card
      </Button>
      <Drawer open={!!page} onOpenChange={(o) => !o && setPage(null)}>
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>Pay by international card</Drawer.Title>
          </Drawer.Header>
          {page ? (
            <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
              <Text size="small" weight="plus">{cardLine(page)}</Text>
              <dl className="flex flex-col gap-y-2">
                {(
                  [
                    ["Bill amount", money(page.amount_inr, "inr")],
                    ["Rate", `1 INR = ${page.fx_rate} ${page.charge_currency.toUpperCase()}`],
                    ["Rate date", `${day(page.fx_rate_date)} (European Central Bank)`],
                    ["Charged to your card", money(page.charged_amount, page.charge_currency)],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-x-4">
                    <Text size="small" className="text-ui-fg-subtle">{label}</Text>
                    <Text size="small">{value}</Text>
                  </div>
                ))}
              </dl>
              <Text size="small" className="text-ui-fg-subtle">
                This price holds until {clock(page.expires_at)}. After that, press the button again for a new price. Your
                bill is marked paid once the card payment is confirmed.
              </Text>
            </Drawer.Body>
          ) : null}
          <Drawer.Footer>
            <Drawer.Close asChild>
              <Button size="small" variant="secondary">Not now</Button>
            </Drawer.Close>
            {page ? (
              <Button size="small" asChild>
                <a href={page.url} target="_blank" rel="noopener noreferrer" onClick={() => setPage(null)}>
                  Go to the card page
                </a>
              </Button>
            ) : null}
          </Drawer.Footer>
        </Drawer.Content>
      </Drawer>
    </>
  )
}
