import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** #343 — PayU payments JYT starts for a partner's dedicated instance. Additive, re-runnable. */
export class Migration20261225150000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "link_payment" ("id" text not null, "partner_id" text not null, "instance_audience" text not null, "txnid" text not null, "reference" text not null, "amount" numeric not null, "raw_amount" jsonb not null, "currency_code" text not null default 'inr', "merchant" text check ("merchant" in ('partner', 'jyt')) not null, "partner_payment_config_id" text null, "mode" text not null default 'test', "status" text check ("status" in ('pending', 'captured', 'failed')) not null default 'pending', "mihpayid" text null, "verified_amount" numeric null, "raw_verified_amount" jsonb null, "verified_at" timestamptz null, "refunds" jsonb null, "last_notified_at" timestamptz null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_payment_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_link_payment_txnid_unique" ON "link_payment" ("txnid") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_payment_partner_id" ON "link_payment" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_payment_deleted_at" ON "link_payment" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "link_payment" cascade;`);
  }

}
