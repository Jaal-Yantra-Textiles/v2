import { Badge, Button, Container, Heading, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"

import { ParcelLine } from "../../../../../components/work-orders/parcel-line"
import { useIncomingJytMaterials } from "../../../../../hooks/api/partner-jyt-materials"
import { incomingUnitLabel } from "../../../incoming-material-receive/unit-label"

const fmt = (n: number) => String(Math.round((Number(n) || 0) * 1000) / 1000)

/**
 * #2990 — JYT fabric coming to this maker for a producer's design, above the
 * Incoming deliveries list. Each line is counted in by itself. Nothing to
 * show = nothing rendered (most partners never see this).
 *
 * A separate list on purpose: these are not orders, and the shipped apps
 * decode every row of the orders list.
 */
export const IncomingJytMaterials = () => {
  const { incoming_materials, isPending } = useIncomingJytMaterials({ all: true })
  if (isPending || !incoming_materials.length) return null

  const waiting = incoming_materials.filter((l) => !l.received_at)
  // Counted lines stay visible for a while so the maker can see what they said.
  const counted = incoming_materials.filter((l) => l.received_at).slice(0, 5)

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Fabric from JYT to count in</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          JYT is sending this fabric to your warehouse for a design you are making. Count it when it arrives and add a
          photo. Your job starts after the count.
        </Text>
      </div>
      {[...waiting, ...counted].map((l) => {
        const unit = incomingUnitLabel(l.unit)
        return (
          <div key={l.id} className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <Text size="small" weight="plus" className="truncate">{l.title ?? "Fabric from JYT"}</Text>
              <Text size="small" className="text-ui-fg-subtle">
                {fmt(l.quantity)} {unit} · for {l.design.name ?? "a design"}
              </Text>
              {l.received_at ? null : <ParcelLine parcel={l.parcel} />}
            </div>
            {l.received_at ? (
              <Badge size="2xsmall" color={Number(l.accepted_quantity ?? 0) < l.quantity ? "orange" : "green"}>
                Counted in: {fmt(Number(l.accepted_quantity ?? 0))} of {fmt(l.quantity)} {unit}
              </Badge>
            ) : (
              <Button size="small" asChild>
                <Link to={`/orders/incoming/materials/${l.id}/receive`}>Count in</Link>
              </Button>
            )}
          </div>
        )
      })}
    </Container>
  )
}
