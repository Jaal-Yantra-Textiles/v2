import { Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import type { CourierBooking } from "../../hooks/api/partner-goods-transfers"
import { useDate } from "../../hooks/use-date"
import { getStylizedAmount } from "../../lib/money-amount-helpers"

/** What to do with an India Post parcel now: wait, or (once JYT confirmed) print, pack and hand it over. */
export const CourierBookingNote = ({
  booking,
  parcel,
}: {
  booking?: CourierBooking | null
  /** Its tracking number and label, where the row doesn't show them itself. */
  parcel?: { awb: string | null; tracking_url: string | null; label_url?: string | null } | null
}) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  if (!booking || booking.state === "cancelled") return null
  if (booking.state === "waiting_confirm") {
    return (
      <Text size="xsmall" className="text-ui-fg-subtle">
        {t("partner.workOrders.indiaPost.waitingNote")}
      </Text>
    )
  }
  const link = "text-ui-fg-interactive hover:text-ui-fg-interactive-hover txt-compact-xsmall"
  return (
    <div className="flex flex-col gap-y-1">
      <Text size="xsmall" className="text-ui-fg-subtle">
        {t("partner.workOrders.indiaPost.ready", { date: getFullDate({ date: `${booking.pickup_date}T00:00:00` }) })}
        {booking.charged_to_you
          ? ` ${t("partner.workOrders.indiaPost.charged", { amount: getStylizedAmount(booking.charged_to_you, "inr") })}`
          : ""}
      </Text>
      {parcel?.awb && (
        <div className="flex gap-x-3">
          {parcel.tracking_url ? (
            <a href={parcel.tracking_url} target="_blank" rel="noreferrer" className={link}>
              AWB {parcel.awb}
            </a>
          ) : (
            <Text size="xsmall">AWB {parcel.awb}</Text>
          )}
          {parcel.label_url && (
            <a href={parcel.label_url} target="_blank" rel="noreferrer" className={link}>
              {t("partner.workOrders.trackingLabel")}
            </a>
          )}
        </div>
      )}
    </div>
  )
}
