import InventoryOrderActivity from "../../../modules/inventory_orders/models/inventory-order-activity"

/**
 * Test helper: does `row` satisfy the `inventory_order_activity` model as the
 * DB will see it? Derived from the DML schema itself, so a column that turns
 * required later is checked without touching the tests.
 *
 * Mocked `createInventoryOrderActivities` accepted anything, which is how the
 * shipment writers shipped without `occurred_at` (a NOT NULL column) and every
 * row was refused on prod. Run captured rows through this.
 */
const IMPLICIT = new Set(["created_at", "updated_at", "deleted_at"])

export function activityRowProblems(row: Record<string, any>): string[] {
  const schema: Record<string, any> = (InventoryOrderActivity as any).schema
  const problems: string[] = []
  for (const [name, builder] of Object.entries(schema)) {
    const p = builder.parse(name)
    if (p.primaryKey || p.computed) continue
    // Timestamps every DML model gets; the ORM fills them.
    if (IMPLICIT.has(name)) continue
    const value = row[name]
    const required = !p.nullable && p.defaultValue === undefined
    if (required && (value === undefined || value === null)) {
      problems.push(`${name} is required`)
      continue
    }
    if (value == null) continue
    const enumValues: unknown[] | undefined = builder.choices ?? (p.dataType?.options as any)?.choices
    if (p.dataType?.name === "enum" && Array.isArray(enumValues) && !enumValues.includes(value)) {
      problems.push(`${name}=${JSON.stringify(value)} is not one of ${JSON.stringify(enumValues)}`)
    }
    if (p.dataType?.name === "dateTime" && !(value instanceof Date) && isNaN(new Date(value).getTime())) {
      problems.push(`${name} is not a date`)
    }
  }
  for (const key of Object.keys(row)) {
    if (!(key in schema)) problems.push(`${key} is not a column`)
  }
  return problems
}

export function expectValidActivityRow(row: Record<string, any>): void {
  expect({ kind: row?.kind, problems: activityRowProblems(row) }).toEqual({ kind: row?.kind, problems: [] })
}
