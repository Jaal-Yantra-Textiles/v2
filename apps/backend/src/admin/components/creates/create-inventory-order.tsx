import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@medusajs/framework/zod";
import { Button, DatePicker, Heading, Text, ProgressTabs, ProgressStatus, toast, Switch, Label, Input } from "@medusajs/ui";
import { useRouteModal } from "../modal/use-route-modal";
import { useCreateInventoryOrder } from "../../hooks/api/inventory-orders";
import { RouteFocusModal } from "../modal/route-focus-modal";
import { KeyboundForm } from "../utilitites/key-bound-form";
import { Form } from "../common/form";
import { useState, useEffect, useMemo } from "react";
import { useAllStockLocations } from "../../hooks/api/stock_location";
import { useInventoryCatalog } from "../../hooks/api/raw-materials";
import { InventoryOrderLinesGrid } from "./inventory-order-lines-grid";
import { AddMaterialGroupControl } from "../inventory-orders/add-material-group-control";
import { toOrderLineRef } from "./order-line-ref";
import { Combobox } from "../inputs/combobox/combobox";

// The schema lives in its own module so it can be unit-tested: importing this
// component pulls in `admin/lib/config`, which reads `import.meta.env` and
// cannot be loaded by Jest (#1671).
export { inventoryOrderFormSchema } from "./create-inventory-order-schema";
import {
  inventoryOrderFormSchema,
  type InventoryOrderFormData,
} from "./create-inventory-order-schema";


interface OrderLine {
  inventory_item_id: string;
  quantity: number;
  price: number;
  // Per-unit extra charge on top of price (colour/dye job, finishing, …).
  extra_cost?: number;
  batch_number?: number | null;
}

enum Tab {
  GENERAL = "general",
  ORDER_LINES = "order_lines",
}

type TabState = Record<Tab, ProgressStatus>;

export const CreateInventoryOrderComponent = () => {
  const form = useForm<InventoryOrderFormData>({
    defaultValues: {
      order_date: new Date(),
      expected_delivery_date: undefined,
      stock_location_id: "",
      from_stock_location_id: undefined,
      is_sample: false,
      pay_in_advance: false,
      advance_percent: 100,
      // Seed multiple empty rows so users can start filling without needing to add immediately
      order_lines: Array.from({ length: 5 }, () => ({ inventory_item_id: "", quantity: 0, price: 0, extra_cost: 0 })),
    },
    resolver: zodResolver(inventoryOrderFormSchema),
  });

  // A sample order may be created with nothing picked — the lines are filled
  // in once the swatches arrive — so the Order Lines copy changes to say so.
  const isSampleOrder = form.watch("is_sample");
  const payInAdvance = form.watch("pay_in_advance");

  const [tab, setTab] = useState<Tab>(Tab.GENERAL);
  const [tabState, setTabState] = useState<TabState>({
    [Tab.GENERAL]: "in-progress",
    [Tab.ORDER_LINES]: "not-started",
  });

  const onNext = async (currentTab: Tab) => {
    const valid = await form.trigger([
      "order_date",
      "expected_delivery_date",
      "stock_location_id",
      "from_stock_location_id",
    ]);
    if (!valid) return;
    if (currentTab === Tab.GENERAL) setTab(Tab.ORDER_LINES);
  };

  const onBack = () => {
    if (tab === Tab.ORDER_LINES) setTab(Tab.GENERAL);
  };

  useEffect(() => {
    const state = { ...tabState };
    if (tab === Tab.GENERAL) {
      state[Tab.GENERAL] = "in-progress";
      state[Tab.ORDER_LINES] = "not-started";
    }
    if (tab === Tab.ORDER_LINES) {
      state[Tab.GENERAL] = "completed";
      state[Tab.ORDER_LINES] = "in-progress";
    }
    setTabState(state);
  }, [tab]);

  // Every location, not the default-limit first page: the pickers are
  // searchable precisely so the LAST warehouse is as reachable as the first.
  const { stock_locations = [] } = useAllStockLocations();
  const locationOptions = useMemo(
    () =>
      stock_locations.map((loc) => ({
        value: loc.id,
        label: loc.name,
      })),
    [stock_locations]
  );
  // Load the full catalog once (paginated to the true `count`) and filter the
  // item picker purely client-side (see inventory-order-lines-grid). A single
  // fixed-limit page used to silently truncate once the catalog grew past it
  // (#947); the fetch-all hook pages until the endpoint's true count is
  // reached. Server-side `q` search remains dropped on purpose: changing the
  // query key on every keystroke re-fetched, churned the grid's option/column
  // state and REMOUNTED the picker cell mid-type — which blurred the input,
  // closed the dropdown and wiped the query (the "search flickers / closes on
  // the earlier value" flakiness). A single large fetch + local narrowing is
  // stable and covers our catalog size.
  // #1662 — the catalog, not just the raw-material link table. Buying finished
  // fabric or finished goods from a partner is an inventory order (a PURCHASE,
  // not a make); the write path was always generic, only this query's entry
  // point was not.
  const { inventory_items = [], isLoading } = useInventoryCatalog();

  // Use Field Array for order lines
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "order_lines",
  });

  // Live inventory_item_ids already on the form — feeds the add-by-group control
  // so re-selecting a group never duplicates a line already present.
  const watchedForGroup = useWatch({ control: form.control, name: "order_lines" }) as
    | OrderLine[]
    | undefined;
  const existingItemIds = (watchedForGroup ?? [])
    .map((l) => l?.inventory_item_id)
    .filter(Boolean) as string[];

  // Order-level tax, watched live for the footer grand total.
  const watchedTax = useWatch({ control: form.control, name: "tax_amount" }) as
    | number
    | undefined;

  const { handleSuccess } = useRouteModal();

  const { mutateAsync, isPending } = useCreateInventoryOrder({
    onSuccess: (response) => {
      console.log(response);
      toast.success("Inventory order created successfully");
      // Navigate to the created inventory order detail page
      handleSuccess(`/orders/inventory/${response.inventoryOrder.id}`);
    },
    onError: (error) => {
      toast.error(error.message || "Failed to create inventory order");
    },
  });

  // #1671 — from the LIVE watched rows, never the `useFieldArray` snapshot:
  // `fields` only refreshes on array operations, so an edited quantity or price
  // was invisible here and the footer read 0 while a row plainly showed 40×120.
  // `edit-order-lines.tsx` fixed exactly this and said so; this form did not.
  const calculateTotals = (source?: OrderLine[]) => {
    const rows = source ?? (watchedForGroup ?? []);
    const validLines = rows.filter((line) => line?.inventory_item_id);
    const totalQuantity = validLines.reduce((sum: number, line) => sum + (Number(line.quantity) || 0), 0);
    // Per-unit price + per-unit extra cost (colour job), × quantity.
    const totalPrice = validLines.reduce(
      (sum: number, line) =>
        sum +
        ((Number(line.price) || 0) + (Number(line.extra_cost) || 0)) *
          (Number(line.quantity) || 0),
      0
    );
    return { totalQuantity, totalPrice };
  };

  const handleSubmit = form.handleSubmit(async (data) => {
    // `data` is what the user actually typed. The `fields` snapshot is not.
    const submittedLines = (data.order_lines ?? []) as OrderLine[];
    const { totalQuantity, totalPrice } = calculateTotals(submittedLines);

    let payload: any = {
      quantity: totalQuantity,
      total_price: totalPrice,
      order_date: data.order_date.toISOString(),
      expected_delivery_date: data.expected_delivery_date.toISOString(),
      stock_location_id: data.stock_location_id,
      status: "Pending",
      shipping_address: {},
      is_sample: data.is_sample,
      // #1662 — a picked row is either an existing inventory item or an
      // untracked variant; `toOrderLineRef` sends the right field for each.
      order_lines: submittedLines
        .filter((l: OrderLine) => l.inventory_item_id)
        .map(({ inventory_item_id, quantity, price, extra_cost, batch_number }: OrderLine) => ({
          ...toOrderLineRef(inventory_item_id),
          quantity: Number(quantity) || 0,
          price: Number(price) || 0,
          extra_cost: Number(extra_cost) || 0,
          batch_number: batch_number ?? null,
        })),
      tax_amount: data.tax_amount != null ? Number(data.tax_amount) : undefined,
      // #2315 — omitted means the default, pay on receipt.
      ...(data.pay_in_advance
        ? { payment_terms: "advance", advance_percent: Number(data.advance_percent) }
        : {}),
    };
    if (data.from_stock_location_id) {
      payload.from_stock_location_id = data.from_stock_location_id;
    }
    await mutateAsync(payload);
    // Navigation is now handled in the onSuccess callback
  }, (errors) => {
    // #1671 — array-level errors live on paths the DataGrid does not render, so
    // a failed validation used to be indistinguishable from a dead button.
    const lineErrors = (errors as any)?.order_lines;
    const first =
      lineErrors?.message ||
      lineErrors?.root?.message ||
      (Array.isArray(lineErrors)
        ? lineErrors.find(Boolean) &&
          Object.values(lineErrors.find(Boolean) as any)[0]
        : undefined);
    const message =
      (typeof first === "string" ? first : (first as any)?.message) ||
      "Check the order lines before creating this order.";
    toast.error(message);
  });

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={handleSubmit} className="flex h-full flex-col overflow-hidden">
        <ProgressTabs
          value={tab}
          onValueChange={async (value) => {
            // Only validate fields relevant to the current tab when navigating
            let valid = true;
            if (tab === Tab.GENERAL && value === Tab.ORDER_LINES) {
              // When moving from General to Order Lines tab, validate general fields including from/to locations
              valid = await form.trigger([
                "order_date",
                "expected_delivery_date",
                "stock_location_id",
                "from_stock_location_id",
              ]);
            } else if (tab === Tab.ORDER_LINES) {
              // When moving from Order Lines tab to any other tab, validate everything
              // But allow navigation back to General tab without full validation
              if (value !== Tab.GENERAL) {
                valid = await form.trigger();
              }
            }
            if (!valid) return;
            setTab(value as Tab);
          }}
          className="flex h-full flex-col overflow-hidden"
        >
          <RouteFocusModal.Header>
            <div className="-my-2 w-full border-l">
              <ProgressTabs.List className="flex w-full items-center justify-start">
                <ProgressTabs.Trigger status={tabState[Tab.GENERAL]} value={Tab.GENERAL} className="max-w-[200px] truncate">General</ProgressTabs.Trigger>
                <ProgressTabs.Trigger status={tabState[Tab.ORDER_LINES]} value={Tab.ORDER_LINES} className="max-w-[200px] truncate">Order Lines</ProgressTabs.Trigger>
              </ProgressTabs.List>
            </div>
          </RouteFocusModal.Header>

          <RouteFocusModal.Body className="size-full overflow-hidden">
            <ProgressTabs.Content value={Tab.GENERAL} className="overflow-y-auto">
              <div className="flex flex-col gap-y-6 p-8">
                <Heading className="text-xl md:text-2xl">{"Create Inventory Order"}</Heading>
                <Text size="small" className="text-ui-fg-subtle mt-1">
                  {"Fill in the details to create a new inventory order."}
                </Text>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Order Date */}
                  <Form.Field
                    control={form.control}
                    name="order_date"
                    render={({ field }) => (
                      <Form.Item>
                        <Form.Label>Order Date</Form.Label>
                        <Form.Control>
                          <DatePicker {...field} />
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                  {/* Expected Delivery Date */}
                  <Form.Field
                    control={form.control}
                    name="expected_delivery_date"
                    render={({ field }) => (
                      <Form.Item>
                        <Form.Label>Expected Delivery Date</Form.Label>
                        <Form.Control>
                          <DatePicker {...field} />
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                  {/* To Stock Location — searchable: the name is what the
                      user knows, and a plain dropdown stops being usable
                      once locations outgrow it. */}
                  <Form.Field
                    control={form.control}
                    name="stock_location_id"
                    render={({ field: { onChange, value, ref: _ref, ...field } }) => (
                      <Form.Item>
                        <Form.Label>To Stock Location</Form.Label>
                        <Form.Control>
                          {/* The wrapper carries the test hook: when a value is
                              selected the Combobox hides its input and renders
                              the chosen label in a SIBLING element, so anchoring
                              a test on the input alone cannot see what is
                              selected. */}
                          <div data-testid="inventory-order-to-location">
                            <Combobox
                              {...field}
                              options={locationOptions}
                              value={value}
                              onChange={(next) => onChange((next as string) || "")}
                              placeholder="Search locations"
                            />
                          </div>
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                  {/* From Stock Location (optional) — searchable, and
                      clearable because it is optional. */}
                  <Form.Field
                    control={form.control}
                    name="from_stock_location_id"
                    render={({ field: { onChange, value, ref: _ref, ...field } }) => (
                      <Form.Item>
                        <Form.Label optional>From Stock Location</Form.Label>
                        <Form.Control>
                          <div data-testid="inventory-order-from-location">
                            <Combobox
                              {...field}
                              options={locationOptions}
                              value={value ?? ""}
                              onChange={(next) => onChange(next as string | undefined)}
                              allowClear
                              placeholder="Search from location (optional)"
                            />
                          </div>
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                </div>
                {/* Order-level tax, recorded as an order charge (not folded into the goods total). */}
                <div className="mt-4">
                  <Form.Field
                    control={form.control}
                    name="tax_amount"
                    render={({ field }) => (
                      <Form.Item>
                        <Form.Label>Tax (optional)</Form.Label>
                        <Form.Control>
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            placeholder="0"
                            value={field.value == null ? "" : field.value}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value === "" ? undefined : Number(e.target.value)
                              )
                            }
                            onBlur={field.onBlur}
                            ref={field.ref}
                          />
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                </div>
                <div className="mt-4">
                  <Form.Field
                    control={form.control}
                    name="is_sample"
                    render={({ field: { value, onChange, ref } }) => (
                      <Form.Item>
                        <div className="flex items-center gap-x-2">
                          <Switch className="shrink-0"
                            id="is-sample-switch"
                            checked={value}
                            onCheckedChange={onChange}
                            ref={ref}
                          />
                          <Label htmlFor="is-sample-switch">Is this Inventory a sample?</Label>
                        </div>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                </div>
                {/* #2315 — when the supplier is paid. Off = pay on receipt. */}
                <div className="mt-4">
                  <Form.Field
                    control={form.control}
                    name="pay_in_advance"
                    render={({ field: { value, onChange, ref } }) => (
                      <Form.Item>
                        <div className="flex items-center gap-x-2">
                          <Switch className="shrink-0"
                            id="pay-in-advance-switch"
                            checked={!!value}
                            onCheckedChange={onChange}
                            ref={ref}
                          />
                          <Label htmlFor="pay-in-advance-switch">
                            Supplier is paid in advance
                          </Label>
                        </div>
                        <Text size="small" className="text-ui-fg-subtle mt-1">
                          Off: the supplier can be paid only once goods are received.
                        </Text>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                </div>
                {payInAdvance && (
                  <div className="mt-4">
                    <Form.Field
                      control={form.control}
                      name="advance_percent"
                      render={({ field }) => (
                        <Form.Item>
                          <Form.Label>Advance % (paid before delivery)</Form.Label>
                          <Form.Control>
                            <Input
                              type="number"
                              min={1}
                              max={100}
                              step={1}
                              value={field.value == null ? "" : field.value}
                              onChange={(e) =>
                                field.onChange(
                                  e.target.value === "" ? undefined : Number(e.target.value)
                                )
                              }
                              onBlur={field.onBlur}
                              ref={field.ref}
                            />
                          </Form.Control>
                          <Form.ErrorMessage />
                        </Form.Item>
                      )}
                    />
                  </div>
                )}
              </div>
            </ProgressTabs.Content>
            <ProgressTabs.Content value={Tab.ORDER_LINES} className="flex flex-col h-full">
              <div className="flex-1 overflow-hidden flex flex-col">
                <div className="flex-1 overflow-y-auto p-8">
                  <div className="mb-6">
                    <div className="flex items-center justify-between mb-2">
                      <Heading className="text-xl">Order Lines</Heading>
                      <div className="flex items-center gap-x-2">
                        <AddMaterialGroupControl
                          existingItemIds={existingItemIds}
                          onAdd={(lines) => lines.forEach((l) => append(l))}
                        />
                        <Button size="small" variant="secondary" type="button" onClick={() => append({ inventory_item_id: "", quantity: 0, price: 0 })}>
                          Add Row
                        </Button>
                      </div>
                    </div>
                    <Text size="small" className="text-ui-fg-subtle">
                      {isSampleOrder
                        ? "This is a sample order, so you can leave this empty and create it now — fill in what actually arrived once the swatches are in your hands."
                        : "Add items to your inventory order. The total quantity and price will be calculated automatically."}
                    </Text>
                  </div>
                  {/* Top search bar removed as requested */}
                  <div className="flex-1 min-h-0">
                    <InventoryOrderLinesGrid
                      form={form}
                      orderLines={fields}
                      inventoryItems={inventory_items}
                      defaultCurrencyCode="INR"
                      loading={isLoading}
                      onAddNewRow={() => append({ inventory_item_id: "", quantity: 0, price: 0 })}
                      onRemoveRow={remove}
                    />
                  </div>
                  <Text size="small" className="text-ui-fg-subtle mt-2">
                    Use Enter to navigate/edit cells. Press Enter in the last row to add a new line, or use the Add Row button.
                  </Text>
                </div>
                
                {/* Display calculated totals - sticky at the bottom */}
                <div className="shrink-0 border-t border-dashed p-8 bg-ui-bg-base">
                  <div className="flex justify-between items-center mb-2">
                    <Text weight="plus">Total Order Quantity:</Text>
                    <Text weight="plus">{calculateTotals().totalQuantity}</Text>
                  </div>
                  <div className="flex justify-between items-center">
                    <Text weight="plus">Total Order Price:</Text>
                    <Text weight="plus">₹{calculateTotals().totalPrice.toFixed(2)}</Text>
                  </div>
                  <div className="flex justify-between items-center mt-2">
                    <Text weight="plus">Tax:</Text>
                    <Text weight="plus">₹{(Number(watchedTax) || 0).toFixed(2)}</Text>
                  </div>
                  <div className="flex justify-between items-center mt-2 border-t pt-2">
                    <Text weight="plus">Grand Total:</Text>
                    <Text weight="plus">
                      ₹{(calculateTotals().totalPrice + (Number(watchedTax) || 0)).toFixed(2)}
                    </Text>
                  </div>
                </div>
              </div>
            </ProgressTabs.Content>
          </RouteFocusModal.Body>
          <RouteFocusModal.Footer className="px-4 py-3 md:px-6 md:py-4">
            <div className="flex flex-col-reverse sm:flex-row justify-end items-center gap-y-2 gap-x-2 w-full">
              <RouteFocusModal.Close asChild>
                <Button size="small" variant="secondary" className="w-full sm:w-auto">Cancel</Button>
              </RouteFocusModal.Close>
              {tab === Tab.ORDER_LINES ? (
                <>
                  <Button type="button" variant="secondary" size="small" onClick={onBack}>Back</Button>
                  <Button size="small" variant="primary" type="submit" isLoading={isPending}>Create</Button>
                </>
              ) : (
                <Button size="small" variant="primary" type="button" onClick={() => onNext(tab)}>Continue</Button>
              )}
            </div>
          </RouteFocusModal.Footer>
        </ProgressTabs>
    </KeyboundForm>
  </RouteFocusModal.Form>
  );
};
