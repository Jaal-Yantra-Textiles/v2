import { zodResolver } from "@hookform/resolvers/zod"
import { Button, Heading, Input, Skeleton, Switch, Text, toast } from "@medusajs/ui"
import { z } from "@medusajs/framework/zod"
import { useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { useParams } from "react-router-dom"

import { Form } from "../../../../components/common/form"
import { Combobox } from "../../../../components/inputs/combobox/combobox"
import { RouteDrawer } from "../../../../components/modal/route-drawer/route-drawer"
import { useRouteModal } from "../../../../components/modal/use-route-modal"
import { KeyboundForm } from "../../../../components/utilitites/key-bound-form"
import { AdminDyeJobDraftRecord, isDraftRecord, useDyeJob, useSendDyeJob } from "../../../../hooks/api/dye-jobs"
import { usePartners } from "../../../../hooks/api/partners"
import { useInventoryItems } from "../../../../hooks/api/raw-materials"
import { useAllStockLocations } from "../../../../hooks/api/stock_location"
import { formatInr, formatMetres } from "../../_components/dye-job-badges"

const money = z.number({ message: "Enter an amount (0 if none)" }).min(0, "Cannot be negative")

const schema = z.object({
  dyer_partner_id: z.string().min(1, "Pick the dyer"),
  target_color: z.string().trim().min(1, "Name the colour"),
  rate_per_m: money,
  batch_fee: money,
  return_to_origin: z.boolean(),
  output_inventory_item_id: z.string().optional(),
})

type FormValues = z.infer<typeof schema>

const numberField = (field: any) => ({
  ...field,
  value: field.value ?? "",
  onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
    field.onChange(e.target.value === "" ? undefined : Number(e.target.value)),
})

/**
 * /dye-jobs/:id/send (#2766), step two: the dyer, the colour and the pay.
 * Sending lends the fabric to the dyer and messages them; it cannot be undone
 * from here (cancel the production run instead).
 */
const SendDyeJobForm = ({ id, draft }: { id: string; draft: AdminDyeJobDraftRecord }) => {
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useSendDyeJob(id)
  const [dyerSearch, setDyerSearch] = useState("")
  const [outputSearch, setOutputSearch] = useState("")
  const { stock_locations: locations = [] } = useAllStockLocations()
  const fromName = (locations as any[]).find((l) => l.id === draft.from_location_id)?.name || "where it came from"

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      dyer_partner_id: "",
      target_color: "",
      rate_per_m: undefined as unknown as number,
      batch_fee: 0,
      return_to_origin: true,
      output_inventory_item_id: "",
    },
  })

  const [rate, fee] = form.watch(["rate_per_m", "batch_fee"])
  const pay = Math.round(((Number(rate) || 0) * draft.metres_sent + (Number(fee) || 0)) * 100) / 100

  const { partners = [], isLoading: dyersLoading } = usePartners({ q: dyerSearch || undefined, limit: 30 })
  const { inventory_items: outputs = [], isLoading: outputsLoading } = useInventoryItems({
    q: outputSearch || undefined,
    limit: 30,
  } as any)
  const dyerOptions = useMemo(
    () => (partners as any[]).map((p) => ({ value: p.id, label: p.name || p.handle || p.id })),
    [partners]
  )
  const outputOptions = useMemo(
    () =>
      (outputs as any[]).map((i) => ({ value: i.id, label: [i.title, i.sku].filter(Boolean).join(" · ") || i.id })),
    [outputs]
  )

  const onSubmit = form.handleSubmit(async (data) => {
    // Same rule as the API: the dyer must be paid something.
    if (!(pay > 0)) {
      form.setError("rate_per_m", { message: "Enter a rate per metre, a batch fee, or both" })
      return
    }
    try {
      const { dye_job } = await mutateAsync({
        dyer_partner_id: data.dyer_partner_id,
        target_color: data.target_color.trim(),
        rate_per_m: Number(data.rate_per_m),
        batch_fee: Number(data.batch_fee),
        return_to_origin: data.return_to_origin,
        output_inventory_item_id: data.output_inventory_item_id || undefined,
      })
      toast.success(
        dye_job?.output_created
          ? `Sent. "${data.target_color.trim()}" was added to the fabric's colours.`
          : "Sent. The dyer counts the fabric in when it arrives."
      )
      handleSuccess()
    } catch (e: any) {
      toast.error(e?.message || "Could not send the fabric")
    }
  })

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm onSubmit={onSubmit} className="flex flex-1 flex-col overflow-hidden">
        <RouteDrawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
            <Text size="small" className="text-ui-fg-subtle">
              {formatMetres(draft.metres_sent)} from {fromName}
            </Text>
          </div>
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
                    placeholder="Only if the fabric has no colour group"
                    noResultsPlaceholder={outputsLoading ? "Searching…" : "No matching item"}
                  />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <div className="grid grid-cols-2 gap-4">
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
              Dyer's pay, after the dyed fabric passes the check
            </Text>
            <Text size="small" weight="plus">
              {formatInr(pay)}
            </Text>
          </div>
          <Form.Field
            control={form.control}
            name="return_to_origin"
            render={({ field: { value, onChange } }) => (
              <Form.Item>
                <div className="bg-ui-bg-component shadow-elevation-card-rest flex items-start gap-x-3 rounded-lg p-3">
                  <Form.Control>
                    <Switch className="shrink-0" checked={value} onCheckedChange={onChange} />
                  </Form.Control>
                  <div className="flex flex-col gap-y-1">
                    <Form.Label>Bring the dyed fabric back</Form.Label>
                    <Form.Hint>
                      When the dyer finishes, a return to {fromName} is drafted. Off: it stays at the dyer's unit.
                    </Form.Hint>
                  </div>
                </div>
              </Form.Item>
            )}
          />
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary" disabled={isPending}>
                Cancel
              </Button>
            </RouteDrawer.Close>
            <Button size="small" type="submit" isLoading={isPending}>
              Send to dyer
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}

export default function SendDyeJobPage() {
  const { id } = useParams()
  const { dye_job, isLoading } = useDyeJob(id || "", { enabled: !!id })
  const draft = dye_job && isDraftRecord(dye_job.dye_job) ? dye_job.dye_job : null

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>Choose the dyer and send</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="txt-small text-ui-fg-subtle">
          Step 2 of 2. Sending lends the fabric to the dyer and messages them.
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      {isLoading || !id ? (
        <div className="flex flex-1 flex-col gap-y-6 overflow-y-auto px-6 py-6">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : draft ? (
        <SendDyeJobForm id={id} draft={draft} />
      ) : (
        <div className="px-6 py-6">
          <Text size="small" className="text-ui-fg-subtle">
            This dye job has already been sent to a dyer.
          </Text>
        </div>
      )}
    </RouteDrawer>
  )
}
