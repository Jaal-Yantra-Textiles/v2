import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * A sample that failed the producer's check: the maker is asked first whether
 * it is their mistake (founder, 2026-12-31). Existing jobs and checks stay as
 * they are.
 */
export class Migration20261231212000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "fault_check_id" text null, add column if not exists "fault_told_at" timestamptz null, add column if not exists "fault_with_jyt_at" timestamptz null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" add column if not exists "fault_answer" text null, add column if not exists "fault_answer_note" text null, add column if not exists "fault_answered_at" timestamptz null, add column if not exists "fault_decision" text null, add column if not exists "fault_decision_reason" text null, add column if not exists "fault_decided_by" text null, add column if not exists "fault_decided_at" timestamptz null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" drop constraint if exists "inventory_purchase_bill_job_check_outcome_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" add constraint "inventory_purchase_bill_job_check_outcome_check" check ("outcome" in ('rework', 'money_back', 'partial_credit', 'asked_maker'));`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" drop constraint if exists "inventory_purchase_bill_job_check_fault_answer_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" add constraint "inventory_purchase_bill_job_check_fault_answer_check" check ("fault_answer" in ('agreed', 'disagreed', 'no_answer'));`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" drop constraint if exists "inventory_purchase_bill_job_check_fault_decision_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" add constraint "inventory_purchase_bill_job_check_fault_decision_check" check ("fault_decision" in ('maker', 'not_maker'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "fault_check_id", drop column if exists "fault_told_at", drop column if exists "fault_with_jyt_at";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" drop column if exists "fault_answer", drop column if exists "fault_answer_note", drop column if exists "fault_answered_at", drop column if exists "fault_decision", drop column if exists "fault_decision_reason", drop column if exists "fault_decided_by", drop column if exists "fault_decided_at";`);
  }
}
