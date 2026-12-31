import { useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { EllipsisHorizontal } from "@medusajs/icons"
import {
  Badge,
  Button,
  Container,
  DataTable,
  DataTableFilteringState,
  DataTablePaginationState,
  DropdownMenu,
  Heading,
  IconButton,
  StatusBadge,
  Tabs,
  Text,
  createDataTableColumnHelper,
  createDataTableFilterHelper,
  toast,
  useDataTable,
  usePrompt,
} from "@medusajs/ui"

import { TableSkeleton } from "../../components/table/skeleton"
import {
  AdminJytMaterialLine,
  AdminMaterialEarmark,
  useJytMaterialLines,
  useMakerFabrics,
  useMaterialAsks,
  useMaterialEarmarks,
  useReleaseMaterialEarmark,
} from "../../hooks/api/jyt-materials"
import { MaterialAsks } from "./_components/asks"
import { MakerFabrics } from "./_components/maker-fabrics"
import { BadFabricDrawer } from "./_components/bad-fabric-drawer"
import { FreightDrawer, LeftoverDrawer, ShortfallDrawer } from "./_components/line-action-drawers"
import { LineStatusBadge, canClaimBadFabric, canSettleCut, day, inr, needsLookText, qty, whereLabel } from "./_components/line-labels"
import { SettleCutDrawer } from "./_components/settle-cut-drawer"

/**
 * /jyt-materials (#2990) — JYT's own fabric attached to producers' designs.
 *
 * Five views of the same thing:
 *  - Needs a look: lines waiting for a person (a finished run with no fabric
 *    use logged, cut fabric on cancelled work, a short count not settled yet);
 *  - Asked for: fabric producers need that we cannot give yet;
 *  - Makers' own: fabric a maker offers from their own stock, to verify before
 *    the producer sees it;
 *  - Bill lines: every line on a producer's bill, with cost, fee, GST and
 *    freight apart, and where the fabric is;
 *  - Holds at makers: JYT stock standing in a maker's warehouse and who it is
 *    held for.
 *
 * Reached from the Production hub; no sidebar entry of its own.
 */
type Action = { kind: "bad-fabric" | "freight" | "leftover" | "shortfall" | "settle-cut"; line: AdminJytMaterialLine }

const PAGE_SIZE = 20

const LINE_STATUS_OPTIONS = [
  { label: "Waiting for payment", value: "awaiting_payment" },
  { label: "Paid or on account", value: "active" },
  { label: "Run finished", value: "closed" },
  { label: "Not paid in time", value: "lapsed" },
  { label: "Taken back", value: "cancelled" },
]

const lineHelper = createDataTableColumnHelper<AdminJytMaterialLine>()
const lineFilterHelper = createDataTableFilterHelper<AdminJytMaterialLine>()
const earmarkHelper = createDataTableColumnHelper<AdminMaterialEarmark>()

const Sub = ({ children }: { children: React.ReactNode }) => (
  <Text size="small" leading="compact" className="text-ui-fg-subtle">{children}</Text>
)

const LineActions = ({ line, onAction }: { line: AdminJytMaterialLine; onAction: (a: Action) => void }) => {
  const items: { label: string; kind: Action["kind"] }[] = []
  if (line.leftover_review && line.status === "active") items.push({ label: "Close leftover", kind: "leftover" })
  if (canSettleCut(line)) items.push({ label: "Settle cut fabric", kind: "settle-cut" })
  if (canClaimBadFabric(line)) items.push({ label: "Bad fabric: replace or credit", kind: "bad-fabric" })
  if (line.status === "active") items.push({ label: line.freight_actual_amount != null ? "Change freight" : "Bill freight", kind: "freight" })
  if (line.shortfall_status === "open") items.push({ label: "Mark shortfall settled", kind: "shortfall" })
  if (!items.length) return null
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger asChild>
        <IconButton size="small" variant="transparent" aria-label={`Actions for ${line.title ?? "this line"}`}>
          <EllipsisHorizontal />
        </IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        {items.map((i) => (
          <DropdownMenu.Item key={i.kind} onClick={() => onAction({ kind: i.kind, line })}>
            {i.label}
          </DropdownMenu.Item>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu>
  )
}

const useLineColumns = (onAction: (a: Action) => void) =>
  useMemo(
    () => [
      lineHelper.display({
        id: "material",
        header: "Material",
        cell: ({ row }) => (
          <div className="py-2">
            <Text size="small" leading="compact" weight="plus">{row.original.title ?? "Material"}</Text>
            <Sub>
              {qty(row.original.quantity, row.original.unit)}
              {row.original.accepted_quantity != null && row.original.accepted_quantity !== row.original.quantity
                ? ` · ${qty(row.original.accepted_quantity, row.original.unit)} accepted`
                : ""}
              {row.original.consumed_quantity ? ` · ${qty(row.original.consumed_quantity, row.original.unit)} cut` : ""}
            </Sub>
          </div>
        ),
      }),
      lineHelper.display({
        id: "producer",
        header: "Producer and design",
        cell: ({ row }) => (
          <div className="py-2">
            <Text size="small" leading="compact">{row.original.producer_name ?? row.original.producer_partner_id}</Text>
            <Sub>{row.original.design_name ?? row.original.design_id}</Sub>
          </div>
        ),
      }),
      lineHelper.display({
        id: "bill",
        header: "On the bill",
        cell: ({ row }) => {
          const l = row.original
          return (
            <div className="py-2">
              <Text size="small" leading="compact">{inr(l.amount)}</Text>
              <Sub>
                {l.replaces_line_id
                  ? "free replacement"
                  : `cost ${inr(l.cost_amount)} · fee ${inr(l.fee_amount)} · GST ${inr(l.gst_amount)}`}
              </Sub>
              {l.freight_actual_amount != null ? (
                <Sub>
                  freight {inr(l.freight_actual_amount)}: producer {inr(l.freight_amount)}, JYT {inr(l.freight_absorbed_by_jyt)}
                </Sub>
              ) : null}
            </div>
          )
        },
      }),
      lineHelper.display({
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <div className="flex flex-col items-start gap-y-1 py-2">
            <LineStatusBadge line={row.original} />
            {row.original.status === "awaiting_payment" && row.original.expires_at ? <Sub>held until {day(row.original.expires_at)}</Sub> : null}
            {row.original.quality_failure ? (
              <Sub>
                bad fabric: {row.original.quality_failure.remedy === "credit" ? `credited ${inr(row.original.quality_failure.credit)}` : "replaced"}
              </Sub>
            ) : null}
            {row.original.cut_settlement ? (
              <Sub>
                {qty(row.original.cut_settlement.cut_quantity, row.original.unit)} cut, pays {inr(row.original.cut_settlement.new_amount)}
                {row.original.cut_settlement.credit > 0 ? ` · ${inr(row.original.cut_settlement.credit)} credited` : ""}
              </Sub>
            ) : null}
            {row.original.status === "closed" ? <Sub>{qty(row.original.leftover_quantity, row.original.unit)} back to JYT</Sub> : null}
          </div>
        ),
      }),
      lineHelper.display({
        id: "where",
        header: "Where the fabric is",
        cell: ({ row }) => (
          <div className="py-2">
            <Text size="small" leading="compact">{whereLabel(row.original)}</Text>
            {row.original.shortfall_status === "open" ? <Sub>{qty(row.original.shortfall_quantity, row.original.unit)} short, not settled</Sub> : null}
          </div>
        ),
      }),
      lineHelper.accessor("created_at", {
        header: "Attached",
        cell: ({ getValue }) => <Sub>{day(getValue())}</Sub>,
      }),
      lineHelper.display({
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end">
            <LineActions line={row.original} onAction={onAction} />
          </div>
        ),
      }),
    ],
    [onAction]
  )

const lineFilters = [lineFilterHelper.accessor("status", { type: "select", label: "Status", options: LINE_STATUS_OPTIONS })]

/** Lines waiting for a person: each says why, and has the one button that settles it. */
const NeedsLook = ({ onAction }: { onAction: (a: Action) => void }) => {
  const { materials, isLoading, isError, error } = useJytMaterialLines({ needs_look: true })
  if (isError) throw error
  if (isLoading) return <TableSkeleton layout="fill" rowCount={4} />
  if (!materials.length) {
    return (
      <div className="px-6 py-10 text-center">
        <Text size="small" leading="compact" weight="plus">Nothing is waiting</Text>
        <Sub>Finished runs with no fabric use logged, cut fabric on cancelled work and unsettled short counts show up here.</Sub>
      </div>
    )
  }
  return (
    <div className="divide-y">
      {materials.map((line) => (
        <div key={line.id} className="flex flex-col gap-3 px-6 py-4 md:flex-row md:items-start md:justify-between">
          <div className="flex min-w-0 flex-col gap-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Text size="small" leading="compact" weight="plus">
                {line.title ?? "Material"} · {qty(line.accepted_quantity ?? line.quantity, line.unit)}
              </Text>
              <StatusBadge color={line.needs_look === "shortfall" ? "orange" : "red"}>
                {line.needs_look === "leftover" ? "Leftover not closed" : line.needs_look === "cancel" ? "Cut fabric on cancelled work" : "Short count"}
              </StatusBadge>
            </div>
            <Sub>
              {line.producer_name ?? line.producer_partner_id} · {line.design_name ?? line.design_id} · {whereLabel(line)} · billed {inr(line.amount)}
            </Sub>
            <Sub>{needsLookText(line)}</Sub>
          </div>
          <div className="flex shrink-0 gap-x-2">
            {line.needs_look === "leftover" ? (
              <Button size="small" variant="secondary" onClick={() => onAction({ kind: "leftover", line })}>Close leftover</Button>
            ) : null}
            {line.needs_look === "cancel" ? (
              <Button size="small" variant="secondary" onClick={() => onAction({ kind: "settle-cut", line })}>Settle cut fabric</Button>
            ) : null}
            {line.needs_look === "shortfall" ? (
              <Button size="small" variant="secondary" onClick={() => onAction({ kind: "shortfall", line })}>Mark settled</Button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  )
}

const BillLines = ({ onAction }: { onAction: (a: Action) => void }) => {
  const [pagination, setPagination] = useState<DataTablePaginationState>({ pageIndex: 0, pageSize: PAGE_SIZE })
  const [filtering, setFiltering] = useState<DataTableFilteringState>({})
  // The API filters one status at a time; the filter menu allows several.
  const statusFilter = (filtering.status as string[] | undefined) ?? []
  const { materials, isLoading, isError, error } = useJytMaterialLines(statusFilter.length === 1 ? { status: statusFilter[0] } : undefined)
  const columns = useLineColumns(onAction)

  const rows = useMemo(
    () => (statusFilter.length > 1 ? materials.filter((l) => statusFilter.includes(l.status)) : materials),
    [materials, statusFilter]
  )
  const pageRows = useMemo(
    () => rows.slice(pagination.pageIndex * pagination.pageSize, (pagination.pageIndex + 1) * pagination.pageSize),
    [rows, pagination]
  )
  const table = useDataTable({
    columns,
    data: pageRows,
    getRowId: (row) => row.id,
    rowCount: rows.length,
    isLoading,
    filters: lineFilters,
    pagination: { state: pagination, onPaginationChange: setPagination },
    filtering: {
      state: filtering,
      onFilteringChange: (f) => {
        setFiltering(f)
        setPagination((p) => ({ ...p, pageIndex: 0 }))
      },
    },
  })

  if (isError) throw error
  if (isLoading) return <TableSkeleton layout="fill" rowCount={8} filters pagination />

  return (
    <DataTable instance={table}>
      <DataTable.Toolbar className="flex items-center justify-between px-6 py-3">
        <Sub>Price is fixed when the producer attaches: JYT's cost + 10% fee on the material + GST. Freight is billed half, with no fee.</Sub>
        <DataTable.FilterMenu tooltip="Filter by status" />
      </DataTable.Toolbar>
      <DataTable.Table
        emptyState={{
          empty: { heading: "No JYT material attached yet", description: "A producer attaches JYT's fabric to a design from Buy materials." },
          filtered: { heading: "No lines match", description: "Try another status." },
        }}
      />
      <DataTable.Pagination />
    </DataTable>
  )
}

const Holds = () => {
  const [pagination, setPagination] = useState<DataTablePaginationState>({ pageIndex: 0, pageSize: PAGE_SIZE })
  const [showReleased, setShowReleased] = useState(false)
  const { earmarks, isLoading, isError, error } = useMaterialEarmarks(showReleased ? undefined : { status: "active" })
  const { mutateAsync: release, isPending } = useReleaseMaterialEarmark()
  const prompt = usePrompt()

  const columns = useMemo(
    () => [
      earmarkHelper.display({
        id: "material",
        header: "Material",
        cell: ({ row }) => (
          <div className="py-2">
            <Text size="small" leading="compact" weight="plus">{row.original.item_title ?? row.original.inventory_item_id}</Text>
            <Sub>
              {Number(row.original.quantity).toLocaleString("en-IN", { maximumFractionDigits: 3 })} held
              {row.original.unit_cost != null ? ` · JYT's cost ${inr(row.original.unit_cost)} each` : ""}
            </Sub>
          </div>
        ),
      }),
      earmarkHelper.display({
        id: "holder",
        header: "Stands at",
        cell: ({ row }) => <Text size="small" leading="compact">{row.original.holder_name ?? row.original.holder_partner_id ?? "—"}</Text>,
      }),
      earmarkHelper.display({
        id: "held_for",
        header: "Held for",
        cell: ({ row }) =>
          row.original.held_for_partner_id ? (
            <div className="py-2">
              <Text size="small" leading="compact">{row.original.held_for_name ?? row.original.held_for_partner_id}</Text>
              {row.original.held_for_design_id ? <Sub>{row.original.held_for_design_name ?? row.original.held_for_design_id}</Sub> : null}
            </div>
          ) : (
            <Badge size="2xsmall" color="blue">JYT's own (nobody)</Badge>
          ),
      }),
      earmarkHelper.display({
        id: "note",
        header: "Note",
        cell: ({ row }) => <Sub>{row.original.note ?? "—"}</Sub>,
      }),
      earmarkHelper.display({
        id: "status",
        header: "Status",
        cell: ({ row }) =>
          row.original.status === "active" ? <StatusBadge color="green">Held</StatusBadge> : <StatusBadge color="grey">Released</StatusBadge>,
      }),
      earmarkHelper.accessor("created_at", { header: "Since", cell: ({ getValue }) => <Sub>{day(getValue())}</Sub> }),
      earmarkHelper.display({
        id: "actions",
        header: "",
        cell: ({ row }) =>
          row.original.status === "active" ? (
            <div className="flex justify-end">
              <Button
                size="small"
                variant="secondary"
                disabled={isPending}
                onClick={async () => {
                  const ok = await prompt({
                    title: "Release this hold?",
                    description:
                      "The stock stops being held as JYT's at this warehouse and reads as the maker's own. Do this only after the fabric has been moved back or sold to the maker. It is refused while a producer's line still draws on it.",
                    confirmText: "Release",
                    cancelText: "Keep it held",
                  })
                  if (!ok) return
                  try {
                    await release(row.original.id)
                    toast.success("Hold released.")
                  } catch (e: any) {
                    toast.error(e?.message ?? "This hold could not be released.")
                  }
                }}
              >
                Release
              </Button>
            </div>
          ) : null,
      }),
    ],
    [isPending, prompt, release]
  )

  const pageRows = useMemo(
    () => earmarks.slice(pagination.pageIndex * pagination.pageSize, (pagination.pageIndex + 1) * pagination.pageSize),
    [earmarks, pagination]
  )
  const table = useDataTable({
    columns,
    data: pageRows,
    getRowId: (row) => row.id,
    rowCount: earmarks.length,
    isLoading,
    pagination: { state: pagination, onPaginationChange: setPagination },
  })

  if (isError) throw error
  if (isLoading) return <TableSkeleton layout="fill" rowCount={6} pagination />

  return (
    <DataTable instance={table}>
      <DataTable.Toolbar className="flex items-center justify-between px-6 py-3">
        <Sub>
          JYT's fabric standing in a maker's warehouse. It is reserved there, never the maker's own to sell, and offered only to the producer
          it is held for. Leftover after a run is held for nobody.
        </Sub>
        <Button size="small" variant="transparent" onClick={() => setShowReleased((v) => !v)}>
          {showReleased ? "Hide released" : "Show released"}
        </Button>
      </DataTable.Toolbar>
      <DataTable.Table
        emptyState={{
          empty: { heading: "No JYT stock is held at a maker", description: "Holds appear when JYT earmarks stock at a maker, or when a run leaves fabric over." },
        }}
      />
      <DataTable.Pagination />
    </DataTable>
  )
}

const JytMaterialsPage = () => {
  // The Pending work board and the emails open the questions with ?tab=asks.
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState(["asks", "makers"].find((x) => x === searchParams.get("tab")) ?? "look")
  const [action, setAction] = useState<Action | null>(null)
  // Its own query on mount: the count on the tab must not wait for the tab to be opened.
  const { count: waiting } = useJytMaterialLines({ needs_look: true })
  const { count: asked } = useMaterialAsks({ status: "open", limit: 1, offset: 0 })
  const { count: offered } = useMakerFabrics({ status: "pending", limit: 1, offset: 0 })
  const close = () => setAction(null)
  const lineFor = (kind: Action["kind"]) => (action?.kind === kind ? action.line : null)

  return (
    <>
      <Container className="p-0">
        <div className="px-6 py-4">
          <Heading>JYT materials</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            JYT's own fabric attached to producers' designs: what is billed, where the fabric is, and what is held at makers.
          </Text>
        </div>
        <Tabs value={tab} onValueChange={setTab}>
          <div className="border-y px-6 py-2">
            <Tabs.List>
              <Tabs.Trigger value="look">
                Needs a look{waiting ? ` (${waiting})` : ""}
              </Tabs.Trigger>
              <Tabs.Trigger value="asks">Asked for{asked ? ` (${asked})` : ""}</Tabs.Trigger>
              <Tabs.Trigger value="makers">Makers' own{offered ? ` (${offered})` : ""}</Tabs.Trigger>
              <Tabs.Trigger value="lines">Bill lines</Tabs.Trigger>
              <Tabs.Trigger value="holds">Holds at makers</Tabs.Trigger>
            </Tabs.List>
          </div>
          <Tabs.Content value="look">
            <NeedsLook onAction={setAction} />
          </Tabs.Content>
          <Tabs.Content value="asks">
            <MaterialAsks />
          </Tabs.Content>
          <Tabs.Content value="makers">
            <MakerFabrics />
          </Tabs.Content>
          <Tabs.Content value="lines">
            <BillLines onAction={setAction} />
          </Tabs.Content>
          <Tabs.Content value="holds">
            <Holds />
          </Tabs.Content>
        </Tabs>
      </Container>
      <BadFabricDrawer line={lineFor("bad-fabric")} onClose={close} />
      <LeftoverDrawer line={lineFor("leftover")} onClose={close} />
      <SettleCutDrawer line={lineFor("settle-cut")} onClose={close} />
      <FreightDrawer line={lineFor("freight")} onClose={close} />
      <ShortfallDrawer line={lineFor("shortfall")} onClose={close} />
    </>
  )
}

export default JytMaterialsPage

export const handle = {
  breadcrumb: () => "JYT materials",
}
