import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A retry key on a store credit grant: giving twice with the same key (a
 * dropped connection, a double click) returns the first grant instead of
 * creating a second one.
 */
export class Migration20261224101500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "store_credit_grant" add column if not exists "idempotency_key" text null;`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_store_credit_grant_idempotency_key_unique" ` +
        `ON "store_credit_grant" ("idempotency_key") WHERE idempotency_key IS NOT NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_store_credit_grant_idempotency_key_unique";`)
    this.addSql(`alter table if exists "store_credit_grant" drop column if exists "idempotency_key";`)
  }
}
