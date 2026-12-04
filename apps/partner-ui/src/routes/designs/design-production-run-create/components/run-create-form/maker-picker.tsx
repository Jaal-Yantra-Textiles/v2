import { Badge, Input, Label, Select, Text, clx } from "@medusajs/ui"
import { useState } from "react"

import { usePartnerCapabilityRates } from "../../../../../hooks/api/partner-capability-rates"
import { MakerMatch, useSearchMakers } from "../../../../../hooks/api/partner-makers"

/**
 * #2753 S2b — choose who makes the design, instead of typing a partner id.
 *
 * Shows only makers who take work from other partners (the backend decides),
 * with their own rates for the chosen technique and the quantity on the form,
 * and their sample photos. Choosing one sets `sub_partner_id`.
 */

const money = (v: number, ccy: string) => `${ccy.toUpperCase()} ${Number(v).toLocaleString()}`

const priceLine = (m: MakerMatch, technique?: string) => {
  const rates = technique ? m.rates.filter((r) => r.technique === technique) : m.rates
  const fitting = rates.filter((r) => r.fits_quantity)
  const r = (fitting.length ? fitting : rates)[0]
  if (!r) return { text: "No price yet — ask them", fits: false }
  const range =
    r.price_high != null && r.price_high !== r.price_low
      ? `${money(r.price_low, r.currency_code)} – ${money(r.price_high, r.currency_code)}`
      : money(r.price_low, r.currency_code)
  const bits = [`${range} per ${r.unit.replace(/_/g, " ")}`]
  if (r.setup_fee) bits.push(`setup ${money(r.setup_fee, r.currency_code)}`)
  if (r.lead_days != null) bits.push(`${r.lead_days} days`)
  return { text: bits.join(" · "), fits: r.fits_quantity }
}

export const MakerPicker = ({
  value,
  onChange,
  quantity,
}: {
  value?: string
  onChange: (makerId: string) => void
  quantity?: number
}) => {
  const { techniques } = usePartnerCapabilityRates()
  const [technique, setTechnique] = useState<string | undefined>()
  const [material, setMaterial] = useState("")
  const { producer, makers, hasFilter, isFetching, isError } = useSearchMakers({
    technique,
    material: material.trim() || undefined,
    quantity: quantity && quantity > 0 ? quantity : undefined,
  })

  return (
    <div className="flex flex-col gap-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">What needs doing</Label>
          <Select value={technique} onValueChange={setTechnique}>
            <Select.Trigger><Select.Value placeholder="Choose a technique" /></Select.Trigger>
            <Select.Content>
              {techniques.map((t) => <Select.Item key={t.slug} value={t.slug}>{t.label}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">Material (optional)</Label>
          <Input size="small" value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="e.g. cotton" />
        </div>
      </div>

      {!hasFilter && (
        <Text size="small" className="text-ui-fg-subtle">Choose a technique to see makers.</Text>
      )}
      {hasFilter && isFetching && <Text size="small" className="text-ui-fg-subtle">Looking for makers…</Text>}
      {hasFilter && isError && <Text size="small" className="text-ui-fg-error">Could not search makers.</Text>}
      {hasFilter && producer === false && (
        <Text size="small" className="text-ui-fg-subtle">
          Finding makers is part of the producer plan. Ask us to switch it on.
        </Text>
      )}
      {hasFilter && producer && !isFetching && makers.length === 0 && (
        <Text size="small" className="text-ui-fg-subtle">
          Nobody is taking this work right now. Try another technique, or leave the material empty.
        </Text>
      )}

      <div className="flex flex-col gap-y-2">
        {makers.map((m) => {
          const price = priceLine(m, technique)
          const photos = m.evidence.flatMap((e) => e.media).slice(0, 4)
          const selected = value === m.partner.id
          return (
            <button
              type="button"
              key={m.partner.id}
              onClick={() => onChange(m.partner.id)}
              className={clx(
                "flex w-full items-start gap-x-3 rounded-lg border p-3 text-left transition-colors",
                selected ? "border-ui-border-interactive bg-ui-bg-highlight" : "border-ui-border-base hover:bg-ui-bg-base-hover"
              )}
              aria-pressed={selected}
            >
              <div className="flex shrink-0 gap-x-1">
                {photos.length ? (
                  photos.map((p) => <img key={p.id} src={p.url} alt="" className="h-14 w-14 rounded object-cover" />)
                ) : (
                  <div className="bg-ui-bg-subtle h-14 w-14 rounded" />
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-y-0.5">
                <div className="flex items-center gap-x-2">
                  <Text size="small" weight="plus">{m.partner.name}</Text>
                  {m.partner.country_code && <Text size="xsmall" className="text-ui-fg-subtle">{m.partner.country_code.toUpperCase()}</Text>}
                  {selected && <Badge size="2xsmall" color="blue">Chosen</Badge>}
                </div>
                <Text size="small">{price.text}</Text>
                <Text size="xsmall" className="text-ui-fg-subtle">
                  {[
                    "Maker's own rate",
                    quantity ? (price.fits ? `fits ${quantity} pieces` : `not quoted for ${quantity} pieces`) : null,
                    m.evidence.length ? `${m.evidence.length} sample${m.evidence.length > 1 ? "s" : ""}` : null,
                  ].filter(Boolean).join(" · ")}
                </Text>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
