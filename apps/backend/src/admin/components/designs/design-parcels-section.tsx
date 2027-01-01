import { Container, Heading, Skeleton, StatusBadge, Text } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { type DesignParcel, describeDesignParcel } from "../../lib/design-parcels"

/**
 * The parcels of a design: courier, number, tracking link and where each box
 * is. Read-only, and the same reading the producer has on their Activity list.
 */
export const DesignParcelsSection = ({ design }: { design: { id: string } }) => {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["design-parcels", design.id],
    queryFn: () => sdk.client.fetch<{ parcels: DesignParcel[] }>(`/admin/designs/${design.id}/parcels`, { method: "GET" }),
  })
  const parcels = data?.parcels ?? []

  return (
    <Container className="divide-y p-0" data-testid="design-parcels">
      <div className="px-6 py-4">
        <Heading level="h2">Parcels</Heading>
      </div>
      {isLoading ? (
        <div className="flex flex-col gap-y-2 px-6 py-4">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      ) : isError ? (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">The parcels could not be read.</Text>
        </div>
      ) : !parcels.length ? (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">No parcels yet.</Text>
        </div>
      ) : (
        parcels.map((p) => {
          const d = describeDesignParcel(p)
          return (
            <div key={p.step_id} className="flex flex-wrap items-start justify-between gap-2 px-6 py-3" data-testid={`design-parcel-${p.step_id}`}>
              <div className="flex min-w-0 flex-col">
                <Text size="small" weight="plus">{d.what}</Text>
                {d.number ? (
                  <Text size="small" className="text-ui-fg-subtle break-words">
                    {d.href ? (
                      <a href={d.href} target="_blank" rel="noreferrer" className="text-ui-fg-interactive hover:underline">
                        {d.number}
                      </a>
                    ) : (
                      d.number
                    )}
                  </Text>
                ) : null}
              </div>
              <StatusBadge color={d.color} className="shrink-0 whitespace-nowrap">{d.where}</StatusBadge>
            </div>
          )
        })
      )}
    </Container>
  )
}
