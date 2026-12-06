import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2753 QC — a failed check on a maker's work: the decision history (rework
 * tries, money back, partial credit) and the maker's open rework task.
 * New table + one nullable column; no existing row changes meaning.
 *
 * Hand-written idempotent DDL, like the module's other migrations.
 */
export class Migration20261205200000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "rework_task_id" text null;`);
    this.addSql(`create table if not exists "inventory_purchase_bill_job_check" ("id" text not null, "result" text check ("result" in ('passed', 'failed')) not null, "outcome" text check ("outcome" in ('rework', 'money_back', 'partial_credit')) null, "credit_amount" numeric null, "raw_credit_amount" jsonb null, "notes" text null, "photos" jsonb null, "task_id" text null, "decided_by" text null, "decided_by_type" text check ("decided_by_type" in ('partner', 'admin')) not null, "job_id" text not null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_purchase_bill_job_check_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_job_check_job_id" ON "inventory_purchase_bill_job_check" ("job_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_job_check_deleted_at" ON "inventory_purchase_bill_job_check" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" drop constraint if exists "inventory_purchase_bill_job_check_job_id_foreign";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" add constraint "inventory_purchase_bill_job_check_job_id_foreign" foreign key ("job_id") references "inventory_purchase_bill_job" ("id") on update cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "inventory_purchase_bill_job_check" cascade;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "rework_task_id";`);
  }
}
