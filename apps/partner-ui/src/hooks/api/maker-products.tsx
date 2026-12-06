import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/**
 * #2732 — products this partner MAKES that are listed on other sellers'
 * stores, and the people credited on a product. The maker edits production
 * details only; changes go live and the seller is notified.
 */
export type MakerProduct = {
  id: string
  title: string
  handle: string | null
  thumbnail: string | null
  status: string
  seller_name: string | null
}

export type CreditedPerson = { id: string; name: string; yours: boolean }

const keys = {
  list: ["maker-products"] as const,
  people: (productId: string) => ["product-people", productId] as const,
}

export const useMakerProducts = () => {
  const { data, ...rest } = useQuery({
    queryKey: keys.list,
    queryFn: () => sdk.client.fetch<{ products: MakerProduct[] }>("/partners/maker-products", { method: "GET" }),
  })
  return { ...rest, products: data?.products ?? [] }
}

export const useMakerProduct = (productId: string) => {
  const { products, ...rest } = useMakerProducts()
  return { ...rest, product: products.find((p) => p.id === productId) ?? null }
}

export const useProductPeople = (productId: string) => {
  const { data, ...rest } = useQuery({
    queryKey: keys.people(productId),
    queryFn: () =>
      sdk.client.fetch<{ people: CreditedPerson[] }>(`/partners/products/${productId}/people`, { method: "GET" }),
    enabled: !!productId,
  })
  return { ...rest, people: data?.people ?? [] }
}

const setPeople = (productId: string) => (res: { people: CreditedPerson[] }) =>
  queryClient.setQueryData(keys.people(productId), res)

export const useCreditPerson = (productId: string) =>
  useMutation({
    mutationFn: (person_id: string) =>
      sdk.client.fetch<{ people: CreditedPerson[] }>(`/partners/products/${productId}/people`, {
        method: "POST",
        body: { person_id },
      }),
    onSuccess: setPeople(productId),
  })

export const useUncreditPerson = (productId: string) =>
  useMutation({
    mutationFn: (person_id: string) =>
      sdk.client.fetch<{ people: CreditedPerson[] }>(`/partners/products/${productId}/people`, {
        method: "DELETE",
        body: { person_id },
      }),
    onSuccess: setPeople(productId),
  })
