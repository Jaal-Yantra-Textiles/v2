import { Migration } from "@mikro-orm/migrations";

/** #3062 slice 4 — a dedicated store's mirror of the production jobs it runs on JYT. Additive, re-runnable. */
export class Migration20261228124500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "network_production_job" ("id" text not null, "reference_id" text not null, "design_id" text null, "request_id" text null, "state" text null, "state_changed_at" timestamptz null, "job_id" text null, "bill_id" text null, "maker_run_id" text null, "maker_name" text null, "order_id" text null, "buyer_told_in_production_at" timestamptz null, "synced_at" timestamptz null, "last_error" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "network_production_job_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_network_production_job_reference_id_unique" ON "network_production_job" ("reference_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_network_production_job_order_id" ON "network_production_job" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_network_production_job_deleted_at" ON "network_production_job" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "network_production_job" cascade;`);
  }

}
