import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"

/** Claude for the partner assistant: the monthly limits, and one partner's access. */
export type ClaudeOverview = {
  model: string
  key_saved: boolean
  total_usd: number
  partner_usd: number
  reset_day: number
  used_usd: number
  period: { start: string; end: string }
  partners: {
    id: string
    name: string
    enabled: boolean
    limit_usd: number
    questions: number
    cost_usd: number
    problem: string | null
  }[]
}

export type PartnerAiAssistant = {
  model: string
  source: "own" | "jyt" | "standard"
  period: { start: string; end: string }
  provided: { enabled: boolean; limit_usd: number; limit_reached: boolean; questions: number; cost_usd: number }
  own: {
    provider: { id: string; status: string; api_key_hint: string | null }
    problem: string | null
    questions: number
    cost_usd: number
  } | null
  switched_on: boolean
  own_limit_usd: number | null
  standard_limit_usd: number
  jyt_key_saved: boolean
  staff_key_saved: boolean
  problem: string | null
}

const KEY = "partner-claude"

export const useClaudeOverview = () =>
  useQuery({
    queryKey: [KEY, "overview"],
    queryFn: async () => (await sdk.client.fetch<{ claude: ClaudeOverview }>("/admin/ai/claude")).claude,
  })

export const usePartnerAiAssistant = (partnerId: string) =>
  useQuery({
    queryKey: [KEY, partnerId],
    queryFn: async () =>
      (await sdk.client.fetch<{ ai_assistant: PartnerAiAssistant }>(`/admin/partners/${partnerId}/ai-assistant`))
        .ai_assistant,
  })

const useClaudeMutation = <T,>(send: (body: T) => Promise<unknown>) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: send,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [KEY] }),
  })
}

export const useUpdateClaudeLimits = () =>
  useClaudeMutation((body: { total_usd?: number; partner_usd?: number; reset_day?: number }) =>
    sdk.client.fetch("/admin/ai/claude", { method: "POST", body })
  )

export const useUpdatePartnerAiAssistant = (partnerId: string) =>
  useClaudeMutation((body: { enabled?: boolean; limit_usd?: number | null }) =>
    sdk.client.fetch(`/admin/partners/${partnerId}/ai-assistant`, { method: "POST", body })
  )

export const useSavePartnerClaudeKey = (partnerId: string) =>
  useClaudeMutation((body: { api_key: string }) =>
    sdk.client.fetch(`/admin/partners/${partnerId}/ai-assistant/key`, { method: "POST", body })
  )

export const useRemovePartnerClaudeKey = (partnerId: string) =>
  useClaudeMutation((_: void) => sdk.client.fetch(`/admin/partners/${partnerId}/ai-assistant/key`, { method: "DELETE" }))
