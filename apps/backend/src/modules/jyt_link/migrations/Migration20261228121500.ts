import { Migration } from "@mikro-orm/migrations";

/** #3062 slice 4 — writes an instance made through /link/production. Additive, re-runnable. */
export class Migration20261228121500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "link_production_job" ("id" text not null, "partner_id" text not null, "kind" text check ("kind" in ('design', 'estimate_request', 'quality_check')) not null, "reference_id" text not null, "design_id" text null, "inquiry_id" text null, "result" jsonb null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_production_job_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_production_job_partner_id" ON "link_production_job" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_link_production_job_partner_kind_ref_unique" ON "link_production_job" ("partner_id", "kind", "reference_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_production_job_deleted_at" ON "link_production_job" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "link_production_job" cascade;`);
  }

}
