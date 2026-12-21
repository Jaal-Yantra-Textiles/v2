import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Partner MCP over OAuth (#2937): an authorization is now FOR a resource.
 *
 * `resource` ("admin" | "partner") and `partner_id` on the code and on the
 * token. Every existing row is an admin authorization, which is what the
 * default says, so nothing already issued changes meaning.
 *
 * Idempotent (`if not exists`) — a re-run is a no-op.
 */
export class Migration20261221192937 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "mcp_oauth_grant" add column if not exists "resource" text not null default 'admin';`);
    this.addSql(`alter table if exists "mcp_oauth_grant" add column if not exists "partner_id" text null;`);
    this.addSql(`alter table if exists "mcp_oauth_token" add column if not exists "resource" text not null default 'admin';`);
    this.addSql(`alter table if exists "mcp_oauth_token" add column if not exists "partner_id" text null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_mcp_oauth_token_partner_id" ON "mcp_oauth_token" ("partner_id") WHERE partner_id IS NOT NULL AND deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_mcp_oauth_token_partner_id";`);
    this.addSql(`alter table if exists "mcp_oauth_token" drop column if exists "partner_id";`);
    this.addSql(`alter table if exists "mcp_oauth_token" drop column if exists "resource";`);
    this.addSql(`alter table if exists "mcp_oauth_grant" drop column if exists "partner_id";`);
    this.addSql(`alter table if exists "mcp_oauth_grant" drop column if exists "resource";`);
  }

}
