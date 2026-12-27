/**
 * resolveHostingProviderForPartner — the API-layer entry point for #884.
 *
 * Given a partner record, work out which hosting provider its storefront lives
 * on and hand back a ready-to-use HostingProvider (with the right credentials)
 * plus the provider-specific project reference to address it by. Partner/admin
 * routes call this instead of reaching for the env-single-account Vercel service
 * directly, so each provider's own domain/DNS methods get invoked.
 *
 * Credential resolution, in order:
 *   1. `partner.deployment_account_id` (S3) → load that deployment_account row,
 *      decrypt its token via the encryption module. This is the multi-account path.
 *   2. Legacy env fallback — the single-account creds the platform ran on before
 *      #884 (VERCEL_TOKEN/TEAM_ID, CLOUDFLARE_API_TOKEN/ACCOUNT_ID). Keeps every
 *      already-provisioned Vercel partner working with zero data migration.
 *
 * Provider selection:
 *   - `partner.hosting_provider` (S3 column) when set;
 *   - otherwise inferred as "vercel" (every partner provisioned before #884).
 */

import { MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework"

import { DEPLOYMENT_MODULE } from ".."
import type DeploymentService from "../service"
import { ENCRYPTION_MODULE } from "../../encryption"
import type EncryptionService from "../../encryption/service"
import {
  resolveProvisioningMode,
  type DeploymentProvider,
} from "../account-selector"
import { createHostingProvider, resolveAccountCredentials } from "./registry"
import type { HostingCredentials, HostingProvider, HostingProviderName } from "./types"

export type ResolvedPartnerHosting = {
  providerName: HostingProviderName
  provider: HostingProvider
  /** The id/name to address the project by on this provider (Vercel: project id; Cloudflare Workers: project name). */
  projectRef: string | null
  /** The deployment_account this resolved to, if any (null on the legacy env path). */
  accountId: string | null
}

/** Read a partner's provider, tolerating the pre-#884 records (column absent → vercel). */
export function partnerHostingProviderName(partner: any): HostingProviderName {
  const raw = (partner?.hosting_provider ??
    partner?.metadata?.hosting_provider) as string | undefined
  if (raw === "cloudflare" || raw === "render" || raw === "netlify" || raw === "vercel") {
    return raw
  }
  return "vercel"
}

/** The project reference to address the partner's storefront by, per provider. */
export function partnerProjectRef(partner: any, providerName: HostingProviderName): string | null {
  if (providerName === "cloudflare") {
    // Cloudflare Workers addresses projects by name.
    return (
      partner?.deployment_project_name ??
      partner?.vercel_project_name ??
      partner?.metadata?.vercel_project_name ??
      null
    )
  }
  // Vercel (and, until S5, render/netlify) address by the stored project id.
  return (
    partner?.deployment_project_id ??
    partner?.vercel_project_id ??
    partner?.metadata?.vercel_project_id ??
    null
  )
}

/** Legacy single-account creds from env, per provider (pre-#884 behaviour). */
function envCredentials(providerName: HostingProviderName): HostingCredentials {
  switch (providerName) {
    case "vercel": {
      const token = process.env.VERCEL_TOKEN
      if (!token) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Vercel is not configured (VERCEL_TOKEN missing) and the partner has no deployment account"
        )
      }
      return { token, teamId: process.env.VERCEL_TEAM_ID || undefined }
    }
    case "cloudflare": {
      const token = process.env.CLOUDFLARE_API_TOKEN
      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
      if (!token || !accountId) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Cloudflare Workers is not configured (CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID missing) and the partner has no deployment account"
        )
      }
      // Forward the platform zone id so the Workers provider can attach the
      // storefront hostname via a Custom Domain binding. Without it addDomain
      // bails ("zone_id is required") and the only routing left is a
      // workers.dev CNAME → Error 1014 (CNAME Cross-User Banned).
      const zoneId = process.env.CLOUDFLARE_ZONE_ID
      // Cloudflare-for-SaaS fallback origin for partner-owned custom domains.
      const saasFallback = process.env.CLOUDFLARE_SAAS_FALLBACK_ORIGIN
      const extra: Record<string, string> = {}
      if (zoneId) extra.zone_id = zoneId
      if (saasFallback) extra.saas_fallback_origin = saasFallback
      return {
        token,
        accountId,
        ...(Object.keys(extra).length ? { extra } : {}),
      }
    }
    default:
      // Netlify/Render have no legacy env-single-account path — they always run
      // via a deployment_account. Reaching here means the partner has no account.
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Hosting provider "${providerName}" requires a deployment account (no env-single-account fallback)`
      )
  }
}

/**
 * Build a HostingProvider for a provider name + (optional) deployment_account.
 * The single credential-resolution seam used by both the per-partner resolver
 * and the provision workflow (S3):
 *   - accountId set → decrypt that account's token (multi-account rotation path)
 *   - accountId null → legacy env-single-account creds (pre-#884 behaviour)
 */
export async function buildHostingProvider(
  providerName: HostingProviderName,
  accountId: string | null,
  container: MedusaContainer
): Promise<HostingProvider> {
  let creds: HostingCredentials
  if (accountId) {
    const deployment = container.resolve(DEPLOYMENT_MODULE) as DeploymentService
    const account = await deployment.retrieveDeploymentAccount(accountId)
    const encryption = container.resolve(ENCRYPTION_MODULE) as EncryptionService
    creds = resolveAccountCredentials((account as any)?.api_config, encryption)
  } else {
    creds = envCredentials(providerName)
  }
  return createHostingProvider(providerName, creds)
}

/**
 * Is this partner's storefront served by a SHARED, pre-deployed multi-tenant
 * project (attach-domain-only) rather than its own dedicated deploy?
 *
 * Shared projects (e.g. the Cloudflare shared worker `nextjs-starter-medusa`)
 * are owned by us and serve EVERY tenant, resolving the active store per-request
 * from the Host header (NEXT_PUBLIC_MULTI_TENANT + /web/storefront/resolve). Any
 * per-partner mutation of the project — above all `setEnvVars` — must be a no-op:
 * on Cloudflare, `setEnvVars` re-uploads the worker script, replacing the live
 * storefront with a placeholder and wiping the shared runtime bindings (see
 * CloudflareWorkersProvider.uploadWorker), which takes ALL tenants down.
 */
export async function partnerIsOnSharedProject(
  partner: any,
  container: MedusaContainer
): Promise<boolean> {
  const providerName = partnerHostingProviderName(partner)
  const projectRef = partnerProjectRef(partner, providerName)
  if (!projectRef) return false

  const accountId = (partner?.deployment_account_id ??
    partner?.metadata?.deployment_account_id ??
    null) as string | null

  let apiConfig: Record<string, any> | null = null
  if (accountId) {
    try {
      const deployment = container.resolve(DEPLOYMENT_MODULE) as DeploymentService
      const account = await deployment.retrieveDeploymentAccount(accountId)
      apiConfig = (account as any)?.api_config ?? null
    } catch {
      apiConfig = null
    }
  }

  const { mode, sharedProjectId, sharedProjectName } = resolveProvisioningMode(
    providerName as DeploymentProvider,
    { apiConfig, env: process.env }
  )

  return (
    mode === "shared" &&
    (projectRef === sharedProjectId || projectRef === sharedProjectName)
  )
}

export async function resolveHostingProviderForPartner(
  partner: any,
  container: MedusaContainer
): Promise<ResolvedPartnerHosting> {
  const providerName = partnerHostingProviderName(partner)
  const projectRef = partnerProjectRef(partner, providerName)

  const accountId = (partner?.deployment_account_id ??
    partner?.metadata?.deployment_account_id ??
    null) as string | null

  const provider = await buildHostingProvider(providerName, accountId, container)
  return { providerName, provider, projectRef, accountId }
}

/**
 * PURE: the active Cloudflare store-router account, if the platform runs one.
 *
 * Since #2636 partner stores are served by the Cloudflare router Worker
 * (`jyt-sf-router`): Cloudflare custom hostnames + SSL, fallback origin
 * `mt.cicilabel.com`. The account that runs it is a `cloudflare` deployment
 * account, active, with `saas_fallback_origin` and a shared worker configured.
 */
export function pickRouterAccount(
  accounts: Array<{
    id: string
    provider: string
    status?: string | null
    priority?: number | null
    api_config?: Record<string, any> | null
  }>
): { id: string; workerName: string } | null {
  const pool = (accounts ?? [])
    .filter((a) => a.provider === "cloudflare")
    .filter((a) => (a.status ?? "active") === "active")
    .filter((a) => !!a.api_config?.saas_fallback_origin)
    .map((a) => ({
      a,
      shared: resolveProvisioningMode("cloudflare", { apiConfig: a.api_config }),
    }))
    .filter((x) => x.shared.mode === "shared" && !!x.shared.sharedProjectName)
    .sort((x, y) => (y.a.priority ?? 0) - (x.a.priority ?? 0))
  const top = pool[0]
  return top ? { id: top.a.id, workerName: top.shared.sharedProjectName as string } : null
}

/**
 * Where a partner's CUSTOM DOMAIN is added, removed and checked.
 *
 * 🔴 `resolveHostingProviderForPartner` reads the partner row, and stores moved
 * off Vercel (#2636) still carry `hosting_provider: vercel` and the old
 * `storefront-shared` project id. So every new domain was still sent to
 * Vercel, where nothing serves it any more. When a store router account is
 * active, domains go to the router instead (Cloudflare custom hostname + route
 * to the router Worker), whatever the partner row says.
 *
 * Domain operations ONLY. Never use this for env vars or deploys: on the
 * router, `setEnvVars` re-uploads the shared Worker and takes every store down.
 */
export async function resolveDomainHostingForPartner(
  partner: any,
  container: MedusaContainer
): Promise<ResolvedPartnerHosting & { router: boolean }> {
  let router: { id: string; workerName: string } | null = null
  try {
    const deployment = container.resolve(DEPLOYMENT_MODULE) as DeploymentService
    const accounts = await (deployment as any).listDeploymentAccounts(
      { provider: "cloudflare" },
      { take: 50 }
    )
    router = pickRouterAccount(accounts ?? [])
  } catch {
    router = null
  }

  if (router) {
    const provider = await buildHostingProvider("cloudflare", router.id, container)
    return {
      providerName: "cloudflare",
      provider,
      projectRef: router.workerName,
      accountId: router.id,
      router: true,
    }
  }

  const legacy = await resolveHostingProviderForPartner(partner, container)
  return { ...legacy, router: false }
}
