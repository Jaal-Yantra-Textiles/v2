import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Lets a flow hold the two new nodes: `producer_reminders` (the nightly
 * reminders to producers) and `partner_order_email` (the order email to a
 * partner). Without it the database refuses the node row.
 *
 * The list is every node type there is today plus these two: it can only
 * widen what was allowed.
 */
export class Migration20270101091000 extends Migration {
  private static readonly BEFORE = [
    "condition", "create_data", "read_data", "update_data", "delete_data",
    "bulk_update_data", "bulk_create_data", "bulk_http_request",
    "bulk_trigger_workflow", "http_request", "run_script", "send_email",
    "send_whatsapp", "notification", "transform", "trigger_workflow",
    "trigger_flow", "execute_code", "sleep", "log", "ai_extract",
    "ai_extract_platform", "ai_generate", "aggregate_product_analytics",
    "generate_partner_deeplink", "wait_for_event", "aggregate_data",
    "time_series", "cart_recovery_stats", "resolve_cart_recovery_urls",
    "marketing_daily_ideas_email", "partner_analytics_digest", "gmv_projection",
    "commission_projection", "ads_efficiency", "run_maintenance_job",
    "metric_sections",
  ]
  private static readonly NEW = ["producer_reminders", "partner_order_email"]

  private check(ops: string[]): string {
    return `alter table if exists "visual_flow_operation" add constraint "visual_flow_operation_operation_type_check" check("operation_type" in (${ops.map((o) => `'${o}'`).join(", ")}));`
  }

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "visual_flow_operation" drop constraint if exists "visual_flow_operation_operation_type_check";`)
    this.addSql(this.check([...Migration20270101091000.BEFORE, ...Migration20270101091000.NEW]))
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "visual_flow_operation" drop constraint if exists "visual_flow_operation_operation_type_check";`)
    this.addSql(this.check(Migration20270101091000.BEFORE))
  }
}
