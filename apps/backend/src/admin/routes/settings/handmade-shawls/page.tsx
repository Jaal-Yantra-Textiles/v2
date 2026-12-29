import { defineRouteConfig } from "@medusajs/admin-sdk"
import {
  Badge,
  Container,
  DataTable,
  DataTablePaginationState,
  Heading,
  StatusBadge,
  Text,
  createDataTableColumnHelper,
  useDataTable,
} from "@medusajs/ui"
import { useState } from "react"
import { useNavigate } from "react-router-dom"

import { TableSkeleton } from "../../../components/table/skeleton"
import { ShawlToReview, useShawlsToReview } from "../../../hooks/api/gst-marks"

/**
 * Shawls charged 18% GST because nobody at JYT has marked them handmade.
 * Read only: a row opens the product, and the mark is set there.
 */
const columnHelper = createDataTableColumnHelper<ShawlToReview>()
const PAGE_SIZE = 20

const rupees = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n)

const columns = [
  columnHelper.accessor("title", {
    header: "Product",
    cell: ({ row }) => (
      <div className="flex max-w-[320px] flex-col py-2">
        <Text size="small" leading="compact" weight="plus" className="truncate">
          {row.original.title}
        </Text>
        <Text size="xsmall" className="text-ui-fg-subtle truncate">
          {row.original.stores.join(", ") || "No store"}
        </Text>
      </div>
    ),
  }),
  columnHelper.accessor("highest_price", {
    header: "Highest price",
    cell: ({ getValue }) => <Text size="small">{rupees(getValue())}</Text>,
  }),
  columnHelper.accessor("hs_code", {
    header: "HSN",
    cell: ({ row }) =>
      row.original.marked_but_wrong_hsn ? (
        <Badge size="2xsmall" color="orange">
          Marked, wrong HSN: {row.original.hs_code ?? "none"}
        </Badge>
      ) : (
        <Text size="small">{row.original.hs_code ?? "Not set"}</Text>
      ),
  }),
  columnHelper.accessor("partner_says", {
    header: "Partner says",
    cell: ({ getValue }) => {
      const says = getValue()
      return <Text size="small">{says === null ? "Nothing yet" : says ? "Handmade" : "Not handmade"}</Text>
    },
  }),
  columnHelper.accessor("status", {
    header: "Status",
    cell: ({ getValue }) => (
      <StatusBadge color={getValue() === "published" ? "green" : "grey"}>
        {getValue() === "published" ? "Published" : "Not published"}
      </StatusBadge>
    ),
  }),
]

const HandmadeShawlsPage = () => {
  const navigate = useNavigate()
  const [pagination, setPagination] = useState<DataTablePaginationState>({ pageIndex: 0, pageSize: PAGE_SIZE })
  const { data, isLoading, isError, error } = useShawlsToReview({
    limit: pagination.pageSize,
    offset: pagination.pageIndex * pagination.pageSize,
  })

  const table = useDataTable({
    columns,
    data: data?.products ?? [],
    getRowId: (row) => row.product_id,
    rowCount: data?.count ?? 0,
    isLoading,
    onRowClick: (_, row) => navigate(`/products/${row.product_id}`),
    pagination: { state: pagination, onPaginationChange: setPagination },
  })

  if (isError) throw error

  if (isLoading) {
    return <TableSkeleton layout="fill" rowCount={8} search={false} filters={false} orderBy={false} pagination />
  }

  return (
    <Container className="p-0">
      <DataTable instance={table}>
        <DataTable.Toolbar className="flex flex-col items-start gap-y-1 px-6 py-4">
          <Heading>Shawls to check</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Over ₹2,500 and not marked handmade, so GST is 18%. Open one to mark it: a handmade shawl is 5%.
          </Text>
        </DataTable.Toolbar>
        <DataTable.Table
          emptyState={{
            empty: { heading: "Nothing to check", description: "No unmarked shawl is over ₹2,500." },
          }}
        />
        <DataTable.Pagination />
      </DataTable>
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Handmade shawls" })

export const handle = { breadcrumb: () => "Handmade shawls" }

export default HandmadeShawlsPage
