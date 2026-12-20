import { StatusBadge, Text } from "@medusajs/ui"

import { money } from "./status"

/**
 * Optional extras on a quote (#2981): what the supplier offered, and which the
 * buyer picked at accept. Read-only. Renders nothing when none were offered.
 *
 * Extras are NOT in the quoted totals shown beside this; the picked ones
 * become their own cart lines.
 */

export type AdminQuoteExtra = {
  id: string
  label: string
  amount: number
  per: "order" | "piece" | "each"
  each_label?: string | null
  note?: string | null
}

export type AdminAcceptedQuoteExtra = AdminQuoteExtra & {
  count: number | null
  quantity: number
  total: number
}

/**
 * The raw `partner_quote.extras` json (`{ offered, accepted }`), as the admin
 * quote detail returns the row. Anything malformed reads as "no extras".
 */
export const readAdminQuoteExtras = (
  raw: unknown
): { offered: AdminQuoteExtra[]; accepted: AdminAcceptedQuoteExtra[] | null } => {
  const obj = (raw && typeof raw === "object" ? raw : {}) as any
  return {
    offered: Array.isArray(obj.offered) ? obj.offered : [],
    accepted: Array.isArray(obj.accepted) ? obj.accepted : null,
  }
}

const perText = (x: AdminQuoteExtra) =>
  x.per === "order" ? "for the order" : x.per === "piece" ? "a piece" : `a ${x.each_label || "unit"}`

export const QuoteExtrasList = ({
  offered,
  accepted,
  currency,
}: {
  offered: AdminQuoteExtra[] | null | undefined
  accepted: AdminAcceptedQuoteExtra[] | null | undefined
  currency?: string | null
}) => {
  if (!offered?.length) return null
  const picked = new Map((accepted ?? []).map((a) => [a.id, a]))
  const decided = Array.isArray(accepted)
  return (
    <div className="flex flex-col gap-y-1">
      <Text size="small" weight="plus">
        Optional extras
      </Text>
      {offered.map((x) => {
        const a = picked.get(x.id)
        return (
          <div key={x.id} className="flex items-center justify-between gap-x-4">
            <Text size="small" className="text-ui-fg-subtle">
              {x.label} · +{money(x.amount, currency)} {perText(x)}
              {x.note ? ` · ${x.note}` : ""}
            </Text>
            {a ? (
              <span className="flex items-center gap-x-2 whitespace-nowrap">
                <Text size="small">
                  {a.per === "order" ? "" : `× ${a.quantity} = `}+{money(a.total, currency)}
                </Text>
                <StatusBadge color="green">Picked</StatusBadge>
              </span>
            ) : decided ? (
              <StatusBadge color="grey">Not picked</StatusBadge>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
