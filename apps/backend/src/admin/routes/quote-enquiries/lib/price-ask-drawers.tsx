import { Button, Checkbox, Copy, Drawer, InlineTip, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"
import { ReactNode, useEffect, useState } from "react"

import {
  AskBasis,
  AskShopAnswer,
  PriceAsk,
  useAnswerPriceAsk,
  useAskShop,
  useRevisePriceAsk,
} from "../../../hooks/api/price-asks"
import { money } from "./status"

/** The answers staff can give to a buyer's own price (#2984). */

const Shell = ({
  title,
  children,
  action,
  busy,
  disabled,
  onAct,
  onClose,
}: {
  title: string
  children: ReactNode
  action: string
  busy: boolean
  disabled?: boolean
  onAct: () => void
  onClose: () => void
}) => (
  <Drawer open onOpenChange={(o) => !o && onClose()}>
    <Drawer.Content>
      <Drawer.Header>
        <Drawer.Title>{title}</Drawer.Title>
      </Drawer.Header>
      <Drawer.Body className="flex flex-col gap-y-5 overflow-y-auto">{children}</Drawer.Body>
      <Drawer.Footer>
        <Drawer.Close asChild>
          <Button variant="secondary" size="small">
            Cancel
          </Button>
        </Drawer.Close>
        <Button size="small" onClick={onAct} isLoading={busy} disabled={disabled || busy}>
          {action}
        </Button>
      </Drawer.Footer>
    </Drawer.Content>
  </Drawer>
)

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-y-2">
    <Label size="small" weight="plus">
      {label}
    </Label>
    {children}
  </div>
)

const failed = (e: { message?: string }) => toast.error(e.message || "That did not work. Please try again.")
const positive = (v: string) => (Number(v) > 0 ? Number(v) : null)

export const ReviseDrawer = ({ ask, onClose }: { ask: PriceAsk; onClose: () => void }) => {
  const revise = useRevisePriceAsk(ask.id)
  const quote = ask.quote!
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(quote.lines.map((l) => [l.variant_id, String(l.unit_amount ?? "")]))
  )
  const [note, setNote] = useState("")
  /** Made, but not emailed. The link is given once, so it is shown before this closes. */
  const [unsent, setUnsent] = useState<{ url: string | null } | null>(null)
  const lines = quote.lines.map((l) => ({ ...l, next: positive(prices[l.variant_id]) }))
  const bad = lines.some((l) => l.next === null)
  const changed = lines.some((l) => l.next !== l.unit_amount)
  const goods = lines.reduce((n, l) => n + (l.next ?? 0) * l.quantity, 0)

  const send = () =>
    revise.mutate(
      { lines: lines.filter((l) => l.next !== l.unit_amount).map((l) => ({ variant_id: l.variant_id, unit_amount: l.next! })), note: note.trim() || null },
      {
        onSuccess: ({ revision }) => {
          if (revision.email?.sent !== true) return setUnsent({ url: revision.buyer_url ?? null })
          toast.success("New quote sent to the buyer")
          onClose()
        },
        onError: failed,
      }
    )

  if (unsent) {
    return (
      <Shell title="The email did not go" action="Done" busy={false} onAct={onClose} onClose={onClose}>
        <Text size="small">
          {unsent.url
            ? "The new quote is made and the old one stopped, but the buyer was not emailed. Send them this link now: it is not shown again."
            : "The new quote is made and the old one stopped, but the buyer was not emailed and this shop has no web address for a link. Make the quote again once it has one."}
        </Text>
        {unsent.url ? (
          <div className="bg-ui-bg-subtle flex items-center gap-x-2 rounded-md p-3" data-testid="unsent-quote-link">
            <Text size="small" className="min-w-0 break-all">
              {unsent.url}
            </Text>
            <Copy content={unsent.url} />
          </div>
        ) : null}
      </Shell>
    )
  }

  return (
    <Shell title="Send a new price" action="Send the new quote" busy={revise.isPending} disabled={bad || !changed} onAct={send} onClose={onClose}>
      <Text size="small" className="text-ui-fg-subtle">
        The buyer gets a new quote by email, and the old one stops. Freight, extras and deposit stay as they are.
      </Text>
      {lines.map((l) => (
        <Field key={l.variant_id} label={`${l.title} × ${l.quantity}`}>
          <div className="grid grid-cols-2 items-center gap-x-3">
            <Input
              type="number"
              min={0}
              step="any"
              aria-label={`New price of a piece, ${l.title}`}
              value={prices[l.variant_id]}
              onChange={(e) => setPrices((p) => ({ ...p, [l.variant_id]: e.target.value }))}
            />
            <Text size="small" className="text-ui-fg-subtle">
              a piece, now {money(l.unit_amount, quote.currency_code)}
            </Text>
          </div>
        </Field>
      ))}
      <Text size="small" weight="plus">
        Goods: {money(goods, quote.currency_code)}
      </Text>
      <Field label="Note to the buyer (optional)">
        <Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {quote.shop_name ? (
        <InlineTip label="The shop sees the new price">
          {quote.shop_name} sees every quote made for them, with its prices. If you send exactly what the buyer asked for, they can see that figure.
        </InlineTip>
      ) : null}
    </Shell>
  )
}

/** Staff type JYT's own figure or none. The buyer's is never filled in here. */
export const AskShopDrawer = ({ ask, onClose }: { ask: PriceAsk; onClose: () => void }) => {
  const askShop = useAskShop(ask.id)
  const preview = useAskShop(ask.id)
  const [amount, setAmount] = useState("")
  const [basis, setBasis] = useState<AskBasis>("piece")
  const [sure, setSure] = useState(false)
  const [shown, setShown] = useState<{ for: string; message: AskShopAnswer["message"] } | null>(null)
  const figure = { amount: amount.trim() ? positive(amount) : null, basis }
  const bad = !!amount.trim() && figure.amount === null
  const key = JSON.stringify(figure)
  const { mutate: look } = preview

  // The words come from the server, so what staff read is what is sent.
  useEffect(() => {
    setSure(false)
    if (bad) return
    const timer = setTimeout(
      () => look({ ...JSON.parse(key), preview: true }, { onSuccess: ({ message }) => setShown({ for: key, message }), onError: failed }),
      300
    )
    return () => clearTimeout(timer)
  }, [key, bad, look])

  const current = shown?.for === key && !bad ? shown.message : null
  const send = () =>
    askShop.mutate(
      { ...figure, same_as_buyer_ok: sure },
      {
        onSuccess: ({ message }) => {
          toast.success(`${message.to} was asked`)
          onClose()
        },
        onError: failed,
      }
    )

  return (
    <Shell
      title="Ask the shop for a better price"
      action="Send to the shop"
      busy={askShop.isPending}
      disabled={!current || (current.same_as_buyer && !sure)}
      onAct={send}
      onClose={onClose}
    >
      <Text size="small" className="text-ui-fg-subtle">
        The shop is not told that the buyer asked. Name a figure of our own, or none.
      </Text>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label={`Our figure (optional, ${ask.quote!.currency_code.toUpperCase()})`}>
          <Input type="number" min={0} step="any" value={amount} aria-invalid={bad} onChange={(e) => setAmount(e.target.value)} data-testid="ask-shop-amount" />
        </Field>
        <Field label="For">
          <Select size="base" value={basis} onValueChange={(v) => setBasis(v as AskBasis)}>
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              <Select.Item value="piece">A piece</Select.Item>
              <Select.Item value="total">Everything</Select.Item>
            </Select.Content>
          </Select>
        </Field>
      </div>
      {current?.same_as_buyer ? (
        <InlineTip variant="error" label="This is the buyer's own figure">
          <span className="flex flex-col gap-y-2">
            If you send it, the shop learns what the buyer wants to pay.
            <label className="flex items-center gap-x-2">
              <Checkbox checked={sure} onCheckedChange={(v) => setSure(v === true)} />
              Send it anyway
            </label>
          </span>
        </InlineTip>
      ) : null}
      <Field label="What the shop gets">
        <div className="bg-ui-bg-subtle rounded-md p-4" data-testid="ask-shop-preview">
          {current ? (
            <>
              <Text size="small" weight="plus">
                {current.text.title}
              </Text>
              <Text size="small">{current.text.body}</Text>
            </>
          ) : bad ? (
            <Text size="small" className="text-ui-fg-error">
              Type a figure above zero, or leave it empty.
            </Text>
          ) : (
            <div className="bg-ui-bg-component h-10 animate-pulse rounded" />
          )}
        </div>
      </Field>
    </Shell>
  )
}

export const AnswerDrawer = ({ ask, outcome, onClose }: { ask: PriceAsk; outcome: "revised" | "declined"; onClose: () => void }) => {
  const answer = useAnswerPriceAsk(ask.id)
  const [note, setNote] = useState("")
  const no = outcome === "declined"
  const send = () =>
    answer.mutate(
      { outcome, note: note.trim() || null },
      {
        onSuccess: ({ emailed }) => {
          if (emailed) toast.success("The buyer was emailed")
          else toast.warning("Saved. The email did not go; the buyer sees it on their page.")
          onClose()
        },
        onError: failed,
      }
    )
  return (
    <Shell title={no ? "Say no to this price" : "Tell the buyer the quote changed"} action="Send to the buyer" busy={answer.isPending} onAct={send} onClose={onClose}>
      <Text size="small" className="text-ui-fg-subtle">
        {no
          ? "The buyer gets an email that we cannot offer this price. Their quote stays as it is."
          : "Use this after you changed the freight or the date of the same quote. The buyer gets an email that it has changed."}
      </Text>
      <Field label="Note to the buyer (optional)">
        <Textarea rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Shell>
  )
}
