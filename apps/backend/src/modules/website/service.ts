import { Context } from "@medusajs/framework/types";
import {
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

class WebsiteService extends MedusaService({
  Website,
  WebsiteDomain,
  Page,
  Block,
  SubscriptionSendLog,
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
