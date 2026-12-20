import { Button, Checkbox, Input, Text, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Thumbnail } from "../../../../components/common/thumbnail"
import {
  EnquiryQuote,
  useAcceptEnquiryQuote,
} from "../../../../hooks/api/partner-enquiries"
import { QuoteStatusBadge } from "../../common/enquiry-badges"
import {
  ExtraTicks,
  buildAcceptExtras,
  canAcceptQuote,
  customerQuoteStatusLine,
  extraLineTotal,
  quoteEffectiveStatus,
  quoteGstLine,
  quotePieces,
  ticksTotal,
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
 *
 * A supplier with no shop of their own has no checkout to open: the accept
 * comes back with no link, and JYT emails the producer a payment link instead.
 * The card says so, then says when it was sent (`quote.payment`).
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
  const [linkComing, setLinkComing] = useState(false)
  // Optional extras the producer ticks (id → count). Nothing ticked by default.
  const [ticks, setTicks] = useState<ExtraTicks>({})

  const status = quoteEffectiveStatus(quote)
  const accepted = !!quote.accepted_cart_id
  // Sent to the producer's own customer: she accepts and pays from her email.
  const toCustomer = quote.addressed_to === "customer"
  const viaJyt = quote.payment?.via === "jyt_link"
  const linkSentAt = quote.payment?.link_sent_at ?? null
  const acceptable = canAcceptQuote(quote)
  const money = (n: number | null | undefined) =>
    n === null || n === undefined ? "—" : formatMoney(n, quote.currency_code)
  const gst = quoteGstLine(quote, money)
  // What the producer agrees to pay. Without a GST figure, say GST comes on top.
  const payTotal =
    gst.total ?? `${money(quote.quoted_landed_total)} + GST`
  const extras = quote.extras ?? []
  const pieces = quotePieces(quote)
  const extrasAdded = ticksTotal(extras, ticks, pieces)
  const payTotalWithExtras =
    extrasAdded > 0 ? `${payTotal} + ${money(extrasAdded)} extras` : payTotal
  const perText = (x: (typeof extras)[number]) =>
    x.per === "order"
      ? t("enquiries.extras.perOrder", "for the whole order")
      : x.per === "piece"
        ? t("enquiries.extras.perPiece", "a piece × {{pieces}}", { pieces })
        : t("enquiries.extras.perEach", "a {{unit}}", { unit: x.each_label ?? "unit" })

  const handleAccept = async () => {
    const confirmed = await prompt({
      title: t("enquiries.accept.title", "Accept this quote?"),
      description: t(
        "enquiries.accept.description",
        "You are accepting {{supplier}}'s quote for {{total}}, delivered. Next you pay: either the payment page opens, or JYT emails you a payment link.",
        {
          supplier: quote.supplier_name ?? "this supplier",
          total: payTotalWithExtras,
        }
      ),
      confirmText: t("enquiries.accept.confirm", "Accept & pay"),
      cancelText: t("actions.cancel", "Cancel"),
    })
    if (!confirmed) return

    try {
      const picks = buildAcceptExtras(extras, ticks)
      const res = await accept.mutateAsync({
        quote_id: quote.id,
        ...(picks.length ? { extras: picks } : {}),
      })
      if (res.checkout_url) {
        setCheckoutUrl(res.checkout_url)
        window.open(res.checkout_url, "_blank", "noopener,noreferrer")
        toast.success(
          t("enquiries.accept.success", "Quote accepted. Opening the payment page.")
        )
      } else {
        setLinkComing(true)
        toast.success(
          t(
            "enquiries.accept.linkComing",
            "Quote accepted. JYT will email you a payment link."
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

      {toCustomer ? (
        <div className="flex flex-col gap-y-1 rounded-md bg-ui-bg-subtle p-3">
          <Text size="small" weight="plus">
            {customerQuoteStatusLine(quote)}
          </Text>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {accepted
              ? t(
                  "enquiries.toCustomer.accepted",
                  "{{customer}} accepted this quote and pays {{supplier}} directly.",
                  {
                    customer: quote.sent_to_name || "Your customer",
                    supplier: quote.supplier_name ?? "the supplier",
                  }
                )
              : t(
                  "enquiries.toCustomer.pending",
                  "This quote was emailed to {{email}}. They accept and pay it from that email; you don't need to do anything.",
                  { email: quote.sent_to_email ?? "your customer" }
                )}
          </Text>
        </div>
      ) : null}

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
          <Text size="small" className="text-ui-fg-subtle">
            Landed total
          </Text>
          <Text size="small">{money(quote.quoted_landed_total)}</Text>
        </div>
        <div className="flex justify-between gap-x-4">
          <Text size="small" className="text-ui-fg-subtle">
            {gst.label}
          </Text>
          <Text size="small">{gst.value}</Text>
        </div>
        <div className="flex justify-between gap-x-4">
          <Text size="small" weight="plus">
            Total to pay
          </Text>
          <Text size="small" weight="plus">
            {payTotal}
          </Text>
        </div>
      </div>

      {extras.length && !accepted && acceptable && !checkoutUrl && !linkComing ? (
        <div className="flex flex-col gap-y-2 border-t border-ui-border-base pt-3">
          <Text size="small" weight="plus">
            {t("enquiries.extras.title", "Extras — pick any you want")}
          </Text>
          {extras.map((x) => {
            const ticked = x.id in ticks
            return (
              <div key={x.id} className="flex flex-col gap-y-1">
                <div className="flex items-center gap-x-3">
                  <Checkbox
                    id={`extra-${quote.id}-${x.id}`}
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
                    htmlFor={`extra-${quote.id}-${x.id}`}
                    className="flex min-w-0 flex-1 flex-col"
                  >
                    <Text size="small" className="break-words">
                      {x.label}
                    </Text>
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      +{money(x.amount)} {String(perText(x))}
                      {x.note ? ` · ${x.note}` : ""}
                    </Text>
                  </label>
                  {ticked && x.per === "each" ? (
                    <Input
                      type="number"
                      min={1}
                      size="small"
                      className="w-20"
                      aria-label={String(
                        t("enquiries.extras.howMany", "How many {{unit}}s", {
                          unit: x.each_label ?? "unit",
                        })
                      )}
                      value={ticks[x.id] ?? 1}
                      onChange={(e) =>
                        setTicks((prev) => ({
                          ...prev,
                          [x.id]: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                        }))
                      }
                    />
                  ) : null}
                  <Text size="small" className="shrink-0">
                    {ticked ? `+${money(extraLineTotal(x, ticks[x.id], pieces))}` : ""}
                  </Text>
                </div>
              </div>
            )
          })}
          <div className="flex justify-between gap-x-4">
            <Text size="small" weight="plus">
              {t("enquiries.extras.added", "Extras you picked")}
            </Text>
            <Text size="small" weight="plus">
              {extrasAdded > 0 ? `+${money(extrasAdded)}` : money(0)}
            </Text>
          </div>
        </div>
      ) : null}

      {accepted && (quote.accepted_extras ?? []).length ? (
        <div className="flex flex-col gap-y-1 border-t border-ui-border-base pt-3">
          <Text size="small" weight="plus">
            {t("enquiries.extras.picked", "Extras you picked")}
          </Text>
          {(quote.accepted_extras ?? []).map((x) => (
            <div key={x.id} className="flex justify-between gap-x-4">
              <Text size="small" className="text-ui-fg-subtle">
                {x.label}
                {x.per === "each" && x.count ? ` × ${x.count}` : ""}
                {x.per === "piece" ? ` × ${x.quantity}` : ""}
              </Text>
              <Text size="small">+{money(x.total)}</Text>
            </div>
          ))}
        </div>
      ) : null}

      {acceptable && !checkoutUrl && !linkComing ? (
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

      {toCustomer ? null : linkSentAt ? (
        <div className="rounded-md bg-ui-bg-subtle p-3">
          <Text size="small">
            {t(
              "enquiries.payment.linkSent",
              "We emailed you a payment link on {{date}}. Pay from that email to confirm the order.",
              { date: new Date(linkSentAt).toLocaleDateString() }
            )}
          </Text>
        </div>
      ) : linkComing || (accepted && viaJyt) ? (
        <div className="rounded-md bg-ui-bg-subtle p-3">
          <Text size="small">
            {t(
              "enquiries.payment.linkComing",
              "Accepted. JYT will email you a payment link shortly."
            )}
          </Text>
        </div>
      ) : null}
    </div>
  )
}
