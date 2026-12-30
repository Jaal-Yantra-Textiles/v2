import { ChatBubbleLeftRight, CheckCircle, PencilSquare, XCircle } from "@medusajs/icons"
import { Badge, Container, Heading, StatusBadge, Text, Tooltip } from "@medusajs/ui"
import { useState } from "react"
import { Link } from "react-router-dom"

import { ActionMenu } from "../../../components/common/action-menu"
import { PriceAsk, usePriceAsks } from "../../../hooks/api/price-asks"
import { AnswerDrawer, AskShopDrawer, ReviseDrawer } from "./price-ask-drawers"
import { money } from "./status"

/**
 * The price a buyer asked JYT for (#2984), on the quote and on the request.
 * Shown only when there is one. Several can be open: anyone with the quote link
 * can send one, so none pushes another out. Nothing here is ever shown to the shop.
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

type Outcome = "revise" | "shop" | "declined" | "revised"

const AskRow = ({ ask, about }: { ask: PriceAsk; about: { quote_id?: string } }) => {
  const [open, setOpen] = useState<Outcome | null>(null)
  const status = STATUS[ask.status]
  const canAnswer = ask.status === "open"
  const canPrice = canAnswer && !!ask.quote && !ask.quote.accepted
  const close = () => setOpen(null)

  return (
    <div className="flex items-start justify-between gap-x-2 px-6 py-4" data-testid="price-ask-row">
      <div className="flex min-w-0 flex-col items-start gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Text size="large" weight="plus">
            {askedText(ask, ask.currency_code)}
          </Text>
          <StatusBadge color={status.color}>{status.label}</StatusBadge>
          {ask.unproven && canAnswer ? (
            <Tooltip content="There was an earlier price request, and this one came from another browser. Anyone with the quote link can send one. Check with the buyer before you answer.">
              <Badge size="2xsmall" color="red" data-testid="price-ask-unproven">
                Check who sent it
              </Badge>
            </Tooltip>
          ) : null}
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {gapText(ask)}
        </Text>
        {ask.note ? (
          <Text size="small" className="whitespace-pre-wrap break-words">
            “{ask.note}”
          </Text>
        ) : null}
        <Text size="xsmall" className="text-ui-fg-muted">
          {ask.from === "request" ? "Sent with the request" : "Asked on the quote"} on {new Date(ask.created_at).toLocaleDateString()}
          {ask.shop_asked_at
            ? `. We asked the shop on ${new Date(ask.shop_asked_at).toLocaleDateString()}${
                ask.shop_asked ? `, naming ${askedText(ask.shop_asked, ask.quote?.currency_code ?? ask.currency_code)}` : ""
              }.`
            : ""}
        </Text>
        {ask.reply_note ? (
          <Text size="small" className="text-ui-fg-subtle">
            We wrote: “{ask.reply_note}”
          </Text>
        ) : null}
        {ask.revised_quote_id && ask.revised_quote_id !== about.quote_id ? (
          <Link to={`/quotes/${ask.revised_quote_id}`} className="txt-compact-small text-ui-fg-interactive hover:underline">
            Open the new quote
          </Link>
        ) : null}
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
      {open === "revise" ? <ReviseDrawer ask={ask} onClose={close} /> : null}
      {open === "shop" ? <AskShopDrawer ask={ask} onClose={close} /> : null}
      {open === "declined" || open === "revised" ? <AnswerDrawer ask={ask} outcome={open} onClose={close} /> : null}
    </div>
  )
}

export const PriceAskCard = (about: { quote_id?: string; enquiry_id?: string }) => {
  const { data, isError } = usePriceAsks(about)
  const asks = data?.price_asks ?? []

  if (isError) {
    return (
      <Container className="px-6 py-4">
        <Text size="small" className="text-ui-fg-error">
          Could not check whether the buyer asked for a different price. Reload the page.
        </Text>
      </Container>
    )
  }
  if (!asks.length) return null
  // Every open one needs an answer. With none open, the last answer is shown.
  const open = asks.filter((a) => a.status === "open")
  const shown = open.length ? open : asks.slice(0, 1)
  const older = asks.filter((a) => !shown.includes(a))

  return (
    <Container className="divide-y p-0" data-testid="price-ask-card">
      <div className="px-6 py-4">
        <Heading level="h2">{shown.length > 1 ? "Prices asked for on this quote" : "Price the buyer asked for"}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Only JYT sees this. Do not tell the shop.
        </Text>
      </div>
      {shown.map((a) => (
        <AskRow key={a.id} ask={a} about={about} />
      ))}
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
    </Container>
  )
}
