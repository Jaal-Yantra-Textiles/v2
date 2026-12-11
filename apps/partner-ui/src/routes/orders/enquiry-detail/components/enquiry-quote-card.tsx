import { Button, Text, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Thumbnail } from "../../../../components/common/thumbnail"
import {
  EnquiryQuote,
  useAcceptEnquiryQuote,
} from "../../../../hooks/api/partner-enquiries"
import { QuoteStatusBadge } from "../../common/enquiry-badges"
import {
  canAcceptQuote,
  quoteEffectiveStatus,
} from "../../common/enquiry-helpers"
import { formatMoney } from "../../common/purchase-format"

/**
 * One supplier's quote, as the producer sees it (#2856).
 *
 * "Accept & pay" runs the same accept as the public quote page: it builds a
 * cart on the supplier's store at the quoted prices and hands back the
 * checkout link. Opened in a new tab (the app's webview opens `_blank` in the
 * system browser, as every other pay link here does). If the browser blocks
 * the popup, the link stays on the card to tap.
 */
export const EnquiryQuoteCard = ({
  enquiryId,
  quote,
  isBest,
}: {
  enquiryId: string
  quote: EnquiryQuote
  isBest: boolean
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const accept = useAcceptEnquiryQuote(enquiryId)
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null)
  const [emailed, setEmailed] = useState(false)

  const status = quoteEffectiveStatus(quote)
  const accepted = !!quote.accepted_cart_id
  const acceptable = canAcceptQuote(quote)
  const money = (n: number | null | undefined) =>
    n === null || n === undefined ? "—" : formatMoney(n, quote.currency_code)

  const handleAccept = async () => {
    const confirmed = await prompt({
      title: t("enquiries.accept.title", "Accept this quote?"),
      description: t(
        "enquiries.accept.description",
        "You are accepting {{supplier}}'s quote for {{total}}, delivered. We will open the payment page next.",
        {
          supplier: quote.supplier_name ?? "this supplier",
          total: money(quote.quoted_landed_total),
        }
      ),
      confirmText: t("enquiries.accept.confirm", "Accept & pay"),
      cancelText: t("actions.cancel", "Cancel"),
    })
    if (!confirmed) return

    try {
      const res = await accept.mutateAsync({ quote_id: quote.id })
      if (res.checkout_url) {
        setCheckoutUrl(res.checkout_url)
        window.open(res.checkout_url, "_blank", "noopener,noreferrer")
        toast.success(
          t("enquiries.accept.success", "Quote accepted. Opening the payment page.")
        )
      } else {
        setEmailed(true)
        toast.success(
          t(
            "enquiries.accept.emailed",
            "Quote accepted. We have emailed you the payment link."
          )
        )
      }
    } catch (e: any) {
      toast.error(
        e?.message ?? t("enquiries.accept.error", "Could not accept the quote.")
      )
    }
  }

  return (
    <div className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex flex-col gap-y-1 sm:flex-row sm:items-start sm:justify-between sm:gap-x-4">
        <div className="flex flex-wrap items-center gap-2">
          <Text size="small" weight="plus">
            {quote.supplier_name ?? "Supplier"}
          </Text>
          <QuoteStatusBadge status={status} accepted={accepted} />
          {isBest ? (
            <Text size="xsmall" className="text-ui-fg-interactive">
              Lowest total
            </Text>
          ) : null}
        </div>
        <Text size="xsmall" className="text-ui-fg-subtle">
          {quote.expires_at
            ? `Valid until ${new Date(quote.expires_at).toLocaleDateString()}`
            : "No expiry"}
        </Text>
      </div>

      <ul className="flex flex-col gap-y-2">
        {(quote.lines ?? []).map((l, i) => (
          <li
            key={`${l.variant_id}-${i}`}
            className="flex items-center gap-x-3"
          >
            <Thumbnail src={l.thumbnail} alt={l.title ?? undefined} />
            <div className="flex min-w-0 flex-1 flex-col">
              <Text size="small" className="break-words">
                {l.title ?? "Item"}
              </Text>
              <Text size="xsmall" className="text-ui-fg-subtle">
                {l.quantity} × {money(l.quoted_unit_amount)}
              </Text>
            </div>
            <Text size="small" className="shrink-0">
              {money(l.quoted_subtotal)}
            </Text>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-y-1 border-t border-ui-border-base pt-3">
        <div className="flex justify-between gap-x-4">
          <Text size="small" className="text-ui-fg-subtle">
            Items
          </Text>
          <Text size="small">{money(quote.quoted_subtotal)}</Text>
        </div>
        <div className="flex justify-between gap-x-4">
          <Text size="small" className="text-ui-fg-subtle">
            Freight
          </Text>
          <Text size="small">{money(quote.quoted_freight)}</Text>
        </div>
        <div className="flex justify-between gap-x-4">
          <Text size="small" weight="plus">
            Landed total
          </Text>
          <Text size="small" weight="plus">
            {money(quote.quoted_landed_total)}
          </Text>
        </div>
      </div>

      {acceptable && !checkoutUrl && !emailed ? (
        <Button
          size="small"
          className="w-full sm:w-auto sm:self-end"
          isLoading={accept.isPending}
          onClick={handleAccept}
        >
          {t("enquiries.accept.action", "Accept & pay")}
        </Button>
      ) : null}

      {checkoutUrl ? (
        <div className="flex flex-col gap-y-2 rounded-md bg-ui-bg-subtle p-3">
          <Text size="small">
            Accepted. If the payment page did not open, tap below.
          </Text>
          <Button
            size="small"
            variant="secondary"
            className="w-full sm:w-auto sm:self-start"
            asChild
          >
            <a href={checkoutUrl} target="_blank" rel="noopener noreferrer">
              Open payment page
            </a>
          </Button>
        </div>
      ) : null}

      {emailed ? (
        <div className="rounded-md bg-ui-bg-subtle p-3">
          <Text size="small">
            Accepted. We have emailed you the payment link.
          </Text>
        </div>
      ) : null}
    </div>
  )
}
