import { PencilSquare } from "@medusajs/icons"
import { Container, Drawer, Heading, Input, Label, StatusBadge, Switch, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"

import { ActionMenu } from "../../../../components/common/action-menu"
import { AdminBrief, useUpdateQuoteBrief } from "../../../../hooks/api/quote-briefs"
import { DrawerFooter, Field } from "./parts"

/** #2608: whether the quote goes out by itself when the buyer sends the brief, and what happened the last time. */
export const AutoQuoteCard = ({ brief: b, onEdit }: { brief: AdminBrief; onEdit: () => void }) => {
  const last = b.auto_quote_result
  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Automatic quote</Heading>
        <div className="flex items-center gap-x-2">
          <StatusBadge color={b.auto_quote ? "green" : "grey"}>{b.auto_quote ? "On" : "Off"}</StatusBadge>
          <ActionMenu groups={[{ actions: [{ icon: <PencilSquare />, label: "Change", onClick: onEdit }] }]} />
        </div>
      </div>
      {last && (
        <div className="flex flex-col gap-y-1 px-6 py-4">
          <Text size="small" weight="plus">
            {last.quote_id ? "Sent by itself" : "It waits for you"}
          </Text>
          <Text size="xsmall" className="text-ui-fg-muted">
            {new Date(last.at).toLocaleString()}
          </Text>
          {!!last.reasons.length && (
            <ul className="list-disc pl-4">
              {last.reasons.map((r) => (
                <li key={r}>
                  <Text size="small" className="text-ui-fg-subtle">
                    {r}
                  </Text>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Container>
  )
}

const EMPTY = { on: false, notes: false, max: "", email: "", postcode: "", city: "" }

export const AutoQuoteDrawer = ({ brief, open, onClose }: { brief: AdminBrief; open: boolean; onClose: () => void }) => {
  const save = useUpdateQuoteBrief(brief.id)
  const [f, setF] = useState(EMPTY)
  useEffect(() => {
    if (!open) return
    setF({
      on: !!brief.auto_quote,
      notes: !!brief.auto_quote_with_notes,
      max: String(brief.auto_quote_max_total ?? ""),
      email: brief.buyer_email ?? "",
      postcode: brief.destination_postal_code ?? "",
      city: brief.destination_city ?? "",
    })
  }, [open])

  const max = f.max.trim() === "" ? null : Number(f.max)
  const maxOk = max === null || max > 0
  const complete = max !== null && !!f.email.trim() && !!f.postcode.trim()

  const submit = () =>
    save.mutate(
      {
        auto_quote: f.on,
        auto_quote_with_notes: f.notes,
        auto_quote_max_total: max,
        buyer_email: f.email.trim() || null,
        destination_postal_code: f.postcode.trim() || null,
        destination_city: f.city.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success("Saved")
          onClose()
        },
        onError: (e) => toast.error(e.message),
      }
    )

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Automatic quote</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <div className="flex items-start gap-x-3">
            <Switch id="auto-quote" className="shrink-0" checked={f.on} onCheckedChange={(on) => setF({ ...f, on })} />
            <div>
              <Label htmlFor="auto-quote" size="small" weight="plus">
                Send the quote as soon as the buyer submits
              </Label>
              <Text size="small" className="text-ui-fg-subtle">
                Nobody checks it first. If a price, a weight or an answer is missing, it waits for you and you get a notice with the reason.
              </Text>
            </div>
          </div>
          {f.on && (
            <div className="flex items-start gap-x-3">
              <Switch id="auto-quote-notes" className="shrink-0" checked={f.notes} onCheckedChange={(notes) => setF({ ...f, notes })} />
              <Label htmlFor="auto-quote-notes" size="small" weight="plus">
                Send it even when the buyer wrote notes
              </Label>
            </div>
          )}
          <Field id="auto-quote-max" label={`Highest total, with GST (${brief.currency_code.toUpperCase()})`}>
            <Input
              id="auto-quote-max"
              size="small"
              inputMode="decimal"
              aria-invalid={!maxOk}
              value={f.max}
              onChange={(e) => setF({ ...f, max: e.target.value })}
            />
          </Field>
          <Field id="auto-quote-email" label="Buyer's email">
            <Input id="auto-quote-email" size="small" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-x-4">
            <Field id="auto-quote-postcode" label="Delivery postcode">
              <Input id="auto-quote-postcode" size="small" value={f.postcode} onChange={(e) => setF({ ...f, postcode: e.target.value })} />
            </Field>
            <Field id="auto-quote-city" label="City">
              <Input id="auto-quote-city" size="small" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
            </Field>
          </div>
          {f.on && !complete && (
            <Text size="small" className="text-ui-fg-error" role="alert">
              Fill in the highest total, the email and the postcode, or every quote waits for you.
            </Text>
          )}
        </Drawer.Body>
        <DrawerFooter label="Save" pending={save.isPending} disabled={!maxOk} onClick={submit} />
      </Drawer.Content>
    </Drawer>
  )
}
