import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Monthly partner bills + billing offers (#2732).
 *
 * Hand-rolled like the module's earlier migrations (no MikroORM snapshot).
 * Money columns are bigNumber, so each carries its `raw_` jsonb sidecar.
 */
export class Migration20261209160000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "partner_bill" ("id" text not null, "partner_id" text not null, "period_start" timestamptz not null, "period_end" timestamptz not null, "currency_code" text not null default 'inr', "status" text check ("status" in ('open', 'paid', 'void')) not null default 'open', "plan_amount" numeric not null, "raw_plan_amount" jsonb not null, "fees_amount" numeric not null, "raw_fees_amount" jsonb not null, "discount_amount" numeric not null, "raw_discount_amount" jsonb not null, "deducted_amount" numeric not null, "raw_deducted_amount" jsonb not null, "amount_due" numeric not null, "raw_amount_due" jsonb not null, "lines" jsonb not null, "subscription_id" text null, "credit_id" text null, "payment_url" text null, "payment_reference" text null, "sent_at" timestamptz null, "paid_at" timestamptz null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "partner_bill_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_bill_deleted_at" ON "partner_bill" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_bill_partner_id" ON "partner_bill" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_partner_bill_partner_id_period_start_unique" ON "partner_bill" ("partner_id", "period_start") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "partner_billing_offer" ("id" text not null, "partner_id" text not null, "kind" text check ("kind" in ('free_plan_months', 'fees_percent_off', 'fixed_off')) not null, "value" integer not null, "remaining" integer null, "status" text check ("status" in ('active', 'used', 'cancelled')) not null default 'active', "reason" text not null, "source" text not null default 'admin', "expires_at" timestamptz null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "partner_billing_offer_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_billing_offer_deleted_at" ON "partner_billing_offer" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_billing_offer_partner_id" ON "partner_billing_offer" ("partner_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "partner_billing_offer" cascade;`);
    this.addSql(`drop table if exists "partner_bill" cascade;`);
  }

}
