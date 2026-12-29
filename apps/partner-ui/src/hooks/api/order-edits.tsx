import { useMutation, UseMutationOptions } from "@tanstack/react-query"

import { HttpTypes } from "@medusajs/types"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { ordersQueryKeys } from "./orders"
import { FetchError } from "@medusajs/js-sdk"
import { reservationItemsQueryKeys } from "./reservations"
import { inventoryItemsQueryKeys } from "./inventory.tsx"

export const useCreateOrderEdit = (
  orderId: string,
  options?: UseMutationOptions<
    HttpTypes.AdminOrderEditResponse,
    FetchError,
    HttpTypes.AdminInitiateOrderEditRequest
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload: HttpTypes.AdminInitiateOrderEditRequest) =>
      sdk.client.fetch<any>(`/partners/order-edits`, { method: "POST", body: payload }),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.details(),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(orderId),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useRequestOrderEdit = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminOrderEditPreviewResponse,
    FetchError,
    void
  >
) => {
  return useMutation({
    ...options,
    mutationFn: () =>
      sdk.client.fetch<any>(`/partners/order-edits/${id}/request`, { method: "POST" }),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.details(),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(id),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.changes(id),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.lineItems(id),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useConfirmOrderEdit = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminOrderEditPreviewResponse,
    FetchError,
    void
  >
) => {
  return useMutation({
    ...options,
    mutationFn: () =>
      sdk.client.fetch<any>(`/partners/order-edits/${id}/confirm`, { method: "POST" }),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.details(),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(id),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.changes(id),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.lineItems(id),
      })

      queryClient.invalidateQueries({
        queryKey: reservationItemsQueryKeys.lists(),
      })

      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      })

      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.details(),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useCancelOrderEdit = (
  orderId: string,
  options?: UseMutationOptions<any, FetchError, void>
) => {
  return useMutation({
    ...options,
    mutationFn: () =>
      sdk.client.fetch<any>(`/partners/order-edits/${orderId}`, { method: "DELETE" }),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.details(),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(orderId),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.changes(orderId),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.lineItems(orderId),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useAddOrderEditItems = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminOrderEditPreviewResponse,
    FetchError,
    HttpTypes.AdminAddOrderEditItems
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload: HttpTypes.AdminAddOrderEditItems) =>
      sdk.client.fetch<any>(`/partners/order-edits/${id}/items`, { method: "POST", body: payload }),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(id),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

/**
 * Update (quantity) of an item that was originally on the order.
 */
export const useUpdateOrderEditOriginalItem = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminOrderEditPreviewResponse,
    FetchError,
    HttpTypes.AdminUpdateOrderEditItem & { itemId: string }
  >
) => {
  return useMutation({
    ...options,
    mutationFn: ({
      itemId,
      ...payload
    }: HttpTypes.AdminUpdateOrderEditItem & { itemId: string }) => {
      return sdk.client.fetch<any>(`/partners/order-edits/${id}/items/item/${itemId}`, { method: "POST", body: payload })
    },
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(id),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

/**
 * Update (quantity) of an item that was added to the order edit.
 */
export const useUpdateOrderEditAddedItem = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminOrderEditPreviewResponse,
    FetchError,
    HttpTypes.AdminUpdateOrderEditItem & { actionId: string }
  >
) => {
  return useMutation({
    ...options,
    mutationFn: ({
      actionId,
      ...payload
    }: HttpTypes.AdminUpdateOrderEditItem & { actionId: string }) => {
      return sdk.client.fetch<any>(`/partners/order-edits/${id}/items/${actionId}`, { method: "POST", body: payload })
    },
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(id),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

/**
 * Remove item that was added to the edit.
 * To remove an original item on the order, set quantity to 0.
 */
export const useRemoveOrderEditItem = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminOrderEditPreviewResponse,
    FetchError,
    string
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (actionId: string) =>
      sdk.client.fetch<any>(`/partners/order-edits/${id}/items/${actionId}`, { method: "DELETE" }),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(id),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

type OrderEditPreview = HttpTypes.AdminOrderEditPreviewResponse

const invalidatePreview = (id: string) =>
  queryClient.invalidateQueries({ queryKey: ordersQueryKeys.preview(id) })

/** Add a shipping method to the open edit, from the store's own options. */
export const useAddOrderEditShipping = (id: string) =>
  useMutation<
    OrderEditPreview,
    FetchError,
    { shipping_option_id: string; custom_amount?: number }
  >({
    mutationFn: (body) =>
      sdk.client.fetch(`/partners/order-edits/${id}/shipping-method`, {
        method: "POST",
        body,
      }),
    onSuccess: () => invalidatePreview(id),
  })

/** Change the charge of a shipping method added in this edit. */
export const useUpdateOrderEditShipping = (id: string) =>
  useMutation<
    OrderEditPreview,
    FetchError,
    { actionId: string; custom_amount: number }
  >({
    mutationFn: ({ actionId, ...body }) =>
      sdk.client.fetch(
        `/partners/order-edits/${id}/shipping-method/${actionId}`,
        { method: "POST", body }
      ),
    onSuccess: () => invalidatePreview(id),
  })

export const useRemoveOrderEditShipping = (id: string) =>
  useMutation<OrderEditPreview, FetchError, string>({
    mutationFn: (actionId) =>
      sdk.client.fetch(
        `/partners/order-edits/${id}/shipping-method/${actionId}`,
        { method: "DELETE" }
      ),
    onSuccess: () => invalidatePreview(id),
  })
