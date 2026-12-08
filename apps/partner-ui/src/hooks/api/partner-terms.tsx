import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/** Where the partner stands on the seller and maker terms (GET /partners/details `terms`). */
export type PartnerTermsStatus = {
  current_version: string
  url: string
  accepted_version: string | null
  accepted_at: string | null
  needs_acceptance: boolean
}

const PARTNER_TERMS_QUERY_KEY = ["partner-terms"] as const

export const usePartnerTerms = () =>
  useQuery({
    queryKey: PARTNER_TERMS_QUERY_KEY,
    queryFn: async () => {
      const res = await sdk.client.fetch<{ terms?: PartnerTermsStatus | null }>("/partners/details", {
        method: "GET",
      })
      return res.terms ?? null
    },
    staleTime: 5 * 60 * 1000,
  })

export const useAcceptPartnerTerms = () =>
  useMutation({
    mutationFn: (version: string) =>
      sdk.client.fetch<{ terms: PartnerTermsStatus }>("/partners/terms/accept", {
        method: "POST",
        body: { version, accepted: true },
      }),
    onSuccess: (res) => {
      queryClient.setQueryData(PARTNER_TERMS_QUERY_KEY, res.terms)
    },
  })
