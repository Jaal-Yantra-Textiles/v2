import { Migration } from "@mikro-orm/migrations";

/** #3062 — JYT referral codes for a dedicated store, and the code a sale arrived with. Additive, re-runnable. */
export class Migration20261227100000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "link_referral" ("id" text not null, "partner_id" text not null, "code" text not null, "label" text not null, "created_by" text null, "revoked_at" timestamptz null, "revoked_by" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_referral_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_referral_partner_id" ON "link_referral" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_link_referral_code_unique" ON "link_referral" ("code") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_referral_deleted_at" ON "link_referral" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "link_payment" add column if not exists "jyt_ref" text null;`);
    this.addSql(`alter table if exists "link_maker_order" add column if not exists "cod_jyt_ref" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_maker_order" drop column if exists "cod_jyt_ref";`);
    this.addSql(`alter table if exists "link_payment" drop column if exists "jyt_ref";`);
    this.addSql(`drop table if exists "link_referral" cascade;`);
  }

}
