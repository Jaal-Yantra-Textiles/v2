import { Button, Drawer, Input, Label, Select, Switch, Text, Textarea, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"

import { usePartners } from "../../../../hooks/api/partners-admin"
import {
  AdminBrief,
  useAddBriefChoice,
  useCapabilityMatches,
  useOpenQuoteBrief,
  usePartnerRates,
  usePostBriefUpdate,
  useUpdateBriefChoice,
  useUpdateBriefOption,
  useUpdateQuoteBrief,
} from "../../../../hooks/api/quote-briefs"
import { BRIEF_STATUS } from "../page"

/**
 * The brief page's editing drawers (#2608). The page itself is a read-only
 * record, like the quote draft page; every change is reached through the `…`
 * menu of the card that owns it and made here.
 */

const NO_RATE = "__none__"

const KIND_WORDS: Record<string, string> = { sell: "we sell at", maker_cost: "they charge us" }
/** One rate in a list, with what the number means when staff said so. */
const rateText = (r: any) =>
  `${r.technique} · ${String(r.currency_code).toUpperCase()} ${r.price_low}${r.price_high != null ? `–${r.price_high}` : ""} / ${r.unit}${
    r.kind ? ` · ${KIND_WORDS[r.kind]}` : ""
  }${r.status === "confirmed" ? "" : ` (${r.status})`}`

/** The choice whose rate is being set, with the step it sits on. */
export type ChoiceTarget = {
  choice: any
  stepLabel: string
  technique: string | null
}

export const ChoiceRateDrawer = ({
  briefId,
  target,
  onClose,
}: {
  briefId: string
  target: ChoiceTarget | null
  onClose: () => void
}) => {
  const choice = target?.choice
  // Modal-only data: loads when the drawer is open.
  const { data, isLoading } = usePartnerRates(choice?.partner.id ?? null, !!target)
  const save = useUpdateBriefChoice(briefId)
  const [rateId, setRateId] = useState<string>(NO_RATE)
  const [costId, setCostId] = useState<string>(NO_RATE)
  const [note, setNote] = useState("")

  useEffect(() => {
    if (!choice) return
    setRateId(choice.rate_id ?? NO_RATE)
    setCostId(choice.cost_rate_id ?? NO_RATE)
    setNote(choice.note ?? "")
  }, [choice?.id])

  // A step's technique narrows the list; a fabric step has none, so show all.
  const rates = (data?.rates ?? []).filter(
    (r) => !target?.technique || r.technique === target.technique || r.id === choice?.rate_id || r.id === choice?.cost_rate_id
  )
  const submit = () =>
    save.mutate(
      { choiceId: choice.id, rate_id: rateId === NO_RATE ? null : rateId, cost_rate_id: costId === NO_RATE ? null : costId, note: note.trim() || null },
      {
        onSuccess: () => {
          toast.success(rateId === NO_RATE ? `${choice.partner.name}: back to "we'll confirm"` : `Rate attached for ${choice.partner.name}`)
          onClose()
        },
        onError: (e) => toast.error(e.message),
      }
    )

  return (
    <Drawer open={!!target} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>
            {choice?.partner.name} · {target?.stepLabel}
          </Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">
            The buyer's estimate uses this rate from her next visit. Nothing is sent to her.
          </Text>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Rate
            </Label>
            <Select size="small" value={rateId} onValueChange={setRateId} disabled={isLoading}>
              <Select.Trigger>
                <Select.Value placeholder={isLoading ? "Loading rates…" : undefined} />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value={NO_RATE}>No rate (we'll confirm)</Select.Item>
                {rates.filter((r) => r.kind !== "maker_cost").map((r) => (
                  <Select.Item key={r.id} value={r.id}>
                    {rateText(r)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
            {!isLoading && !rates.length && (
              <Text size="small" className="text-ui-fg-muted">
                No {target?.technique ?? ""} rate is recorded for this workshop. Add one on the partner's
                capabilities first.
              </Text>
            )}
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              What they charge us (only staff see this)
            </Label>
            <Select size="small" value={costId} onValueChange={setCostId} disabled={isLoading}>
              <Select.Trigger aria-label="What they charge us">
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value={NO_RATE}>Not known</Select.Item>
                {rates.filter((r) => r.kind !== "sell").map((r) => (
                  <Select.Item key={r.id} value={r.id}>
                    {rateText(r)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Note (shown to the buyer)
            </Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">
              Cancel
            </Button>
          </Drawer.Close>
          <Button size="small" isLoading={save.isPending} disabled={isLoading} onClick={submit}>
            Save
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

/** The step a workshop is being added to. */
export type AddWorkshopTarget = {
  step: any
}

/**
 * Add a workshop to one step of a brief the buyer may already have. Same
 * link, her answers stay, nothing is sent; she sees it on her next view.
 * Workshops that do the step's technique are offered first (with their best
 * rate and sample photos); any other partner can be found by name.
 */
export const AddWorkshopDrawer = ({
  briefId,
  target,
  onClose,
}: {
  briefId: string
  target: AddWorkshopTarget | null
  onClose: () => void
}) => {
  const step = target?.step
  const technique: string | null = step?.technique ?? null
  const onStep = new Set<string>((step?.choices ?? []).map((c: any) => c.partner.id))

  const matches = useCapabilityMatches(target ? technique : null)
  const suggested = (matches.data?.partners ?? []).filter((m) => !onStep.has(m.partner.id))

  const [q, setQ] = useState("")
  const search = usePartners({ q, limit: 10 } as any, { enabled: !!target && q.trim().length >= 2 })
  const found = ((search as any).partners ?? []).filter((p: any) => !onStep.has(p.id))

  const [partner, setPartner] = useState<{ id: string; name: string; sample_ids: string[] } | null>(null)
  const [rateId, setRateId] = useState<string>(NO_RATE)
  const [note, setNote] = useState("")
  const rates = usePartnerRates(partner?.id ?? null, !!partner)
  const rateOptions = (rates.data?.rates ?? []).filter((r) => r.kind !== "maker_cost" && (!technique || r.technique === technique))
  const add = useAddBriefChoice(briefId)

  useEffect(() => {
    setQ("")
    setPartner(null)
    setRateId(NO_RATE)
    setNote("")
  }, [step?.id])

  // Default to the partner's confirmed rate for this technique, once loaded.
  useEffect(() => {
    if (!partner || rateId !== NO_RATE) return
    const best = rateOptions.find((r) => r.status === "confirmed") ?? rateOptions[0]
    if (best) setRateId(best.id)
  }, [partner?.id, rates.data])

  const pick = (id: string, name: string, sample_ids: string[] = []) => {
    setPartner({ id, name, sample_ids })
    setRateId(NO_RATE)
  }

  const submit = () =>
    partner &&
    add.mutate(
      {
        stepId: step.id,
        partner_id: partner.id,
        rate_id: rateId === NO_RATE ? null : rateId,
        sample_ids: partner.sample_ids.length ? partner.sample_ids : undefined,
        note: note.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success(`${partner.name} added to ${step.label}`)
          onClose()
        },
        onError: (e) => toast.error(e.message),
      }
    )

  const PartnerButton = ({ id, name, detail, samples }: { id: string; name: string; detail?: string; samples?: string[] }) => (
    <button
      type="button"
      onClick={() => pick(id, name, samples)}
      className={`flex w-full flex-col items-start rounded-md border px-3 py-2 text-left ${
        partner?.id === id ? "border-ui-border-interactive bg-ui-bg-highlight" : "border-ui-border-base hover:bg-ui-bg-base-hover"
      }`}
    >
      <Text size="small" weight="plus">
        {name}
      </Text>
      {detail && (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {detail}
        </Text>
      )}
    </button>
  )

  return (
    <Drawer open={!!target} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Add a workshop · {step?.label}</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">
            Same link; her answers stay. She sees this workshop, by name, on her next visit. Nothing is sent to her.
          </Text>

          {technique && (
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                Workshops that do this
              </Label>
              {matches.isLoading ? (
                <Text size="small" className="text-ui-fg-muted">Searching…</Text>
              ) : suggested.length ? (
                suggested.map((m) => {
                  const sellable = m.rates.filter((x) => x.kind !== "maker_cost")
                  const r = sellable.find((x) => x.status === "confirmed") ?? sellable[0]
                  return (
                    <PartnerButton
                      key={m.partner.id}
                      id={m.partner.id}
                      name={m.partner.name}
                      samples={m.evidence.slice(0, 3).map((e) => e.id)}
                      detail={
                        r
                          ? `${r.currency_code.toUpperCase()} ${r.price_low}${r.price_high ? `–${r.price_high}` : ""}/${r.unit}${
                              r.status !== "confirmed" ? " (proposed)" : ""
                            }`
                          : "No rate yet"
                      }
                    />
                  )
                })
              ) : (
                <Text size="small" className="text-ui-fg-muted">
                  Nobody else on file does this yet. Find a partner by name below.
                </Text>
              )}
            </div>
          )}

          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Any partner
            </Label>
            <Input size="small" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
            {found.map((p: any) => (
              <PartnerButton key={p.id} id={p.id} name={p.name} detail={p.handle} />
            ))}
          </div>

          {partner && (
            <>
              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">
                  Rate for {partner.name}
                </Label>
                <Select size="small" value={rateId} onValueChange={setRateId} disabled={rates.isLoading}>
                  <Select.Trigger>
                    <Select.Value placeholder={rates.isLoading ? "Loading rates…" : undefined} />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value={NO_RATE}>No rate (we'll confirm)</Select.Item>
                    {rateOptions.map((r) => (
                      <Select.Item key={r.id} value={r.id}>
                        {rateText(r)}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              </div>
              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">
                  Note (shown to the buyer)
                </Label>
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </>
          )}
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">
              Cancel
            </Button>
          </Drawer.Close>
          <Button size="small" isLoading={add.isPending} disabled={!partner} onClick={submit}>
            Add workshop
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

/**
 * 🔴 Issuing a link mints a NEW token and kills the old one — the buyer's
 * current link stops working. Said in the drawer, not only in a tooltip.
 */
export const IssueLinkDrawer = ({
  brief,
  open,
  onClose,
  onIssued,
}: {
  brief: AdminBrief
  open: boolean
  onClose: () => void
  onIssued: (url: string) => void
}) => {
  const issue = useOpenQuoteBrief(brief.id)
  const [emailBuyer, setEmailBuyer] = useState(false)

  const submit = () =>
    issue.mutate(
      { email_buyer: emailBuyer },
      {
        onSuccess: (r) => {
          onIssued(r.url)
          if (emailBuyer) {
            r.email.sent ? toast.success(`Emailed to ${r.email.to}`) : toast.error(`Link made, but not emailed: ${r.email.reason}`)
          } else {
            toast.success("Link issued")
          }
          onClose()
        },
        onError: (e) => toast.error(e.message),
      }
    )

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{brief.has_link ? "Issue a new link" : "Open the brief"}</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4">
          {brief.has_link ? (
            <Text size="small" className="text-ui-fg-error">
              The buyer's current link stops working the moment a new one is issued.
            </Text>
          ) : (
            <Text size="small" className="text-ui-fg-subtle">
              Creates the buyer's link. It is shown once, so copy it when it appears.
            </Text>
          )}
          <div className="flex items-start gap-x-3">
            <Switch className="shrink-0" id="email-buyer" checked={emailBuyer} disabled={!brief.buyer_email} onCheckedChange={setEmailBuyer} />
            <div className="flex flex-col">
              <Label htmlFor="email-buyer" size="small" weight="plus">
                Email the link
              </Label>
              <Text size="small" className="text-ui-fg-subtle">
                {brief.buyer_email ? `Sends it to ${brief.buyer_email}` : "This brief has no buyer email"}
              </Text>
            </div>
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">
              Cancel
            </Button>
          </Drawer.Close>
          <Button size="small" isLoading={issue.isPending} onClick={submit}>
            {brief.has_link ? "Issue new link" : "Open brief"}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

export const StatusDrawer = ({ brief, open, onClose }: { brief: AdminBrief; open: boolean; onClose: () => void }) => {
  const update = useUpdateQuoteBrief(brief.id)
  const [status, setStatus] = useState<string>(brief.status)
  useEffect(() => {
    if (open) setStatus(brief.status)
  }, [open, brief.status])

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Change status</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-2">
          <Label size="small" weight="plus">
            Status
          </Label>
          <Select size="small" value={status} onValueChange={setStatus}>
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {Object.entries(BRIEF_STATUS).map(([k, v]) => (
                <Select.Item key={k} value={k}>
                  {v.label}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Text size="small" className="text-ui-fg-subtle">
            At Sampling her answers lock. At Quoted or Closed the partner rates stop changing.
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">
              Cancel
            </Button>
          </Drawer.Close>
          <Button
            size="small"
            isLoading={update.isPending}
            disabled={status === brief.status}
            onClick={() =>
              update.mutate(
                { status },
                {
                  onSuccess: () => {
                    toast.success("Status updated")
                    onClose()
                  },
                  onError: (e) => toast.error(e.message),
                }
              )
            }
          >
            Save
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

export type StyleTarget = { id: string; title: string; description: string | null }

/** A style's title and the text under it. */
export const StyleDrawer = ({ briefId, target, onClose }: { briefId: string; target: StyleTarget | null; onClose: () => void }) => {
  const update = useUpdateBriefOption(briefId)
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  useEffect(() => {
    if (!target) return
    setTitle(target.title)
    setDescription(target.description ?? "")
  }, [target])

  return (
    <Drawer open={!!target} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Edit style</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4">
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="style-title">
              Title
            </Label>
            <Input id="style-title" size="small" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="style-description">
              Description
            </Label>
            <Textarea id="style-description" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <Text size="small" className="text-ui-fg-subtle">
            The buyer sees this on their next visit. Nothing is sent.
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">
              Cancel
            </Button>
          </Drawer.Close>
          <Button
            size="small"
            isLoading={update.isPending}
            disabled={!title.trim()}
            onClick={() =>
              target &&
              update.mutate(
                { optionId: target.id, title: title.trim(), description: description.trim() || null },
                {
                  onSuccess: () => {
                    toast.success("Style saved")
                    onClose()
                  },
                  onError: (e) => toast.error(e.message),
                }
              )
            }
          >
            Save
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

export const PostUpdateDrawer = ({ briefId, open, onClose }: { briefId: string; open: boolean; onClose: () => void }) => {
  const post = usePostBriefUpdate(briefId)
  const [msg, setMsg] = useState({ kind: "note", message: "", media: "" })

  const submit = () =>
    post.mutate(
      {
        kind: msg.kind,
        message: msg.message.trim(),
        media_urls: msg.media.split(/\s+/).map((x) => x.trim()).filter(Boolean),
      },
      {
        onSuccess: () => {
          toast.success("Posted. The buyer sees it on their page.")
          setMsg({ kind: "note", message: "", media: "" })
          onClose()
        },
        onError: (e) => toast.error(e.message),
      }
    )

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Post an update</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">
            Shows on the buyer's page. It does not email her.
          </Text>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Kind
            </Label>
            <Select size="small" value={msg.kind} onValueChange={(v) => setMsg({ ...msg, kind: v })}>
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="note">Note</Select.Item>
                <Select.Item value="sample">Samples</Select.Item>
                <Select.Item value="price">Price</Select.Item>
              </Select.Content>
            </Select>
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Message
            </Label>
            <Textarea value={msg.message} onChange={(e) => setMsg({ ...msg, message: e.target.value })} />
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Photo URLs (space or line separated)
            </Label>
            <Input size="small" value={msg.media} onChange={(e) => setMsg({ ...msg, media: e.target.value })} placeholder="https://…" />
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">
              Cancel
            </Button>
          </Drawer.Close>
          <Button size="small" isLoading={post.isPending} disabled={!msg.message.trim()} onClick={submit}>
            Post update
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
