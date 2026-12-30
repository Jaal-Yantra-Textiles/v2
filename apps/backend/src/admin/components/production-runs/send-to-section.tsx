import { Badge, Button, Heading, Input, Label, Select, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"

import { useRunSendTo, useSetRunSendTo } from "../../hooks/api/production-run-send-to"
import { useStockLocations } from "../../hooks/api/stock_location"

/**
 * "Send to": where the maker sends this run's finished goods. One of our
 * locations, or the customer of an order. The partner sees it in their app
 * and their goods transfer goes there; with nothing set they are told to ask
 * us. Saving books nothing and messages nobody.
 */
type Kind = "none" | "location" | "customer"

export const SendToSection = ({
  runId,
  runOrderId,
}: {
  runId: string
  runOrderId?: string | null
}) => {
  const { data, isLoading } = useRunSendTo(runId)
  const save = useSetRunSendTo(runId)
  const { stock_locations: locations = [] } = useStockLocations(undefined, {
    enabled: !!runId,
  } as any)

  const [editing, setEditing] = useState(false)
  const [kind, setKind] = useState<Kind>("none")
  const [locationId, setLocationId] = useState("")
  const [orderId, setOrderId] = useState("")

  useEffect(() => {
    if (!data) return
    setKind(data.send_to_kind ?? "none")
    setLocationId(data.send_to_location_id ?? "")
    setOrderId(data.send_to_order_id ?? runOrderId ?? "")
  }, [data, runOrderId])

  if (isLoading || !data) return null

  const sendTo = data.send_to
  const canSave =
    kind === "none" ||
    (kind === "location" && !!locationId) ||
    (kind === "customer" && !!orderId.trim())

  const submit = () => {
    save
      .mutateAsync(
        kind === "none"
          ? { kind: null }
          : kind === "location"
            ? { kind, location_id: locationId }
            : { kind, order_id: orderId.trim() }
      )
      .then(() => {
        toast.success(kind === "none" ? "Destination cleared" : "Destination saved")
        setEditing(false)
      })
      .catch((e) => toast.error((e as any)?.message ?? "Could not save the destination"))
  }

  return (
    <div className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-x-2">
          <Heading level="h2">Send to</Heading>
          {sendTo ? (
            <Badge size="2xsmall" color="green">
              {sendTo.kind === "location" ? "Location" : "Customer"}
            </Badge>
          ) : (
            <Badge size="2xsmall" color="orange">Not set</Badge>
          )}
        </div>
        {!editing && (
          <Button size="small" variant="secondary" onClick={() => setEditing(true)}>
            {sendTo ? "Change" : "Set destination"}
          </Button>
        )}
      </div>

      {sendTo ? (
        <div className="flex flex-col gap-y-1">
          <Text size="small" weight="plus">
            {sendTo.name ?? (sendTo.kind === "location" ? sendTo.location_id : "Customer")}
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            {[sendTo.address_1, sendTo.address_2, sendTo.city, sendTo.province, sendTo.postal_code]
              .filter(Boolean)
              .join(", ") || "No address on file"}
            {sendTo.phone ? ` · ${sendTo.phone}` : ""}
          </Text>
          {data.send_to_set_by ? (
            <Text size="small" className="text-ui-fg-subtle">
              {data.send_to_set_by === "jyt"
                ? "Set by JYT. The producer cannot change it."
                : data.send_to_set_by === "default"
                  ? "The producer's only warehouse, filled in when the job started."
                  : "Set by the producer."}
            </Text>
          ) : null}
          {sendTo.kind === "customer" && data.send_to_order_id && (
            <Text size="small" className="text-ui-fg-subtle">
              Shipping address of order {data.send_to_order_id}. The partner sees the name,
              address and phone only.
            </Text>
          )}
          {sendTo.missing.length > 0 && (
            <Text size="small" className="text-ui-fg-error">
              A courier cannot be booked yet: the address is missing {sendTo.missing.join(", ")}.
            </Text>
          )}
        </div>
      ) : (
        <Text size="small" className="text-ui-fg-subtle">
          The partner has not been told where to send the finished goods. Their app says
          "Ask JYT where to send this" until a destination is set here.
        </Text>
      )}

      {editing && (
        <div className="flex flex-col gap-y-3 border-t pt-3">
          <div className="flex flex-col gap-y-1">
            <Label size="small">Goods go to</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="none">Not set</Select.Item>
                <Select.Item value="location">One of our locations</Select.Item>
                <Select.Item value="customer">The customer</Select.Item>
              </Select.Content>
            </Select>
          </div>

          {kind === "location" && (
            <div className="flex flex-col gap-y-1">
              <Label size="small">Location</Label>
              <Select value={locationId} onValueChange={setLocationId}>
                <Select.Trigger>
                  <Select.Value placeholder="Select a location" />
                </Select.Trigger>
                <Select.Content>
                  {locations.map((l: any) => (
                    <Select.Item key={l.id} value={l.id}>
                      {l.name}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </div>
          )}

          {kind === "customer" && (
            <div className="flex flex-col gap-y-1">
              <Label size="small">Order</Label>
              <Input
                placeholder="order_…"
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
              />
              <Text size="xsmall" className="text-ui-fg-subtle">
                The goods go to this order's shipping address.
                {runOrderId ? " Filled in from the run's own order." : ""}
              </Text>
            </div>
          )}

          <div className="flex items-center gap-x-2">
            <Button size="small" isLoading={save.isPending} disabled={!canSave} onClick={submit}>
              Save
            </Button>
            <Button size="small" variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export default SendToSection
