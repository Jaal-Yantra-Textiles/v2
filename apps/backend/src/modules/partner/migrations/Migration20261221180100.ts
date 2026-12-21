import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2990 — a trusted partner attaches JYT's material without paying first.
 * `materials_on_account` is the switch (off for everyone), and
 * `materials_on_account_limit` the most they may owe on account at once
 * (null = no limit decided, so on-account is refused).
 *
 * HAND-WRITTEN like the module's other recent migrations (its snapshot is
 * stale, so `db:generate` would emit unrelated changes).
 */
export class Migration20261221180100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner" add column if not exists "materials_on_account" boolean not null default false;`);
    this.addSql(`alter table if exists "partner" add column if not exists "materials_on_account_limit" numeric null;`);
    this.addSql(`alter table if exists "partner" add column if not exists "raw_materials_on_account_limit" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner" drop column if exists "raw_materials_on_account_limit";`);
    this.addSql(`alter table if exists "partner" drop column if exists "materials_on_account_limit";`);
    this.addSql(`alter table if exists "partner" drop column if exists "materials_on_account";`);
  }
}
