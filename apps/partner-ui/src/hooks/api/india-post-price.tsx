import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { sdk } from "../../lib/client"
import { isMeasured, parcelQuery, type IndiaPostParcel } from "../../lib/india-post-parcel"

export type IndiaPostPrice = {
  /** "unknown": India Post could not be asked. The parcel can still be sent. */
  state: "priced" | "not_offered" | "unknown"
  /** Rupees. */
  price: number | null
  /** Over what goes by itself: JYT's team books it. */
  by_hand: boolean
  reason: string | null
}

/**
 * India Post's live price for this parcel, asked for once typing stops.
 * `path` is the order's or run's own price route; undefined asks nothing.
 */
export const useIndiaPostPrice = (path: string | undefined, parcel: IndiaPostParcel, toLocationId?: string) => {
  const { weight, length, breadth, height } = parcel
  const now = JSON.stringify(parcelQuery({ weight, length, breadth, height }, toLocationId))
  const [settled, setSettled] = useState(now)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(now), 600)
    return () => clearTimeout(timer)
  }, [now])

  const enabled = !!path && isMeasured(parcel)
  const { data, isFetching } = useQuery({
    queryKey: ["india-post-price", path, settled],
    queryFn: () => sdk.client.fetch<{ india_post_price: IndiaPostPrice }>(path!, { query: JSON.parse(settled) }),
    enabled: enabled && settled === now,
    staleTime: 60_000,
    retry: false,
  })
  const asking = enabled && (settled !== now || isFetching)
  return { price: enabled && !asking ? data?.india_post_price : undefined, asking }
}
