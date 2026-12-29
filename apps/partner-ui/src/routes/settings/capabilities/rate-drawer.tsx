import { Button, Heading, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { useParams } from "react-router-dom"

import { FormSkeleton } from "../../../components/common/skeleton"
import { RouteDrawer, useRouteModal } from "../../../components/modals"
import {
  CapabilityRate,
  RateInput,
  useCreateCapabilityRate,
  usePartnerCapabilityRates,
  useUpdateCapabilityRate,
} from "../../../hooks/api/partner-capability-rates"

/**
 * Settings › Capabilities › add or edit a rate, in a right drawer
 * (`rates/create`, `rates/:rate_id/edit`). Was an inline form on the page
 * until #2925.
 */

type RateDraft = {
  technique: string
  unit: string
  tax_basis: string
  price_low: string
  price_high: string
  setup_fee: string
  lead_days: string
  min_qty: string
  max_qty: string
  notes: string
}

const emptyDraft: RateDraft = {
  technique: "",
  unit: "piece",
  tax_basis: "unknown",
  price_low: "",
  price_high: "",
  setup_fee: "",
  lead_days: "",
  min_qty: "",
  max_qty: "",
  notes: "",
}

const str = (v: number | string | null | undefined) => (v == null ? "" : String(v))
const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v))
const errMsg = (e: any) => e?.message || "Something went wrong"

const toDraft = (r: CapabilityRate): RateDraft => ({
  technique: r.technique,
  unit: r.unit,
  tax_basis: r.tax_basis,
  price_low: str(r.price_low),
  price_high: str(r.price_high),
  setup_fee: str(r.setup_fee),
  lead_days: str(r.lead_days),
  min_qty: str(r.min_qty),
  max_qty: str(r.max_qty),
  notes: r.notes ?? "",
})

const fromDraft = (d: RateDraft): RateInput => ({
  technique: d.technique,
  unit: d.unit,
  price_low: Number(d.price_low),
  price_high: numOrNull(d.price_high),
  setup_fee: numOrNull(d.setup_fee),
  lead_days: numOrNull(d.lead_days),
  min_qty: numOrNull(d.min_qty),
  max_qty: numOrNull(d.max_qty),
  tax_basis: d.tax_basis as RateInput["tax_basis"],
  notes: d.notes.trim() || null,
})

const RateForm = ({
  rate,
  techniques,
  units,
}: {
  rate?: CapabilityRate
  techniques: { slug: string; label: string }[]
  units: string[]
}) => {
  const { handleSuccess } = useRouteModal()
  const create = useCreateCapabilityRate()
  const update = useUpdateCapabilityRate()
  const [d, setD] = useState<RateDraft>(rate ? toDraft(rate) : emptyDraft)
  const saving = create.isPending || update.isPending
  const valid = !!d.technique && d.price_low.trim() !== "" && !Number.isNaN(Number(d.price_low))

  const set = (k: keyof RateDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setD({ ...d, [k]: e.target.value })

  const num = (k: keyof RateDraft, label: string, hint?: string) => (
    <div className="flex flex-col gap-y-1">
      <Label size="small">{label}</Label>
      <Input type="number" min={0} value={d[k]} onChange={set(k)} placeholder={hint} />
    </div>
  )

  const save = async () => {
    try {
      if (rate) await update.mutateAsync({ id: rate.id, ...fromDraft(d) })
      else await create.mutateAsync(fromDraft(d))
      toast.success("Rate saved — producers see it now")
      handleSuccess()
    } catch (e) {
      toast.error("Could not save the rate", { description: errMsg(e) })
    }
  }

  return (
    <form
      className="flex flex-1 flex-col overflow-hidden"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid && !saving) save()
      }}
    >
      <RouteDrawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
        <div className="flex flex-col gap-y-1">
          <Label size="small">Technique</Label>
          <Select value={d.technique} onValueChange={(v) => setD({ ...d, technique: v })}>
            <Select.Trigger><Select.Value placeholder="Choose" /></Select.Trigger>
            <Select.Content>
              {techniques.map((t) => <Select.Item key={t.slug} value={t.slug}>{t.label}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-y-1">
            <Label size="small">Price is per</Label>
            <Select value={d.unit} onValueChange={(v) => setD({ ...d, unit: v })}>
              <Select.Trigger><Select.Value /></Select.Trigger>
              <Select.Content>
                {units.map((u) => <Select.Item key={u} value={u}>{u.replace(/_/g, " ")}</Select.Item>)}
              </Select.Content>
            </Select>
          </div>
          <div className="flex flex-col gap-y-1">
            <Label size="small">GST</Label>
            <Select value={d.tax_basis} onValueChange={(v) => setD({ ...d, tax_basis: v })}>
              <Select.Trigger><Select.Value /></Select.Trigger>
              <Select.Content>
                <Select.Item value="gst_exclusive">Price excludes GST</Select.Item>
                <Select.Item value="gst_inclusive">Price includes GST</Select.Item>
                <Select.Item value="unknown">Not sure</Select.Item>
              </Select.Content>
            </Select>
          </div>
          {num("price_low", "Price from (₹)")}
          {num("price_high", "Price up to (₹)", "Same as from")}
          {num("min_qty", "For orders from (pieces)", "Any")}
          {num("max_qty", "Up to (pieces)", "Any")}
          {num("setup_fee", "One-off setup fee (₹)", "None")}
          {num("lead_days", "Days to make")}
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="small">Notes for producers</Label>
          <Textarea value={d.notes} onChange={set("notes")} rows={3} />
        </div>
        <Text size="xsmall" className="text-ui-fg-subtle">
          A range is fine. Producers see it as your own estimate.
        </Text>
      </RouteDrawer.Body>
      <RouteDrawer.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <RouteDrawer.Close asChild>
            <Button size="small" variant="secondary" type="button" disabled={saving}>Cancel</Button>
          </RouteDrawer.Close>
          <Button size="small" type="submit" disabled={!valid || saving} isLoading={saving}>Save rate</Button>
        </div>
      </RouteDrawer.Footer>
    </form>
  )
}

export const CapabilityRateDrawer = () => {
  const { rate_id } = useParams()
  const { rates, techniques, units, isPending, isError } = usePartnerCapabilityRates()
  const rate = rate_id ? rates.find((r) => r.id === rate_id) : undefined

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{rate_id ? "Edit rate" : "Add a rate"}</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="sr-only">What you charge for one technique</RouteDrawer.Description>
      </RouteDrawer.Header>
      {isPending ? (
        <FormSkeleton />
      ) : isError || (rate_id && !rate) ? (
        <RouteDrawer.Body>
          <Text size="small">Could not load this rate.</Text>
        </RouteDrawer.Body>
      ) : (
        <RateForm rate={rate} techniques={techniques} units={units} />
      )}
    </RouteDrawer>
  )
}

export const Component = CapabilityRateDrawer
