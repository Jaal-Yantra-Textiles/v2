import { PencilSquare, Trash } from "@medusajs/icons"
import { Alert, Badge, Button, Container, Drawer, Heading, Input, Label, Switch, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { Link, useNavigate } from "react-router-dom"

import { ActionMenu } from "../../../../components/common/action-menu"
import { TwoColumnPage } from "../../../../components/pages/two-column-pages"
import { briefQueryKeys, useMakeBriefQuote } from "../../../../hooks/api/quote-briefs"
import { AdminQuoteDraft, useDeleteQuoteDraft, useMintQuoteDraft, useUpdateQuoteDraft } from "../../../../hooks/api/quotes"
import { quoteAmountDue } from "../../../../../modules/partner-quote/lib/quote-amount-due"
import { DrawerFooter, Field, TRIGGER_WORDS, TriggerSelect } from "../../briefs/[id]/parts"
import { MintedPanel, type MintedQuoteResult } from "../../create/minted-panel"

/**
 * A draft made from a brief (#2608): pieces that are made to order at an
 * agreed price. It has no catalogue items, so it is its own page and never
 * goes through the item grid of an ordinary draft.
 */
type Line = {
  title: string
  size: string | null
  quantity: number
  agreed_unit_amount: number | null
  charged_once: boolean
  unit_weight_grams: number | null
  hs_code: string | null
  handmade_shawl: boolean
  note: string | null
}

const toLine = (l: any): Line => ({
  title: l.title ?? "",
  size: l.size ?? null,
  quantity: Number(l.quantity),
  agreed_unit_amount: l.agreed_unit_amount == null ? null : Number(l.agreed_unit_amount),
  charged_once: !!l.charged_once,
  unit_weight_grams: l.quoted_unit_weight_grams == null ? null : Number(l.quoted_unit_weight_grams),
  hs_code: l.hs_code ?? null,
  handmade_shawl: !!l.handmade_shawl,
  note: l.note ?? null,
})

const round2 = (n: number) => Math.round(n * 100) / 100

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="grid grid-cols-2 items-center gap-x-4 px-6 py-4">
    <Text size="small" weight="plus" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="small" className="min-w-0 break-words">
      {value || "-"}
    </Text>
  </div>
)

const Card = ({ title, edit, children }: { title: string; edit?: { label: string; onClick: () => void }; children: React.ReactNode }) => (
  <Container className="divide-y p-0">
    <div className="flex items-center justify-between px-6 py-4">
      <Heading level="h2">{title}</Heading>
      {edit && <ActionMenu groups={[{ actions: [{ icon: <PencilSquare />, label: edit.label, onClick: edit.onClick }] }]} />}
    </div>
    {children}
  </Container>
)

const Points = ({ title, items }: { title: string; items: string[] }) => (
  <Alert variant="warning">
    <Text size="small" weight="plus">
      {title}
    </Text>
    <ul className="list-disc pl-4">
      {items.map((p) => (
        <li key={p}>
          <Text size="small">{p}</Text>
        </li>
      ))}
    </ul>
  </Alert>
)

export const BriefDraft = ({ draft }: { draft: AdminQuoteDraft }) => {
  const d = draft as any
  const brief = d.brief
  const navigate = useNavigate()
  const prompt = usePrompt()
  const queryClient = useQueryClient()
  const [minted, setMinted] = useState<MintedQuoteResult | null>(null)
  const [line, setLine] = useState<number | null>(null)
  const [drawer, setDrawer] = useState<null | "buyer" | "terms" | "delivery">(null)
  const refill = useMakeBriefQuote(brief.id)

  const fail = (e: any) => toast.error(e?.message ?? "Something went wrong.")
  const { mutate: save, isPending: saving } = useUpdateQuoteDraft(draft.id, {
    onSuccess: () => {
      toast.success("Saved")
      setLine(null)
      setDrawer(null)
    },
    onError: fail,
  })
  const { mutate: mint, isPending: minting } = useMintQuoteDraft(draft.id, {
    onSuccess: (r: any) => {
      setMinted(r)
      queryClient.invalidateQueries({ queryKey: briefQueryKeys.all })
    },
    onError: fail,
  })
  const { mutate: discard } = useDeleteQuoteDraft(draft.id, { onSuccess: () => navigate(`/quotes/briefs/${brief.id}`), onError: fail })

  // The buyer's link exists only in this answer, so it takes the page over.
  if (minted) return <MintedPanel result={minted} />

  const lines: Line[] = (d.lines ?? []).map(toLine)
  const currency = String(d.currency_code).toUpperCase()
  const money = (n: number) => `${currency} ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
  const priced = lines.length > 0 && lines.every((l) => l.agreed_unit_amount)
  const goods = round2(lines.reduce((n, l) => n + (l.agreed_unit_amount ?? 0) * l.quantity, 0))
  const gst = d.agreed_gst_rate ? round2((goods * d.agreed_gst_rate) / 100) : 0
  const total = round2(goods + gst)
  const depositPct = d.deposit_pct ?? 30
  const due = quoteAmountDue({ total, already_paid: d.already_paid, deposit_pct: d.deposit_pct })
  const pieces = lines.reduce((n, l) => n + (l.charged_once ? 0 : l.quantity), 0)
  const missing: string[] = [...(d.problems ?? []), ...(d.gst_problems ?? []), ...(d.email_sent_to ? [] : ["Fill in the buyer's email."])]

  const endsQuotes: { id: string; title: string | null; total: number | null; currency_code: string; sent_at: string }[] = d.ends_quotes ?? []
  const quoteName = (q: (typeof endsQuotes)[number]) =>
    `"${q.title ?? "Quote"}"${q.total === null ? "" : ` for ${q.currency_code.toUpperCase()} ${q.total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`}, sent on ${new Date(q.sent_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
  const ends = endsQuotes.length
    ? ` This ends the buyer's open ${endsQuotes.length > 1 ? "quotes" : "quote"} ${endsQuotes.map(quoteName).join(" and ")}: they can no longer accept ${endsQuotes.length > 1 ? "them" : "it"}.`
    : ""

  const send = async () => {
    const ok = await prompt({
      title: brief.changed ? "Send without the buyer's new answers?" : "Send this quote?",
      description: `${brief.changed ? "The buyer changed the brief after this draft was filled in. " : ""}${d.email_sent_to} gets an email with the link. ${pieces} pieces, ${money(total)}${d.delivery_included ? "" : " plus delivery"}. The prices are then fixed.${ends}`,
      confirmText: brief.changed ? "Send it as it is" : "Send the quote",
      variant: "confirmation",
    })
    if (ok) mint({ brief_changed_ok: brief.changed })
  }
  const takeAnswers = async () => {
    const ok = await prompt({
      title: "Take the buyer's new answers?",
      description: "The pieces, notes and prices are filled in again from the brief. Weights and HSN codes stay.",
      confirmText: "Take them",
      variant: "confirmation",
    })
    if (ok) refill.mutate({ refill: true }, { onSuccess: () => toast.success("Filled in again"), onError: fail })
  }

  return (
    <>
      <TwoColumnPage widgets={{ before: [], after: [], sideBefore: [], sideAfter: [] }}>
        <TwoColumnPage.Main>
          <Container className="flex items-start justify-between p-6">
            <div className="min-w-0">
              <div className="flex items-center gap-x-2">
                <Heading>Draft quote</Heading>
                <Badge size="2xsmall" color="orange">
                  Draft
                </Badge>
              </div>
              <Text size="small" className="text-ui-fg-subtle">
                From the brief{" "}
                <Link to={`/quotes/briefs/${brief.id}`} className="text-ui-fg-interactive">
                  {brief.title}
                </Link>
                . Only staff see this until you send it.
              </Text>
            </div>
            <ActionMenu groups={[{ actions: [{ icon: <Trash />, label: "Discard draft", onClick: () => discard() }] }]} />
          </Container>

          {brief.changed && (
            <Alert variant="warning">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Text size="small">The buyer changed the brief after this draft was filled in.</Text>
                <Button size="small" variant="secondary" isLoading={refill.isPending} onClick={takeAnswers}>
                  Take the new answers
                </Button>
              </div>
            </Alert>
          )}
          {missing.length > 0 && <Points title="Before you can send it" items={missing} />}
          {brief.to_check.length > 0 && <Points title="To check on the brief" items={brief.to_check} />}

          <Card title="Pieces">
            {lines.map((l, i) => (
              <div key={i} className="flex items-start justify-between gap-x-4 px-6 py-4">
                <div className="min-w-0">
                  <Text size="small" weight="plus">
                    {l.charged_once ? l.title : `${l.quantity} × ${l.title}`}
                  </Text>
                  <Text size="small" className="text-ui-fg-subtle">
                    {[
                      l.charged_once ? "charged once" : l.size,
                      l.unit_weight_grams ? `${l.unit_weight_grams} g` : null,
                      l.hs_code ? `HSN ${l.hs_code}` : null,
                      l.handmade_shawl ? "handmade shawl" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  {l.note && !l.charged_once && (
                    <Text size="small" className="text-ui-fg-subtle whitespace-pre-line break-words">
                      {l.note}
                    </Text>
                  )}
                </div>
                <div className="flex shrink-0 items-start gap-x-2">
                  <div className="text-right">
                    <Text size="small">{l.agreed_unit_amount ? money(round2(l.agreed_unit_amount * l.quantity)) : "No price yet"}</Text>
                    {!!l.agreed_unit_amount && l.quantity > 1 && (
                      <Text size="xsmall" className="text-ui-fg-subtle">
                        {money(l.agreed_unit_amount)} each
                      </Text>
                    )}
                  </div>
                  <ActionMenu groups={[{ actions: [{ icon: <PencilSquare />, label: "Edit", onClick: () => setLine(i) }] }]} />
                </div>
              </div>
            ))}
            <div className="flex flex-col gap-y-2 px-6 py-4">
              {[
                ["Before GST", money(goods)],
                [d.agreed_gst_rate ? `GST ${d.agreed_gst_rate}%` : "GST", d.agreed_gst_rate ? money(gst) : "Not set"],
                ["Delivery", d.delivery_included ? "Included" : "Added when you send it"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <Text size="small" className="text-ui-fg-subtle">
                    {k}
                  </Text>
                  <Text size="small" className="text-ui-fg-subtle">
                    {v}
                  </Text>
                </div>
              ))}
              <div className="flex justify-between">
                <Text size="small" weight="plus">
                  Total
                </Text>
                <Text size="small" weight="plus">
                  {priced ? money(total) : "-"}
                </Text>
              </div>
              {priced && due.already_paid > 0 && (
                <div className="flex justify-between">
                  <Text size="small" className="text-ui-fg-subtle">
                    Already paid with the request
                  </Text>
                  <Text size="small" className="text-ui-fg-subtle">
                    -{money(due.already_paid)}
                  </Text>
                </div>
              )}
              {priced && depositPct > 0 && d.delivery_included && (
                <div className="flex justify-between">
                  <Text size="small" className="text-ui-fg-subtle">
                    To pay now ({depositPct}%{due.already_paid > 0 ? " of the rest" : ""})
                  </Text>
                  <Text size="small" className="text-ui-fg-subtle">
                    {money(due.deposit_amount)}
                  </Text>
                </div>
              )}
            </div>
            <div className="bg-ui-bg-subtle flex justify-end px-6 py-4">
              <Button size="small" isLoading={minting} disabled={missing.length > 0 || !lines.length || saving} onClick={send}>
                Send the quote
              </Button>
            </div>
          </Card>
        </TwoColumnPage.Main>

        <TwoColumnPage.Sidebar>
          {brief.message && (
            <Card title="From the buyer">
              <div className="px-6 py-4">
                <Text size="small" className="whitespace-pre-line break-words">
                  {brief.message}
                </Text>
                <Text size="xsmall" className="text-ui-fg-muted mt-2">
                  Only staff see this. It is not on the quote.
                </Text>
              </div>
            </Card>
          )}
          <Card title="Buyer" edit={{ label: "Edit buyer", onClick: () => setDrawer("buyer") }}>
            <Row label="Email" value={d.email_sent_to} />
            <Row label="Contact" value={d.recipient_name} />
            <Row label="Company" value={d.recipient_company} />
            <Row
              label="Ships to"
              value={[d.destination_city, d.destination_postal_code, String(d.destination_country_code ?? "").toUpperCase()].filter(Boolean).join(", ")}
            />
            <Row label="Note on the quote" value={d.partner_note} />
          </Card>
          <Card title="Terms" edit={{ label: "Edit terms", onClick: () => setDrawer("terms") }}>
            <Row label="GST" value={d.agreed_gst_rate ? `${d.agreed_gst_rate}%` : "Not set"} />
            <Row label="Deposit" value={`${depositPct}%`} />
            <Row label="The rest" value={TRIGGER_WORDS[d.balance_trigger ?? "dispatch"]} />
          </Card>
          <Card title="Delivery" edit={{ label: "Edit delivery", onClick: () => setDrawer("delivery") }}>
            <Row label="In the price" value={d.delivery_included ? "Yes" : "No"} />
            {d.delivery_included && (
              <Row label="Our courier cost" value={d.courier_cost_estimate != null ? money(Number(d.courier_cost_estimate)) : null} />
            )}
          </Card>
        </TwoColumnPage.Sidebar>
      </TwoColumnPage>

      <LineDrawer
        line={line === null ? null : lines[line]}
        currency={currency}
        saving={saving}
        onClose={() => setLine(null)}
        onSave={(next) => save({ made_to_order_lines: lines.map((l, i) => (i === line ? next : l)) } as any)}
      />
      <BuyerDrawer draft={d} open={drawer === "buyer"} saving={saving} onClose={() => setDrawer(null)} onSave={save as any} />
      <DraftTermsDrawer draft={d} open={drawer === "terms"} saving={saving} onClose={() => setDrawer(null)} onSave={save as any} />
      <DeliveryDrawer draft={d} currency={currency} open={drawer === "delivery"} saving={saving} onClose={() => setDrawer(null)} onSave={save as any} />
    </>
  )
}

const text = (v: unknown) => (v == null ? "" : String(v))
const orNull = (v: string) => v.trim() || null
/** Empty = null; anything that is not a number above zero = NaN, which blocks saving. */
const amount = (v: string) => (v.trim() === "" ? null : Number(v) > 0 ? Number(v) : NaN)
const bad = (n: number | null) => n !== null && Number.isNaN(n)

const EditDrawer = ({
  title,
  open,
  saving,
  disabled = false,
  onClose,
  onSave,
  children,
}: {
  title: string
  open: boolean
  saving: boolean
  disabled?: boolean
  onClose: () => void
  onSave: () => void
  children: React.ReactNode
}) => (
  <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
    <Drawer.Content>
      <Drawer.Header>
        <Drawer.Title>{title}</Drawer.Title>
      </Drawer.Header>
      <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">{children}</Drawer.Body>
      <DrawerFooter label="Save" pending={saving} disabled={disabled} onClick={onSave} />
    </Drawer.Content>
  </Drawer>
)

const LineDrawer = ({
  line,
  currency,
  saving,
  onClose,
  onSave,
}: {
  line: Line | null
  currency: string
  saving: boolean
  onClose: () => void
  onSave: (l: Line) => void
}) => {
  const [f, setF] = useState({ title: "", size: "", quantity: "", price: "", weight: "", hsn: "", handmade: false, note: "" })
  useEffect(() => {
    if (!line) return
    setF({
      title: line.title,
      size: text(line.size),
      quantity: text(line.quantity),
      price: text(line.agreed_unit_amount),
      weight: text(line.unit_weight_grams),
      hsn: text(line.hs_code),
      handmade: line.handmade_shawl,
      note: text(line.note),
    })
  }, [line === null])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const price = amount(f.price)
  const weight = amount(f.weight)
  const quantity = Number(f.quantity)
  const valid = !!f.title.trim() && Number.isInteger(quantity) && quantity > 0 && !bad(price) && !bad(weight)

  return (
    <EditDrawer
      title={line?.charged_once ? "Edit cost" : "Edit pieces"}
      open={!!line}
      saving={saving}
      disabled={!valid}
      onClose={onClose}
      onSave={() =>
        onSave({
          title: f.title.trim(),
          size: orNull(f.size),
          quantity,
          agreed_unit_amount: price,
          charged_once: !!line?.charged_once,
          unit_weight_grams: weight,
          hs_code: orNull(f.hsn),
          handmade_shawl: f.handmade,
          note: orNull(f.note),
        })
      }
    >
      <Field id="line-title" label="Name on the quote">
        <Input id="line-title" size="small" value={f.title} onChange={set("title")} />
      </Field>
      <Field id="line-price" label={`${line?.charged_once ? "Price" : "Price of one piece"} before GST (${currency})`}>
        <Input id="line-price" size="small" inputMode="decimal" aria-invalid={bad(price)} value={f.price} onChange={set("price")} />
      </Field>
      {!line?.charged_once && (
        <>
          <div className="grid grid-cols-2 gap-x-4">
            <Field id="line-quantity" label="Pieces">
              <Input id="line-quantity" size="small" inputMode="numeric" value={f.quantity} onChange={set("quantity")} />
            </Field>
            <Field id="line-weight" label="Weight of one (g)">
              <Input id="line-weight" size="small" inputMode="decimal" aria-invalid={bad(weight)} value={f.weight} onChange={set("weight")} />
            </Field>
          </div>
          <Field id="line-size" label="Size">
            <Input id="line-size" size="small" value={f.size} onChange={set("size")} />
          </Field>
        </>
      )}
      <Field id="line-hsn" label="HSN">
        <Input id="line-hsn" size="small" inputMode="numeric" value={f.hsn} onChange={set("hsn")} />
      </Field>
      {!line?.charged_once && (
        <>
          <div className="flex items-start gap-x-3">
            <Switch id="line-handmade" className="shrink-0" checked={f.handmade} onCheckedChange={(handmade) => setF({ ...f, handmade })} />
            <div>
              <Label htmlFor="line-handmade" size="small" weight="plus">
                Handmade shawl
              </Label>
              <Text size="small" className="text-ui-fg-subtle">
                You confirm it is made by hand. GST is then 5% at any price. Needs HSN 6214 or 6117.
              </Text>
            </div>
          </div>
          <Field id="line-note" label="Note on this line">
            <Textarea id="line-note" rows={5} value={f.note} onChange={set("note")} />
            <Text size="small" className="text-ui-fg-subtle">
              The buyer and the partner see it on the quote.
            </Text>
          </Field>
        </>
      )}
    </EditDrawer>
  )
}

type DraftDrawerProps = { draft: any; open: boolean; saving: boolean; onClose: () => void; onSave: (body: Record<string, unknown>) => void }

const BUYER_FIELDS = [
  ["buyer_email", "Email", "email_sent_to"],
  ["recipient_name", "Contact", "recipient_name"],
  ["recipient_company", "Company", "recipient_company"],
  ["destination_city", "City", "destination_city"],
  ["destination_postal_code", "Postcode", "destination_postal_code"],
] as const

const BuyerDrawer = ({ draft, open, saving, onClose, onSave }: DraftDrawerProps) => {
  const [f, setF] = useState<Record<string, string>>({})
  useEffect(() => {
    if (open) setF({ ...Object.fromEntries(BUYER_FIELDS.map(([key, , column]) => [key, text(draft[column])])), partner_note: text(draft.partner_note) })
  }, [open])
  return (
    <EditDrawer
      title="Buyer"
      open={open}
      saving={saving}
      onClose={onClose}
      onSave={() => onSave(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, orNull(v)])))}
    >
      {BUYER_FIELDS.map(([key, label]) => (
        <Field key={key} id={`buyer-${key}`} label={label}>
          <Input
            id={`buyer-${key}`}
            size="small"
            type={key === "buyer_email" ? "email" : "text"}
            value={f[key] ?? ""}
            onChange={(e) => setF({ ...f, [key]: e.target.value })}
          />
        </Field>
      ))}
      <Field id="buyer-note" label="Note on the quote">
        <Textarea id="buyer-note" rows={4} value={f.partner_note ?? ""} onChange={(e) => setF({ ...f, partner_note: e.target.value })} />
      </Field>
    </EditDrawer>
  )
}

const DraftTermsDrawer = ({ draft, open, saving, onClose, onSave }: DraftDrawerProps) => {
  const [f, setF] = useState({ gst: "", deposit: "", trigger: "dispatch" })
  useEffect(() => {
    if (open) setF({ gst: text(draft.agreed_gst_rate), deposit: text(draft.deposit_pct), trigger: draft.balance_trigger ?? "dispatch" })
  }, [open])
  const percent = (v: string) => (v.trim() === "" ? null : Number(v))
  const gst = percent(f.gst)
  const deposit = percent(f.deposit)
  const ok = (n: number | null) => n === null || (n >= 0 && n <= 100)
  return (
    <EditDrawer
      title="Terms"
      open={open}
      saving={saving}
      disabled={!ok(gst) || !ok(deposit)}
      onClose={onClose}
      onSave={() => onSave({ agreed_gst_rate: gst, deposit_pct: deposit, balance_trigger: f.trigger })}
    >
      <Field id="draft-gst" label="GST in percent">
        <Input id="draft-gst" size="small" inputMode="decimal" aria-invalid={!ok(gst)} value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value })} />
        <Text size="small" className="text-ui-fg-subtle">
          What was agreed with the buyer. The quote is not sent when the tax rules give another rate.
        </Text>
      </Field>
      <Field id="draft-deposit" label="Deposit in percent">
        <Input
          id="draft-deposit"
          size="small"
          inputMode="numeric"
          aria-invalid={!ok(deposit)}
          value={f.deposit}
          onChange={(e) => setF({ ...f, deposit: e.target.value })}
        />
        <Text size="small" className="text-ui-fg-subtle">
          Leave it empty for 30%.
        </Text>
      </Field>
      <Field label="The rest is due">
        <TriggerSelect value={f.trigger} onChange={(trigger) => setF({ ...f, trigger })} />
      </Field>
    </EditDrawer>
  )
}

const DeliveryDrawer = ({ draft, currency, open, saving, onClose, onSave }: DraftDrawerProps & { currency: string }) => {
  const [f, setF] = useState({ included: false, cost: "" })
  useEffect(() => {
    if (open) setF({ included: !!draft.delivery_included, cost: text(draft.courier_cost_estimate) })
  }, [open])
  const cost = f.included ? amount(f.cost) : null
  return (
    <EditDrawer
      title="Delivery"
      open={open}
      saving={saving}
      disabled={bad(cost)}
      onClose={onClose}
      onSave={() => onSave({ delivery_included: f.included, courier_cost_estimate: cost })}
    >
      <div className="flex items-start gap-x-3">
        <Switch id="draft-delivery" className="shrink-0" checked={f.included} onCheckedChange={(included) => setF({ ...f, included })} />
        <div>
          <Label htmlFor="draft-delivery" size="small" weight="plus">
            Delivery is in the price
          </Label>
          <Text size="small" className="text-ui-fg-subtle">
            {f.included ? "The buyer pays nothing extra for it, and the quote says so." : "The courier's price is added to the quote."}
          </Text>
        </div>
      </div>
      {f.included && (
        <Field id="draft-courier" label={`What the courier will cost us (${currency})`}>
          <Input id="draft-courier" size="small" inputMode="decimal" aria-invalid={bad(cost)} value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} />
          <Text size="small" className="text-ui-fg-subtle">
            For staff only. The buyer and the partner never see it.
          </Text>
        </Field>
      )}
    </EditDrawer>
  )
}
