import { useMemo, useState } from "react"
import {
  Button,
  DataTable,
  DataTablePaginationState,
  Drawer,
  Label,
  StatusBadge,
  Text,
  Textarea,
  createDataTableColumnHelper,
  toast,
  useDataTable,
} from "@medusajs/ui"

import { TableSkeleton } from "../../../components/table/skeleton"
import { AdminMakerFabric, useDecideMakerFabric, useMakerFabrics } from "../../../hooks/api/jyt-materials"
import { day, inr } from "./line-labels"

const PAGE_SIZE = 20
const helper = createDataTableColumnHelper<AdminMakerFabric>()

const Sub = ({ children }: { children: React.ReactNode }) => (
  <Text size="small" leading="compact" className="text-ui-fg-subtle">{children}</Text>
)

const STATUS = {
  pending: { color: "orange", label: "Waiting for us" },
  verified: { color: "green", label: "Verified" },
  rejected: { color: "red", label: "Rejected" },
  withdrawn: { color: "grey", label: "Taken back" },
} as const

/** Fabrics makers offer from their own stock. The producer sees one only after we verify it. */
export const MakerFabrics = () => {
  const [pagination, setPagination] = useState<DataTablePaginationState>({ pageIndex: 0, pageSize: PAGE_SIZE })
  const [showAll, setShowAll] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const { offers, count, isLoading, isError, error } = useMakerFabrics({
    ...(showAll ? {} : { status: "pending" }),
    limit: PAGE_SIZE,
    offset: pagination.pageIndex * PAGE_SIZE,
  })

  const columns = useMemo(
    () => [
      helper.display({
        id: "fabric",
        header: "Fabric",
        cell: ({ row }) => (
          <div className="flex items-center gap-x-3 py-2">
            <img src={row.original.photo_urls[0]} alt="" className="size-10 shrink-0 rounded-md object-cover" />
            <div>
              <Text size="small" leading="compact" weight="plus">{row.original.name}</Text>
              <Sub>{inr(row.original.price_per_metre)} a metre</Sub>
            </div>
          </div>
        ),
      }),
      helper.display({
        id: "maker",
        header: "Maker",
        cell: ({ row }) => <Text size="small" leading="compact">{row.original.maker.name ?? row.original.maker.id}</Text>,
      }),
      helper.display({
        id: "producer",
        header: "Producer and design",
        cell: ({ row }) => (
          <div className="py-2">
            <Text size="small" leading="compact">{row.original.producer.name ?? row.original.producer.id}</Text>
            <Sub>{row.original.design.name ?? row.original.design.id}</Sub>
          </div>
        ),
      }),
      helper.display({
        id: "metres",
        header: "Needed / has",
        cell: ({ row }) => <Sub>{row.original.metres_needed} m / {row.original.metres_available} m</Sub>,
      }),
      helper.display({
        id: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge color={STATUS[row.original.status].color}>{STATUS[row.original.status].label}</StatusBadge>,
      }),
      helper.accessor("created_at", { header: "Offered", cell: ({ getValue }) => <Sub>{day(getValue())}</Sub> }),
    ],
    []
  )

  const table = useDataTable({
    columns,
    data: offers,
    getRowId: (row) => row.id,
    rowCount: count,
    isLoading,
    onRowClick: (_e, row) => setOpenId(row.id),
    pagination: { state: pagination, onPaginationChange: setPagination },
  })

  if (isError) throw error
  if (isLoading) return <TableSkeleton layout="fill" rowCount={6} pagination />

  const offer = offers.find((o) => o.id === openId) ?? null
  return (
    <>
      <DataTable instance={table}>
        <DataTable.Toolbar className="flex items-center justify-between px-6 py-3">
          <Sub>Fabric a maker offers from their own stock. The producer cannot see it until you verify it.</Sub>
          <Button
            size="small"
            variant="transparent"
            onClick={() => {
              setShowAll((v) => !v)
              setPagination((p) => ({ ...p, pageIndex: 0 }))
            }}
          >
            {showAll ? "Only waiting" : "Show all"}
          </Button>
        </DataTable.Toolbar>
        <DataTable.Table
          emptyState={{ empty: { heading: "Nothing to verify", description: "Fabrics makers offer from their own stock show up here." } }}
        />
        <DataTable.Pagination />
      </DataTable>
      <Drawer open={!!offer} onOpenChange={(open) => !open && setOpenId(null)}>
        <Drawer.Content>{offer ? <Decide key={offer.id} offer={offer} onClose={() => setOpenId(null)} /> : null}</Drawer.Content>
      </Drawer>
    </>
  )
}

const Decide = ({ offer: o, onClose }: { offer: AdminMakerFabric; onClose: () => void }) => {
  const [reason, setReason] = useState("")
  const { mutateAsync, isPending } = useDecideMakerFabric(o.id)
  const waiting = o.status === "pending"
  const save = (decision: "verify" | "reject") =>
    mutateAsync({ decision, ...(decision === "reject" ? { reason: reason.trim() } : {}) })
      .then(() => {
        toast.success(decision === "verify" ? "Verified. The producer can choose it now." : "Rejected. The maker sees why.")
        onClose()
      })
      .catch((e) => toast.error(e?.message ?? "This could not be saved."))

  const facts: [string, string][] = [
    ["Price a metre", inr(o.price_per_metre)],
    ["For one piece", `${o.metres_per_piece} m`],
    ["Needed", `${o.metres_needed} m for ${o.pieces} ${o.purpose === "sample" ? "sample" : "piece"}${o.pieces === 1 ? "" : "s"}`],
    ["The maker has", `${o.metres_available} m`],
    ["In place of", o.instead_of ?? "The fabric the producer would pick"],
    ["Producer", o.producer.name ?? "Unknown"],
  ]
  return (
    <>
      <Drawer.Header>
        <Drawer.Title>{o.name}</Drawer.Title>
        <Drawer.Description>Offered by {o.maker.name ?? o.maker.id}</Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="flex min-h-0 flex-1 flex-col gap-y-6 overflow-y-auto p-6">
        <div className="grid grid-cols-2 gap-2">
          {o.photo_urls.map((url) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              <img src={url} alt={o.name} className="aspect-square w-full rounded-md object-cover" />
            </a>
          ))}
        </div>
        <div className="shadow-borders-base divide-y rounded-lg">
          {facts.map(([k, v]) => (
            <div key={k} className="grid grid-cols-2 px-4 py-3">
              <Text size="small" leading="compact" weight="plus">{k}</Text>
              <Sub>{v}</Sub>
            </div>
          ))}
        </div>
        {o.design.id ? (
          <Text size="small">
            For the design <a className="text-ui-fg-interactive" href={`/app/designs/${o.design.id}`}>{o.design.name ?? o.design.id}</a>
          </Text>
        ) : null}
        {waiting ? (
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="fabric-reason">Why not (only to reject; the maker reads it)</Label>
            <Textarea id="fabric-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        ) : o.reason ? (
          <Text size="small" className="whitespace-pre-wrap">{o.reason}</Text>
        ) : null}
      </Drawer.Body>
      <Drawer.Footer>
        <Drawer.Close asChild>
          <Button size="small" variant="secondary">Close</Button>
        </Drawer.Close>
        {waiting ? (
          <>
            <Button size="small" variant="danger" disabled={reason.trim().length < 3 || isPending} onClick={() => void save("reject")}>
              Reject
            </Button>
            <Button size="small" isLoading={isPending} onClick={() => void save("verify")}>
              Verify
            </Button>
          </>
        ) : null}
      </Drawer.Footer>
    </>
  )
}
