import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Cash } from "@medusajs/icons"
import {
  Badge,
  Button,
  Container,
  DataTable,
  DataTableFilteringState,
  DataTablePaginationState,
  Heading,
  Label,
  Prompt,
  Text,
  Textarea,
  Tooltip,
  createDataTableColumnHelper,
  createDataTableFilterHelper,
  toast,
  useDataTable,
} from "@medusajs/ui"
import { useMemo, useState } from "react"
import { Link, Outlet } from "react-router-dom"

import { TableSkeleton } from "../../components/table/skeleton"
import {
  STORE_CREDITS_PAGE,
  useStoreCreditPartnerNames,
  useStoreCredits,
  useVoidStoreCredit,
} from "../../hooks/api/store-credits"
import {
  MAX_VOID_REASON_LENGTH,
  STATUS_LABEL,
  canVoidCredit,
  creditMoney,
  creditUsed,
  filterCredits,
  statusColor,
  type AdminStoreCredit,
} from "../../lib/store-credit"
import { SinglePartnerCombobox, type PartnerPick } from "../quotes/briefs/create/partner-combobox"

/**
 * /store-credits ("Customer credits" in the sidebar, so it is not mistaken for the loyalty plugin's own
 * "Store Credits" page): every store credit given to a customer, newest first.
 *
 * Network credit is JYT's: it works on our stores and on every partner store
 * that has not switched it off, and JYT pays for it. Partner credit works only
 * in that partner's store and the partner pays for it.
 *
 * What is left and the status come from the server (the ledger), so the status
 * filter narrows the rows already loaded; the partner filter is asked of the
 * server.
 */

type Row = AdminStoreCredit & { partner_name: string | null }

const columnHelper = createDataTableColumnHelper<Row>()
const filterHelper = createDataTableFilterHelper<Row>()

const PAGE_SIZE = 20

const day = (v: string | null) =>
  v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null

const filters = [
  filterHelper.accessor("scope", {
    type: "select",
    label: "Works in",
    options: [
      { label: "Network", value: "network" },
      { label: "One partner's store", value: "partner" },
    ],
  }),
  filterHelper.accessor("status", {
    type: "select",
    label: "Status",
    options: (Object.keys(STATUS_LABEL) as Array<keyof typeof STATUS_LABEL>).map((value) => ({
      label: STATUS_LABEL[value],
      value,
    })),
  }),
]

const StoreCreditsPage = () => {
  const [pagination, setPagination] = useState<DataTablePaginationState>({ pageIndex: 0, pageSize: PAGE_SIZE })
  const [filtering, setFiltering] = useState<DataTableFilteringState>({})
  const [search, setSearch] = useState("")
  const [partner, setPartner] = useState<PartnerPick | null>(null)
  const [voiding, setVoiding] = useState<Row | null>(null)
  const [reason, setReason] = useState("")

  const { store_credits = [], count = 0, isLoading, isError, error } = useStoreCredits({ partner_id: partner?.id })
  const partnerNames = useStoreCreditPartnerNames()
  const voidCredit = useVoidStoreCredit()

  const rows: Row[] = useMemo(
    () =>
      filterCredits(store_credits, {
        scopes: (filtering.scope as string[] | undefined) ?? [],
        statuses: (filtering.status as string[] | undefined) ?? [],
        search,
      }).map((c) => ({ ...c, partner_name: c.partner_id ? partnerNames.get(c.partner_id) ?? null : null })),
    [store_credits, filtering, search, partnerNames]
  )
  const pageRows = useMemo(
    () => rows.slice(pagination.pageIndex * pagination.pageSize, (pagination.pageIndex + 1) * pagination.pageSize),
    [rows, pagination]
  )

  const columns = useMemo(
    () => [
      columnHelper.accessor("customer_email", {
        header: "Customer",
        cell: ({ row }) => (
          <div className="flex min-w-0 max-w-[320px] flex-col py-2">
            <Text size="small" leading="compact" weight="plus" className="truncate" title={row.original.customer_email}>
              {row.original.customer_email}
            </Text>
            {row.original.note ? (
              <Text size="xsmall" className="text-ui-fg-subtle truncate" title={row.original.note}>
                {row.original.note}
              </Text>
            ) : null}
            {!row.original.email_sent_at ? (
              <Tooltip content="We have no record of an email to the customer for this credit.">
                <Text size="xsmall" className="text-ui-fg-muted w-fit cursor-default underline decoration-dotted">
                  Email not sent
                </Text>
              </Tooltip>
            ) : null}
          </div>
        ),
      }),
      columnHelper.accessor("scope", {
        header: "Works in",
        cell: ({ row }) => (
          <div className="flex min-w-0 max-w-[200px] flex-col items-start py-2">
            {row.original.scope === "network" ? (
              <Badge size="2xsmall" color="blue">
                Network
              </Badge>
            ) : (
              <Text size="small" className="w-full truncate" title={row.original.partner_name ?? undefined}>
                {row.original.partner_name || row.original.partner_id || "A partner's store"}
              </Text>
            )}
            <Text size="xsmall" className="text-ui-fg-muted">
              {row.original.funded_by === "jyt" ? "JYT pays" : "The partner pays"}
            </Text>
          </div>
        ),
      }),
      columnHelper.accessor("amount", {
        header: "Given",
        cell: ({ row }) => (
          <Text size="small" className="tabular-nums">
            {creditMoney(row.original.amount, row.original.currency_code)}
          </Text>
        ),
      }),
      columnHelper.accessor("remaining", {
        header: "Left",
        cell: ({ row }) => (
          <Text size="small" className="tabular-nums">
            {creditMoney(row.original.remaining, row.original.currency_code)}
          </Text>
        ),
      }),
      columnHelper.accessor("status", {
        header: "Status",
        cell: ({ row }) => {
          const badge = (
            <Badge size="2xsmall" color={statusColor(row.original.status)}>
              {STATUS_LABEL[row.original.status] ?? row.original.status}
            </Badge>
          )
          return row.original.status === "voided" && row.original.void_reason ? (
            <Tooltip content={`Reason: ${row.original.void_reason}`}>{badge}</Tooltip>
          ) : (
            badge
          )
        },
      }),
      columnHelper.accessor("expires_at", {
        header: "Expires",
        cell: ({ getValue }) => (
          <Text size="small" className="text-ui-fg-subtle whitespace-nowrap">
            {day(getValue()) ?? "No expiry"}
          </Text>
        ),
      }),
      columnHelper.accessor("created_at", {
        header: "Given on",
        cell: ({ row }) => (
          <Text size="small" className="text-ui-fg-subtle whitespace-nowrap">
            {day(row.original.created_at) ?? "-"}
          </Text>
        ),
      }),
      columnHelper.display({
        id: "actions",
        header: "",
        cell: ({ row }) =>
          canVoidCredit(row.original) ? (
            <Button
              size="small"
              variant="transparent"
              className="text-ui-fg-subtle"
              onClick={() => {
                setReason("")
                setVoiding(row.original)
              }}
            >
              Cancel
            </Button>
          ) : null,
      }),
    ],
    []
  )

  const table = useDataTable({
    columns,
    data: pageRows,
    getRowId: (row) => row.id,
    rowCount: rows.length,
    isLoading,
    filters,
    pagination: { state: pagination, onPaginationChange: setPagination },
    search: {
      state: search,
      onSearchChange: (s) => {
        setSearch(s)
        setPagination((p) => ({ ...p, pageIndex: 0 }))
      },
    },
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

  const confirmVoid = async () => {
    if (!voiding) return
    try {
      const out = await voidCredit.mutateAsync({ id: voiding.id, reason: reason.trim() || undefined })
      if (out.already_voided) toast.info("This credit was already cancelled.")
      else {
        // The server's own figure: what it actually cancelled.
        toast.success(
          `Cancelled ${creditMoney(out.cancelled_amount, voiding.currency_code)} of ${voiding.customer_email}'s credit. The customer was not emailed.`
        )
      }
      setVoiding(null)
    } catch (e: any) {
      toast.error(e?.message || "Could not cancel the credit")
    }
  }

  const money = (n: number) => creditMoney(n, voiding?.currency_code)

  return (
    <>
      <Container className="divide-y p-0">
        <DataTable instance={table}>
          <DataTable.Toolbar className="flex flex-col justify-between gap-y-4 px-6 py-4 md:flex-row md:items-start">
            <div className="min-w-0 max-w-[460px]">
              <Heading>Customer credits</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                Credit a customer can spend at checkout. Network credit works on our stores and on every partner
                store that accepts it, and JYT pays for it. Partner credit works only in that partner's store, and
                the partner pays.
              </Text>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <div className="w-[180px]">
                <SinglePartnerCombobox
                  value={partner}
                  onChange={(p) => {
                    setPartner(p)
                    setPagination((s) => ({ ...s, pageIndex: 0 }))
                  }}
                  placeholder="Any partner"
                />
              </div>
              <DataTable.FilterMenu tooltip="Filter" />
              <DataTable.Search placeholder="Search email or note" />
              <Button size="small" variant="secondary" asChild>
                <Link to="give">Give credit</Link>
              </Button>
            </div>
          </DataTable.Toolbar>
          <DataTable.Table
            emptyState={{
              empty: {
                heading: partner ? `No credit for ${partner.name}'s store` : "No store credit given yet",
                description: partner
                  ? "Nobody has given a customer credit for this partner's store."
                  : "Give a customer credit by email. They are emailed, and it comes off their next order.",
              },
              filtered: {
                heading: "No credits match",
                description: "Try another filter or search.",
              },
            }}
          />
          <DataTable.Pagination />
        </DataTable>
        {count > store_credits.length ? (
          <div className="px-6 py-3">
            <Text size="xsmall" className="text-ui-fg-muted">
              Showing the latest {STORE_CREDITS_PAGE} of {count} credits. Filters and search look only at these. Pick a
              partner to narrow the list.
            </Text>
          </div>
        ) : null}
      </Container>

      <Prompt variant="danger" open={!!voiding} onOpenChange={(o) => !o && !voidCredit.isPending && setVoiding(null)}>
        <Prompt.Content>
          <Prompt.Header>
            <Prompt.Title>Cancel this credit?</Prompt.Title>
            <Prompt.Description>
              {voiding
                ? `${money(voiding.remaining)} is left of the ${money(voiding.amount)} given to ${voiding.customer_email}. Only that ${money(voiding.remaining)} is cancelled. What they already spent (${money(creditUsed(voiding))}) stays spent. The customer is not emailed.`
                : ""}
            </Prompt.Description>
          </Prompt.Header>
          <div className="flex flex-col gap-y-1 px-6 pb-4 pt-3">
            <Label size="xsmall" weight="plus" htmlFor="void-reason">
              Reason (optional)
            </Label>
            <Textarea
              id="void-reason"
              rows={2}
              maxLength={MAX_VOID_REASON_LENGTH}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Kept on the credit for our records. The customer does not see it."
            />
          </div>
          <Prompt.Footer>
            <Prompt.Cancel disabled={voidCredit.isPending}>Keep credit</Prompt.Cancel>
            <Button size="small" variant="danger" isLoading={voidCredit.isPending} onClick={confirmVoid}>
              {voiding ? `Cancel ${money(voiding.remaining)}` : "Cancel credit"}
            </Button>
          </Prompt.Footer>
        </Prompt.Content>
      </Prompt>

      <Outlet />
    </>
  )
}

export default StoreCreditsPage

export const config = defineRouteConfig({
  label: "Customer credits",
  nested: "/customers",
  icon: Cash,
})

export const handle = {
  breadcrumb: () => "Customer credits",
}
