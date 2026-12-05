import { Button, Heading, Input, Label, Select, Text, toast } from "@medusajs/ui"
import { Resolver, useForm } from "react-hook-form"
import { useParams } from "react-router-dom"
import { z as zod } from "@medusajs/framework/zod"

import { Form } from "../../../components/common/form"
import { RouteDrawer, useRouteModal } from "../../../components/modals"
import { KeyboundForm } from "../../../components/utilities/keybound-form/keybound-form"
import { useBookSupplierLabel, useSupplierShipment } from "../../../hooks/api/dropship-shipments"

/** Carriers a supplier can book from their own address (domestic, prepaid). */
const CARRIERS = [
  { value: "dtdc", label: "DTDC" },
  { value: "delhivery", label: "Delhivery" },
  { value: "shiprocket", label: "Shiprocket" },
  { value: "bluedart", label: "Blue Dart" },
]

const optionalSide = zod.preprocess(
  (v) => (v === "" || v == null ? undefined : Number(v)),
  zod.number().positive("Must be more than 0").optional()
)

const Schema = zod
  .object({
    carrier: zod.string().min(1),
    weight_grams: zod.preprocess(
      (v) => (v === "" || v == null ? undefined : Number(v)),
      zod.number({ error: "Weigh the packed parcel" }).positive("Must be more than 0")
    ),
    length: optionalSide,
    width: optionalSide,
    height: optionalSide,
  })
  .refine(
    (v) => {
      const n = [v.length, v.width, v.height].filter((x) => x != null).length
      return n === 0 || n === 3
    },
    { message: "Enter all three sides, or leave them all empty.", path: ["height"] }
  )

type Values = zod.infer<typeof Schema>

/**
 * `@hookform/resolvers` 3.x only understands zod 3; with the app's zod 4 a
 * failed check is THROWN instead of shown under the field. Map the issues
 * ourselves so "Weigh the packed parcel" appears where it belongs.
 */
const resolver: Resolver<Values> = async (raw) => {
  const r = Schema.safeParse(raw)
  if (r.success) return { values: r.data, errors: {} }
  const errors: Record<string, { type: string; message: string }> = {}
  for (const issue of r.error.issues) {
    const key = String(issue.path[0] ?? "root")
    if (!errors[key]) errors[key] = { type: issue.code, message: issue.message }
  }
  return { values: {}, errors: errors as any }
}

/**
 * Create shipment (#2732) — the supplier books the courier label for a
 * drop-ship order from their own address. A drawer over the order page.
 */
export const ShipForSellerCreateShipment = () => {
  const { orderId = "" } = useParams()
  const { shipment } = useSupplierShipment(orderId)

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <Heading>Create shipment</Heading>
      </RouteDrawer.Header>
      {shipment && <ShipmentForm orderId={orderId} pickup={shipment.ship_from.name} />}
    </RouteDrawer>
  )
}

const ShipmentForm = ({ orderId, pickup }: { orderId: string; pickup: string }) => {
  const { handleSuccess } = useRouteModal()
  const book = useBookSupplierLabel(orderId)
  const form = useForm<Values>({
    defaultValues: { carrier: "dtdc" } as any,
    resolver,
  })

  const handleSubmit = form.handleSubmit(async (v) => {
    await book.mutateAsync(
      {
        carrier: v.carrier,
        weight_grams: v.weight_grams,
        dimensions_cm:
          v.length && v.width && v.height ? { length: v.length, width: v.width, height: v.height } : undefined,
      },
      {
        onSuccess: ({ shipment }) => {
          toast.success(shipment.shipment?.awb ? `Label booked — AWB ${shipment.shipment.awb}` : "Label booked")
          handleSuccess()
        },
        onError: (e) => toast.error(e.message),
      }
    )
  })

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
        <RouteDrawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">
            The courier collects the parcel from {pickup}. The buyer has already paid for delivery, so nothing is
            collected at the door.
          </Text>
          <Form.Field
            control={form.control}
            name="carrier"
            render={({ field: { onChange, ref, ...field } }) => (
              <Form.Item>
                <Form.Label>Courier</Form.Label>
                <Form.Control>
                  <Select {...field} onValueChange={onChange}>
                    <Select.Trigger ref={ref}>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Content>
                      {CARRIERS.map((c) => (
                        <Select.Item key={c.value} value={c.value}>
                          {c.label}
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
            name="weight_grams"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>Packed weight (grams)</Form.Label>
                <Form.Hint>Weigh the parcel after packing. The courier prices it by this weight.</Form.Hint>
                <Form.Control>
                  <Input type="number" min={1} placeholder="e.g. 6500" {...field} value={field.value ?? ""} />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Box size (cm) <span className="text-ui-fg-muted font-normal">(optional)</span>
            </Label>
            <div className="grid grid-cols-3 gap-2">
              {(["length", "width", "height"] as const).map((side) => (
                <Form.Field
                  key={side}
                  control={form.control}
                  name={side}
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Control>
                        <Input
                          type="number"
                          min={1}
                          placeholder={side === "length" ? "Length" : side === "width" ? "Width" : "Height"}
                          {...field}
                          value={field.value ?? ""}
                        />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              ))}
            </div>
          </div>
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button variant="secondary" size="small">
                Cancel
              </Button>
            </RouteDrawer.Close>
            <Button type="submit" size="small" isLoading={book.isPending}>
              Book label
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
