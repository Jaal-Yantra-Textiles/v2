import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2753 S2e — a maker's job (an accepted estimate) billed on a producer's
 * purchase bill, so the deposit is paid before the maker gets the job.
 *
 * - `inventory_purchase_bill_job`: new table only.
 * - `inventory_purchase_bill_adjustment`: a `maker_declined` credit reason and
 *   the job it is for. The reason check is widened, never narrowed: every
 *   existing row stays valid.
 *
 * Hand-written idempotent DDL, like the module's other migrations.
 */
export class Migration20261205090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "inventory_purchase_bill_job" ("id" text not null, "design_id" text not null, "design_inquiry_id" text not null, "design_inquiry_response_id" text not null, "maker_partner_id" text not null, "quantity" integer not null, "amount" numeric not null, "raw_amount" jsonb not null, "status" text check ("status" in ('awaiting_payment', 'sent', 'cancelled')) not null default 'awaiting_payment', "production_run_id" text null, "bill_id" text not null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_purchase_bill_job_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_job_bill_id" ON "inventory_purchase_bill_job" ("bill_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_job_deleted_at" ON "inventory_purchase_bill_job" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_job_response" ON "inventory_purchase_bill_job" ("design_inquiry_response_id") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop constraint if exists "inventory_purchase_bill_job_bill_id_foreign";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add constraint "inventory_purchase_bill_job_bill_id_foreign" foreign key ("bill_id") references "inventory_purchase_bill" ("id") on update cascade;`);

    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add column if not exists "purchase_bill_job_id" text null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_reason_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_reason_check" check ("reason" in ('partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund', 'maker_declined'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_reason_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_reason_check" check ("reason" in ('partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund'));`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop column if exists "purchase_bill_job_id";`);
    this.addSql(`drop table if exists "inventory_purchase_bill_job" cascade;`);
  }
}
