import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Claude for chosen partners: the cost ledger, who has it, and the limits. Additive. */
export class Migration20261229143000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "ai_model_call" ("id" text not null, "partner_id" text not null, "paid_by" text check ("paid_by" in ('jyt', 'partner')) not null, "platform_id" text null, "model" text not null, "feature" text not null, "status" text check ("status" in ('reserved', 'done', 'failed')) not null default 'reserved', "error_code" text null, "cost_micros" integer not null default 0, "requests" integer not null default 0, "input_tokens" integer not null default 0, "cache_write_tokens" integer not null default 0, "cache_read_tokens" integer not null default 0, "output_tokens" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "ai_model_call_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_ai_model_call_paid_by_created_at" ON "ai_model_call" ("paid_by", "created_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_ai_model_call_partner_id_created_at" ON "ai_model_call" ("partner_id", "created_at") WHERE deleted_at IS NULL;`)
    this.addSql(`create table if not exists "ai_partner_access" ("id" text not null, "partner_id" text not null, "enabled" boolean not null default false, "limit_micros" integer null, "last_notice" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "ai_partner_access_pkey" primary key ("id"));`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_ai_partner_access_partner_id_unique" ON "ai_partner_access" ("partner_id") WHERE deleted_at IS NULL;`)
    this.addSql(`create table if not exists "ai_budget" ("id" text not null, "total_micros" integer not null default 100000000, "partner_micros" integer not null default 45000000, "reset_day" integer not null default 1, "last_notice" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "ai_budget_pkey" primary key ("id"));`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "ai_budget" cascade;`)
    this.addSql(`drop table if exists "ai_partner_access" cascade;`)
    this.addSql(`drop table if exists "ai_model_call" cascade;`)
  }
}
