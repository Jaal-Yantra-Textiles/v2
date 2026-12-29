import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import type { WorkMessage, WorkMessagesView } from "../../lib/work-messages"

/** Messages between a producer and a maker about one piece of work. Shapes: `/partners/work-messages`. */
export type WorkMessageRef = {
  about_type: "production_run" | "design_inquiry" | "maker_order"
  about_id: string
  /** Needed where several makers were asked. */
  maker_id?: string
}

const workMessagesQueryKeys = queryKeysFactory("partner-work-messages" as const)

export const useWorkMessages = (ref: WorkMessageRef) =>
  useQuery<WorkMessagesView, FetchError>({
    queryKey: workMessagesQueryKeys.list(ref),
    queryFn: () => sdk.client.fetch<WorkMessagesView>("/partners/work-messages", { query: ref }),
    // Work with nobody on the other side reads as missing: nothing to show, nothing to try again.
    retry: false,
  })

export type SendWorkMessage = { text: string; request_key: string } & (
  | { kind: "message" | "reminder"; ref: WorkMessageRef }
  | { kind: "reply"; reply_to: string }
)

export const useSendWorkMessage = () =>
  useMutation<{ message: WorkMessage; already_sent: boolean }, FetchError, SendWorkMessage>({
    mutationFn: ({ text, request_key, ...to }) =>
      to.kind === "reply"
        ? sdk.client.fetch(`/partners/work-messages/${to.reply_to}/reply`, {
            method: "POST",
            body: { text, request_key },
          })
        : sdk.client.fetch("/partners/work-messages", {
            method: "POST",
            body: { ...to.ref, kind: to.kind, text, request_key },
          }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: workMessagesQueryKeys.lists() }),
  })
