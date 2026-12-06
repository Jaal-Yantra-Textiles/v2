import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"

/** #2625 S2 — notes on the Pending work board. Mirrors `/admin/work-notes`. */
export type AdminWorkNote = {
  id: string
  ref: number
  reference: string
  body: string
  kind: "note" | "follow_up"
  status: "open" | "done"
  due_at: string | null
  due: string | null
  overdue: boolean
  node_key: string | null
  href: string | null
}

export type CreateWorkNoteInput = {
  body: string
  kind?: "note" | "follow_up"
  due_at?: string | null
  node_key?: string | null
  href?: string | null
}

export const useCreateWorkNote = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateWorkNoteInput) =>
      sdk.client.fetch<{ work_note: AdminWorkNote }>("/admin/work-notes", {
        method: "POST",
        body: input,
      }),
    onSuccess: () => {
      // The board counts notes and shows them on their box.
      queryClient.invalidateQueries({ queryKey: ["graph"] })
    },
  })
}

/** One note, by `N-12` or its id — the edit form's starting values. */
export const useWorkNote = (ref: string | null) =>
  useQuery({
    queryKey: ["work-note", ref],
    enabled: !!ref,
    queryFn: () =>
      sdk.client.fetch<{ work_note: AdminWorkNote }>(`/admin/work-notes/${ref}`, { method: "GET" }),
  })

export type UpdateWorkNoteInput = {
  body?: string
  kind?: "note" | "follow_up"
  due_at?: string | null
  node_key?: string | null
  href?: string | null
}

/** Edit a note in place (text, kind, due date, box, link). Same route as Mark done. */
export const useUpdateWorkNote = (ref: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateWorkNoteInput) =>
      sdk.client.fetch<{ work_note: AdminWorkNote }>(`/admin/work-notes/${ref}`, {
        method: "POST",
        body: input,
      }),
    onSuccess: () => {
      // The board's rows, counts and box badges all come from the graph.
      queryClient.invalidateQueries({ queryKey: ["graph"] })
      queryClient.invalidateQueries({ queryKey: ["work-note", ref] })
    },
  })
}
