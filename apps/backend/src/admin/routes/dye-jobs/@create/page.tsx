import { zodResolver } from "@hookform/resolvers/zod"
import { Button, Heading, Input, Select, Text, Textarea, toast } from "@medusajs/ui"
import { z } from "@medusajs/framework/zod"
import { useMemo, useState } from "react"
import { useForm } from "react-hook-form"

import { Form } from "../../../components/common/form"
import { Combobox } from "../../../components/inputs/combobox/combobox"
import { RouteFocusModal } from "../../../components/modal/route-focus-modal"
import { useRouteModal } from "../../../components/modal/use-route-modal"
import { KeyboundForm } from "../../../components/utilitites/key-bound-form"
import { useCreateDyeJobDraft } from "../../../hooks/api/dye-jobs"
import { useInventoryItem, useInventoryItems } from "../../../hooks/api/raw-materials"
import { useAllStockLocations } from "../../../hooks/api/stock_location"

const schema = z.object({
  input_inventory_item_id: z.string().min(1, "Pick the fabric"),
  from_location_id: z.string().min(1, "Where is the fabric now?"),
  metres: z.number({ message: "Enter the metres" }).positive("Must be more than 0"),
  notes: z.string().max(2000).optional(),
})

type FormValues = z.infer<typeof schema>

/**
 * /dye-jobs/create (#2766), step one: the fabric, where it is and how much.
 * Saved as a draft: nothing moves and no dyer is told. The dyer, colour and
 * pay are chosen on the job page, where "Send to dyer" hands it over.
 */
const CreateDyeJobDraftForm = () => {
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useCreateDyeJobDraft()
  const [fabricSearch, setFabricSearch] = useState("")

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      input_inventory_item_id: "",
      from_location_id: "",
      metres: undefined as unknown as number,
      notes: "",
    },
  })

  const fabricId = form.watch("input_inventory_item_id")
  const fromId = form.watch("from_location_id")

  // Server-side search: the catalogue is too large to load whole.
  const { inventory_items: fabrics = [], isLoading: fabricsLoading } = useInventoryItems({
    q: fabricSearch || undefined,
    limit: 30,
  } as any)
  const { stock_locations: locations = [] } = useAllStockLocations()

  // Where the picked fabric actually is, so "From" is a real choice.
  const { inventory_item: picked } = useInventoryItem(
    fabricId,
    { fields: "id,title,sku,*location_levels" },
    { enabled: !!fabricId }
  )

  const fabricOptions = useMemo(
    () =>
      (fabrics as any[]).map((i) => ({
        value: i.id,
        label: [i.title, i.sku].filter(Boolean).join(" · ") || i.id,
      })),
    [fabrics]
  )
  const levels: Array<{ location_id: string; available: number }> = useMemo(
    () =>
      (((picked as any)?.location_levels ?? []) as any[]).map((lv) => ({
        location_id: lv.location_id,
        available: Number(lv.available_quantity ?? lv.stocked_quantity ?? 0),
      })),
    [picked]
  )
  const locationName = (id: string) => (locations as any[]).find((l) => l.id === id)?.name || id
  const availableAtFrom = levels.find((l) => l.location_id === fromId)?.available

  const onSubmit = form.handleSubmit(async (data) => {
    try {
      const { dye_job } = await mutateAsync({
        input_inventory_item_id: data.input_inventory_item_id,
        from_location_id: data.from_location_id,
        metres: Number(data.metres),
        notes: data.notes?.trim() || undefined,
      })
      toast.success("Draft saved. Now choose the dyer, the colour and the pay.")
      handleSuccess(`/dye-jobs/${dye_job.production_run_id}`)
    } catch (e: any) {
      toast.error(e?.message || "Could not save the draft")
    }
  })

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={onSubmit} className="flex h-full flex-col overflow-hidden">
        <RouteFocusModal.Header>
          <div className="flex items-center justify-end gap-x-2">
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary" disabled={isPending}>
                Cancel
              </Button>
            </RouteFocusModal.Close>
            <Button size="small" type="submit" isLoading={isPending}>
              Save draft
            </Button>
          </div>
        </RouteFocusModal.Header>
        <RouteFocusModal.Body className="flex flex-col items-center overflow-y-auto p-16">
          <div className="flex w-full max-w-[720px] flex-col gap-y-8">
            <div>
              <Text size="small" className="text-ui-fg-muted">
                Step 1 of 2
              </Text>
              <Heading>Which fabric is going to be dyed?</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                Saved as a draft. Nothing moves and no dyer is told until you choose the dyer, the colour and the pay
                on the next screen and press Send.
              </Text>
            </div>

            <Form.Field
              control={form.control}
              name="input_inventory_item_id"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label>Fabric</Form.Label>
                  <Form.Control>
                    <Combobox
                      value={field.value || ""}
                      onChange={(v) => {
                        field.onChange((v as string) ?? "")
                        form.setValue("from_location_id", "")
                      }}
                      searchValue={fabricSearch}
                      onSearchValueChange={setFabricSearch}
                      options={fabricOptions}
                      allowClear
                      placeholder="Search undyed fabric…"
                      noResultsPlaceholder={fabricsLoading ? "Searching…" : "No matching fabric"}
                    />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Form.Field
                control={form.control}
                name="from_location_id"
                render={({ field: { value, onChange, ref: _ref, ...rest } }) => (
                  <Form.Item>
                    <Form.Label>From</Form.Label>
                    <Form.Control>
                      <Select value={value} onValueChange={onChange} disabled={!fabricId} {...rest}>
                        <Select.Trigger>
                          <Select.Value placeholder={fabricId ? "Where it is now" : "Pick the fabric first"} />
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
                name="metres"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>Metres to send</Form.Label>
                    <Form.Control>
                      <Input
                        type="number"
                        step="any"
                        min="0"
                        {...field}
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value === "" ? undefined : Number(e.target.value))}
                      />
                    </Form.Control>
                    {availableAtFrom !== undefined && (
                      <Form.Hint>
                        {availableAtFrom} available at {locationName(fromId)}
                      </Form.Hint>
                    )}
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />
            </div>
            <Form.Field
              control={form.control}
              name="notes"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label optional>Note for the job</Form.Label>
                  <Form.Control>
                    <Textarea rows={2} {...field} />
                  </Form.Control>
                </Form.Item>
              )}
            />
          </div>
        </RouteFocusModal.Body>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}

const CreateDyeJobPage = () => (
  <RouteFocusModal>
    <CreateDyeJobDraftForm />
  </RouteFocusModal>
)

export default CreateDyeJobPage
