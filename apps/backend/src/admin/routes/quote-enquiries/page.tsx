import {
  Button,
  Container,
  DataTable,
  DataTableFilteringState,
  DataTablePaginationState,
  Heading,
  StatusBadge,
  Text,
  createDataTableColumnHelper,
  createDataTableFilterHelper,
  useDataTable,
} from "@medusajs/ui"
import { defineRouteConfig } from "@medusajs/admin-sdk"
import { InboxSolid } from "@medusajs/icons"
import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"

import { TableSkeleton } from "../../components/table/skeleton"
import { AdminEnquiry, useQuoteEnquiries } from "../../hooks/api/quote-enquiries"
import { ENQUIRY_STATUS } from "./lib/status"

/**
 * Producer enquiries (#2856): a job we post FOR a producer partner, answered
 * by the supplier partners we invite, each with a normal partner quote.
 * Listed like Quotes and Briefs: a DataTable, filters and paging on the server.
 */
const PAGE_SIZE = 20
const columnHelper = createDataTableColumnHelper<AdminEnquiry>()
const filterHelper = createDataTableFilterHelper<AdminEnquiry>()

const QuoteEnquiriesPage = () => {
  const navigate = useNavigate()
  const [pagination, setPagination] = useState<DataTablePaginationState>({ pageIndex: 0, pageSize: PAGE_SIZE })
  const [filtering, setFiltering] = useState<DataTableFilteringState>({})

  const { data, isLoading } = useQuoteEnquiries({
    limit: pagination.pageSize,
    offset: pagination.pageIndex * pagination.pageSize,
    ...(filtering.status ? { status: String(filtering.status) } : {}),
  })

  const columns = useMemo(
    () => [
      columnHelper.accessor("title", { header: "Buying request" }),
      columnHelper.accessor("buyer_partner", {
        header: "Asked by",
        cell: ({ row }) =>
          row.original.from_shop
            ? `${row.original.for_customer_name ?? "A buyer"} (from a shop)`
            : row.original.buyer_partner?.name ?? row.original.buyer_partner_id,
      }),
      columnHelper.accessor("status", {
        header: "Status",
        cell: ({ getValue }) => {
          const s = ENQUIRY_STATUS[getValue()]
          return <StatusBadge color={s?.color ?? "grey"}>{s?.label ?? getValue()}</StatusBadge>
        },
      }),
      columnHelper.display({
        id: "help",
        header: "Our help",
        cell: ({ row }) => (row.original.wants_jyt_help ? <StatusBadge color="purple">Asked for</StatusBadge> : null),
      }),
      columnHelper.display({
        id: "suppliers",
        header: "Suppliers",
        cell: ({ row }) => row.original.suppliers?.length ?? 0,
      }),
      columnHelper.display({
        id: "quotes",
        header: "Quotes",
        cell: ({ row }) => {
          const n = row.original.quotes?.length ?? 0
          return n === 0 ? "None yet" : n
        },
      }),
      columnHelper.accessor("created_at", {
        header: "Created",
        cell: ({ getValue }) => new Date(getValue()).toLocaleDateString(),
      }),
    ],
    []
  )

  const filters = useMemo(
    () => [
      filterHelper.accessor("status", {
        type: "select",
        label: "Status",
        options: Object.entries(ENQUIRY_STATUS).map(([value, s]) => ({ value, label: s.label })),
      }),
    ],
    []
  )

  const table = useDataTable({
    columns,
    data: data?.enquiries ?? [],
    getRowId: (row) => row.id,
    rowCount: data?.count ?? 0,
    isLoading,
    filters,
    onRowClick: (_e, row) => navigate(`/quote-enquiries/${row.id}`),
    pagination: { state: pagination, onPaginationChange: setPagination },
    filtering: { state: filtering, onFilteringChange: setFiltering },
  })

  if (isLoading && !data) {
    return <TableSkeleton layout="fill" rowCount={10} filters={true} pagination={true} />
  }

  return (
    <Container className="divide-y p-0">
      <DataTable instance={table}>
        <DataTable.Toolbar className="flex flex-col justify-between gap-y-4 px-6 py-4 md:flex-row">
          <div>
            <Heading>Buying requests</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Asked by a producer, or by a buyer on a partner's shop. Each supplier answers with its own quote.
            </Text>
          </div>
          <div className="flex items-center gap-x-2">
            <DataTable.FilterMenu tooltip="Filter buying requests" />
            <Button size="small" onClick={() => navigate("/quote-enquiries/create")}>
              New buying request
            </Button>
          </div>
        </DataTable.Toolbar>
        <DataTable.Table
          emptyState={{
            empty: {
              heading: "No buying requests yet",
              description: "Post one when a producer needs material or work from other partners.",
            },
            filtered: { heading: "No matching buying requests", description: "No buying request has this status." },
          }}
        />
        <DataTable.Pagination />
      </DataTable>
    </Container>
  )
}

/** Beside Quotes under Orders, the same way `routes/quotes` is configured. */
export const config = defineRouteConfig({
  label: "Buying requests",
  icon: InboxSolid,
  nested: "/orders",
})

export const handle = { breadcrumb: () => "Buying requests" }

export default QuoteEnquiriesPage
