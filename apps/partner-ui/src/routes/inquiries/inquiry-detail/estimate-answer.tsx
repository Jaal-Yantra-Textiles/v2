import { Badge, Button, Heading, Input, Label, Text, Textarea, clx, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { InfoLayer } from "../../../components/common/info-layer"
import { PhotoStrip } from "../../../components/common/photo-strip"
import { WorkMessages } from "../../../components/work-messages"
import { RouteFocusModal } from "../../../components/modals"
import {
  EstimateMaterial,
  InquiryVerdict,
  PartnerInquiryDetail,
  useSubmitPartnerInquiry,
} from "../../../hooks/api/partner-inquiries"
import { EMPTY_PARCEL, parcelFields, readParcel } from "../../../lib/packed-parcel"
import { money } from "../../../lib/payment-submission-money"
import { makerSample } from "../../../lib/sample-price"
import { FabricPhoto, FabricState } from "../../designs/design-detail/components/sample-price-lines"
import { OwnFabric } from "./own-fabric"

/**
 * #2753 S2c — a producer asked this maker to price their design.
 *
 * The form opens with the maker's OWN rate card figures (rate × quantity +
 * setup fee, lead days). They change what they like and send; the total is
 * worked out by the server from the same parts, and the price holds 14 days.
 */

const VERDICTS: { value: InquiryVerdict; label: string }[] = [
  { value: "can_make", label: "I can make it" },
  { value: "with_changes", label: "With changes" },
  { value: "cannot_make", label: "I can't take this" },
]

export const EstimateAnswer = ({ detail }: { detail: PartnerInquiryDetail }) => {
  const { t } = useTranslation()
  const { inquiry, design, response } = detail
  const f = inquiry.facets!
  const card = response.prefill ?? null
  const submit = useSubmitPartnerInquiry(inquiry.id)
  const cancelled = !!inquiry.cancelled_at
  const closed = inquiry.status === "closed" || cancelled
  // A sample first: this maker prices the full order in the same answer.
  const fullQty = inquiry.purpose === "sample" ? Number(inquiry.full_quantity) || 0 : 0
  const fullCard = response.full_prefill ?? null
  const sent = !!response.submitted_at

  const [verdict, setVerdict] = useState<InquiryVerdict>(response.verdict ?? "can_make")
  const [unitPrice, setUnitPrice] = useState("")
  const [quantity, setQuantity] = useState("")
  const [setup, setSetup] = useState("")
  const [days, setDays] = useState("")
  const [notes, setNotes] = useState("")
  const [fullPrice, setFullPrice] = useState("")
  const [fullSetup, setFullSetup] = useState("")
  const [fullDays, setFullDays] = useState("")
  // All the pieces, packed: what the courier will cost is worked out from it.
  const [parcel, setParcel] = useState(EMPTY_PARCEL)
  // On a sample: the 10% extra and the pattern come on top of their own price.
  const sample = response.sample_price ?? null
  const [pattern, setPattern] = useState("")
  // The producer picks one of these fabrics; each may be sewn at a price of its own.
  const choice = f.pick_one_fabric ? f.materials ?? [] : []
  const [ownPrices, setOwnPrices] = useState<Record<number, string>>({})

  // Open with what they sent last, else what their card says.
  useEffect(() => {
    setUnitPrice(String(response.unit_price ?? card?.unit_price ?? ""))
    setQuantity(String(response.quantity ?? f.quantity))
    setSetup(String(response.setup_fee ?? card?.setup_fee ?? 0))
    setDays(String(response.lead_time_days ?? card?.lead_days ?? ""))
    setNotes(response.notes ?? "")
    // Only their own figure for that many pieces; otherwise empty, never 0.
    setFullPrice(String(response.full_order?.unit_price ?? fullCard?.unit_price ?? ""))
    setFullSetup(String(response.full_order?.setup_fee ?? fullCard?.setup_fee ?? 0))
    setFullDays(String(response.full_order?.lead_time_days ?? fullCard?.lead_days ?? ""))
    setParcel(parcelFields(response.parcel))
    setPattern(String(response.pattern_fee ?? sample?.pattern_usual ?? ""))
    setOwnPrices(Object.fromEntries(choice.filter((m) => m.your_unit_price != null).map((m) => [m.option!, String(m.your_unit_price)])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response.id, response.submitted_at])

  const declining = verdict === "cannot_make"
  const qty = Math.floor(Number(quantity) || 0)
  const total = Math.round(((Number(unitPrice) || 0) * qty + (Number(setup) || 0)) * 100) / 100
  const ccy = card?.currency_code ?? response.currency_code ?? "inr"
  // #2791 — JYT keeps its share FROM the maker's price; say so before they send.
  const sharePct = response.commission_bps ? response.commission_bps / 100 : 0
  const takeHome = Math.round(total * (1 - sharePct / 100) * 100) / 100
  const fullSharePct = (response.full_order_commission_bps ?? response.commission_bps ?? 0) / 100
  /** What they get for the sample, with one fabric of the choice or without a choice. */
  const forFabric = (option?: number) => {
    const own = option == null ? 0 : Number(ownPrices[option])
    return makerSample(sample!, {
      making: own > 0 ? own * qty + (Number(setup) || 0) : total,
      pattern: Number(pattern) || 0,
      option: sample!.options?.find((o) => o.option === option),
    })
  }
  const fullTotal = Math.round(((Number(fullPrice) || 0) * fullQty + (Number(fullSetup) || 0)) * 100) / 100
  const unit = card?.unit ?? "piece"

  const send = async () => {
    const packed = readParcel(parcel)
    if (!declining && packed === "partial") return toast.error(t("partner.designs.answer.parcelMissing"))
    if (!declining && (!unitPrice || !qty)) return toast.error("Enter a price per piece and the quantity")
    if (!declining && fullQty && !(Number(fullPrice) > 0)) return toast.error(t("partner.designs.answer.fullMissing", { count: fullQty }))
    try {
      await submit.mutateAsync({
        verdict,
        unit_price: declining ? null : Number(unitPrice),
        quantity: declining ? null : qty,
        setup_fee: declining ? null : Number(setup) || 0,
        unit: declining ? null : unit,
        lead_time_days: days ? Math.floor(Number(days)) : null,
        notes: notes.trim() || null,
        ...(declining || packed === "partial" ? {} : { parcel: packed }),
        ...(sample && !declining && !sample.pattern_made_before ? { pattern_fee: pattern.trim() ? Math.round(Number(pattern) || 0) : null } : {}),
        ...(choice.length && !declining
          ? {
              fabric_prices: choice
                .filter((m) => Number(ownPrices[m.option!]) > 0)
                .map((m) => ({ option: m.option!, unit_price: Number(ownPrices[m.option!]) })),
            }
          : {}),
        ...(fullQty && !declining
          ? {
              full_order: {
                unit_price: Number(fullPrice),
                setup_fee: Number(fullSetup) || 0,
                lead_time_days: fullDays ? Math.floor(Number(fullDays)) : null,
              },
            }
          : {}),
      })
      toast.success(declining ? "Thanks — we've told them." : "Estimate sent. It holds for 14 days.")
    } catch (e: any) {
      toast.error(e?.message ?? "That could not be sent.")
    }
  }

  // The photos the producer picked for this ask; the design's own picture otherwise.
  const photos = (inquiry.reference_media ?? []).filter((m) => !!m?.url)
  const words = [f.style_text, inquiry.brief_note].filter(Boolean).join("\n\n")
  const long = words.length > 160

  const facts = [
    ["Technique", f.technique.replace(/_/g, " ")],
    ["Quantity", fullQty ? t("partner.designs.answer.sampleThen", { pieces: f.quantity, full: fullQty }) : `${f.quantity} pieces`],
    ["Size", f.size],
    ["Material", f.materials?.length ? null : f.material],
    ["How intricate", f.complexity],
    ["Finishes", f.finishes?.length ? f.finishes.join(", ") : null],
  ].filter(([, v]) => v) as [string, string][]

  return (
    <RouteFocusModal>
      <RouteFocusModal.Header>
        <RouteFocusModal.Title asChild>
          <span className="sr-only">{inquiry.title}</span>
        </RouteFocusModal.Title>
      </RouteFocusModal.Header>
      <RouteFocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto">
        <div className="flex w-full max-w-[640px] flex-col gap-y-6 px-4 py-10">
          <div className="flex flex-col gap-y-1">
            <div className="flex items-center gap-x-2">
              <Heading>Estimate request</Heading>
              {sent && response.firm_until && !declining && (
                <Badge size="2xsmall" color="green">Firm until {new Date(response.firm_until).toLocaleDateString()}</Badge>
              )}
              {fullQty > 0 && <Badge size="2xsmall" color="purple">{t("partner.designs.answer.sample")}</Badge>}
              {closed && <Badge size="2xsmall" color="grey">{cancelled ? t("partner.designs.answer.cancelled") : "Closed"}</Badge>}
            </div>
            {inquiry.sample_first_request_id ? (
              <Text size="small">
                {t("partner.designs.answer.sampleFirst")}{" "}
                <Link to={`/inquiries/${inquiry.sample_first_request_id}`} className="text-ui-fg-interactive">
                  {t("partner.designs.answer.openSample")}
                </Link>
              </Text>
            ) : null}
            {inquiry.before_earlier_price && !closed ? <Text size="small">{t("partner.designs.answer.beforeEarlier")}</Text> : null}
            {inquiry.jyt_inspection && !closed ? (
              <Text size="small">{t("partner.designs.inspection.makerNote")}</Text>
            ) : null}
            {inquiry.after_sample && !closed ? (
              <Text size="small">{t("partner.designs.answer.afterSample")}</Text>
            ) : null}
            {cancelled ? (
              <Text size="small">
                {t("partner.designs.answer.cancelledText")}
                {inquiry.cancel_reason ? ` "${inquiry.cancel_reason}"` : ""}
              </Text>
            ) : null}
            <Text size="small" className="text-ui-fg-subtle">
              A producer would like your price for <b>{design?.name ?? "their design"}</b>.
            </Text>
          </div>

          {photos.length ? (
            <PhotoStrip photos={photos} />
          ) : design?.thumbnail_url ? (
            <img src={design.thumbnail_url} alt="" className="max-h-56 w-full rounded-lg object-cover" />
          ) : null}

          <div className="grid grid-cols-2 gap-3 rounded-lg border p-4">
            {facts.map(([k, v]) => (
              <div key={k}>
                <Text size="xsmall" className="text-ui-fg-subtle">{k}</Text>
                <Text size="small">{v}</Text>
              </div>
            ))}
            {f.materials?.length && !choice.length ? (
              <div className="col-span-2">
                <Text size="xsmall" className="text-ui-fg-subtle">Material</Text>
                {f.materials.map((m, i) => (
                  <Text key={i} size="small">
                    {m.name}
                    <span className="text-ui-fg-subtle">
                      {m.pieces ? ` ${t("partner.designs.answer.inThis", { count: m.pieces })}` : ""}
                      {m.metres_per_piece
                        ? ` ${t("partner.designs.answer.metres", { per: m.metres_per_piece, total: m.metres })}`
                        : ""}
                      {m.metres_per_piece && m.full_metres ? ` ${t("partner.designs.answer.fullMetres", { total: m.full_metres })}` : ""}
                      {m.you_supply ? ` ${t("partner.designs.answer.youBring")}` : ""}
                    </span>
                  </Text>
                ))}
                {f.materials.some((m) => m.pieces) ? (
                  <Text size="small" className="text-ui-fg-subtle mt-1">{t("partner.designs.answer.eachFabric")}</Text>
                ) : null}
              </div>
            ) : null}
            {words ? (
              <div className="col-span-2">
                <Text size="xsmall" className="text-ui-fg-subtle">{t("partner.designs.answer.words")}</Text>
                <Text size="small" className={long ? "line-clamp-2" : "whitespace-pre-line"}>{words}</Text>
                {long ? (
                  <InfoLayer id="whole-ask" link={t("partner.designs.answer.readAll")} title={design?.name ?? t("partner.designs.answer.words")}>
                    {f.style_text ? (
                      <div>
                        <Text size="small" leading="compact" weight="plus">{t("partner.designs.answer.look")}</Text>
                        <Text size="small" className="text-ui-fg-subtle mt-1 whitespace-pre-line break-words">{f.style_text}</Text>
                      </div>
                    ) : null}
                    {inquiry.brief_note ? (
                      <div>
                        <Text size="small" leading="compact" weight="plus">{t("partner.designs.answer.note")}</Text>
                        <Text size="small" className="text-ui-fg-subtle mt-1 whitespace-pre-line break-words">{inquiry.brief_note}</Text>
                      </div>
                    ) : null}
                  </InfoLayer>
                ) : null}
              </div>
            ) : null}
          </div>

          {choice.length ? (
            <FabricList materials={choice} prices={ownPrices} onPrice={(o, v) => setOwnPrices((now) => ({ ...now, [o]: v }))} unit={unit} usual={unitPrice} disabled={closed || declining} picked={f.picked_fabric ?? null} />
          ) : null}

          {declining ? null : <OwnFabric detail={detail} />}

          <WorkMessages
            about={{ about_type: "design_inquiry", about_id: inquiry.id }}
            className="shadow-borders-base rounded-lg p-4"
          />

          <div className="flex flex-wrap gap-2">
            {VERDICTS.map((v) => (
              <button
                key={v.value}
                type="button"
                disabled={closed}
                onClick={() => setVerdict(v.value)}
                className={clx(
                  "rounded-full border px-3 py-1.5 txt-compact-small",
                  verdict === v.value ? "border-ui-border-interactive bg-ui-bg-highlight" : "border-ui-border-base"
                )}
              >
                {v.label}
              </button>
            ))}
          </div>

          {!declining && (
            <div className="flex flex-col gap-y-4">
              {fullQty ? <Heading level="h3">{t("partner.designs.answer.samplePrice", { count: f.quantity })}</Heading> : null}
              <Text size="small" className="text-ui-fg-subtle">
                {card
                  ? `Filled in from your rate card (${money(card.unit_price, ccy)} per ${card.unit}${card.setup_fee ? `, setup ${money(card.setup_fee, ccy)}` : ""}). Change anything.`
                  : fullQty
                  ? t("partner.designs.answer.noRate")
                  : "You have no rate for this technique yet — enter your price."}
                {card && !card.fits_quantity && ` Your card's price is for a different quantity.`}
              </Text>
              <div className="grid grid-cols-2 gap-4">
                <Num label={`Price per ${unit}`} value={unitPrice} onChange={setUnitPrice} disabled={closed} />
                <Num label="Quantity" value={quantity} onChange={setQuantity} disabled={closed || !!fullQty} />
                <Num label="Setup fee (once)" value={setup} onChange={setSetup} disabled={closed} />
                <Num label="Days to make" value={days} onChange={setDays} disabled={closed} />
                {sample && !sample.pattern_made_before ? (
                  <Num label={t("partner.designs.answer.pattern")} value={pattern} onChange={setPattern} disabled={closed} />
                ) : null}
              </div>
              {sample ? (
                <Text size="small" className="text-ui-fg-subtle">
                  {sample.pattern_made_before
                    ? t("partner.designs.answer.patternBefore")
                    : t("partner.designs.answer.patternHint", { amount: money(sample.pattern_usual, ccy) })}
                </Text>
              ) : null}
              {sample && Number(unitPrice) > 0 ? (
                <div className="flex flex-col gap-y-4 rounded-lg bg-ui-bg-subtle p-4" data-testid="you-receive">
                  {(choice.length ? choice : [null]).map((m) => {
                    const s = forFabric(m?.option)
                    return (
                      <div key={m?.option ?? "one"} className="flex flex-col gap-y-1">
                        {m ? (
                          <Text size="small" weight="plus" className="break-words">
                            {t("partner.designs.answer.withFabric", { name: m.name })}
                          </Text>
                        ) : null}
                        <Sum label={t("partner.designs.answer.yourPrice")} value={money(s.making, ccy)} />
                        <Sum label={t("partner.designs.answer.extra", { percent: sample.extra_percent })} value={money(s.extra, ccy)} />
                        <Sum label={t("partner.designs.answer.pattern")} value={money(s.pattern, ccy)} />
                        <Sum label={t("partner.designs.answer.youGet")} value={money(s.receive, ccy)} strong />
                      </div>
                    )
                  })}
                  {(sample.options ?? [sample]).some((o) => o.fabric_extra_to_come) ? (
                    <Text size="small" className="text-ui-fg-subtle">
                      {t("partner.designs.answer.fabricExtraLater", { percent: sample.extra_percent })}
                    </Text>
                  ) : null}
                  {choice.length ? (
                    <Text size="small" className="text-ui-fg-subtle">
                      {t("partner.designs.answer.oneOfThese")}
                    </Text>
                  ) : null}
                </div>
              ) : (
              <div className="rounded-lg bg-ui-bg-subtle p-4">
                <Text size="small" className="text-ui-fg-subtle">Your estimate</Text>
                <Heading level="h2">{money(total, ccy)}</Heading>
                <Text size="xsmall" className="text-ui-fg-subtle">
                  {money(Number(unitPrice) || 0, ccy)} × {qty || 0} + {money(Number(setup) || 0, ccy)} setup · holds 14 days once sent
                </Text>
                {sharePct > 0 && (
                  <Text size="small" weight="plus" className="mt-2">
                    You receive {money(takeHome, ccy)} · JYT keeps {sharePct}% ({money(Math.round((total - takeHome) * 100) / 100, ccy)})
                  </Text>
                )}
              </div>
              )}
            </div>
          )}

          {!declining && fullQty ? (
            <div className="flex flex-col gap-y-4">
              <div className="flex flex-col gap-y-1">
                <Heading level="h3">{t("partner.designs.answer.fullTitle", { count: fullQty })}</Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  {t("partner.designs.answer.fullHint")}
                </Text>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Num label={`Price per ${unit}`} value={fullPrice} onChange={setFullPrice} disabled={closed} />
                <Num label="Setup fee (once)" value={fullSetup} onChange={setFullSetup} disabled={closed} />
                <Num label="Days to make" value={fullDays} onChange={setFullDays} disabled={closed} />
              </div>
              {fullTotal > 0 && Number(fullPrice) > 0 ? (
                <Text size="small" weight="plus">
                  {t("partner.designs.answer.fullTotal", { total: money(fullTotal, ccy), count: fullQty })}
                  {fullSharePct > 0
                    ? ` ${t("partner.designs.answer.youReceive", { amount: money(Math.round(fullTotal * (1 - fullSharePct / 100) * 100) / 100, ccy) })}`
                    : ""}
                </Text>
              ) : null}
              {response.full_order?.firm_until ? (
                <Text size="small" className="text-ui-fg-subtle">
                  {t("partner.designs.sample.fullUntil")}: {new Date(response.full_order.firm_until).toLocaleDateString()}
                </Text>
              ) : null}
            </div>
          ) : null}

          {!declining ? (
            <div className="flex flex-col gap-y-4">
              <div className="flex flex-col gap-y-1">
                <Heading level="h3">{t("partner.designs.answer.parcelTitle", { count: qty || f.quantity })}</Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  {t("partner.designs.answer.parcelHint")}
                </Text>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {(["weight", "length", "breadth", "height"] as const).map((k) => (
                  <Num
                    key={k}
                    label={t(`partner.designs.answer.parcel_${k}`)}
                    value={parcel[k]}
                    onChange={(v) => setParcel((now) => ({ ...now, [k]: v }))}
                    disabled={closed}
                  />
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-y-1.5">
            <Label size="xsmall" weight="plus">{declining ? "Why (optional)" : "Anything to add (optional)"}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} disabled={closed} />
          </div>
        </div>
      </RouteFocusModal.Body>
      <RouteFocusModal.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <RouteFocusModal.Close asChild>
            <Button variant="secondary" size="small">Close</Button>
          </RouteFocusModal.Close>
          {!closed && (
            <Button size="small" onClick={send} isLoading={submit.isPending}>
              {declining ? "Send" : sent ? "Update estimate" : "Send estimate"}
            </Button>
          )}
        </div>
      </RouteFocusModal.Footer>
    </RouteFocusModal>
  )
}

const Sum = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className="flex items-start justify-between gap-x-4">
    <Text size="small" weight={strong ? "plus" : "regular"} className={strong ? undefined : "text-ui-fg-subtle"}>
      {label}
    </Text>
    <Text size="small" weight={strong ? "plus" : "regular"} className="shrink-0 tabular-nums">
      {value}
    </Text>
  </div>
)

/** The fabrics the producer picks one of: what each is, what is here, and a price of its own if it sews differently. */
const FabricList = ({
  materials,
  prices,
  onPrice,
  unit,
  usual,
  picked,
  disabled,
}: {
  materials: EstimateMaterial[]
  prices: Record<number, string>
  onPrice: (option: number, v: string) => void
  unit: string
  usual: string
  picked: string | null
  disabled: boolean
}) => {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-y-3">
      <div>
        <Heading level="h3">{t("partner.designs.answer.oneFabric")}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {picked ? t("partner.designs.answer.picked", { name: picked }) : t("partner.designs.answer.oneFabricHint")}
        </Text>
      </div>
      <div className="shadow-borders-base divide-y rounded-lg">
        {materials.map((m) => (
          <div key={m.option} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-x-3">
              <FabricPhoto url={m.photo ?? null} />
              <div className="flex min-w-0 flex-col items-start gap-y-1">
                <Text size="small" weight="plus" className="break-words">
                  {m.name}
                </Text>
                {m.metres_per_piece ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("partner.designs.answer.metres", { per: m.metres_per_piece, total: m.metres })}
                  </Text>
                ) : null}
                {(m.held_here ?? 0) > 0 ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("partner.designs.answer.heldHere", { metres: m.held_here })}
                  </Text>
                ) : null}
                <FabricState state={m.fabric} />
              </div>
            </div>
            <div className="flex w-full shrink-0 flex-col gap-y-1.5 sm:w-44">
              <Label size="xsmall" htmlFor={`fabric-price-${m.option}`}>
                {t("partner.designs.answer.ownPrice", { unit })}
              </Label>
              <Input
                id={`fabric-price-${m.option}`}
                size="small"
                type="number"
                min={0}
                step="any"
                value={prices[m.option!] ?? ""}
                placeholder={usual}
                disabled={disabled}
                onChange={(e) => onPrice(m.option!, e.target.value)}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

const Num = ({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) => (
  <div className="flex flex-col gap-y-1.5">
    <Label size="xsmall" weight="plus">{label}</Label>
    <Input type="number" min={0} step="any" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
  </div>
)
