import { useMemo, useState } from "react"
import { Link, Outlet, useNavigate } from "react-router-dom"
import {
  Badge,
  Button,
  Container,
  DataTable,
  DataTableFilteringState,
  DataTablePaginationState,
  Heading,
  Text,
  createDataTableColumnHelper,
  createDataTableFilterHelper,
  useDataTable,
} from "@medusajs/ui"

import { TableSkeleton } from "../../components/table/skeleton"
import { AdminDyeJobListItem, PAYOUT_HOLD_LABEL, useDyeJobs } from "../../hooks/api/dye-jobs"
import { DyeJobStatusBadge, formatInr, formatMetres } from "./_components/dye-job-badges"

/**
 * /dye-jobs (#2766) — every batch of fabric sent to a dyer, newest first.
 * Reached from the Production hub; no sidebar entry of its own.
 */

const columnHelper = createDataTableColumnHelper<AdminDyeJobListItem>()
const filterHelper = createDataTableFilterHelper<AdminDyeJobListItem>()

const STATUS_OPTIONS = [
  { label: "Draft", value: "draft" },
  { label: "With the dyer", value: "sent_to_partner" },
  { label: "Dyeing", value: "in_progress" },
  { label: "Done", value: "completed" },
  { label: "Cancelled", value: "cancelled" },
]

const PAGE_SIZE = 20

const columns = [
  columnHelper.accessor("partner_name", {
    header: "Dyer",
    cell: ({ row }) =>
      row.original.draft ? (
        <Text size="small" className="text-ui-fg-muted">
          Not chosen yet
        </Text>
      ) : (
        <Text size="small" leading="compact" weight="plus">
          {row.original.partner_name || "—"}
        </Text>
      ),
  }),
  columnHelper.accessor("target_color", {
    header: "Dyed to",
    cell: ({ getValue }) => <Text size="small">{getValue() || "—"}</Text>,
  }),
  columnHelper.display({
    id: "metres",
    header: "Metres",
    cell: ({ row }) => {
      const j = row.original
      return (
        <Text size="small">
          {formatMetres(j.metres_sent)} sent
          {j.metres_out != null ? ` · ${formatMetres(j.metres_out)} back` : ""}
        </Text>
      )
    },
  }),
  columnHelper.accessor("pay", {
    header: "Dyer's pay",
    cell: ({ getValue }) => <Text size="small">{formatInr(getValue())}</Text>,
  }),
  columnHelper.accessor("status", {
    header: "Status",
    cell: ({ row }) => <DyeJobStatusBadge job={row.original} />,
  }),
  columnHelper.display({
    id: "pay_state",
    header: "Pay",
    cell: ({ row }) => {
      const j = row.original
      if (j.draft || j.status === "cancelled") return <Text size="small" className="text-ui-fg-muted">—</Text>
      if (!j.payout_hold) return <Badge size="2xsmall" color="green">Can be paid</Badge>
      return (
        <Badge size="2xsmall" color={j.payout_hold === "check_failed" ? "red" : "orange"}>
          {PAYOUT_HOLD_LABEL[j.payout_hold]}
        </Badge>
      )
    },
  }),
  columnHelper.accessor("created_at", {
    header: "Sent on",
    cell: ({ getValue }) => {
      const v = getValue()
      return (
        <Text size="small" className="text-ui-fg-subtle">
          {v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}
        </Text>
      )
    },
  }),
]

const filters = [
  filterHelper.accessor("status", {
    type: "select",
    label: "Status",
    options: STATUS_OPTIONS,
  }),
]

const DyeJobsPage = () => {
  const navigate = useNavigate()
  const [pagination, setPagination] = useState<DataTablePaginationState>({ pageIndex: 0, pageSize: PAGE_SIZE })
  const [filtering, setFiltering] = useState<DataTableFilteringState>({})

  // The API filters one status at a time; the filter menu allows several.
  const statusFilter = (filtering.status as string[] | undefined) ?? []
  const { dye_jobs = [], isLoading, isError, error } = useDyeJobs(
    statusFilter.length === 1 ? { status: statusFilter[0] } : undefined
  )

  const rows = useMemo(
    () => (statusFilter.length > 1 ? dye_jobs.filter((j) => statusFilter.includes(j.status)) : dye_jobs),
    [dye_jobs, statusFilter]
  )
  const pageRows = useMemo(
    () => rows.slice(pagination.pageIndex * pagination.pageSize, (pagination.pageIndex + 1) * pagination.pageSize),
    [rows, pagination]
  )

  const table = useDataTable({
    columns,
    data: pageRows,
    getRowId: (row) => row.production_run_id,
    rowCount: rows.length,
    isLoading,
    filters,
    onRowClick: (_, row) => navigate(`/dye-jobs/${row.production_run_id}`),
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

  if (isLoading) {
    return <TableSkeleton layout="fill" rowCount={8} filters pagination />
  }

  return (
    <>
      <Container className="divide-y p-0">
        <DataTable instance={table}>
          <DataTable.Toolbar className="flex flex-col justify-between gap-y-4 px-6 py-4 md:flex-row">
            <div>
              <Heading>Dye jobs</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                Fabric sent to a dyer and returned as a dyed colour. The dyer is paid on metres sent, once the
                dyed fabric passes a check.
              </Text>
            </div>
            <div className="flex items-center gap-x-2">
              <DataTable.FilterMenu tooltip="Filter by status" />
              <Button size="small" variant="secondary" asChild>
                <Link to="create">Send fabric to a dyer</Link>
              </Button>
            </div>
          </DataTable.Toolbar>
          <DataTable.Table
            emptyState={{
              empty: {
                heading: "No dye jobs yet",
                description: "Send fabric to a dyer to start one.",
              },
              filtered: {
                heading: "No dye jobs match",
                description: "Try another status.",
              },
            }}
          />
          <DataTable.Pagination />
        </DataTable>
      </Container>
      <Outlet />
    </>
  )
}

export default DyeJobsPage

export const handle = {
  breadcrumb: () => "Dye jobs",
}
