import { zodResolver } from "@hookform/resolvers/zod"
import { Button, Input, Select, Switch, Text, Textarea, toast } from "@medusajs/ui"
import { z } from "@medusajs/framework/zod"
import { useMemo, useState } from "react"
import { useForm } from "react-hook-form"

import { Form } from "../common/form"
import { Combobox } from "../inputs/combobox/combobox"
import { KeyboundForm } from "../utilitites/key-bound-form"
import { RouteDrawer } from "../modal/route-drawer/route-drawer"
import { useRouteModal } from "../modal/use-route-modal"
import { useLendMaterial } from "../../hooks/api/material-loans"
import { useInventoryItem, useInventoryItems } from "../../hooks/api/raw-materials"
import { useStockLocations } from "../../hooks/api/stock_location"

const schema = z
  .object({
    inventory_item_id: z.string().min(1, "Pick the material"),
    from_location_id: z.string().min(1, "Where is it now?"),
    to_location_id: z.string().min(1, "Where is it going?"),
    quantity: z.number({ message: "Enter a quantity" }).positive("Must be more than 0"),
    return_to_origin: z.boolean(),
    notes: z.string().optional(),
  })
  .refine((v) => v.from_location_id !== v.to_location_id, {
    path: ["to_location_id"],
    message: "Must differ from where it is now",
  })

type FormValues = z.infer<typeof schema>

type Props = {
  runId: string
  /** The run partner's own warehouse, when it can be resolved. */
  suggestedToLocationId: string | null
}

/**
 * Lend material to a run (#2719). Nothing moves here: the stock stays at the
 * origin until the partner's count is recorded with "Count in".
 */
export const LendMaterialForm = ({ runId, suggestedToLocationId }: Props) => {
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useLendMaterial(runId)
  const [search, setSearch] = useState("")

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      inventory_item_id: "",
      from_location_id: "",
      to_location_id: suggestedToLocationId ?? "",
      quantity: undefined as unknown as number,
      return_to_origin: true,
      notes: "",
    },
  })

  const itemId = form.watch("inventory_item_id")
  const fromId = form.watch("from_location_id")

  // Server-side search: the catalogue is too large to load whole.
  const { inventory_items: items = [], isLoading: itemsLoading } = useInventoryItems({
    q: search || undefined,
    limit: 30,
  } as any)
  const { stock_locations: locations = [] } = useStockLocations()

  // Where the picked material actually is, so "From" is a real choice.
  const { inventory_item: picked } = useInventoryItem(
    itemId,
    { fields: "id,title,sku,*location_levels" },
    { enabled: !!itemId }
  )

  const itemOptions = useMemo(
    () =>
      (items as any[]).map((i) => ({
        value: i.id,
        label: [i.title, i.sku].filter(Boolean).join(" · ") || i.id,
      })),
    [items]
  )

  const levels: Array<{ location_id: string; available: number }> = useMemo(
    () =>
      (((picked as any)?.location_levels ?? []) as any[]).map((lv) => ({
        location_id: lv.location_id,
        available: Number(lv.available_quantity ?? lv.stocked_quantity ?? 0),
      })),
    [picked]
  )

  const locationName = (id: string) =>
    (locations as any[]).find((l) => l.id === id)?.name || id

  const availableAtFrom = levels.find((l) => l.location_id === fromId)?.available

  const onSubmit = form.handleSubmit(async (data) => {
    try {
      await mutateAsync({
        inventory_item_id: data.inventory_item_id,
        from_location_id: data.from_location_id,
        to_location_id: data.to_location_id,
        quantity: Number(data.quantity),
        return_to_origin: data.return_to_origin,
        notes: data.notes?.trim() || undefined,
      })
      toast.success(
        `Lent to this run — count it in at ${locationName(data.to_location_id)} when it arrives`
      )
      handleSuccess()
    } catch (e: any) {
      toast.error(e?.message || "Could not lend the material")
    }
  })

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm onSubmit={onSubmit} className="flex flex-1 flex-col overflow-hidden">
        <RouteDrawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          <Form.Field
            control={form.control}
            name="inventory_item_id"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>Material</Form.Label>
                <Form.Control>
                  <Combobox
                    value={field.value || ""}
                    onChange={(v) => {
                      field.onChange((v as string) ?? "")
                      form.setValue("from_location_id", "")
                    }}
                    searchValue={search}
                    onSearchValueChange={setSearch}
                    options={itemOptions}
                    allowClear
                    placeholder="Search dye, cloth, tools…"
                    noResultsPlaceholder={itemsLoading ? "Searching…" : "No matching material"}
                  />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />

          <Form.Field
            control={form.control}
            name="from_location_id"
            render={({ field: { value, onChange, ref: _ref, ...rest } }) => (
              <Form.Item>
                <Form.Label>From</Form.Label>
                <Form.Control>
                  <Select value={value} onValueChange={onChange} disabled={!itemId} {...rest}>
                    <Select.Trigger>
                      <Select.Value
                        placeholder={itemId ? "Where it is now" : "Pick the material first"}
                      />
                    </Select.Trigger>
                    <Select.Content>
                      {levels.length === 0 ? (
                        <Select.Item value="__none" disabled>
                          Not stocked anywhere
                        </Select.Item>
                      ) : (
                        levels.map((lv) => (
                          <Select.Item key={lv.location_id} value={lv.location_id}>
                            {locationName(lv.location_id)} · {lv.available} available
                          </Select.Item>
                        ))
                      )}
                    </Select.Content>
                  </Select>
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />

          <Form.Field
            control={form.control}
            name="to_location_id"
            render={({ field: { value, onChange, ref: _ref, ...rest } }) => (
              <Form.Item>
                <Form.Label>To</Form.Label>
                <Form.Control>
                  <Select value={value} onValueChange={onChange} {...rest}>
                    <Select.Trigger>
                      <Select.Value placeholder="Where the run uses it" />
                    </Select.Trigger>
                    <Select.Content>
                      {(locations as any[]).map((l) => (
                        <Select.Item key={l.id} value={l.id}>
                          {l.name}
                          {l.id === suggestedToLocationId ? " (this run's partner)" : ""}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />

          <Form.Field
            control={form.control}
            name="quantity"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>Quantity</Form.Label>
                <Form.Control>
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    {...field}
                    value={field.value ?? ""}
                    onChange={(e) =>
                      field.onChange(e.target.value === "" ? undefined : Number(e.target.value))
                    }
                  />
                </Form.Control>
                {availableAtFrom !== undefined && (
                  <Form.Hint>{availableAtFrom} available at {locationName(fromId)}</Form.Hint>
                )}
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />

          <Form.Field
            control={form.control}
            name="return_to_origin"
            render={({ field: { value, onChange } }) => (
              <Form.Item>
                {/* Medusa's SwitchBox layout: switch first, in a bordered card. */}
                <div className="bg-ui-bg-component shadow-elevation-card-rest flex items-start gap-x-3 rounded-lg p-3">
                  <Form.Control>
                    <Switch className="shrink-0" checked={value} onCheckedChange={onChange} />
                  </Form.Control>
                  <div className="flex flex-col gap-y-1">
                    <Form.Label>Bring the leftover back</Form.Label>
                    <Form.Hint>
                      When the run is done, a return for whatever it did not use is
                      drafted automatically. Nothing moves until it is counted in at
                      home.
                    </Form.Hint>
                  </div>
                </div>
              </Form.Item>
            )}
          />

          <Form.Field
            control={form.control}
            name="notes"
            render={({ field }) => (
              <Form.Item>
                <Form.Label optional>Note</Form.Label>
                <Form.Control>
                  <Textarea rows={2} {...field} />
                </Form.Control>
              </Form.Item>
            )}
          />

          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            The stock stays at the origin until the partner's count is recorded.
          </Text>
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary" disabled={isPending}>
                Cancel
              </Button>
            </RouteDrawer.Close>
            <Button size="small" type="submit" isLoading={isPending}>
              Lend material
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
