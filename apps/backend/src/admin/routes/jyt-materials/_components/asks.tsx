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
import { AdminMaterialAsk, useMaterialAsks, useUpdateMaterialAsk } from "../../../hooks/api/jyt-materials"
import { day, qty } from "./line-labels"

const PAGE_SIZE = 20
const helper = createDataTableColumnHelper<AdminMaterialAsk>()

const Sub = ({ children }: { children: React.ReactNode }) => (
  <Text size="small" leading="compact" className="text-ui-fg-subtle">{children}</Text>
)

const STATUS = {
  open: { color: "orange", label: "Waiting for us" },
  answered: { color: "green", label: "Answered" },
  closed: { color: "grey", label: "Closed" },
} as const

/** Producers asking for fabric that is not on our shelf or has no price. */
export const MaterialAsks = () => {
  const [pagination, setPagination] = useState<DataTablePaginationState>({ pageIndex: 0, pageSize: PAGE_SIZE })
  const [showAll, setShowAll] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const { asks, count, isLoading, isError, error } = useMaterialAsks({
    ...(showAll ? {} : { status: "open" }),
    limit: PAGE_SIZE,
    offset: pagination.pageIndex * PAGE_SIZE,
  })

  const columns = useMemo(
    () => [
      helper.display({
        id: "fabric",
        header: "Fabric",
        cell: ({ row }) => (
          <div className="py-2">
            <Text size="small" leading="compact" weight="plus">{row.original.fabric}</Text>
            <Sub>
              {qty(row.original.quantity, row.original.unit)}
              {row.original.needed_by ? ` · by ${day(row.original.needed_by)}` : ""}
            </Sub>
          </div>
        ),
      }),
      helper.display({
        id: "producer",
        header: "Producer and design",
        cell: ({ row }) => (
          <div className="py-2">
            <Text size="small" leading="compact">{row.original.partner_name ?? row.original.partner_id}</Text>
            {row.original.design_id ? <Sub>{row.original.design_name ?? row.original.design_id}</Sub> : null}
          </div>
        ),
      }),
      helper.display({
        id: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge color={STATUS[row.original.status].color}>{STATUS[row.original.status].label}</StatusBadge>,
      }),
      helper.accessor("created_at", { header: "Asked", cell: ({ getValue }) => <Sub>{day(getValue())}</Sub> }),
    ],
    []
  )

  const table = useDataTable({
    columns,
    data: asks,
    getRowId: (row) => row.id,
    rowCount: count,
    isLoading,
    onRowClick: (_e, row) => setOpenId(row.id),
    pagination: { state: pagination, onPaginationChange: setPagination },
  })

  if (isError) throw error
  if (isLoading) return <TableSkeleton layout="fill" rowCount={6} pagination />

  const ask = asks.find((a) => a.id === openId) ?? null
  return (
    <>
      <DataTable instance={table}>
        <DataTable.Toolbar className="flex items-center justify-between px-6 py-3">
          <Sub>Fabric a producer needs that is not in stock or has no price. Asking holds nothing.</Sub>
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
          emptyState={{ empty: { heading: "Nobody is waiting", description: "Questions from producers about fabric show up here." } }}
        />
        <DataTable.Pagination />
      </DataTable>
      <Drawer open={!!ask} onOpenChange={(open) => !open && setOpenId(null)}>
        <Drawer.Content>{ask ? <AnswerForm key={ask.id} ask={ask} onClose={() => setOpenId(null)} /> : null}</Drawer.Content>
      </Drawer>
    </>
  )
}

const AnswerForm = ({ ask, onClose }: { ask: AdminMaterialAsk; onClose: () => void }) => {
  const [answer, setAnswer] = useState(ask.answer ?? "")
  const { mutateAsync, isPending } = useUpdateMaterialAsk(ask.id)
  const closed = ask.status === "closed"
  const save = (body: { answer?: string; close?: boolean }, done: string) =>
    mutateAsync(body)
      .then(() => {
        toast.success(done)
        onClose()
      })
      .catch((e) => toast.error(e?.message ?? "This could not be saved."))

  return (
    <>
      <Drawer.Header>
        <Drawer.Title>{ask.fabric}</Drawer.Title>
        <Drawer.Description>
          {ask.partner_name ?? ask.partner_id} asks for {qty(ask.quantity, ask.unit)}
          {ask.needed_by ? ` by ${day(ask.needed_by)}` : ""}
        </Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="flex min-h-0 flex-1 flex-col gap-y-4 overflow-y-auto p-6">
        {ask.design_id ? (
          <Text size="small">
            For the design <a className="text-ui-fg-interactive" href={`/app/designs/${ask.design_id}`}>{ask.design_name ?? ask.design_id}</a>
          </Text>
        ) : null}
        {ask.note ? <Text size="small" className="whitespace-pre-wrap">{ask.note}</Text> : null}
        <div className="flex flex-col gap-y-1">
          <Label size="small" htmlFor="ask-answer">Your answer</Label>
          <Textarea id="ask-answer" rows={5} maxLength={2000} value={answer} disabled={closed} onChange={(e) => setAnswer(e.target.value)} />
          <Sub>
            {closed
              ? "This question is closed."
              : "They get it in their portal and by email. To let them take the fabric, add the stock and its unit cost first."}
          </Sub>
        </div>
      </Drawer.Body>
      {closed ? null : (
        <Drawer.Footer>
          <Button size="small" variant="secondary" disabled={isPending} onClick={() => save({ close: true }, "Closed.")}>
            Close without telling them
          </Button>
          <Button
            size="small"
            isLoading={isPending}
            disabled={!answer.trim() || answer.trim() === ask.answer}
            onClick={() => save({ answer: answer.trim() }, "Answer sent.")}
          >
            Send answer
          </Button>
        </Drawer.Footer>
      )}
    </>
  )
}
