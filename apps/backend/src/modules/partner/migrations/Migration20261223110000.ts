import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Partner "last seen": when a login last used the partner API, and from which
 * app. `last_login` already exists on this table; nothing wrote it until now.
 *
 * Both columns are nullable with no default: null means "not seen since
 * tracking began", so no backfill.
 *
 * HAND-WRITTEN like the module's other recent migrations.
 */
export class Migration20261223110000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_admin" add column if not exists "last_active_at" timestamptz null;`);
    this.addSql(`alter table if exists "partner_admin" add column if not exists "last_active_client" text check ("last_active_client" in ('web', 'android', 'ios')) null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_admin" drop column if exists "last_active_client";`);
    this.addSql(`alter table if exists "partner_admin" drop column if exists "last_active_at";`);
  }
}
