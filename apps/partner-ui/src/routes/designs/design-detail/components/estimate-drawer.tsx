import { Button, Drawer, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { MakerCard } from "../../../../components/makers/maker-card"
import { BillContents } from "../../../../components/purchase-bill/bill-contents"
import { WorkMessages } from "../../../../components/work-messages"
import type { EstimateRequest, MakerEstimate } from "../../../../hooks/api/partner-estimate-requests"
import { money } from "../../../../lib/payment-submission-money"
import { SampleLines } from "./sample-price-lines"

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })

/** One maker's estimate in full, with their work and usual prices beside it. */
export const EstimateDrawer = ({
  request,
  estimate: e,
  canAccept,
  isPending,
  onAccept,
  onClose,
}: {
  request: EstimateRequest
  estimate: MakerEstimate
  canAccept: boolean
  isPending: boolean
  onAccept: () => void
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const card = e.from_rate_card
  const facts: Array<[string, string] | null> = [
    e.unit_price != null ? [t("partner.designs.plan.perPiece"), money(e.unit_price, e.currency_code)] : null,
    e.quantity != null ? [t("partner.designs.acceptEstimate.pieces"), String(e.quantity)] : null,
    e.setup_fee ? [t("partner.designs.plan.setup"), money(e.setup_fee, e.currency_code)] : null,
    e.total != null ? [t("partner.designs.acceptEstimate.total"), money(e.total, e.currency_code)] : null,
    e.full_order
      ? [
          t("partner.designs.sample.fullLabel", { count: e.full_order.quantity }),
          money(e.full_order.total, e.full_order.currency_code),
        ]
      : null,
    e.full_order?.holds && e.full_order.firm_until
      ? [t("partner.designs.sample.fullUntil"), day(e.full_order.firm_until)]
      : null,
    e.lead_time_days
      ? [
          t("partner.designs.acceptEstimate.time"),
          t("partner.designs.acceptEstimate.days", { count: e.lead_time_days }),
        ]
      : null,
    e.firm_until && (e.state === "firm" || e.state === "expired")
      ? [t("partner.designs.plan.firmUntil"), day(e.firm_until)]
      : null,
    card && e.unit_price != null && Number(card.unit_price) !== Number(e.unit_price)
      ? [t("partner.designs.plan.usual"), money(card.unit_price, card.currency_code)]
      : null,
  ]
  const shown = facts.filter((f): f is [string, string] => !!f)

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{e.maker.name ?? t("partner.designs.acceptEstimate.aMaker")}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            {request.facets.quantity} × {request.facets.technique.replace(/_/g, " ")}
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          {shown.length ? (
            <div className="shadow-borders-base divide-y rounded-lg">
              {shown.map(([label, value]) => (
                <div key={label} className="grid grid-cols-2 items-center px-4 py-3">
                  <Text size="small" leading="compact" weight="plus">
                    {label}
                  </Text>
                  <Text size="small" leading="compact" className="text-ui-fg-subtle">
                    {value}
                  </Text>
                </div>
              ))}
            </div>
          ) : null}
          {/* With a choice of fabrics, each one's price is in the accept window until one is picked. */}
          {e.sample_price?.job ? (
            <div className="shadow-borders-base rounded-lg p-4">
              <SampleLines price={e.sample_price} currency={e.currency_code} />
            </div>
          ) : null}
          {e.state === "accepted" && e.bill ? (
            <div className="flex flex-col gap-y-2">
              <Text size="small" leading="compact" weight="plus">
                {t("partner.designs.plan.bill")}
              </Text>
              <BillContents billId={e.bill.id} />
            </div>
          ) : null}
          {e.notes ? (
            <div className="flex flex-col gap-y-1">
              <Text size="small" leading="compact" weight="plus">
                {t("partner.designs.plan.theirNote")}
              </Text>
              <Text size="small" className="text-ui-fg-subtle whitespace-pre-line break-words">
                {e.notes}
              </Text>
            </div>
          ) : null}
          <WorkMessages
            about={{ about_type: "design_inquiry", about_id: request.id, maker_id: e.maker.id }}
            className="shadow-borders-base rounded-lg px-4 py-3"
          />
          <MakerCard makerId={e.maker.id} />
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.close")}
          </Button>
          {canAccept ? (
            <Button size="small" isLoading={isPending} onClick={onAccept}>
              {t("partner.designs.plan.accept")}
            </Button>
          ) : null}
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
