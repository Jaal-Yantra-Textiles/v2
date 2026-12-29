import { Button, Heading, Input, Label, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useParams } from "react-router-dom"

import { FormSkeleton, TextSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import {
  useBuyMakerStock,
  useMakerStockOrders,
  useMakerStockQuote,
  type MakerStockItem,
  type MakerStockQuote,
  type StockAddress,
} from "../../../hooks/api/maker-stock-orders"
import { extractErrorMessage } from "../../../lib/extract-error-message"
import { addressGap, stockQuantity } from "../../../lib/maker-stock"
import { money } from "../../../lib/payment-submission-money"

/** Buying pieces for your own stock: how many, where to, and what it costs before you buy. */
export const MakerStockBuy = () => {
  const { t } = useTranslation()
  const { item_id } = useParams()
  const { data, isPending } = useMakerStockOrders()
  const item = data?.items.find((i) => i.id === item_id)
  return (
    <RouteFocusModal>
      <RouteFocusModal.Header>
        <RouteFocusModal.Title asChild>
          <span className="sr-only">{t("partner.makerStock.buyTitle")}</span>
        </RouteFocusModal.Title>
      </RouteFocusModal.Header>
      {isPending ? (
        <RouteFocusModal.Body className="flex-1 overflow-hidden">
          <FormSkeleton fields={5} className="mx-auto max-w-[640px] px-4 py-10" />
        </RouteFocusModal.Body>
      ) : item ? (
        <BuyForm item={item} />
      ) : (
        <RouteFocusModal.Body className="flex flex-1 justify-center px-4 py-10">
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.makerStock.gone")}
          </Text>
        </RouteFocusModal.Body>
      )}
    </RouteFocusModal>
  )
}

const FIELDS: Array<{ key: keyof StockAddress; wide?: boolean; autoComplete: string }> = [
  { key: "name", autoComplete: "name" },
  { key: "phone", autoComplete: "tel" },
  { key: "address_1", wide: true, autoComplete: "address-line1" },
  { key: "address_2", wide: true, autoComplete: "address-line2" },
  { key: "city", autoComplete: "address-level2" },
  { key: "state", autoComplete: "address-level1" },
  { key: "pincode", autoComplete: "postal-code" },
]

const BuyForm = ({ item }: { item: MakerStockItem }) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const [pieces, setPieces] = useState("1")
  const [to, setTo] = useState<StockAddress>({
    name: "",
    phone: "",
    address_1: "",
    address_2: "",
    city: "",
    state: "",
    pincode: "",
  })
  // One key per form: pressing Buy twice, or again after a timeout, is one order.
  const [reference] = useState(() => crypto.randomUUID().replace(/-/g, "").slice(0, 24))
  const quantity = stockQuantity(pieces)
  const { data, isFetching, error } = useMakerStockQuote(item.id, quantity)
  const quote = quantity && !isFetching && !error ? data?.quote : undefined
  const buy = useBuyMakerStock()
  const ready = !!quote && !addressGap(to)

  const onBuy = async () => {
    try {
      const { address_2, ...rest } = to
      await buy.mutateAsync({
        item_id: item.id,
        quantity,
        reference,
        to: { ...rest, ...(address_2?.trim() ? { address_2: address_2.trim() } : {}) },
      })
      toast.success(t(quote?.covered ? "partner.makerStock.bought" : "partner.makerStock.boughtWaiting"))
      handleSuccess("/products/maker-stock")
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <>
      <RouteFocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto">
        <div className="flex w-full max-w-[640px] flex-col gap-y-8 px-4 py-10">
          <div>
            <Heading>{item.title}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {[item.maker_name, t("partner.makerStock.each", { price: money(item.unit_price, item.currency_code) })]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="stock-pieces">
              {t("partner.makerStock.pieces")}
            </Label>
            <Input
              id="stock-pieces"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={pieces}
              aria-invalid={!quantity}
              onChange={(e) => setPieces(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Heading level="h2" className="sm:col-span-2">
              {t("partner.makerStock.sendTo")}
            </Heading>
            {FIELDS.map((f) => (
              <div key={f.key} className={f.wide ? "flex flex-col gap-y-2 sm:col-span-2" : "flex flex-col gap-y-2"}>
                <Label size="small" weight="plus" htmlFor={`stock-${f.key}`}>
                  {t(`partner.makerStock.address.${f.key}`)}
                </Label>
                <Input
                  id={`stock-${f.key}`}
                  autoComplete={f.autoComplete}
                  value={to[f.key] ?? ""}
                  onChange={(e) => setTo((now) => ({ ...now, [f.key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <div className="bg-ui-bg-subtle flex flex-col gap-y-2 rounded-lg p-4" role="status" data-testid="stock-cost">
            {!quantity ? (
              <Text size="small">{t("partner.makerStock.enterPieces")}</Text>
            ) : error ? (
              <Text size="small" className="text-ui-fg-error">
                {extractErrorMessage(error)}
              </Text>
            ) : quote ? (
              <Cost quote={quote} />
            ) : (
              <TextSkeleton characters={32} />
            )}
          </div>
        </div>
      </RouteFocusModal.Body>
      <RouteFocusModal.Footer>
        <RouteFocusModal.Close asChild>
          <Button size="small" variant="secondary">
            {t("actions.cancel")}
          </Button>
        </RouteFocusModal.Close>
        <Button size="small" disabled={!ready} isLoading={buy.isPending} onClick={() => void onBuy()}>
          {quote
            ? t("partner.makerStock.buyFor", { total: money(quote.maker_pay + quote.courier_estimate, quote.currency_code) })
            : t("partner.makerStock.buy")}
        </Button>
      </RouteFocusModal.Footer>
    </>
  )
}

/** Everything that is paid, who it is paid to, and what leaves the balance now. */
const Cost = ({ quote: q }: { quote: MakerStockQuote }) => {
  const { t } = useTranslation()
  const m = (n: number) => money(n, q.currency_code)
  const rows: Array<[string, string]> = [
    [t("partner.makerStock.cost.pieces", { count: q.quantity, price: m(q.unit_price) }), m(q.maker_pay)],
    [
      t("partner.makerStock.cost.courier"),
      q.courier_included ? t("partner.makerStock.cost.included") : m(q.courier_estimate),
    ],
    [t("partner.makerStock.cost.total"), m(q.maker_pay + q.courier_estimate)],
  ]
  return (
    <>
      {rows.map(([label, value], i) => (
        <div key={label} className="flex items-baseline justify-between gap-x-4">
          <Text size="small" weight={i === 2 ? "plus" : "regular"}>
            {label}
          </Text>
          <Text size="small" weight={i === 2 ? "plus" : "regular"}>
            {value}
          </Text>
        </div>
      ))}
      <Text size="small" className="text-ui-fg-subtle">
        {t("partner.makerStock.cost.fromBalance", { amount: m(q.needs), available: m(q.available) })}
        {q.maker_paid_by === "partner" ? ` ${t("partner.makerStock.cost.payMaker", { amount: m(q.maker_pay) })}` : ""}
      </Text>
      {!q.covered ? (
        <Text size="small" className="text-ui-fg-error">
          {t("partner.makerStock.cost.short", { amount: m(Math.max(0, q.needs - q.available)) })}{" "}
          <Link to="/settings/jyt-balance" target="_blank" rel="noreferrer" className="text-ui-fg-interactive">
            {t("partner.makerStock.addMoney")}
          </Link>
        </Text>
      ) : null}
    </>
  )
}
