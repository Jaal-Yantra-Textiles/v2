import { FetchError } from "@medusajs/js-sdk";
import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { sdk } from "../../lib/config";
import { queryKeysFactory } from "../../lib/query-key-factory";
import { partnersQueryKeys } from "./partners-admin";
import { graphQueryKeys } from "./graph";

export type AdminPartnerTask = {
  id: string;
  title: string;
  description?: string;
  priority: string;
  status: string;
  end_date?: Date;
  start_date?: Date;
  estimated_cost?: number | null;
  actual_cost?: number | null;
  cost_currency?: string | null;
  cost_type?: "per_unit" | "total" | null;
  metadata?: Record<string, any>;
  /** The production run this task is done for, if any. */
  production_run?: {
    id: string;
    status: string | null;
    quantity: number | null;
    design_id: string | null;
    design_name: string | null;
  } | null;
  created_at: Date;
  updated_at: Date;
  deleted_at?: Date | null;
};

export type CreatePartnerTaskPayload = {
  title: string;
  description?: string;
  priority: string;
  status: string;
  end_date?: Date;
  start_date?: Date;
  estimated_cost?: number;
  cost_currency?: string;
  cost_type?: "per_unit" | "total";
  metadata?: Record<string, any>;
  /** The production run this task is done for (any partner's run). */
  production_run_id?: string;
};

export type UpdatePartnerTaskPayload = Omit<Partial<CreatePartnerTaskPayload>, "production_run_id"> & {
  actual_cost?: number;
  /** Attach to a run, move it, or null to detach. */
  production_run_id?: string | null;
};

export interface PartnerTaskResponse {
  task: AdminPartnerTask;
}

export interface PartnerTasksResponse {
  tasks: AdminPartnerTask[];
  count: number;
}

const PARTNER_TASKS_QUERY_KEY = "partner_tasks" as const;
export const partnerTasksQueryKeys = queryKeysFactory(PARTNER_TASKS_QUERY_KEY);

export const usePartnerTasks = (
  partnerId: string,
  options?: Omit<
    UseQueryOptions<PartnerTasksResponse, FetchError, PartnerTasksResponse, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: [...partnerTasksQueryKeys.lists(), partnerId],
    queryFn: async () =>
      sdk.client.fetch<PartnerTasksResponse>(
        `/admin/partners/${partnerId}/tasks`,
        {
          method: "GET",
        }
      ),
    enabled: !!partnerId,
    ...options,
  });
  return { ...data, ...rest };
};

export const useCreatePartnerTask = (
  partnerId: string,
  options?: UseMutationOptions<
    PartnerTaskResponse,
    FetchError,
    CreatePartnerTaskPayload
  >
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload) =>
      sdk.client.fetch<PartnerTaskResponse>(
        `/admin/partners/${partnerId}/tasks`,
        {
          method: "POST",
          body: payload,
        }
      ),
    ...options,
    onSuccess: (data, variables, _mutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: partnerTasksQueryKeys.lists() });
      queryClient.invalidateQueries({ queryKey: partnersQueryKeys.details() });
      queryClient.invalidateQueries({ queryKey: graphQueryKeys.detail("partner", partnerId) });
      options?.onSuccess?.(data, variables, _mutateResult, context);
    },
  });
};

export const useAssignPartnerTask = (
  partnerId: string,
  options?: UseMutationOptions<
    PartnerTaskResponse,
    FetchError,
    { taskId: string }
  >
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ taskId }) =>
      sdk.client.fetch<PartnerTaskResponse>(
        `/admin/partners/${partnerId}/tasks/${taskId}/assign`,
        {
          method: "POST",
        }
      ),
    ...options,
    onSuccess: (data, variables, _mutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: partnerTasksQueryKeys.lists() });
      queryClient.invalidateQueries({ queryKey: partnersQueryKeys.details() });
      queryClient.invalidateQueries({ queryKey: graphQueryKeys.detail("partner", partnerId) });
      options?.onSuccess?.(data, variables, _mutateResult, context);
    },
  });
};

export const useUpdatePartnerTask = (
  partnerId: string,
  taskId: string,
  options?: UseMutationOptions<
    PartnerTaskResponse,
    FetchError,
    UpdatePartnerTaskPayload
  >
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload) =>
      sdk.client.fetch<PartnerTaskResponse>(
        `/admin/partners/${partnerId}/tasks/${taskId}`,
        {
          method: "PATCH",
          body: payload,
        }
      ),
    ...options,
    onSuccess: (data, variables, _mutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: partnerTasksQueryKeys.lists() });
      queryClient.invalidateQueries({ queryKey: partnersQueryKeys.details() });
      queryClient.invalidateQueries({ queryKey: graphQueryKeys.detail("partner", partnerId) });
      options?.onSuccess?.(data, variables, _mutateResult, context);
    },
  });
};
