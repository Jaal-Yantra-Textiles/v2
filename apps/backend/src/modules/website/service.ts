import { Context } from "@medusajs/framework/types";
import {
  generateEntityId,
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from "@medusajs/framework/utils";
import Website from "./models/website";
import WebsiteDomain from "./models/website-domain";
import Page from "./models/page";
import  Block  from "./models/blocks";
import SubscriptionSendLog from "./models/subscription-send-log";
import WebsiteShellVersion from "./models/website-shell-version";
import WebsiteSignup from "./models/website-signup";

class WebsiteService extends MedusaService({
  Website,
  WebsiteDomain,
  Page,
  Block,
  SubscriptionSendLog,
  WebsiteShellVersion,
  WebsiteSignup,
}) {
  constructor() {
    super(...arguments)
  }

  /**
   * Store `theme` EXACTLY as given (jyt#2636).
   *
   * The generated `updateWebsites` goes through Medusa's base repository,
   * which assigns JSON columns with MikroORM `mergeObjectProperties: true`:
   * the new value is deep-merged INTO the stored one, so a key the caller
   * removed comes back. Theme routes compute the merged theme themselves
   * (merge-theme.ts), so the stored row must be that result, verbatim.
   */
  @InjectTransactionManager()
  async replaceWebsiteTheme(
    id: string,
    theme: Record<string, unknown> | null,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const manager = sharedContext.transactionManager as any
    const rows = await manager.execute(
      `update "website" set "theme" = ?::jsonb, "updated_at" = now()
         where "id" = ? and "deleted_at" is null returning "id"`,
      [theme === null ? null : JSON.stringify(theme), id]
    )
    if (!rows?.length) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Website ${id} not found`)
    }
  }

  /**
   * Write store shell versions (#3033), all or nothing.
   *
   * `rows` are appended as they are; a version number that already exists for
   * the website means someone else saved first, and the whole call is refused
   * with a CONFLICT (the unique index decides, not a read made earlier).
   *
   * `publish` marks one version live in the same transaction: the row is
   * stamped, the website points at it, and `website.theme` becomes exactly
   * the given theme. A draft is never written to `website.theme`.
   */
  @InjectTransactionManager()
  async saveWebsiteShellVersions(
    input: {
      website_id: string
      rows?: Array<{
        version: number
        based_on: number | null
        status: "draft" | "published"
        source: "ops" | "restore" | "converted" | "legacy_theme"
        author: "partner" | "assistant" | "admin"
        note?: string | null
        restored_from?: number | null
        ops?: unknown[] | null
        doc: Record<string, unknown>
        theme_hash?: string | null
        published_at?: string | null
      }>
      /** Point the website at this version without touching its theme. */
      set_published_version?: number
      publish?: {
        version: number
        theme: Record<string, unknown>
        theme_hash: string
      }
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const manager = sharedContext.transactionManager as any
    for (const row of input.rows ?? []) {
      try {
        await manager.execute(
          `insert into "website_shell_version"
             ("id", "website_id", "version", "based_on", "status", "source", "author",
              "note", "restored_from", "ops", "doc", "theme_hash", "published_at")
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?)`,
          [
            generateEntityId(undefined, "wsv"),
            input.website_id,
            row.version,
            row.based_on,
            row.status,
            row.source,
            row.author,
            row.note ?? null,
            row.restored_from ?? null,
            JSON.stringify({ list: row.ops ?? [] }),
            JSON.stringify(row.doc),
            row.theme_hash ?? null,
            row.published_at ?? null,
          ]
        )
      } catch (e: any) {
        if (e?.code === "23505" || /IDX_website_shell_version_website_version/.test(String(e?.message))) {
          throw new MedusaError(
            MedusaError.Types.CONFLICT,
            `Version ${row.version} of this store already exists`
          )
        }
        throw e
      }
    }

    if (input.publish) {
      const stamped = await manager.execute(
        `update "website_shell_version"
            set "status" = 'published', "published_at" = coalesce("published_at", now()),
                "theme_hash" = ?, "updated_at" = now()
          where "website_id" = ? and "version" = ? and "deleted_at" is null returning "id"`,
        [input.publish.theme_hash, input.website_id, input.publish.version]
      )
      if (!stamped?.length) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          `Version ${input.publish.version} of this store was not found`
        )
      }
    }

    const live = input.publish?.version ?? input.set_published_version
    if (live !== undefined) {
      const rows = input.publish
        ? await manager.execute(
            `update "website" set "theme" = ?::jsonb, "published_shell_version" = ?, "updated_at" = now()
              where "id" = ? and "deleted_at" is null returning "id"`,
            [JSON.stringify(input.publish.theme), live, input.website_id]
          )
        : await manager.execute(
            `update "website" set "published_shell_version" = ?, "updated_at" = now()
              where "id" = ? and "deleted_at" is null returning "id"`,
            [live, input.website_id]
          )
      if (!rows?.length) {
        throw new MedusaError(MedusaError.Types.NOT_FOUND, `Website ${input.website_id} not found`)
      }
    }
  }

  /**
   * Ensure a primary WebsiteDomain row exists for the given website + domain.
   * Idempotent — safe to call after website creation or domain rename.
   */
  async ensurePrimaryWebsiteDomain(websiteId: string, domain: string) {
    const self = this as any
    const [existing] = await self.listAndCountWebsiteDomains(
      { website_id: websiteId, is_primary: true },
      { take: 1 }
    )
    const current = existing?.[0]
    if (current) {
      if (current.domain !== domain) {
        await self.updateWebsiteDomains({ id: current.id, domain })
      }
      return current
    }

    // Also reconcile the case where the same domain already exists as a non-primary alias
    const [byDomain] = await self.listAndCountWebsiteDomains(
      { domain, website_id: websiteId },
      { take: 1 }
    )
    if (byDomain?.length) {
      await self.updateWebsiteDomains({ id: byDomain[0].id, is_primary: true })
      return byDomain[0]
    }

    return self.createWebsiteDomains({
      domain,
      is_primary: true,
      website_id: websiteId,
    })
  }
}

export default WebsiteService;
