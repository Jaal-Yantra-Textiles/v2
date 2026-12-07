import { useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryKeysFactory } from "../../lib/query-key-factory"

/** Makers a seller can have drop-ship for them. Producer plan only. */
export const dropshipMakersQueryKeys = queryKeysFactory("dropship-makers" as const)

export type DropshipMaker = {
  id: string
  name: string
  handle: string | null
  logo: string | null
  city: string | null
  state: string | null
  country_code: string | null
  tags: string[]
  photos: { id: string; url: string }[]
  record: { shipped: number; avg_days_to_ship: number | null }
}

export const useDropshipMakers = (q = "") => {
  const { data, ...rest } = useQuery({
    queryKey: dropshipMakersQueryKeys.list({ q }),
    queryFn: async () =>
      sdk.client.fetch<{ producer: boolean; makers: DropshipMaker[] }>("/partners/dropship-makers", {
        method: "GET",
        query: q ? { q } : undefined,
      }),
  })
  return { ...rest, producer: data?.producer ?? false, makers: data?.makers ?? [] }
}

/** "Ships from Bolpur, West Bengal" */
export const makerPlace = (m: Pick<DropshipMaker, "city" | "state">) =>
  [m.city, m.state].filter(Boolean).join(", ")

/** "12 parcels shipped · ships in about 2 days", or "New to drop-ship". */
export const makerRecordLine = (m: Pick<DropshipMaker, "record">) => {
  const { shipped, avg_days_to_ship } = m.record
  if (!shipped) return "New to drop-ship"
  const parcels = `${shipped} parcel${shipped === 1 ? "" : "s"} shipped for sellers`
  if (avg_days_to_ship == null) return parcels
  const days = avg_days_to_ship < 1 ? "within a day" : `in about ${Math.round(avg_days_to_ship)} day${Math.round(avg_days_to_ship) === 1 ? "" : "s"}`
  return `${parcels} · usually ships ${days}`
}
