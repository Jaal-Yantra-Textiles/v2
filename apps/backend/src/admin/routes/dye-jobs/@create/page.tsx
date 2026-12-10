import { zodResolver } from "@hookform/resolvers/zod"
import { Button, Heading, Input, Select, Switch, Text, Textarea, toast } from "@medusajs/ui"
import { z } from "@medusajs/framework/zod"
import { useMemo, useState } from "react"
import { useForm } from "react-hook-form"

import { Form } from "../../../components/common/form"
import { Combobox } from "../../../components/inputs/combobox/combobox"
import { RouteFocusModal } from "../../../components/modal/route-focus-modal"
import { useRouteModal } from "../../../components/modal/use-route-modal"
import { KeyboundForm } from "../../../components/utilitites/key-bound-form"
import { useCreateDyeJob } from "../../../hooks/api/dye-jobs"
import { usePartners } from "../../../hooks/api/partners"
import { useInventoryItem, useInventoryItems } from "../../../hooks/api/raw-materials"
import { useStockLocations } from "../../../hooks/api/stock_location"
import { formatInr } from "../_components/dye-job-badges"

const money = z.number({ message: "Enter an amount (0 if none)" }).min(0, "Cannot be negative")

const schema = z
  .object({
    input_inventory_item_id: z.string().min(1, "Pick the fabric"),
    from_location_id: z.string().min(1, "Where is the fabric now?"),
    metres: z.number({ message: "Enter the metres" }).positive("Must be more than 0"),
    dyer_partner_id: z.string().min(1, "Pick the dyer"),
    target_color: z.string().trim().min(1, "Name the colour"),
    rate_per_m: money,
    batch_fee: money,
    return_to_origin: z.boolean(),
    output_inventory_item_id: z.string().optional(),
    notes: z.string().max(2000).optional(),
  })
  // Same rule as the API: the dyer must be paid something.
  .refine((v) => v.rate_per_m * v.metres + v.batch_fee > 0, {
    path: ["rate_per_m"],
    message: "Enter a rate per metre, a batch fee, or both",
  })

type FormValues = z.infer<typeof schema>

const numberField = (field: any) => ({
  ...field,
  value: field.value ?? "",
  onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
    field.onChange(e.target.value === "" ? undefined : Number(e.target.value)),
})

/**
 * /dye-jobs/create (#2766). Creating the job hands the fabric to the dyer as a
 * production run and drafts the trip out; nothing moves until the dyer counts
 * it in. The dyed colour is found (or added) in the fabric's colour group.
 */
const CreateDyeJobForm = () => {
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useCreateDyeJob()
  const [fabricSearch, setFabricSearch] = useState("")
  const [outputSearch, setOutputSearch] = useState("")
  const [dyerSearch, setDyerSearch] = useState("")

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      input_inventory_item_id: "",
      from_location_id: "",
      metres: undefined as unknown as number,
      dyer_partner_id: "",
      target_color: "",
      rate_per_m: undefined as unknown as number,
      batch_fee: 0,
      return_to_origin: true,
      output_inventory_item_id: "",
      notes: "",
    },
  })

  const fabricId = form.watch("input_inventory_item_id")
  const fromId = form.watch("from_location_id")
  const [metres, rate, fee] = form.watch(["metres", "rate_per_m", "batch_fee"])
  const pay = (Number(rate) || 0) * (Number(metres) || 0) + (Number(fee) || 0)

  // Server-side search: the catalogue is too large to load whole.
  const { inventory_items: fabrics = [], isLoading: fabricsLoading } = useInventoryItems({
    q: fabricSearch || undefined,
    limit: 30,
  } as any)
  const { inventory_items: outputs = [], isLoading: outputsLoading } = useInventoryItems({
    q: outputSearch || undefined,
    limit: 30,
  } as any)
  const { partners = [], isLoading: dyersLoading } = usePartners({ q: dyerSearch || undefined, limit: 30 })
  const { stock_locations: locations = [] } = useStockLocations()

  // Where the picked fabric actually is, so "From" is a real choice.
  const { inventory_item: picked } = useInventoryItem(
    fabricId,
    { fields: "id,title,sku,*location_levels" },
    { enabled: !!fabricId }
  )

  const toOption = (i: any) => ({ value: i.id, label: [i.title, i.sku].filter(Boolean).join(" · ") || i.id })
  const fabricOptions = useMemo(() => (fabrics as any[]).map(toOption), [fabrics])
  const outputOptions = useMemo(() => (outputs as any[]).map(toOption), [outputs])
  const dyerOptions = useMemo(
    () => (partners as any[]).map((p) => ({ value: p.id, label: p.name || p.handle || p.id })),
    [partners]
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
        dyer_partner_id: data.dyer_partner_id,
        target_color: data.target_color.trim(),
        rate_per_m: Number(data.rate_per_m),
        batch_fee: Number(data.batch_fee),
        return_to_origin: data.return_to_origin,
        output_inventory_item_id: data.output_inventory_item_id || undefined,
        notes: data.notes?.trim() || undefined,
      })
      toast.success(
        dye_job?.output_created
          ? `Sent. "${data.target_color.trim()}" was added to the fabric's colours.`
          : "Sent. The dyer counts the fabric in when it arrives."
      )
      handleSuccess(dye_job?.production_run_id ? `/dye-jobs/${dye_job.production_run_id}` : "/dye-jobs")
    } catch (e: any) {
      // The API's messages are written for staff ("The fabric is already at the dyer's unit…").
      toast.error(e?.message || "Could not send the fabric")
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
              Send to dyer
            </Button>
          </div>
        </RouteFocusModal.Header>
        <RouteFocusModal.Body className="flex flex-col items-center overflow-y-auto p-16">
          <div className="flex w-full max-w-[720px] flex-col gap-y-8">
            <div>
              <Heading>Send fabric to a dyer</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                Nothing moves until the dyer counts the fabric in. When they finish, the undyed metres are swapped
                for the dyed colour and the trip home is drafted.
              </Text>
            </div>

            <div className="flex flex-col gap-y-4">
              <Text size="small" leading="compact" weight="plus">
                The fabric
              </Text>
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
                        <Input type="number" step="any" min="0" {...numberField(field)} />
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
            </div>

            <div className="flex flex-col gap-y-4">
              <Text size="small" leading="compact" weight="plus">
                The dyer and the colour
              </Text>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Form.Field
                  control={form.control}
                  name="dyer_partner_id"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>Dyer</Form.Label>
                      <Form.Control>
                        <Combobox
                          value={field.value || ""}
                          onChange={(v) => field.onChange((v as string) ?? "")}
                          searchValue={dyerSearch}
                          onSearchValueChange={setDyerSearch}
                          options={dyerOptions}
                          allowClear
                          placeholder="Search partners…"
                          noResultsPlaceholder={dyersLoading ? "Searching…" : "No matching partner"}
                        />
                      </Form.Control>
                      <Form.Hint>The fabric goes to this partner's own warehouse.</Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="target_color"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>Dye it to</Form.Label>
                      <Form.Control>
                        <Input placeholder="e.g. Indigo" {...field} />
                      </Form.Control>
                      <Form.Hint>Matched to an existing colour in the fabric's group, or added to it.</Form.Hint>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              </div>
              <Form.Field
                control={form.control}
                name="output_inventory_item_id"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label optional>Dyed item</Form.Label>
                    <Form.Control>
                      <Combobox
                        value={field.value || ""}
                        onChange={(v) => field.onChange((v as string) ?? "")}
                        searchValue={outputSearch}
                        onSearchValueChange={setOutputSearch}
                        options={outputOptions}
                        allowClear
                        placeholder="Leave empty unless the fabric has no colour group"
                        noResultsPlaceholder={outputsLoading ? "Searching…" : "No matching item"}
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />
            </div>

            <div className="flex flex-col gap-y-4">
              <Text size="small" leading="compact" weight="plus">
                The dyer's pay
              </Text>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Form.Field
                  control={form.control}
                  name="rate_per_m"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>Rate per metre (₹)</Form.Label>
                      <Form.Control>
                        <Input type="number" step="any" min="0" {...numberField(field)} />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="batch_fee"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>Batch fee (₹)</Form.Label>
                      <Form.Control>
                        <Input type="number" step="any" min="0" {...numberField(field)} />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              </div>
              <div className="bg-ui-bg-subtle flex items-center justify-between rounded-lg px-4 py-3">
                <Text size="small" className="text-ui-fg-subtle">
                  Paid on metres sent, after the dyed fabric passes the check
                </Text>
                <Text size="small" weight="plus">
                  {formatInr(Math.round(pay * 100) / 100)}
                </Text>
              </div>
            </div>

            <Form.Field
              control={form.control}
              name="return_to_origin"
              render={({ field: { value, onChange } }) => (
                <Form.Item>
                  <div className="bg-ui-bg-component shadow-elevation-card-rest flex items-start gap-x-3 rounded-lg p-3">
                    <Form.Control>
                      <Switch checked={value} onCheckedChange={onChange} />
                    </Form.Control>
                    <div className="flex flex-col gap-y-1">
                      <Form.Label>Bring the dyed fabric back</Form.Label>
                      <Form.Hint>
                        When the dyer finishes, a return to {fromId ? locationName(fromId) : "where it came from"} is
                        drafted. Off: the dyed fabric stays at the dyer's unit.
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
    <CreateDyeJobForm />
  </RouteFocusModal>
)

export default CreateDyeJobPage
