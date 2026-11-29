import {
  Container,
  Heading,
  Text,
  DataTable,
  useDataTable,
  createDataTableFilterHelper,
  DataTablePaginationState,
  DataTableFilteringState,
  DataTableSortingState,
  Button,
  Badge,
  StatusBadge,
  Tooltip,
  TooltipProvider,
} from "@medusajs/ui";
import { Outlet, useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData } from "@tanstack/react-query";
import { defineRouteConfig } from "@medusajs/admin-sdk";
import { ToolsSolid, PencilSquare, InformationCircleSolid } from "@medusajs/icons";
import CreateButton from "../../../components/creates/create-button";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EntityActions } from "../../../components/persons/personsActions";
import { createColumnHelper } from "@tanstack/react-table";
import { AdminInventoryOrder, AdminInventoryOrdersQuery, useInventoryOrders } from "../../../hooks/api/inventory-orders";
import debounce from "lodash/debounce";
import isEqual from "lodash/isEqual";
import { SaveViewDialog } from "../../../components/views/save-view-dialog";
import { useViewConfigurationActions } from "../../../hooks/use-view-configurations";
import type { ViewConfiguration } from "../../../hooks/api/views";
import { usePartners } from "../../../hooks/api/partners";
import { AwaitingCountCard } from "../../../components/inventory-orders/awaiting-count-card";
import {
  PARTNER_STATUS_LABELS,
  getPartnerWorkStatus,
  getStatusBadgeColor,
} from "../../../lib/work-status";

const columnHelper = createColumnHelper<AdminInventoryOrder>();
export const useColumns = () => {
  const columns = useMemo(() => [
    columnHelper.display({
      id: "partner",
      header: "Partner",
      // Derived via the partner-inventory-order link (not an order column) →
      // not server-sortable. Replaces the "Order ID" column; line details ride
      // in the tooltip.
      cell: ({ row }) => {
        const partner = row.original.partner;
        const orderLines = (row.original as any).order_lines || [];
        const name = partner?.name;
        return (
          <div className="flex items-center gap-1.5">
            <span className="text-ui-fg-base">{name || "—"}</span>
            {orderLines.length > 0 && (
              <TooltipProvider>
                <Tooltip
                  content={
                    <div className="flex flex-col gap-y-1">
                      {orderLines.map((line: any, i: number) => {
                        // The item's current title first: `material_name`
                        // is a copy from order time and misses a rename.
                        const label =
                          line.inventory_items?.[0]?.title ||
                          line.material_name ||
                          line.inventory_items?.[0]?.sku ||
                          "Item";
                        return (
                          <span key={line.id ?? i} className="text-ui-fg-base">
                            {label} — Qty {line.quantity} × ₹
                            {(Number(line.price) || 0) +
                              (Number(line.extra_cost) || 0)}
                          </span>
                        );
                      })}
                    </div>
                  }
                >
                  <InformationCircleSolid className="text-ui-fg-muted" />
                </Tooltip>
              </TooltipProvider>
            )}
          </div>
        );
      },
    }),
    columnHelper.accessor("status", { header: "Status", enableSorting: true }),
    columnHelper.display({
      id: "work_status",
      header: "Work status",
      // Derived (not a DB column) → not server-sortable.
      cell: ({ row }) => {
        const ws = getPartnerWorkStatus(row.original);
        if (!ws) return <span className="text-ui-fg-muted">—</span>;
        return (
          <StatusBadge color={getStatusBadgeColor(ws)} className="text-nowrap">
            {PARTNER_STATUS_LABELS[ws] ?? ws}
          </StatusBadge>
        );
      },
    }),
    columnHelper.accessor("quantity", { header: "Quantity", enableSorting: true }),
    columnHelper.accessor("total_price", { header: "Total Price", enableSorting: true }),
    columnHelper.accessor("order_date", {
      header: "Order Date",
      enableSorting: true,
      cell: info => {
        const val = info.getValue<string>();
        return val ? new Date(val).toLocaleDateString() : "-";
      },
    }),
  ], []);

  const orderActionsConfig = {
    actions: [
      {
        icon: <PencilSquare />,
        label: "Edit",
        to: (order: AdminInventoryOrder) => `/orders/inventory/${order.id}/edit`,
      },
    ],
  };

  return useMemo(
    () => [
      ...columns,
      columnHelper.display({
        id: "actions",
        cell: ({ row }) => (
          <EntityActions
            entity={row.original}
            actionsConfig={orderActionsConfig}
          />
        ),
      }),
    ],
    [columns],
  );
};

const InventoryOrdersPage = () => {
  const navigate = useNavigate();
  const [, setSearchParams] = useSearchParams();

  const [pagination, setPagination] = useState<DataTablePaginationState>({
    pageSize: 10,
    pageIndex: 0,
  });
  const [filtering, setFiltering] = useState<DataTableFilteringState>({});
  // Default to newest-first so the most recent orders are on top (#784). Maps to
  // the server `order=order_date:DESC` directive; users can re-sort any column.
  const [sorting, setSorting] = useState<DataTableSortingState | null>({
    id: "order_date",
    desc: true,
  });
  const [search, setSearch] = useState<string>("");
  const [selectedViewId, setSelectedViewId] = useState("default");
  const [initializedFromView, setInitializedFromView] = useState(false);
  const [isSaveDialogOpen, setIsSaveDialogOpen] = useState(false);
  const [editingView, setEditingView] = useState<ViewConfiguration | null>(null);
  const [baselineConfiguration, setBaselineConfiguration] = useState<{
    filters: DataTableFilteringState;
    search: string;
  }>({
    filters: {},
    search: "",
  });
  const [tableUiResetKey, setTableUiResetKey] = useState(0);

  const {
    listViews,
    activeView,
    setActiveView,
  } = useViewConfigurationActions("inventory_orders");
  const views = listViews.data?.view_configurations || [];
  const currentActiveView = activeView.data?.view_configuration || null;

  const handleFilterChange = useCallback(
    debounce((newFilters: DataTableFilteringState) => {
      setFiltering(newFilters);
    }, 300),
    []
  );

  const handleSearchChange = useCallback(
    debounce((newSearch: string) => {
      setSearch(newSearch);
    }, 300),
    []
  );

  const offset = pagination.pageIndex * pagination.pageSize;

  const orderParam = sorting?.id
    ? `${sorting.id}:${sorting.desc ? "DESC" : "ASC"}`
    : undefined;

  const {
    inventory_orders,
    count,
    isLoading,
    isError,
    error,
    refetch,
  } = useInventoryOrders(
    {
      limit: pagination.pageSize,
      offset: offset,
      q: search || undefined,
      order: orderParam,
      ...(Object.keys(filtering).length > 0 ?
        Object.entries(filtering).reduce((acc: AdminInventoryOrdersQuery, [key, value]) => {
          if (!value) return acc;

          if (key === 'status') {
            if (Array.isArray(value)) {
              if (value.length > 0) {
                acc.status = value[0] as string;
              }
            } else {
              acc.status = value as string;
            }
          } else if (key === 'order_date') {
            acc.order_date = value as string;
          } else if (key === 'shipment_status') {
            const shipmentValue = Array.isArray(value) ? value[0] : value;
            if (shipmentValue) {
              acc.shipment_status = shipmentValue as string;
            }
          } else if (key === 'partner_id') {
            const partnerValue = Array.isArray(value) ? value[0] : value;
            if (partnerValue) {
              (acc as any).partner_id = partnerValue as string;
            }
          }
          return acc;
        }, {} as AdminInventoryOrdersQuery) : {}),
    },
    {
      placeholderData: keepPreviousData,
    },
  );

  // Count of orders with an India Post request waiting for the team. Its own
  // query (limit 1, we only read `count`), loaded on mount.
  const { count: bookingRequestedCount } = useInventoryOrders({
    limit: 1,
    offset: 0,
    shipment_status: "booking_pending",
  });
  const showBookingRequested = () => {
    const next = { ...filtering, shipment_status: ["booking_pending"] } as DataTableFilteringState;
    setFiltering(next);
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
    syncFiltersToSearchParams(next, search);
    setTableUiResetKey((prev) => prev + 1);
  };

  const columns = useColumns();
  // Load enough partners that the filter dropdown isn't silently truncated
  // (#784 — was capped at 100). If the partner roster ever outgrows this, the
  // filter should move to an async/typeahead lookup.
  const { partners: partnerResults = [] } = usePartners({ limit: 1000, offset: 0 });
  const partnerFilterOptions = useMemo(
    () =>
      (partnerResults || [])
        .filter((partner) => partner?.id && partner?.name)
        .map((partner) => ({
          label: partner.name,
          value: partner.id,
        })),
    [partnerResults],
  );

  const filterHelper = createDataTableFilterHelper<AdminInventoryOrder>();
  const filters = [
    filterHelper.accessor("status", {
      type: "select",
      label: "Status",
      // Keep in sync with INVENTORY_ORDER_STATUS (modules/inventory_orders/
      // constants.ts). "Partial" is system-set on short fulfillments but must
      // be filterable here (#778 H8).
      options: [
        { label: "Pending", value: "Pending" },
        { label: "Processing", value: "Processing" },
        { label: "Ready for Delivery", value: "Ready for Delivery" },
        { label: "Shipped", value: "Shipped" },
        { label: "Partial", value: "Partial" },
        { label: "Delivered", value: "Delivered" },
        { label: "Cancelled", value: "Cancelled" },
      ],
    }),
    filterHelper.accessor("order_date", {
      type: "date",
      label: "Order Date",
      options: [],
    }),
    filterHelper.accessor("partner_id" as any, {
      type: "select",
      label: "Partner",
      options: partnerFilterOptions,
    }),
    // Not an order column: the server resolves it from the order's shipments
    // (`shipment_status` on GET /admin/inventory-orders).
    filterHelper.accessor("shipment_status" as any, {
      type: "select",
      label: "Shipment",
      options: [
        { label: "Booking requested", value: "booking_pending" },
        { label: "Booked, awaiting pickup", value: "created" },
        { label: "Pickup scheduled", value: "pickup_scheduled" },
        { label: "In transit", value: "in_transit" },
      ],
    }),
  ];

  const filterIds = useMemo(() => filters.map((filter) => filter.id), [filters]);

  const syncFiltersToSearchParams = useCallback(
    (filtersState: DataTableFilteringState, searchValue?: string) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        filterIds.forEach((filterId) => next.delete(filterId));
        next.delete("offset");

        Object.entries(filtersState).forEach(([key, value]) => {
          if (
            value === undefined ||
            value === null ||
            (typeof value === "string" && value.trim() === "") ||
            (Array.isArray(value) && value.length === 0) ||
            (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0)
          ) {
            next.delete(key);
            return;
          }
          const stringValue =
            typeof value === "string" ? value : JSON.stringify(value);
          next.set(key, stringValue);
        });

        if (searchValue) {
          next.set("q", searchValue);
        } else {
          next.delete("q");
        }

        return next;
      });
    },
    [filterIds, setSearchParams],
  );

  const normalizeFilteringState = useCallback(
    (state: DataTableFilteringState) => {
      return Object.entries(state).reduce<DataTableFilteringState>((acc, [key, value]) => {
        if (
          value === undefined ||
          value === null ||
          (typeof value === "string" && value.trim() === "") ||
          (Array.isArray(value) && value.length === 0) ||
          (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0)
        ) {
          return acc;
        }
        acc[key] = value;
        return acc;
      }, {});
    },
    [],
  );

  const applyViewConfiguration = useCallback(
    (
      config?: ViewConfiguration["configuration"] | null,
      options?: { setBaseline?: boolean },
    ) => {
      const nextFilters = config?.filters || {};
      const nextSearch = config?.search || "";
      setFiltering(nextFilters);
      setSearch(nextSearch);
      syncFiltersToSearchParams(nextFilters, nextSearch);
      setTableUiResetKey((prev) => prev + 1);

      if (options?.setBaseline) {
        setBaselineConfiguration({
          filters: normalizeFilteringState(nextFilters),
          search: nextSearch,
        });
      }
    },
    [normalizeFilteringState, syncFiltersToSearchParams],
  );

  useEffect(() => {
    if (!currentActiveView || initializedFromView) {
      return;
    }
    applyViewConfiguration(currentActiveView.configuration, { setBaseline: true });
    setInitializedFromView(true);
  }, [applyViewConfiguration, currentActiveView, initializedFromView]);

  useEffect(() => {
    setSelectedViewId(currentActiveView?.id || "default");
  }, [currentActiveView]);

  const handleViewSelect = async (value: string) => {
    setSelectedViewId(value);
    if (value === "default") {
      await setActiveView.mutateAsync(null);
      applyViewConfiguration(null, { setBaseline: true });
      return;
    }

    await setActiveView.mutateAsync(value);
    const selectedView = views.find((view) => view.id === value);
    applyViewConfiguration(selectedView?.configuration || null, {
      setBaseline: true,
    });
  };

  const normalizedFiltering = useMemo(
    () => normalizeFilteringState(filtering),
    [filtering, normalizeFilteringState],
  );

  const currentConfiguration = useMemo(
    () => ({
      filters: normalizedFiltering,
      sorting: null,
      search,
    }),
    [normalizedFiltering, search],
  );

  const hasConfigurationChanged = useMemo(() => {
    return (
      !isEqual(normalizedFiltering, baselineConfiguration.filters) ||
      (search || "") !== (baselineConfiguration.search || "")
    );
  }, [baselineConfiguration, normalizedFiltering, search]);

  const handleSaveView = () => {
    setEditingView(null);
    setIsSaveDialogOpen(true);
  };

  const handleUpdateView = () => {
    if (!currentActiveView) {
      return;
    }
    setEditingView(currentActiveView);
    setIsSaveDialogOpen(true);
  };

  const handleDialogClose = () => {
    setIsSaveDialogOpen(false);
    setEditingView(null);
  };

  const handleViewSaved = (view: ViewConfiguration) => {
    setIsSaveDialogOpen(false);
    setEditingView(null);
    applyViewConfiguration(view.configuration, { setBaseline: true });
    setSelectedViewId(view.id);
  };

  const isViewSelectorDisabled =
    setActiveView.isPending || listViews.isLoading || activeView.isLoading;

  const filterBarContent = hasConfigurationChanged ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button size="small" variant="secondary" onClick={handleSaveView}>
        Save view
      </Button>
      {currentActiveView && (
        <Button size="small" variant="secondary" onClick={handleUpdateView}>
          Update view
        </Button>
      )}
    </div>
  ) : null;

  const table = useDataTable({
    columns,
    data: inventory_orders ?? [],
    getRowId: (row) => row.id as string,
    onRowClick: (_, row) => {
      navigate(`/orders/inventory/${row.id}`);
    },
    rowCount: count,
    isLoading,
    filters,
    pagination: {
      state: pagination,
      onPaginationChange: setPagination,
    },
    search: {
      state: search,
      onSearchChange: handleSearchChange,
    },
    filtering: {
      state: filtering,
      onFilteringChange: handleFilterChange,
    },
    sorting: {
      state: sorting,
      onSortingChange: setSorting,
    },
  });

  return (
    <div>
      <AwaitingCountCard />
      <Container className="divide-y p-0">
        <DataTable key={tableUiResetKey} instance={table}>
          <DataTable.Toolbar
            filterBarContent={filterBarContent}
            className="flex flex-col md:flex-row justify-between gap-y-4 px-6 py-4"
          >
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <Heading>Inventory Orders</Heading>
                <Text className="text-ui-fg-subtle" size="small">
                  Manage all your inventory orders from here
                </Text>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleViewSelect("default")}
                  disabled={isViewSelectorDisabled}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    selectedViewId === "default"
                      ? "border-ui-border-strong bg-ui-bg-subtle text-ui-fg-base"
                      : "border-transparent bg-ui-bg-base text-ui-fg-subtle hover:text-ui-fg-base"
                  }`}
                >
                  Default
                </button>
                |
                {views.map((view) => (
                  <button
                    key={view.id}
                    type="button"
                    onClick={() => handleViewSelect(view.id)}
                    disabled={isViewSelectorDisabled}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      selectedViewId === view.id
                        ? "border-ui-border-strong bg-ui-bg-subtle text-ui-fg-base"
                        : "border-transparent bg-ui-bg-base text-ui-fg-subtle hover:text-ui-fg-base"
                    }`}
                  >
                    {view.name}
                  </button>
                ))}
                {hasConfigurationChanged && (
                  <Badge size="2xsmall" color="orange">
                    Unsaved changes
                  </Badge>
                )}
                {!!bookingRequestedCount && (
                  <button
                    type="button"
                    onClick={showBookingRequested}
                    title="Orders with an India Post request waiting for the team to book it"
                  >
                    <Badge size="2xsmall" color="orange">
                      {bookingRequestedCount} booking requested
                    </Badge>
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row w-full md:w-auto gap-y-2 gap-x-2">
              <div className="w-full sm:max-w-[260px] md:w-auto">
                <DataTable.Search placeholder="Search inventory orders..." />
              </div>
              <div className="flex items-center gap-x-2">
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() => navigate("/inventory/import-from-image")}
                >
                  Import From Image
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() => navigate("/chats?entity=inventory_order")}
                >
                  CreateAI
                </Button>
                <CreateButton />
              </div>
            </div>
          </DataTable.Toolbar>

          {isError ? (
            // #784 — inline, recoverable error instead of throwing to the route
            // error boundary (which blanked the whole page). The toolbar/filters
            // stay usable and the user can retry without a full reload.
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <Text className="text-ui-fg-base" weight="plus">
                Couldn’t load inventory orders
              </Text>
              <Text size="small" className="text-ui-fg-subtle">
                {error instanceof Error && error.message
                  ? error.message
                  : "Something went wrong while fetching orders."}
              </Text>
              <Button size="small" variant="secondary" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <>
              <DataTable.Table />
              <DataTable.Pagination />
            </>
          )}
        </DataTable>
      </Container>
      <Outlet />
      {isSaveDialogOpen && (
        <SaveViewDialog
          entity="inventory_orders"
          currentConfiguration={currentConfiguration}
          editingView={editingView}
          onClose={handleDialogClose}
          onSaved={handleViewSaved}
        />
      )}
    </div>
  );
};

export default InventoryOrdersPage;

export const config = defineRouteConfig({
  // #403: live under the Orders nav hub (sibling of Design Orders) so all order
  // kinds group together. The route sits at /orders/inventory (moved out of
  // /inventory/orders) so opening it highlights the Orders section, not Inventory.
  label: "Inventory Orders",
  nested: "/orders",
  icon: ToolsSolid,
});

export const handle = {
  breadcrumb: () => "Inventory Orders",
};
