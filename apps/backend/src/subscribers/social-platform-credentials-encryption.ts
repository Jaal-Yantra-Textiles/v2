import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { MedusaContainer } from "@medusajs/framework/types"
import { SOCIALS_MODULE } from "../modules/socials"
import { ENCRYPTION_MODULE } from "../modules/encryption"
import type { EncryptedData } from "../modules/encryption"
import SocialsService from "../modules/socials/service"
import EncryptionService from "../modules/encryption/service"
import { encryptMetadataPageTokens } from "../modules/socials/utils/page-tokens"

/**
 * Encrypts credential fields in a SocialPlatform's `api_config` in place,
 * re-reading the row from the DB and writing back only if a change is needed.
 *
 * Idempotent: guarded by `*_encrypted` keys, so repeated invocations are safe
 * (that's why both the subscriber and the update route can call this).
 */
export async function encryptSocialPlatformCredentials(
  id: string,
  container: MedusaContainer,
): Promise<{ encrypted: boolean }> {
  if (!id) return { encrypted: false }

  const socials = container.resolve(SOCIALS_MODULE) as unknown as SocialsService
  const encryptionService = container.resolve(ENCRYPTION_MODULE) as unknown as EncryptionService
  const logger = container.resolve("logger") as any

  try {
    const [platform] = await socials.listSocialPlatforms({ id }, {})

    if (!platform || !platform.api_config) {
      return { encrypted: false }
    }

    const apiConfig = platform.api_config as Record<string, any>
    let needsUpdate = false
    const encryptedConfig: Record<string, any> = { ...apiConfig }

    const encryptBearer = (field: string) => {
      const value = apiConfig[field]
      if (typeof value !== "string" || !value) return // nothing freshly submitted
      const encryptedKey = `${field}_encrypted`
      const existing = apiConfig[encryptedKey]

      // A plaintext value present in `api_config` always means a credential
      // was just submitted — the only writers (the WhatsApp connect route and
      // the generic External-Platforms edit) both set the plaintext field on a
      // token change. Treat that plaintext as the source of truth and ALWAYS
      // (re)encrypt it. The old guard (`!apiConfig[encryptedKey]`) skipped
      // re-encryption whenever ANY `${field}_encrypted` already existed, so a
      // STALE ciphertext left behind by a prior write kept shadowing the fresh
      // token — and the resolver decrypts ciphertext first. That shadowing is
      // the vflow-401 incident (#32A): a rotated WhatsApp token written as
      // plaintext while the old ciphertext lingered → 190/401 on every send.
      if (existing) {
        let currentDecrypted: string | null = null
        try {
          currentDecrypted = encryptionService.decrypt(existing as EncryptedData)
        } catch {
          currentDecrypted = null // unreadable ciphertext → definitely re-encrypt
        }
        if (currentDecrypted === value) {
          // Already in sync — just strip the redundant plaintext from storage
          // (MikroORM merges JSON columns, so null-out rather than delete).
          encryptedConfig[field] = null
          needsUpdate = true
          return
        }
      }

      encryptedConfig[encryptedKey] = encryptionService.encrypt(value)
      // MikroORM merges JSON columns on update, so `delete` on the local
      // object never reaches the DB. Null-out the key instead — the merge
      // wipes the plaintext from storage.
      encryptedConfig[field] = null
      needsUpdate = true
      logger.info(`[Encryption] ✓ (re)encrypted ${field} for platform ${platform.name}`)
    }

    // Single-token credentials: any non-OAuth platform (Qwen / OpenAI / Meta
    // page tokens / etc.) gets the same treatment.
    encryptBearer("access_token")
    encryptBearer("api_key")
    encryptBearer("refresh_token")
    encryptBearer("page_access_token")
    encryptBearer("user_access_token")
    // Google Business Manager: per-row OAuth client secret and Ads developer token
    encryptBearer("client_secret")
    encryptBearer("developer_token")
    // Carrier shipping-account credentials. Blue Dart authenticates in two
    // layers — the gateway pair mints the JWT (`client_secret` above) and the
    // shipping account travels in the request body. `licence_key` is the half
    // that books a billable waybill; without these it would sit in plaintext
    // on disk while the gateway secret beside it was encrypted.
    encryptBearer("licence_key")
    encryptBearer("license_key")
    encryptBearer("login_id")

    // Per-page tokens cached under metadata.pages[] / ig_accounts[] (#2682).
    const pageTokens = encryptMetadataPageTokens(apiConfig.metadata, encryptionService)
    if (pageTokens.changed > 0) {
      encryptedConfig.metadata = pageTokens.metadata
      needsUpdate = true
      logger.info(
        `[Encryption] ✓ Encrypted ${pageTokens.changed} cached page token(s) for platform ${platform.name}`
      )
    }

    // OAuth1 user credentials
    if (
      apiConfig.oauth1_credentials &&
      typeof apiConfig.oauth1_credentials === "object" &&
      !apiConfig.oauth1_credentials_encrypted
    ) {
      const oauth1 = apiConfig.oauth1_credentials as Record<string, any>
      encryptedConfig.oauth1_credentials_encrypted = {
        access_token: oauth1.access_token ? encryptionService.encrypt(oauth1.access_token) : undefined,
        access_token_secret: oauth1.access_token_secret
          ? encryptionService.encrypt(oauth1.access_token_secret)
          : undefined,
      }
      encryptedConfig.oauth1_credentials = null
      needsUpdate = true
      logger.info(`[Encryption] ✓ Encrypted OAuth1 credentials for platform ${platform.name}`)
    }

    // OAuth1 app credentials
    if (
      apiConfig.oauth1_app_credentials &&
      typeof apiConfig.oauth1_app_credentials === "object" &&
      !apiConfig.oauth1_app_credentials_encrypted
    ) {
      const oauth1App = apiConfig.oauth1_app_credentials as Record<string, any>
      encryptedConfig.oauth1_app_credentials_encrypted = {
        consumer_key: oauth1App.consumer_key ? encryptionService.encrypt(oauth1App.consumer_key) : undefined,
        consumer_secret: oauth1App.consumer_secret
          ? encryptionService.encrypt(oauth1App.consumer_secret)
          : undefined,
      }
      encryptedConfig.oauth1_app_credentials = null
      needsUpdate = true
      logger.info(`[Encryption] ✓ Encrypted OAuth1 app credentials for platform ${platform.name}`)
    }

    if (needsUpdate) {
      await socials.updateSocialPlatforms([
        {
          selector: { id: platform.id },
          data: { api_config: encryptedConfig },
        },
      ])
      logger.info(`[Encryption] ✅ Platform ${platform.name} credentials encrypted and saved`)
    }

    return { encrypted: needsUpdate }
  } catch (error) {
    logger.error(`[Encryption] ❌ Failed to encrypt credentials for platform ${id}:`, error)
    return { encrypted: false }
  }
}

/**
 * Subscriber: Social Platform Credentials Encryption
 *
 * Fires on create/update events as a safety net so any flow that forgets to
 * invoke `encryptSocialPlatformCredentials` synchronously still ends up with
 * encrypted credentials at rest.
 */
export default async function socialPlatformCredentialsEncryptionHandler({
  event: { data },
  container,
}: SubscriberArgs<{
  id: string
}>) {
  const logger = container.resolve("logger") as any
  logger.info(`[Encryption Subscriber] Handling encryption for platform ${data?.id}`)
  await encryptSocialPlatformCredentials(data?.id, container)
}

export const config: SubscriberConfig = {
  event: [
    "social_platform.created",
    "social_platform.updated",
  ],
}
