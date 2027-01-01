import { RadioGroup, Select, Text } from "@medusajs/ui"

import { Skeleton } from "../common/skeleton"
import type { DropMaker, DropPayload, DropWarehouse } from "../../hooks/api/partner-purchases"

/**
 * "Where should this go?": the buyer's own warehouse, a maker on the
 * design, or decided later. Only ids leave this component: the address is
 * looked up on the server from the warehouse record.
 */
export type DropValue = { to: DropPayload["to"]; warehouse_id: string; maker: string }

/** One maker job as a select value (a maker can have two open jobs). */
export const makerKey = (m: DropMaker) => `${m.maker_partner_id}|${m.run_id ?? ""}`

export const dropPayload = (v: DropValue, warehouses: DropWarehouse[]): DropPayload => {
  if (v.to === "later") return { to: "later" }
  if (v.to === "own_warehouse") {
    return warehouses.length > 1 && v.warehouse_id ? { to: "own_warehouse", warehouse_id: v.warehouse_id } : { to: "own_warehouse" }
  }
  const [maker_partner_id, run_id] = v.maker.split("|")
  return run_id ? { to: "maker", maker_partner_id, run_id } : { to: "maker", maker_partner_id }
}

/** Why this choice cannot be saved yet, or null. */
export const dropProblem = (v: DropValue, warehouses: DropWarehouse[], hasDesign: boolean): string | null => {
  if (v.to === "own_warehouse") {
    if (!warehouses.length) return "Add your delivery address first."
    if (warehouses.length > 1 && !v.warehouse_id) return "Choose which of your warehouses."
  }
  if (v.to === "maker" && !v.maker) return hasDesign ? "Choose the maker." : "Choose the design first."
  if (v.to === "later" && !hasDesign) return "Choose the design this fabric is for first."
  return null
}

export const DropPicker = ({
  value,
  onChange,
  warehouses,
  makers,
  hasDesign,
  isPending,
}: {
  value: DropValue
  onChange: (v: DropValue) => void
  warehouses: DropWarehouse[]
  makers: DropMaker[]
  hasDesign: boolean
  isPending?: boolean
}) => {
  if (isPending) {
    return (
      <div className="flex flex-col gap-y-3">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    )
  }
  const warehouseLabel = (w: DropWarehouse) => [w.name, w.city].filter(Boolean).join(", ") || "Warehouse"
  const noMakers = hasDesign && !makers.length

  return (
    <div className="flex flex-col gap-y-3">
      <RadioGroup
        className="flex flex-col gap-y-3"
        value={value.to}
        onValueChange={(to) => onChange({ ...value, to: to as DropValue["to"] })}
      >
        <RadioGroup.ChoiceBox
          value="own_warehouse"
          label="My warehouse"
          description={
            warehouses.length === 1 ? warehouseLabel(warehouses[0]) : warehouses.length ? "One of your own addresses" : "You have no delivery address yet"
          }
        />
        <RadioGroup.ChoiceBox
          value="maker"
          label="A maker on this design"
          description={
            !hasDesign
              ? "Choose the design first"
              : noMakers
                ? "No maker is working on this design yet"
                : "Straight to the maker. They count it in, and it is kept for your job."
          }
          disabled={!hasDesign || noMakers}
        />
        <RadioGroup.ChoiceBox
          value="later"
          label="I will decide later"
          description="We take the payment now and the supplier keeps it ready. They ship when you choose."
          disabled={!hasDesign}
        />
      </RadioGroup>

      {value.to === "own_warehouse" && warehouses.length > 1 ? (
        <Select value={value.warehouse_id || undefined} onValueChange={(warehouse_id) => onChange({ ...value, warehouse_id })}>
          <Select.Trigger aria-label="Which warehouse">
            <Select.Value placeholder="Choose a warehouse" />
          </Select.Trigger>
          <Select.Content>
            {warehouses.map((w) => (
              <Select.Item key={w.id} value={w.id}>{warehouseLabel(w)}</Select.Item>
            ))}
          </Select.Content>
        </Select>
      ) : null}

      {value.to === "maker" && makers.length ? (
        <Select value={value.maker || undefined} onValueChange={(maker) => onChange({ ...value, maker })}>
          <Select.Trigger aria-label="Which maker">
            <Select.Value placeholder="Choose a maker" />
          </Select.Trigger>
          <Select.Content>
            {makers.map((m) => (
              <Select.Item key={makerKey(m)} value={makerKey(m)}>
                {m.maker_name || "Maker"}
                {m.state === "not_started" ? " (job not started yet)" : ""}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      ) : null}

      {!hasDesign ? (
        <Text size="xsmall" className="text-ui-fg-subtle">
          Say which design this fabric is for to send it to a maker or decide later.
        </Text>
      ) : null}
    </div>
  )
}
