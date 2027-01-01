import { FetchError } from "@medusajs/js-sdk"
import {
  QueryKey,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"
import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"

const PARTNER_ADMINS_QUERY_KEY = "partner_admins" as const
export const partnerAdminsQueryKeys = queryKeysFactory(PARTNER_ADMINS_QUERY_KEY)

export type PartnerAdminRecord = {
  id: string
  first_name?: string | null
  last_name?: string | null
  email: string
  phone?: string | null
  role?: "owner" | "admin" | "manager" | null
  is_active?: boolean
  created_at?: string | null
}

type ListAdminsResponse = {
  admins: PartnerAdminRecord[]
  count: number
  /** The signed-in team member's own row, when the sign-in matches one. */
  current_admin_id?: string | null
  /** True for an owner: only they add people or change access. */
  can_manage_team?: boolean
}

export const usePartnerAdmins = (
  options?: Omit<
    UseQueryOptions<ListAdminsResponse, FetchError, ListAdminsResponse, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<ListAdminsResponse>("/partners/admins", {
        method: "GET",
      }),
    queryKey: partnerAdminsQueryKeys.list(),
    ...options,
  })
  return {
    admins: data?.admins || [],
    count: data?.count || 0,
    currentAdminId: data?.current_admin_id ?? null,
    canManageTeam: !!data?.can_manage_team,
    ...rest,
  }
}

type AddAdminPayload = {
  email: string
  first_name?: string
  last_name?: string
  phone?: string
  role?: "owner" | "admin" | "manager"
  password?: string
}

type AddAdminResponse = {
  admin: PartnerAdminRecord
}

export const useAddPartnerAdmin = () => {
  return useMutation({
    mutationFn: (payload: AddAdminPayload) =>
      sdk.client.fetch<AddAdminResponse>("/partners/admins", {
        method: "POST",
        body: payload,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: partnerAdminsQueryKeys.lists() })
      queryClient.invalidateQueries({ queryKey: ["users", "me"] })
    },
  })
}

type ChangeAdminPayload = {
  id: string
  role?: "owner" | "admin" | "manager"
  is_active?: boolean
}

/** Owner only: change a team member's role, or switch their access off / on. */
export const useChangePartnerAdmin = () => {
  return useMutation({
    mutationFn: ({ id, ...body }: ChangeAdminPayload) =>
      sdk.client.fetch<{ admin: PartnerAdminRecord }>(`/partners/admins/${id}`, {
        method: "PATCH",
        body,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: partnerAdminsQueryKeys.lists() })
    },
  })
}

// ── Partner People (linked persons from persons module) ──────────────

const PARTNER_PEOPLE_QUERY_KEY = "partner_people" as const
export const partnerPeopleQueryKeys = queryKeysFactory(PARTNER_PEOPLE_QUERY_KEY)

export type PartnerPerson = {
  id: string
  first_name?: string | null
  last_name?: string | null
  name?: string | null
  email?: string | null
  phone?: string | null
}

type PartnerPeopleResponse = {
  partner: {
    id: string
    people?: PartnerPerson[]
  }
}

export const usePartnerPeople = (
  partnerId: string | undefined,
  options?: Omit<
    UseQueryOptions<PartnerPeopleResponse, FetchError, PartnerPeopleResponse, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<PartnerPeopleResponse>(`/partners/${partnerId}`, {
        method: "GET",
      }),
    queryKey: partnerPeopleQueryKeys.detail(partnerId || ""),
    enabled: !!partnerId,
    ...options,
  })
  return { people: data?.partner?.people || [], ...rest }
}
