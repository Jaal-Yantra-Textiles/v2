import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/**
 * #3014 — the partner's own yes/no to JYT's coupons working in their store.
 * Off unless they switch it on. Their own coupons are not affected.
 */
export type CouponSettings = { accepts_platform_coupons: boolean }

const KEY = ["partner-coupon-settings"] as const

export const useCouponSettings = () =>
  useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const res = await sdk.client.fetch<{ coupon_settings: CouponSettings }>("/partners/coupon-settings", {
        method: "GET",
      })
      return res.coupon_settings
    },
    staleTime: 0,
  })

export const useUpdateCouponSettings = () =>
  useMutation({
    mutationFn: async (accepts: boolean) => {
      const res = await sdk.client.fetch<{ coupon_settings: CouponSettings }>("/partners/coupon-settings", {
        method: "POST",
        body: { accepts_platform_coupons: accepts },
      })
      return res.coupon_settings
    },
    // The server answers with what it stored; show that, not what was pressed.
    onSuccess: (data) => queryClient.setQueryData(KEY, data),
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
