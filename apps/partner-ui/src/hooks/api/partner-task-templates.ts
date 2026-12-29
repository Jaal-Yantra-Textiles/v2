import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"

/** A step a run can have: JYT's (read-only) or the partner's own. */
export type PartnerTaskTemplate = {
  id: string
  name: string
  description: string | null
  priority: "low" | "medium" | "high"
  /** Minutes. */
  estimated_duration: number | null
  category: { id: string; name: string } | null
  owner: "jyt" | "partner"
  /** Steps done by JYT staff are added by the server and cannot be left out. */
  done_by: "partner" | "jyt"
  editable: boolean
}

export type PartnerTaskTemplateInput = {
  name: string
  description?: string | null
  priority?: "low" | "medium" | "high"
  estimated_duration?: number | null
}

const keys = queryKeysFactory("partner-task-templates" as const)

/** With `technique`, also the steps JYT gives such a run by default, in order. */
export const usePartnerTaskTemplates = (technique?: string | null) =>
  useQuery({
    queryKey: keys.list({ technique: technique ?? null }),
    queryFn: () =>
      sdk.client.fetch<{ task_templates: PartnerTaskTemplate[]; count: number; default_ids?: string[] }>(
        "/partners/task-templates",
        { method: "GET", query: technique == null ? undefined : { technique } }
      ),
  })

const invalidate = () => queryClient.invalidateQueries({ queryKey: keys.all })

/** Create, or save an existing one when `id` is given. */
export const useSavePartnerTaskTemplate = (id?: string) =>
  useMutation<{ task_template: PartnerTaskTemplate }, FetchError, PartnerTaskTemplateInput>({
    mutationFn: (body) =>
      sdk.client.fetch(id ? `/partners/task-templates/${id}` : "/partners/task-templates", {
        method: "POST",
        body,
      }),
    onSuccess: invalidate,
  })

export const useDeletePartnerTaskTemplate = () =>
  useMutation<{ id: string; deleted: boolean }, FetchError, string>({
    mutationFn: (id) => sdk.client.fetch(`/partners/task-templates/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  })
