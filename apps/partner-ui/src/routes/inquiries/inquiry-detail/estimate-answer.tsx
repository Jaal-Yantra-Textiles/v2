import { Badge, Button, Heading, Input, Label, Text, Textarea, clx, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { InfoLayer } from "../../../components/common/info-layer"
import { PhotoStrip } from "../../../components/common/photo-strip"
import { WorkMessages } from "../../../components/work-messages"
import { RouteFocusModal } from "../../../components/modals"
import {
  InquiryVerdict,
  PartnerInquiryDetail,
  useSubmitPartnerInquiry,
} from "../../../hooks/api/partner-inquiries"

/**
 * #2753 S2c — a producer asked this maker to price their design.
 *
 * The form opens with the maker's OWN rate card figures (rate × quantity +
 * setup fee, lead days). They change what they like and send; the total is
 * worked out by the server from the same parts, and the price holds 14 days.
 */

const money = (v: number, ccy = "inr") => `${ccy.toUpperCase()} ${Number(v).toLocaleString()}`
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
  const closed = inquiry.status === "closed"
  const sent = !!response.submitted_at

  const [verdict, setVerdict] = useState<InquiryVerdict>(response.verdict ?? "can_make")
  const [unitPrice, setUnitPrice] = useState("")
  const [quantity, setQuantity] = useState("")
  const [setup, setSetup] = useState("")
  const [days, setDays] = useState("")
  const [notes, setNotes] = useState("")

  // Open with what they sent last, else what their card says.
  useEffect(() => {
    setUnitPrice(String(response.unit_price ?? card?.unit_price ?? ""))
    setQuantity(String(response.quantity ?? f.quantity))
    setSetup(String(response.setup_fee ?? card?.setup_fee ?? 0))
    setDays(String(response.lead_time_days ?? card?.lead_days ?? ""))
    setNotes(response.notes ?? "")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response.id, response.submitted_at])

  const declining = verdict === "cannot_make"
  const qty = Math.floor(Number(quantity) || 0)
  const total = Math.round(((Number(unitPrice) || 0) * qty + (Number(setup) || 0)) * 100) / 100
  const ccy = card?.currency_code ?? response.currency_code ?? "inr"
  // #2791 — JYT keeps its share FROM the maker's price; say so before they send.
  const sharePct = response.commission_bps ? response.commission_bps / 100 : 0
  const takeHome = Math.round(total * (1 - sharePct / 100) * 100) / 100
  const unit = card?.unit ?? "piece"

  const send = async () => {
    if (!declining && (!unitPrice || !qty)) return toast.error("Enter a price per piece and the quantity")
    try {
      await submit.mutateAsync({
        verdict,
        unit_price: declining ? null : Number(unitPrice),
        quantity: declining ? null : qty,
        setup_fee: declining ? null : Number(setup) || 0,
        unit: declining ? null : unit,
        lead_time_days: days ? Math.floor(Number(days)) : null,
        notes: notes.trim() || null,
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
    ["Quantity", `${f.quantity} pieces`],
    ["Size", f.size],
    ["Material", f.material],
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
              {closed && <Badge size="2xsmall" color="grey">Closed</Badge>}
            </div>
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
              <Text size="small" className="text-ui-fg-subtle">
                {card
                  ? `Filled in from your rate card (${money(card.unit_price, ccy)} per ${card.unit}${card.setup_fee ? `, setup ${money(card.setup_fee, ccy)}` : ""}). Change anything.`
                  : "You have no rate for this technique yet — enter your price."}
                {card && !card.fits_quantity && ` Your card's price is for a different quantity.`}
              </Text>
              <div className="grid grid-cols-2 gap-4">
                <Num label={`Price per ${unit}`} value={unitPrice} onChange={setUnitPrice} disabled={closed} />
                <Num label="Quantity" value={quantity} onChange={setQuantity} disabled={closed} />
                <Num label="Setup fee (once)" value={setup} onChange={setSetup} disabled={closed} />
                <Num label="Days to make" value={days} onChange={setDays} disabled={closed} />
              </div>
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
            </div>
          )}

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

const Num = ({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) => (
  <div className="flex flex-col gap-y-1.5">
    <Label size="xsmall" weight="plus">{label}</Label>
    <Input type="number" min={0} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
  </div>
)
