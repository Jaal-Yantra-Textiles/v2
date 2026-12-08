import { SOCIALS_MODULE } from "../../../../modules/socials"
import type SocialsService from "../../../../modules/socials/service"
import { PAGE_TOKEN_LISTS } from "../../../../modules/socials/utils/page-tokens"
import { encryptSocialPlatformCredentials } from "../../../../subscribers/social-platform-credentials-encryption"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

/** Top-level plaintext credential keys the encryption subscriber moves to `*_encrypted`. */
const TOP_LEVEL_FIELDS = [
  "access_token",
  "api_key",
  "refresh_token",
  "page_access_token",
  "user_access_token",
  "client_secret",
  "developer_token",
  "licence_key",
  "license_key",
  "login_id",
] as const

/** Where a row still holds a plaintext credential. Names only, never values. */
export function plaintextCredentialPaths(apiConfig: unknown): string[] {
  if (!apiConfig || typeof apiConfig !== "object") return []
  const cfg = apiConfig as Record<string, any>
  const paths: string[] = []
  for (const field of TOP_LEVEL_FIELDS) {
    if (typeof cfg[field] === "string" && cfg[field]) paths.push(field)
  }
  const metadata = cfg.metadata
  if (metadata && typeof metadata === "object") {
    for (const list of PAGE_TOKEN_LISTS) {
      const items = (metadata as any)[list]
      if (!Array.isArray(items)) continue
      items.forEach((item: any, i: number) => {
        if (item && typeof item.access_token === "string" && item.access_token) {
          paths.push(`metadata.${list}[${i}].access_token`)
        }
      })
    }
  }
  return paths
}

/**
 * #2682 — encrypt the credentials still stored in plaintext on social-platform
 * rows: the page tokens cached under `api_config.metadata.pages[]` /
 * `ig_accounts[]`, and any top-level token the encryption subscriber has not
 * yet moved. Runs the same `encryptSocialPlatformCredentials` the subscriber
 * runs on every save, then reads each row back. Output names fields, never
 * token values. Idempotent.
 */
export const encryptSocialPageTokensJob: MaintenanceJob = {
  id: "encrypt-social-page-tokens",
  label: "Encrypt plaintext page tokens on social platforms",
  description:
    "Find social-platform rows that still store a credential in plaintext (the Facebook/Instagram page tokens cached under api_config.metadata.pages[] / ig_accounts[], or a top-level token) and encrypt them in place, the same way a platform save does (#2682). Dry-run lists the field paths per row, never the values. Apply re-reads every row and reports any plaintext left. Does not rotate a token: a token that was ever shown must still be reconnected via OAuth.",
  params: [],
  run: async (container, { dry_run }): Promise<MaintenanceJobResult> => {
    const socials = container.resolve(SOCIALS_MODULE) as unknown as SocialsService
    const rows: any[] = await socials.listSocialPlatforms({}, { take: 1000 })

    const changes: MaintenanceChange[] = []
    const errors: Array<{ id: string; message: string }> = []
    const targets: any[] = []
    for (const row of rows) {
      const paths = plaintextCredentialPaths(row.api_config)
      if (!paths.length) continue
      targets.push(row)
      changes.push({
        entity: "social_platform",
        id: row.id,
        field: "api_config",
        before: paths,
        after: paths.map((p) => `${p}_encrypted`),
        note: `${row.name ?? "?"}: ${paths.length} plaintext credential(s)`,
      })
    }

    if (dry_run || !targets.length) {
      return {
        job_id: "encrypt-social-page-tokens",
        dry_run,
        applied: false,
        summary: `${targets.length} of ${rows.length} platform(s) hold plaintext credentials`,
        changes,
      }
    }

    let fixed = 0
    for (const row of targets) {
      await encryptSocialPlatformCredentials(row.id, container)
      const [after] = await socials.listSocialPlatforms({ id: row.id }, { take: 1 })
      const left = plaintextCredentialPaths(after?.api_config)
      if (left.length) {
        errors.push({ id: row.id, message: `still plaintext after encrypt: ${left.join(", ")}` })
      } else {
        fixed++
      }
    }

    return {
      job_id: "encrypt-social-page-tokens",
      dry_run,
      applied: fixed > 0,
      summary: `encrypted ${fixed} of ${targets.length} platform(s); ${errors.length} still hold plaintext (read back)`,
      changes,
      ...(errors.length ? { errors } : {}),
    }
  },
}
