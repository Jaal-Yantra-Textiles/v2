import { Photo } from "@medusajs/icons"
import { Badge, Button, Input, Label, Select, Text, clx, toast } from "@medusajs/ui"
import { ReactNode, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  AttachJytMaterialPayload,
  JytAskMaterial,
  JytMaterial,
  JytMaterialLine,
  JytMaterialsResponse,
  howJytAttachIsPaid,
  previewJytPrice,
  useAttachJytMaterial,
  useDesignJytMaterials,
} from "../../hooks/api/partner-jyt-materials"
import { neededFor, takeNow } from "../../lib/material-need"
import { money } from "../../lib/payment-submission-money"

const UNIT: Record<string, string> = {
  Meter: "m",
  Yard: "yd",
  Kilogram: "kg",
  Gram: "g",
  Piece: "pc",
  Roll: "roll",
}
export const shortUnit = (unit: string | null | undefined) => (unit && UNIT[unit]) || "unit"
const amount = (n: number) => String(Math.round(n * 1000) / 1000)
const percent = (bps: number) => `${(bps / 100).toLocaleString("en-IN")}%`

/** Photo, name, price and what is left: how a JYT fabric looks everywhere it can be taken. */
export const JytMaterialFace = ({
  m,
  wide,
  children,
}: {
  m: JytMaterial | JytAskMaterial
  wide?: boolean
  children?: ReactNode
}) => {
  const { t } = useTranslation()
  const unit = shortUnit(m.unit)
  const offer = "jyt" in m ? m : null
  const minimum = offer?.jyt.minimum_quantity ?? null
  const wholeOnly = !!offer && minimum !== null && minimum >= offer.jyt.available_quantity
  const details = [m.color, m.composition, m.width ? `${m.width}"` : null].filter(Boolean).join(" · ")
  return (
    <div
      className={clx("bg-ui-bg-base shadow-elevation-card-rest flex flex-col overflow-hidden rounded-lg", {
        "sm:flex-row": wide,
      })}
    >
      <div
        className={clx("bg-ui-bg-subtle aspect-[4/3] w-full shrink-0", {
          "sm:w-56": wide,
        })}
      >
        {m.photos.length ? (
          <img src={m.photos[0]} alt={m.title} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="text-ui-fg-muted flex h-full w-full flex-col items-center justify-center gap-y-1">
            <Photo />
            <Text size="xsmall">{t("partner.designs.takeFabric.noPhoto")}</Text>
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-y-2 p-3">
        <div>
          <Text size="small" weight="plus" className="line-clamp-2">
            {m.title}
          </Text>
          {details ? (
            <Text size="xsmall" className="text-ui-fg-subtle">
              {details}
            </Text>
          ) : null}
        </div>
        {offer ? (
          <>
            <Text size="small" weight="plus">
              {money(offer.unit_price, "inr")}
              <span className="text-ui-fg-subtle font-normal">
                {" "}
                / {unit} {t("partner.designs.takeFabric.plusFee")}
              </span>
            </Text>
            <div className="flex flex-wrap gap-1">
              <Badge size="2xsmall">
                {t("partner.designs.takeFabric.available", {
                  amount: amount(offer.jyt.available_quantity),
                  unit,
                })}
              </Badge>
              {minimum !== null ? (
                <Badge size="2xsmall">
                  {t(`partner.designs.takeFabric.${wholeOnly ? "wholeOnly" : "minimum"}`, {
                    amount: amount(minimum),
                    unit,
                  })}
                </Badge>
              ) : null}
              {offer.jyt.at_maker ? (
                <Badge size="2xsmall" color="green">
                  {t("partner.designs.takeFabric.atMaker")}
                </Badge>
              ) : null}
            </div>
          </>
        ) : (
          <Badge size="2xsmall" className="w-fit">
            {t(`partner.designs.askJyt.why.${(m as JytAskMaterial).why}`)}
          </Badge>
        )}
        {children}
      </div>
    </div>
  )
}

/** What the offers list says about paying: fee, GST, hold days and the account. */
export type JytTerms = Pick<JytMaterialsResponse, "fee_bps" | "gst_bps" | "hold_days" | "on_account">

/**
 * Take a JYT fabric for one design: metres for one piece × pieces fills in the
 * amount, next to what is left. The amount can be typed over. The one form for
 * the design page and the purchases page; both use the existing attach.
 */
export const TakeJytMaterialForm = ({
  m,
  terms,
  designId: fixedDesignId,
  designs,
  defaultPerPiece,
  defaultPieces,
  defaultQuantity,
  withSample,
  onTaken,
  onCancel,
}: {
  m: JytMaterial
  terms: JytTerms
  /** The design it is for, or the one chosen first when `designs` are given to choose from. */
  designId?: string
  designs?: { id: string; name: string }[]
  defaultPerPiece?: number | null
  defaultPieces?: number | null
  /** The amount to take when it is not the whole sum: some is already taken, or whole packs. */
  defaultQuantity?: number | null
  /** A sample of this fabric waits to be accepted: the fabric can go on its bill. */
  withSample?: boolean
  onTaken: (line: JytMaterialLine | null) => void
  onCancel: () => void
}) => {
  const { t } = useTranslation()
  const tt = (key: string, values?: Record<string, unknown>) =>
    t(`partner.designs.takeFabric.${key}` as any, values as any) as unknown as string
  const id = useId()
  const unit = shortUnit(m.unit)
  const [designId, setDesignId] = useState(fixedDesignId ?? "")
  const [perPiece, setPerPiece] = useState(Number(defaultPerPiece) > 0 ? String(defaultPerPiece) : "")
  const [pieces, setPieces] = useState(String(Number(defaultPieces) > 0 ? defaultPieces : 1))
  // Null = the amount follows the sum; typed = it is hers.
  const [typed, setTyped] = useState<string | null>(Number(defaultQuantity) > 0 ? amount(Number(defaultQuantity)) : null)
  const { mutateAsync, isPending } = useAttachJytMaterial()

  const available = m.jyt.available_quantity
  const minimum = m.jyt.minimum_quantity ?? null
  const needed = neededFor(perPiece, pieces)
  const suggested = takeNow(needed, minimum, available)
  const quantity = typed !== null ? Number(typed) || 0 : suggested?.amount ?? 0
  const belowMinimum = minimum !== null && quantity > 0 && quantity + 1e-9 < minimum
  const tooMuch = quantity > available + 1e-9
  const price = previewJytPrice(m.unit_price, quantity, terms.fee_bps, terms.gst_bps, { pack: m.jyt.pack, available })
  const pack = m.jyt.pack
  // Said before confirming: on account, or paid now.
  const payment = howJytAttachIsPaid(terms.on_account, price.total)
  const paidWithSample = !!withSample && payment.terms === "prepaid"
  const target = !designs ? fixedDesignId ?? "" : designs.some((d) => d.id === designId) ? designId : ""

  const problem = tooMuch
    ? tt("onlyLeft", { amount: amount(available), unit })
    : belowMinimum
    ? tt(minimum! >= available ? "takeAll" : "smallest", {
        amount: amount(minimum!),
        unit,
      })
    : null

  const { freight, isLoading: readingFreight } = useDesignJytMaterials(target, { enabled: !!target })

  const attach = async () => {
    const body: AttachJytMaterialPayload = {
      design_id: target,
      inventory_item_id: m.id,
      quantity,
      ...(Number(perPiece) > 0 ? { per_piece_quantity: Number(perPiece) } : {}),
      ...(m.jyt.earmark_id
        ? { earmark_id: m.jyt.earmark_id }
        : m.jyt.location_id
        ? { location_id: m.jyt.location_id }
        : {}),
      // A trusted account whose attach does not fit on account pays now;
      // unsaid, the server would refuse it.
      ...(terms.on_account?.enabled && payment.terms === "prepaid" ? { terms: "prepaid" as const } : {}),
      ...(freight?.producer_share === 1 ? { freight_terms_shown: true as const } : {}),
    }
    await mutateAsync(body, {
      onSuccess: ({ material }) => {
        toast.success(tt(material?.status === "awaiting_payment" ? "setAside" : "onAccountDone"))
        onTaken(material)
      },
      onError: (e) => toast.error(e.message),
    }).catch(() => undefined)
  }

  const number = (label: string, value: string, onChange: (v: string) => void, key: string, step = "any") => (
    <div className="flex min-w-0 flex-1 flex-col gap-y-1">
      <Label size="xsmall" htmlFor={`${id}-${key}`}>
        {label}
      </Label>
      <Input
        id={`${id}-${key}`}
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        size="small"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )

  return (
    <div className="flex flex-col gap-y-3" data-testid="take-jyt-material">
      {designs ? (
        designs.length ? (
          <Select size="small" value={target} onValueChange={setDesignId}>
            <Select.Trigger aria-label={tt("chooseDesign")}>
              <Select.Value placeholder={tt("chooseDesign")} />
            </Select.Trigger>
            <Select.Content>
              {designs.map((d) => (
                <Select.Item key={d.id} value={d.id}>
                  {d.name}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        ) : (
          <Text size="xsmall" className="text-ui-fg-subtle">
            {tt("noDesigns")}
          </Text>
        )
      ) : null}
      <div className="flex items-end gap-x-2">
        {number(tt("perPiece", { unit }), perPiece, setPerPiece, "per")}
        {number(tt("pieces"), pieces, setPieces, "pieces", "1")}
      </div>
      {needed > 0 ? (
        <Text size="small" className="text-ui-fg-subtle">
          {tt("sum", {
            per: amount(Number(perPiece)),
            pieces: amount(Number(pieces)),
            total: amount(needed),
            unit,
          })}{" "}
          {tt("left", { amount: amount(available), unit })}
        </Text>
      ) : null}
      {number(tt("takeNow", { unit }), typed ?? (quantity ? amount(quantity) : ""), setTyped, "take")}
      {problem ? (
        <Text size="xsmall" className="text-ui-fg-error">
          {problem}
        </Text>
      ) : typed === null && suggested && suggested.why !== "needed" ? (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {tt(suggested.why === "minimum" ? "whyMinimum" : "whyShort", {
            amount: amount(suggested.amount),
            needed: amount(needed),
            unit,
          })}
        </Text>
      ) : null}
      {pack && !price.packs ? (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {tt("packHint", { size: amount(pack.size), percent: pack.discount_percent, unit })}
        </Text>
      ) : null}
      {quantity > 0 && !problem ? (
        <div className="bg-ui-bg-subtle flex flex-col gap-y-1 rounded-md px-3 py-2">
          {(
            [
              [price.packs ? tt("materialPacks", { count: price.packs, percent: pack?.discount_percent }) : tt("material"), price.cost],
              [tt("fee", { percent: percent(terms.fee_bps) }), price.fee],
              [tt("gst", { percent: percent(terms.gst_bps) }), price.gst],
            ] as [string, number][]
          ).map(([label, value]) => (
            <div key={label} className="text-ui-fg-subtle flex justify-between gap-x-2 text-xs">
              <span>{label}</span>
              <span>{money(value, "inr")}</span>
            </div>
          ))}
          <div className="flex justify-between gap-x-2 text-sm font-medium">
            {paidWithSample ? (
              <span>{tt("totalWithSample", { amount: money(price.total, "inr") })}</span>
            ) : (
              <>
                <span>{tt(payment.terms === "on_account" ? "totalOnAccount" : "totalNow")}</span>
                <span>{money(price.total, "inr")}</span>
              </>
            )}
          </div>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {payment.terms === "on_account"
              ? payment.limit !== null
                ? tt("owedOfLimit", {
                    owed: money(payment.owed_after, "inr"),
                    limit: money(payment.limit, "inr"),
                  })
                : tt("owed", { owed: money(payment.owed_after, "inr") })
              : `${
                  payment.why === "over_limit"
                    ? `${tt("overLimit", {
                        room: money(payment.room ?? 0, "inr"),
                      })} `
                    : payment.why === "limit_not_set"
                    ? `${tt("noLimitYet")} `
                    : ""
                }${tt("hold", { count: terms.hold_days })}`}
          </Text>
        </div>
      ) : null}
      {freight ? (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {freight.text}
        </Text>
      ) : null}
      <div className="flex justify-end gap-x-2">
        <Button size="small" variant="secondary" onClick={onCancel}>
          {t("actions.cancel")}
        </Button>
        <Button size="small" isLoading={isPending} disabled={!target || readingFreight || !(quantity > 0) || !!problem} onClick={attach}>
          {tt(payment.terms === "on_account" ? "attachOnAccount" : paidWithSample ? "attachWithSample" : "attachAndPay")}
        </Button>
      </div>
    </div>
  )
}
