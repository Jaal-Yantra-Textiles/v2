import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/**
 * Settings → Emails: the emails the partner's shop sends (GET
 * /partners/email-templates). The same routes answer on shared JYT and on a
 * dedicated store (the client sends them to the store: SHOP_PARTNER_ROUTES).
 */
export type PartnerEmailStatus = "default" | "customised" | "off"

export type PartnerEmailSummary = {
  template_key: string
  name: string
  description: string
  audience: "buyer" | "shop_owner"
  status: PartnerEmailStatus
  updated_at: string | null
}

export type PartnerEmailDetail = PartnerEmailSummary & {
  subject: string
  html_content: string
  default_subject: string
  default_html_content: string
  variables: string[]
}

export type PartnerEmailDraft = { subject?: string; html_content?: string }

const KEY = ["partner-email-templates"] as const
const path = (key: string, rest = "") => `/partners/email-templates/${encodeURIComponent(key)}${rest}`
const invalidate = () => queryClient.invalidateQueries({ queryKey: KEY })

export const usePartnerEmailTemplates = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () =>
      sdk.client.fetch<{ email_templates: PartnerEmailSummary[]; count: number }>("/partners/email-templates", {
        method: "GET",
      }),
  })

export const usePartnerEmailTemplate = (key: string | null) =>
  useQuery({
    queryKey: [...KEY, key],
    enabled: !!key,
    queryFn: () => sdk.client.fetch<{ email_template: PartnerEmailDetail }>(path(key!), { method: "GET" }),
  })

export const useSavePartnerEmailTemplate = (key: string) =>
  useMutation({
    mutationFn: (body: { subject: string; html_content: string }) =>
      sdk.client.fetch<{ email_template: PartnerEmailDetail }>(path(key), { method: "POST", body }),
    onSuccess: invalidate,
  })

export const usePreviewPartnerEmailTemplate = (key: string) =>
  useMutation({
    mutationFn: (body: PartnerEmailDraft) =>
      sdk.client.fetch<{ preview: { subject: string; html: string } }>(path(key, "/preview"), { method: "POST", body }),
  })

export const useTestPartnerEmailTemplate = (key: string) =>
  useMutation({
    mutationFn: (body: PartnerEmailDraft) =>
      sdk.client.fetch<{ sent: boolean; to: string }>(path(key, "/test"), { method: "POST", body }),
  })

export const useResetPartnerEmailTemplate = (key: string) =>
  useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ email_template: PartnerEmailDetail }>(path(key, "/reset"), { method: "POST", body: {} }),
    onSuccess: invalidate,
  })
