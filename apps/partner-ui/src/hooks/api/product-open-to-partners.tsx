import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { inventoryItemsQueryKeys } from "./inventory"

/** #2935 — may other partners buy this product? The owner's per-product switch. */
type OpenToPartners = { product_id: string; open_to_partners: boolean }

const key = (productId: string) => ["product-open-to-partners", productId]

export const useProductOpenToPartners = (productId: string) => {
  const { data, ...rest } = useQuery({
    queryKey: key(productId),
    queryFn: () =>
      sdk.client.fetch<OpenToPartners>(`/partners/products/${productId}/open-to-partners`, { method: "GET" }),
  })
  return { ...rest, open: data?.open_to_partners ?? false }
}

export const useSetProductOpenToPartners = (productId: string) =>
  useMutation({
    mutationFn: (open_to_partners: boolean) =>
      sdk.client.fetch<OpenToPartners>(`/partners/products/${productId}/open-to-partners`, {
        method: "POST",
        body: { open_to_partners },
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(key(productId), data)
      queryClient.invalidateQueries({ queryKey: inventoryItemsQueryKeys.all })
    },
  })
