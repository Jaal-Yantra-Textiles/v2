import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #3095 — pieces of a completed run that failed a quality check afterwards.
 * A new table; nothing existing changes.
 */
export class Migration20261227170000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "run_quality_failure" ("id" text not null, "production_run_id" text not null, "partner_id" text not null, "design_id" text null, "quantity" integer not null, "fault" text check ("fault" in ('maker', 'not_maker')) not null, "reason" text not null, "notes" text null, "photos" jsonb null, "recorded_by_type" text check ("recorded_by_type" in ('partner', 'admin')) not null, "recorded_by" text null, "status" text check ("status" in ('open', 'rework', 'reworked', 'deducted', 'waived')) not null default 'open', "rework_tries" integer not null default 0, "rework_task_id" text null, "rate" numeric not null, "amount" numeric not null, "currency_code" text not null default 'inr', "deducted_from_submission_id" text null, "deducted_from_held" numeric null, "credit_id" text null, "credited_amount" numeric null, "resolved_at" timestamptz null, "resolved_by" text null, "metadata" jsonb null, "raw_rate" jsonb not null, "raw_amount" jsonb not null, "raw_deducted_from_held" jsonb null, "raw_credited_amount" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "run_quality_failure_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_run_quality_failure_production_run_id" ON "run_quality_failure" ("production_run_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_run_quality_failure_rework_task_id" ON "run_quality_failure" ("rework_task_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_run_quality_failure_deleted_at" ON "run_quality_failure" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "run_quality_failure" cascade;`);
  }
}
