import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** A dedicated store can make its own task templates over the link, once per reference. */
export class Migration20261228171000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_production_job" drop constraint if exists "link_production_job_kind_check";`);
    this.addSql(`alter table if exists "link_production_job" add constraint "link_production_job_kind_check" check ("kind" in ('design', 'estimate_request', 'quality_check', 'task_template'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_production_job" drop constraint if exists "link_production_job_kind_check";`);
    this.addSql(`alter table if exists "link_production_job" add constraint "link_production_job_kind_check" check ("kind" in ('design', 'estimate_request', 'quality_check'));`);
  }

}
