import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/client"

type HandmadeShawl = {
  handmade_shawl: {
    product_id: string
    /** A shawl by its title or HSN code: whether to ask at all. */
    shawl: boolean
    partner_says: boolean | null
    /** JYT checked it: GST is 5% at any price. */
    confirmed: boolean
  }
}

const key = (productId: string) => ["product-handmade-shawl", productId]
const path = (productId: string) => `/partners/products/${productId}/handmade-shawl`

export const useProductHandmadeShawl = (productId: string) => {
  const { data, ...rest } = useQuery({
    queryKey: key(productId),
    queryFn: () => sdk.client.fetch<HandmadeShawl>(path(productId), { method: "GET" }),
  })
  return { ...rest, shawl: data?.handmade_shawl }
}

/** Tells JYT. It does not change the tax. */
export const useSayProductIsHandmade = (productId: string) => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (handmade: boolean) =>
      sdk.client.fetch<HandmadeShawl>(path(productId), { method: "POST", body: { handmade } }),
    onSuccess: (saved) => client.setQueryData(key(productId), saved),
  })
}
