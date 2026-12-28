import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Founder 2026-12-28 — the producer chooses how a transit loss makes them
 * whole: `credit` toward their next production, or a `replacement` job for
 * the lost pieces. Either way at JYT's cost. Typed columns, never metadata.
 *
 * Rows recorded before this carry no producer: it is filled from the run the
 * pieces were shipped on (the estimate run's `metadata.producer_partner_id`,
 * else the partner of its parent run when that is not the maker).
 */
export class Migration20261228235100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "transit_loss" add column if not exists "producer_partner_id" text null;`);
    this.addSql(`alter table if exists "transit_loss" add column if not exists "producer_choice" text check ("producer_choice" in ('credit', 'replacement')) null;`);
    this.addSql(`alter table if exists "transit_loss" add column if not exists "producer_choice_at" timestamptz null;`);
    this.addSql(`alter table if exists "transit_loss" add column if not exists "producer_choice_by" text null;`);
    this.addSql(`alter table if exists "transit_loss" add column if not exists "credit_amount" numeric null;`);
    this.addSql(`alter table if exists "transit_loss" add column if not exists "raw_credit_amount" jsonb null;`);
    this.addSql(`alter table if exists "transit_loss" add column if not exists "replacement_bill_id" text null;`);
    this.addSql(`alter table if exists "transit_loss" add column if not exists "replacement_job_id" text null;`);
    this.addSql(`alter table if exists "transit_loss" add column if not exists "choice_reminded_at" timestamptz null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_transit_loss_producer_partner_id" ON "transit_loss" ("producer_partner_id") WHERE deleted_at IS NULL;`);
    // Modules migrate in no fixed order: on a fresh database the runs table
    // may not exist yet (and then there are no old losses to fill either).
    this.addSql(`
      do $$ begin
        if to_regclass('public.production_runs') is not null then
          update "transit_loss" tl set "producer_partner_id" = coalesce(
            nullif(r."metadata"->>'producer_partner_id', ''),
            case when p."partner_id" is not null and p."partner_id" <> r."partner_id" then p."partner_id" end
          )
          from "production_runs" r
          left join "production_runs" p on p."id" = r."parent_run_id"
          where r."id" = tl."production_run_id" and tl."producer_partner_id" is null;
        end if;
      end $$;
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_transit_loss_producer_partner_id";`);
    for (const c of [
      "choice_reminded_at",
      "replacement_job_id",
      "replacement_bill_id",
      "raw_credit_amount",
      "credit_amount",
      "producer_choice_by",
      "producer_choice_at",
      "producer_choice",
      "producer_partner_id",
    ]) {
      this.addSql(`alter table if exists "transit_loss" drop column if exists "${c}";`);
    }
  }
}
