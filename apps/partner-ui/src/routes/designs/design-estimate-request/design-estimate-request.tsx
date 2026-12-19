import { Badge, Button, Checkbox, Heading, Input, Label, Select, Text, Textarea, clx, toast } from "@medusajs/ui"
import { useEffect, useMemo, useRef, useState } from "react"
import { useParams, useSearchParams } from "react-router-dom"

import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { usePartnerCapabilityRates } from "../../../hooks/api/partner-capability-rates"
import { usePartnerDesignInventory } from "../../../hooks/api/partner-design-inventory"
import { useCreateEstimateRequest, useDesignEstimateRequests } from "../../../hooks/api/partner-estimate-requests"
import { MakerMatch, useSearchMakers } from "../../../hooks/api/partner-makers"

/**
 * #2753 S2c — a producer asks up to five makers to price this design.
 *
 * The ask is FACETS (technique, quantity, size, material, complexity, finishes,
 * style), not a paragraph, so the answers compare and can be remembered. Each
 * maker's own rate card fills in their form; they edit and send, and the price
 * then holds for 14 days.
 */

const MAX_MAKERS = 5
const money = (v: number, ccy = "inr") => `${ccy.toUpperCase()} ${Number(v).toLocaleString()}`

const cardPrice = (m: MakerMatch, technique: string, qty: number) => {
  const rates = m.rates.filter((r) => r.technique === technique)
  const r = rates.find((x) => x.fits_quantity) ?? rates[0]
  if (!r) return "No price on their card — they will price it"
  const perPiece = r.unit === "piece" || r.unit === "set"
  const total = perPiece ? r.price_low * qty + (r.setup_fee ?? 0) : null
  return [
    `${money(r.price_low, r.currency_code)} per ${r.unit}`,
    r.setup_fee ? `setup ${money(r.setup_fee, r.currency_code)}` : null,
    total != null ? `≈ ${money(total, r.currency_code)} for ${qty}` : null,
    r.lead_days != null ? `${r.lead_days} days` : null,
  ]
    .filter(Boolean)
    .join(" · ")
}

export const DesignEstimateRequest = () => {
  const { id } = useParams()
  return <RouteFocusModal>{id && <EstimateRequestForm designId={id} />}</RouteFocusModal>
}

const EstimateRequestForm = ({ designId }: { designId: string }) => {
  const { handleSuccess } = useRouteModal()
  const { techniques } = usePartnerCapabilityRates()
  const [technique, setTechnique] = useState<string>("")
  const [quantity, setQuantity] = useState("10")
  const [size, setSize] = useState("")
  const [material, setMaterial] = useState("")
  const [complexity, setComplexity] = useState<"simple" | "moderate" | "complex" | "">("")
  const [finishes, setFinishes] = useState("")
  const [style, setStyle] = useState("")
  const [note, setNote] = useState("")
  const [chosen, setChosen] = useState<string[]>([])
  // #2935 — "Add next stage" opens this form with ?after=<request id>: the new
  // maker's job will wait for the earlier maker's pieces.
  const [searchParams] = useSearchParams()
  const afterId = searchParams.get("after")
  const { estimate_requests: earlierRequests } = useDesignEstimateRequests(designId, !!afterId)
  const earlier = afterId ? earlierRequests.find((r) => r.id === afterId) ?? null : null

  // The design's own materials (its BOM) are what the maker will work on:
  // carry them into the ask unless the producer has typed something.
  const { inventory_items: bom } = usePartnerDesignInventory(designId)
  const materialTouched = useRef(false)
  useEffect(() => {
    if (materialTouched.current || !bom.length) return
    const names = [
      ...new Set(
        bom
          .map((l) => l.inventory_item?.raw_materials?.[0]?.name || l.inventory_item?.title)
          .filter((n): n is string => !!n && !!n.trim())
          .map((n) => n.trim())
      ),
    ]
    if (names.length) setMaterial(names.join(", ").slice(0, 100))
  }, [bom])

  const qty = Math.max(0, Math.floor(Number(quantity) || 0))
  const { producer, makers, hasFilter, isFetching } = useSearchMakers({
    technique: technique || undefined,
    // Material only ranks makers for a technique; alone it would filter them out.
    material: (technique && material.trim()) || undefined,
    quantity: qty || undefined,
  })
  const create = useCreateEstimateRequest(designId)

  const toggle = (makerId: string) =>
    setChosen((c) =>
      c.includes(makerId) ? c.filter((x) => x !== makerId) : c.length >= MAX_MAKERS ? c : [...c, makerId]
    )

  const problem = useMemo(() => {
    if (!technique) return "Choose what needs doing"
    if (!qty) return "Enter how many pieces"
    if (!chosen.length) return "Choose at least one maker"
    return null
  }, [technique, qty, chosen])

  const submit = async () => {
    if (problem) return toast.error(problem)
    await create.mutateAsync(
      {
        maker_ids: chosen,
        facets: {
          technique,
          quantity: qty,
          size: size.trim() || null,
          material: material.trim() || null,
          complexity: complexity || null,
          finishes: finishes.split(",").map((f) => f.trim()).filter(Boolean),
          style_text: style.trim() || null,
        },
        note: note.trim() || null,
        after_request_id: afterId || null,
      },
      {
        onSuccess: () => {
          toast.success(`Asked ${chosen.length} maker${chosen.length > 1 ? "s" : ""} for an estimate`)
          handleSuccess()
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <RouteFocusModal.Header />
      <RouteFocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto">
        <div className="flex w-full max-w-[720px] flex-col gap-y-8 px-2 py-12">
          <div className="flex flex-col gap-y-1">
            <Heading>{afterId ? "Add the next stage" : "Ask makers for an estimate"}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Each maker's own rate card fills in their price. They check it and send; it then holds for 14 days.
            </Text>
            {afterId && (
              <Text size="small" className="text-ui-fg-subtle">
                This stage comes after{" "}
                {earlier ? `${earlier.facets.technique.replace(/_/g, " ")} (${earlier.facets.quantity} pieces)` : "the earlier stage"}.
                {" "}The maker you pick starts when the pieces from that stage reach them.
              </Text>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="What needs doing">
              <Select value={technique} onValueChange={(v) => { setTechnique(v); setChosen([]) }}>
                <Select.Trigger><Select.Value placeholder="Choose a technique" /></Select.Trigger>
                <Select.Content>
                  {techniques.map((t) => <Select.Item key={t.slug} value={t.slug}>{t.label}</Select.Item>)}
                </Select.Content>
              </Select>
            </Field>
            <Field label="How many pieces">
              <Input type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </Field>
            <Field label="Size" optional>
              <Input value={size} onChange={(e) => setSize(e.target.value)} placeholder="e.g. 200 × 70 cm" />
            </Field>
            <Field label="Material" optional>
              <Input value={material} onChange={(e) => { materialTouched.current = true; setMaterial(e.target.value) }} placeholder="e.g. merino wool" />
            </Field>
            <Field label="How intricate" optional>
              <Select value={complexity} onValueChange={(v) => setComplexity(v as any)}>
                <Select.Trigger><Select.Value placeholder="Choose" /></Select.Trigger>
                <Select.Content>
                  <Select.Item value="simple">Simple</Select.Item>
                  <Select.Item value="moderate">Moderate</Select.Item>
                  <Select.Item value="complex">Complex</Select.Item>
                </Select.Content>
              </Select>
            </Field>
            <Field label="Finishes" optional>
              <Input value={finishes} onChange={(e) => setFinishes(e.target.value)} placeholder="e.g. hand-rolled hem, tassels" />
            </Field>
          </div>
          <Field label="Describe the look" optional>
            <Textarea value={style} onChange={(e) => setStyle(e.target.value)} placeholder="e.g. dense kantha running stitch along both borders" />
          </Field>
          <Field label="Note to makers" optional>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. needed before Diwali" />
          </Field>

          <div className="flex flex-col gap-y-3">
            <div className="flex items-center justify-between">
              <Label weight="plus">Makers ({chosen.length}/{MAX_MAKERS})</Label>
              <Text size="xsmall" className="text-ui-fg-subtle">They see the design and your ask.</Text>
            </div>
            {!hasFilter && <Text size="small" className="text-ui-fg-subtle">Choose a technique to see makers.</Text>}
            {hasFilter && isFetching && <Text size="small" className="text-ui-fg-subtle">Looking for makers…</Text>}
            {hasFilter && producer === false && (
              <Text size="small" className="text-ui-fg-subtle">Asking makers is part of the producer plan. Ask us to switch it on.</Text>
            )}
            {hasFilter && producer && !isFetching && makers.length === 0 && (
              <Text size="small" className="text-ui-fg-subtle">Nobody is taking this work right now. Try another technique.</Text>
            )}
            {makers.map((m) => {
              const selected = chosen.includes(m.partner.id)
              const photos = m.evidence.flatMap((e) => e.media).slice(0, 3)
              const full = !selected && chosen.length >= MAX_MAKERS
              return (
                <label
                  key={m.partner.id}
                  className={clx(
                    "flex cursor-pointer items-start gap-x-3 rounded-lg border p-3",
                    selected ? "border-ui-border-interactive bg-ui-bg-highlight" : "border-ui-border-base hover:bg-ui-bg-base-hover",
                    full && "cursor-not-allowed opacity-50"
                  )}
                >
                  <Checkbox checked={selected} disabled={full} onCheckedChange={() => toggle(m.partner.id)} className="mt-1" />
                  <div className="flex shrink-0 gap-x-1">
                    {photos.length
                      ? photos.map((p) => <img key={p.id} src={p.url} alt="" className="h-12 w-12 rounded object-cover" />)
                      : <div className="bg-ui-bg-subtle h-12 w-12 rounded" />}
                  </div>
                  <div className="flex min-w-0 flex-col gap-y-0.5">
                    <div className="flex items-center gap-x-2">
                      <Text size="small" weight="plus">{m.partner.name}</Text>
                      {selected && <Badge size="2xsmall" color="blue">Asking</Badge>}
                    </div>
                    <Text size="small">{technique ? cardPrice(m, technique, qty || 1) : ""}</Text>
                    <Text size="xsmall" className="text-ui-fg-subtle">Maker's own rate · they can change it</Text>
                  </div>
                </label>
              )
            })}
          </div>
        </div>
      </RouteFocusModal.Body>
      <RouteFocusModal.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <RouteFocusModal.Close asChild>
            <Button variant="secondary" size="small">Cancel</Button>
          </RouteFocusModal.Close>
          <Button size="small" onClick={submit} isLoading={create.isPending} disabled={!!problem}>
            Send to {chosen.length || ""} maker{chosen.length === 1 ? "" : "s"}
          </Button>
        </div>
      </RouteFocusModal.Footer>
    </div>
  )
}

const Field = ({ label, optional, children }: { label: string; optional?: boolean; children: React.ReactNode }) => (
  <div className="flex flex-col gap-y-1.5">
    <Label size="xsmall" weight="plus">
      {label} {optional && <span className="text-ui-fg-muted font-normal">(optional)</span>}
    </Label>
    {children}
  </div>
)
