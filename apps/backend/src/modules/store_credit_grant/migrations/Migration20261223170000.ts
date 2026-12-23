import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Scoped store credit: the grant (who, how much, which store, who pays) and
 * the redemption (what was spent on which order, and what JYT owes a partner
 * for it). Money columns are `numeric` plus a `raw_*` jsonb sidecar.
 */
export class Migration20261223170000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "store_credit_grant" (` +
        `"id" text not null, ` +
        `"customer_id" text not null, ` +
        `"customer_email" text not null, ` +
        `"currency_code" text not null, ` +
        `"amount" numeric not null, ` +
        `"scope" text check ("scope" in ('network', 'partner')) not null, ` +
        `"partner_id" text null, ` +
        `"funded_by" text check ("funded_by" in ('jyt', 'partner')) not null, ` +
        `"account_id" text not null, ` +
        `"note" text null, ` +
        `"created_by" text null, ` +
        `"created_by_type" text check ("created_by_type" in ('admin', 'partner')) not null default 'admin', ` +
        `"expires_at" timestamptz null, ` +
        `"voided_at" timestamptz null, ` +
        `"voided_by" text null, ` +
        `"void_reason" text null, ` +
        `"voided_amount" numeric null, ` +
        `"email_sent_at" timestamptz null, ` +
        `"raw_amount" jsonb not null, ` +
        `"raw_voided_amount" jsonb null, ` +
        `"created_at" timestamptz not null default now(), ` +
        `"updated_at" timestamptz not null default now(), ` +
        `"deleted_at" timestamptz null, ` +
        `constraint "store_credit_grant_pkey" primary key ("id"), ` +
        // The scope and who pays for it can never disagree.
        `constraint "store_credit_grant_scope_funder_check" check (` +
        `("scope" = 'network' and "partner_id" is null and "funded_by" = 'jyt') or ` +
        `("scope" = 'partner' and "partner_id" is not null and "funded_by" = 'partner')));`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_store_credit_grant_account_id_unique" ON "store_credit_grant" ("account_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_store_credit_grant_customer_id" ON "store_credit_grant" ("customer_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_store_credit_grant_customer_email" ON "store_credit_grant" ("customer_email") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_store_credit_grant_partner_id" ON "store_credit_grant" ("partner_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_store_credit_grant_deleted_at" ON "store_credit_grant" ("deleted_at") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "store_credit_redemption" (` +
        `"id" text not null, ` +
        `"grant_id" text not null, ` +
        `"order_id" text not null, ` +
        `"cart_id" text null, ` +
        `"customer_id" text null, ` +
        `"currency_code" text not null, ` +
        `"amount" numeric not null, ` +
        `"scope" text check ("scope" in ('network', 'partner')) not null, ` +
        `"funded_by" text check ("funded_by" in ('jyt', 'partner')) not null, ` +
        `"grant_partner_id" text null, ` +
        `"store_partner_id" text null, ` +
        `"collected_by" text check ("collected_by" in ('jyt', 'seller')) not null default 'jyt', ` +
        `"jyt_owes_partner_amount" numeric not null, ` +
        `"restored_amount" numeric null, ` +
        `"restored_at" timestamptz null, ` +
        `"raw_amount" jsonb not null, ` +
        `"raw_jyt_owes_partner_amount" jsonb not null, ` +
        `"raw_restored_amount" jsonb null, ` +
        `"created_at" timestamptz not null default now(), ` +
        `"updated_at" timestamptz not null default now(), ` +
        `"deleted_at" timestamptz null, ` +
        `constraint "store_credit_redemption_pkey" primary key ("id"));`
    )
    // One row per grant per order: `order.placed` can fire twice.
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_store_credit_redemption_order_id_grant_id_unique" ON "store_credit_redemption" ("order_id", "grant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_store_credit_redemption_grant_id" ON "store_credit_redemption" ("grant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_store_credit_redemption_store_partner_id" ON "store_credit_redemption" ("store_partner_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_store_credit_redemption_deleted_at" ON "store_credit_redemption" ("deleted_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "store_credit_redemption" cascade;`)
    this.addSql(`drop table if exists "store_credit_grant" cascade;`)
  }
}
