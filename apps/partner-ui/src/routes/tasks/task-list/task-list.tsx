import { createDataTableColumnHelper } from "@medusajs/ui"
import { Container, Heading } from "@medusajs/ui"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { SingleColumnPage } from "../../../components/layout/pages"
import { Filter } from "../../../components/table/data-table"
import { _DataTable } from "../../../components/table/data-table/data-table"
import { PartnerAssignedTask, usePartnerAssignedTasks } from "../../../hooks/api/partner-assigned-tasks"
import { isJytStep } from "../../../lib/task-row"
import { DateCell } from "../../../components/table/table-cells/common/date-cell"
import { useDataTable } from "../../../hooks/use-data-table"
import { useQueryParams } from "../../../hooks/use-query-params"

const columnHelper = createDataTableColumnHelper<PartnerAssignedTask>()

const PAGE_SIZE = 20

const TASK_STATUS_OPTIONS = [
  { label: "Pending", value: "pending" },
  { label: "In Progress", value: "in_progress" },
  { label: "Assigned", value: "assigned" },
  { label: "Accepted", value: "accepted" },
  { label: "Completed", value: "completed" },
  { label: "Cancelled", value: "cancelled" },
]

const EXCLUDED_TASK_STATUSES = ["completed", "cancelled"]

export const TaskList = () => {
  const raw = useQueryParams(["offset", "q", "status", "priority", "order"])
  const offset = raw.offset ? Number(raw.offset) : 0
  const q = raw.q?.trim() || ""
  const statusFilter = raw.status?.trim() || ""
  const priorityFilter = raw.priority?.trim() || ""
  const order = raw.order?.trim() || ""

  const { t } = useTranslation()
  const { tasks, isPending, isError, error } = usePartnerAssignedTasks()

  const filteredSorted = useMemo(() => {
    const text = q.toLowerCase()

    let data = (tasks || []).filter((task) => {
      const title = String(task.title || "").toLowerCase()
      const description = String(task.description || "").toLowerCase()
      const status = String(task.status || "").toLowerCase()
      const priority = String(task.priority || "").toLowerCase()

      if (statusFilter) {
        if (status !== statusFilter.toLowerCase()) {
          return false
        }
      } else if (EXCLUDED_TASK_STATUSES.includes(task.status ?? "")) {
        return false
      }

      if (priorityFilter) {
        const p = priorityFilter.toLowerCase()
        if (!priority.includes(p)) {
          return false
        }
      }

      if (!text) {
        return true
      }

      return (
        title.includes(text) ||
        description.includes(text) ||
        String(task.production_run?.design_name || "")
          .toLowerCase()
          .includes(text) ||
        status.includes(text) ||
        priority.includes(text)
      )
    })

    if (order) {
      const desc = order.startsWith("-")
      const key = (desc ? order.slice(1) : order) as keyof PartnerAssignedTask

      data = [...data].sort((a, b) => {
        const av = (a as any)?.[key]
        const bv = (b as any)?.[key]

        if (av == null && bv == null) {
          return 0
        }
        if (av == null) {
          return desc ? 1 : -1
        }
        if (bv == null) {
          return desc ? -1 : 1
        }

        const aStr = String(av)
        const bStr = String(bv)
        const cmp = aStr.localeCompare(bStr)
        return desc ? -cmp : cmp
      })
    }

    return data
  }, [order, priorityFilter, q, statusFilter, tasks])

  const pagedTasks = useMemo(() => {
    return filteredSorted.slice(offset, offset + PAGE_SIZE)
  }, [filteredSorted, offset])

  const filters = useMemo<Filter[]>(
    () => [
      {
        type: "select",
        key: "status",
        label: "Status",
        options: TASK_STATUS_OPTIONS,
      },
      {
        type: "string",
        key: "priority",
        label: "Priority",
      },
    ],
    []
  )

  const columns = useMemo(
    () => [
      columnHelper.accessor("title", {
        header: () => "Title",
        cell: ({ getValue, row }) => (
          <div className="flex min-w-0 flex-col">
            <span className="truncate">{getValue() ? String(getValue()) : "-"}</span>
            {row.original.production_run?.design_name ? (
              <span className="text-ui-fg-muted txt-compact-xsmall truncate">
                {row.original.production_run.design_name}
              </span>
            ) : null}
          </div>
        ),
      }),
      columnHelper.accessor("status", {
        header: () => "Status",
        cell: ({ getValue, row }) =>
          isJytStep(row.original) && getValue() !== "completed"
            ? t("partner.workOrders.tracking.byJyt")
            : getValue()
            ? String(getValue())
            : "-",
      }),
      columnHelper.accessor("priority", {
        header: () => "Priority",
        cell: ({ getValue }) => (getValue() ? String(getValue()) : "-"),
      }),
      columnHelper.accessor("updated_at", {
        header: () => "Updated",
        cell: ({ getValue }) => <DateCell date={getValue() as string | null | undefined} />,
      }),
    ],
    [t]
  )

  const { table } = useDataTable({
    data: pagedTasks,
    columns,
    enablePagination: true,
    count: filteredSorted.length,
    pageSize: PAGE_SIZE,
  })

  if (isError) {
    throw error
  }

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
      <Container className="divide-y p-0">
        <div className="flex flex-col gap-y-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Heading>Tasks</Heading>
        </div>
        <_DataTable
          columns={columns}
          table={table}
          pagination
          navigateTo={(row) => `/tasks/${row.original.id}`}
          count={filteredSorted.length}
          isLoading={isPending}
          pageSize={PAGE_SIZE}
          filters={filters}
          orderBy={[
            { key: "title", label: "Title" },
            { key: "created_at", label: "Created" },
            { key: "updated_at", label: "Updated" },
          ]}
          search
          queryObject={raw}
          noRecords={{
            message: "No tasks",
          }}
        />
      </Container>
    </SingleColumnPage>
  )
}
