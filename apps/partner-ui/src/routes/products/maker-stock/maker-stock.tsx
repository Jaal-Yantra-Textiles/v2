import { Badge, Button, Container, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { ListSkeleton } from "../../../components/common/skeleton"
import { WorkMessagesDrawer } from "../../../components/work-messages"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useCancelMakerStock, useMakerStockOrders, type MakerStockOrder } from "../../../hooks/api/maker-stock-orders"
import { extractErrorMessage } from "../../../lib/extract-error-message"
import { canCancelStock, stockStep, type StockStep } from "../../../lib/maker-stock"
import { money } from "../../../lib/payment-submission-money"

const COLOR: Record<StockStep, "grey" | "blue" | "green" | "orange" | "red"> = {
  needs_money: "orange",
  pay_maker: "orange",
  with_maker: "blue",
  packed: "blue",
  on_the_way: "blue",
  delivered: "green",
  returned: "red",
  declined: "red",
  cancelled: "grey",
}

/** Pieces bought from a maker for your own stock: what can be bought, and what was. */
export const MakerStock = () => {
  const { t } = useTranslation()
  const { data, isPending, isError, error } = useMakerStockOrders()
  if (isError) throw error

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }}>
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading>{t("partner.makerStock.heading")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.makerStock.text")}
          </Text>
        </div>
        {isPending ? (
          <ListSkeleton rows={3} />
        ) : data.items.length ? (
          data.items.map((i) => (
            <div key={i.id} className="flex items-center justify-between gap-x-4 px-6 py-4">
              <div className="min-w-0">
                <Text size="small" leading="compact" weight="plus">
                  {i.title}
                </Text>
                <Text size="small" className="text-ui-fg-subtle">
                  {[i.maker_name, t("partner.makerStock.each", { price: money(i.unit_price, i.currency_code) })]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </div>
              <Button size="small" variant="secondary" className="shrink-0" asChild>
                <Link to={`buy/${i.id}`}>{t("partner.makerStock.buy")}</Link>
              </Button>
            </div>
          ))
        ) : (
          <Text size="small" className="text-ui-fg-subtle px-6 py-4">
            {t("partner.makerStock.none")}
          </Text>
        )}
      </Container>
      {data?.stock_orders.length ? (
        <Container className="divide-y p-0">
          <div className="px-6 py-4">
            <Heading level="h2">{t("partner.makerStock.orders")}</Heading>
          </div>
          {data.stock_orders.map((o) => (
            <OrderRow key={o.id} order={o} />
          ))}
        </Container>
      ) : null}
    </SingleColumnPage>
  )
}

const OrderRow = ({ order: o }: { order: MakerStockOrder }) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const cancel = useCancelMakerStock()
  const step = stockStep(o)
  const [writing, setWriting] = useState(false)

  const onCancel = async () => {
    const ok = await prompt({
      title: t("partner.makerStock.cancelTitle"),
      description: t("partner.makerStock.cancelText"),
      confirmText: t("partner.makerStock.cancelConfirm"),
      cancelText: t("partner.makerStock.keep"),
    })
    if (!ok) return
    try {
      const { stock_order } = await cancel.mutateAsync(o.id)
      // The maker may have booked the courier in the meantime: then it stays.
      if (stock_order.canceled) toast.success(t("partner.makerStock.cancelled"))
      else toast.error(stock_order.reason ?? t("partner.makerStock.notCancelled"))
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Text size="small" leading="compact" weight="plus">
            {o.lines.map((l) => `${l.quantity} × ${l.title ?? ""}`).join(", ")}
          </Text>
          <Badge size="2xsmall" color={COLOR[step]}>
            {t(`partner.makerStock.step.${step}`)}
          </Badge>
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {[o.maker_name, money(o.maker_pay, "inr")].filter(Boolean).join(" · ")}
          {o.awb ? ` · ${[o.carrier, o.awb].filter(Boolean).join(" ")}` : ""}
          {o.tracking_url ? (
            <>
              {" · "}
              <a href={o.tracking_url} target="_blank" rel="noreferrer" className="text-ui-fg-interactive">
                {t("partner.workOrders.pieces.track")}
              </a>
            </>
          ) : null}
        </Text>
        {step === "pay_maker" ? (
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.makerStock.payMakerHint")}
          </Text>
        ) : null}
        {step === "declined" && o.decline_reason ? (
          <Text size="small" className="text-ui-fg-subtle">
            {o.decline_reason}
          </Text>
        ) : null}
        {o.stock_received_at ? (
          <Text size="small" className="text-ui-fg-subtle">
            {o.stock_added ? t("partner.makerStock.added") : o.stock_note ?? t("partner.makerStock.notAdded")}
          </Text>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {step === "needs_money" ? (
          <Button size="small" variant="secondary" asChild>
            <Link to="/settings/jyt-balance">{t("partner.makerStock.addMoney")}</Link>
          </Button>
        ) : null}
        <Button size="small" variant="transparent" onClick={() => setWriting(true)}>
          {t("partner.workMessages.heading")}
        </Button>
        {canCancelStock(o) ? (
          <Button size="small" variant="transparent" isLoading={cancel.isPending} onClick={() => void onCancel()}>
            {t("partner.makerStock.cancel")}
          </Button>
        ) : null}
      </div>
      {writing ? (
        <WorkMessagesDrawer about={{ about_type: "maker_order", about_id: o.id }} onClose={() => setWriting(false)} />
      ) : null}
    </div>
  )
}
