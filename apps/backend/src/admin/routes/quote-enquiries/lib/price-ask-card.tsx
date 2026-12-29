import { ChatBubbleLeftRight, CheckCircle, PencilSquare, XCircle } from "@medusajs/icons"
import { Container, Heading, StatusBadge, Text } from "@medusajs/ui"
import { useState } from "react"
import { Link } from "react-router-dom"

import { ActionMenu } from "../../../components/common/action-menu"
import { PriceAsk, usePriceAsks } from "../../../hooks/api/price-asks"
import { AnswerDrawer, AskShopDrawer, ReviseDrawer } from "./price-ask-drawers"
import { money } from "./status"

/**
 * The price a buyer asked JYT for (#2984), on the quote and on the request.
 * Shown only when there is one. Nothing here is ever shown to the shop.
 */
const STATUS = {
  open: { label: "Waiting for us", color: "orange" },
  replaced: { label: "Newer one sent", color: "grey" },
  revised: { label: "New price sent", color: "green" },
  declined: { label: "Said no", color: "grey" },
} as const

export const askedText = (a: { amount: number; basis: string }, currency: string) =>
  `${money(a.amount, currency)} ${a.basis === "piece" ? "a piece" : "in all"}`

const gapText = (ask: PriceAsk) => {
  if (!ask.gap) return ask.quote ? "Cannot be compared with the quote." : "Nobody has quoted yet."
  const { quoted, difference, percent } = ask.gap
  const now = `Quoted ${askedText({ amount: quoted, basis: ask.basis }, ask.currency_code)}`
  if (difference === 0) return `${now}, the same.`
  return `${now}: ${money(Math.abs(difference), ask.currency_code)} (${Math.abs(percent)}%) ${difference > 0 ? "less" : "more"}.`
}

type Open = null | "revise" | "shop" | "declined" | "revised"

export const PriceAskCard = (about: { quote_id?: string; enquiry_id?: string }) => {
  const { data, isError } = usePriceAsks(about)
  const [open, setOpen] = useState<Open>(null)
  const [latest, ...older] = data?.price_asks ?? []

  if (isError) {
    return (
      <Container className="px-6 py-4">
        <Text size="small" className="text-ui-fg-error">
          Could not check whether the buyer asked for a different price. Reload the page.
        </Text>
      </Container>
    )
  }
  if (!latest) return null
  const status = STATUS[latest.status]
  const canAnswer = latest.status === "open"
  const canPrice = canAnswer && !!latest.quote && !latest.quote.accepted

  return (
    <Container className="divide-y p-0" data-testid="price-ask-card">
      <div className="flex items-start justify-between gap-x-2 px-6 py-4">
        <div>
          <Heading level="h2">Price the buyer asked for</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Only JYT sees this. Do not tell the shop.
          </Text>
        </div>
        {canAnswer ? (
          <ActionMenu
            groups={[
              {
                actions: [
                  ...(canPrice
                    ? [
                        { icon: <PencilSquare />, label: "Send a new price", onClick: () => setOpen("revise") },
                        { icon: <ChatBubbleLeftRight />, label: "Ask the shop for a better price", onClick: () => setOpen("shop") },
                        { icon: <CheckCircle />, label: "I changed the quote myself", onClick: () => setOpen("revised") },
                      ]
                    : []),
                  { icon: <XCircle />, label: "Say no", onClick: () => setOpen("declined") },
                ],
              },
            ]}
          />
        ) : null}
      </div>
      <div className="flex flex-col items-start gap-y-2 px-6 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Text size="large" weight="plus">
            {askedText(latest, latest.currency_code)}
          </Text>
          <StatusBadge color={status.color}>{status.label}</StatusBadge>
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {gapText(latest)}
        </Text>
        {latest.note ? (
          <Text size="small" className="whitespace-pre-wrap break-words">
            “{latest.note}”
          </Text>
        ) : null}
        <Text size="xsmall" className="text-ui-fg-muted">
          {latest.from === "request" ? "Sent with the request" : "Asked on the quote"} on {new Date(latest.created_at).toLocaleDateString()}
          {latest.shop_asked_at
            ? `. We asked the shop on ${new Date(latest.shop_asked_at).toLocaleDateString()}${
                latest.shop_asked ? `, naming ${askedText(latest.shop_asked, latest.quote?.currency_code ?? latest.currency_code)}` : ""
              }.`
            : ""}
        </Text>
        {latest.reply_note ? (
          <Text size="small" className="text-ui-fg-subtle">
            We wrote: “{latest.reply_note}”
          </Text>
        ) : null}
        {latest.revised_quote_id && latest.revised_quote_id !== about.quote_id ? (
          <Link to={`/quotes/${latest.revised_quote_id}`} className="txt-compact-small text-ui-fg-interactive hover:underline">
            Open the new quote
          </Link>
        ) : null}
      </div>
      {older.length ? (
        <div className="flex flex-col gap-y-1 px-6 py-4">
          <Text size="xsmall" weight="plus" className="text-ui-fg-muted">
            Earlier
          </Text>
          {older.map((a) => (
            <Text key={a.id} size="xsmall" className="text-ui-fg-muted">
              {new Date(a.created_at).toLocaleDateString()}: {askedText(a, a.currency_code)}, {STATUS[a.status].label.toLowerCase()}
            </Text>
          ))}
        </div>
      ) : null}

      {open === "revise" ? <ReviseDrawer ask={latest} onClose={() => setOpen(null)} /> : null}
      {open === "shop" ? <AskShopDrawer ask={latest} onClose={() => setOpen(null)} /> : null}
      {open === "declined" || open === "revised" ? <AnswerDrawer ask={latest} outcome={open} onClose={() => setOpen(null)} /> : null}
    </Container>
  )
}
