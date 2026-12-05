import { useMemo, useState } from "react";
import { Drawer, Button, DatePicker, Input, Label, Select, Text, toast } from "@medusajs/ui";

import {
  AdminInventoryOrder,
  ShiprocketRateOption,
  useCreateInventoryOrderShipment,
  useInventoryOrderShiprocketRates,
} from "../../hooks/api/inventory-orders";
import { useAllStockLocations } from "../../hooks/api/stock_location";
import { Combobox } from "../inputs/combobox/combobox";

/** DatePicker works in Date objects; the API wants "YYYY-MM-DD" (local). */
const toYMD = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`

type Props = {
  inventoryOrder: AdminInventoryOrder;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * #790 slice 3 — admin "Create shipment" form. All fields are optional: the
 * shipment workflow defaults the weight and resolves a registered carrier pickup
 * when none is given, so the simplest path is to just submit. Surfaces the AWB on
 * success and the workflow's actionable message on failure.
 */
export const InventoryOrderShipmentModal = ({ inventoryOrder, open, onOpenChange }: Props) => {
  // Default the pickup ("ship from") to the order's own from-location when one
  // is assigned — a shipment is created per order, so the location the goods
  // leave from is the natural default; the user can still pick another.
  const orderFromLocationId =
    (inventoryOrder as any).from_stock_location?.id ?? "";
  const [carrier, setCarrier] = useState("shiprocket");
  const [pickup, setPickup] = useState(orderFromLocationId);
  const [weight, setWeight] = useState("");
  const [length, setLength] = useState("");
  const [breadth, setBreadth] = useState("");
  const [height, setHeight] = useState("");
  const [courier, setCourier] = useState("");
  const [pickupDate, setPickupDate] = useState("");
  const [declaredValue, setDeclaredValue] = useState("");
  const [ewayBill, setEwayBill] = useState("");
  // GST: a parcel worth more than ₹50,000 needs an e-way bill. The server
  // enforces it; this only tells the admin before they press the button.
  const orderTotal = Number((inventoryOrder as any).total_price) || 0;
  const effectiveValue = declaredValue ? Number(declaredValue) || 0 : orderTotal;
  const needsEwayBill = effectiveValue > 50000;
  const [rates, setRates] = useState<ShiprocketRateOption[] | null>(null);

  const { mutateAsync, isPending } = useCreateInventoryOrderShipment(inventoryOrder.id);
  const { mutateAsync: fetchRates, isPending: isFetchingRates } =
    useInventoryOrderShiprocketRates(inventoryOrder.id);
  // Every location, not the default-limit first page: the picker is searchable
  // precisely so the LAST warehouse is as reachable as the first (#947/#1552).
  const { stock_locations = [] } = useAllStockLocations();
  const locationOptions = useMemo(
    () =>
      stock_locations.map((loc) => ({
        value: loc.id,
        label: loc.name,
      })),
    [stock_locations]
  );

  const handleGetRates = async () => {
    try {
      const res = await fetchRates({
        ...(pickup ? { pickup_stock_location_id: pickup } : {}),
        ...(weight ? { weight_grams: Number(weight) } : {}),
        ...(length ? { length: Number(length) } : {}),
        ...(breadth ? { breadth: Number(breadth) } : {}),
        ...(height ? { height: Number(height) } : {}),
      });
      setRates(res.rates || []);
      const recommended = res.rates?.find((r) => r.is_recommended) || res.rates?.[0];
      if (recommended) setCourier(String(recommended.courier_id));
      if (!res.rates?.length) toast.info("No couriers available for this route.");
    } catch (error: any) {
      toast.error(error?.message || "Failed to fetch courier rates");
    }
  };

  const handleSubmit = async () => {
    const dims =
      length || breadth || height
        ? {
            ...(length ? { length: Number(length) } : {}),
            ...(breadth ? { breadth: Number(breadth) } : {}),
            ...(height ? { height: Number(height) } : {}),
          }
        : undefined;

    // DTDC has no pickup scheduling — never send a pickup date for it.
    const sendPickupDate = carrier !== "dtdc" && pickupDate;

    await mutateAsync(
      {
        carrier,
        ...(pickup ? { pickup_stock_location_id: pickup } : {}),
        ...(weight ? { weight_grams: Number(weight) } : {}),
        ...(dims ? { dimensions_cm: dims } : {}),
        ...(courier ? { preferred_courier_id: courier } : {}),
        ...(sendPickupDate ? { pickup_date: pickupDate } : {}),
        ...(declaredValue ? { declared_value: Number(declaredValue) } : {}),
        ...(ewayBill.trim() ? { eway_bill: ewayBill.trim() } : {}),
      },
      {
        onSuccess: (data) => {
          const awb = data?.shipment?.awb || data?.shipment?.tracking_number;
          toast.success(awb ? `Shipment created — AWB ${awb}` : "Shipment created");
          onOpenChange(false);
        },
        onError: (error: any) => {
          toast.error(error?.message || "Failed to create shipment");
        },
      },
    );
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Create shipment</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-4 overflow-auto">
          <Text size="small" className="text-ui-fg-subtle">
            Generate a carrier shipment (AWB + label) for this order. All fields are optional —
            leave them blank to use the order's defaults and a registered pickup.
          </Text>
          <div className="flex flex-col gap-1">
            <Label size="small" htmlFor="pickup">Ship from (pickup location)</Label>
            {/* The wrapper carries the test hook: when a value is selected the
                Combobox hides its input and renders the chosen label in a
                SIBLING element, so anchoring a test on the input alone cannot
                see what is selected. */}
            <div data-testid="shipment-ship-from-location">
              <Combobox
                id="pickup"
                options={locationOptions}
                value={pickup}
                onChange={(next) => setPickup((next as string) || "")}
                allowClear
                placeholder="Use registered carrier pickup (optional)"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label size="small" htmlFor="carrier">Carrier</Label>
            <Select value={carrier} onValueChange={(v) => { setCarrier(v); setRates(null); setCourier(""); }}>
              <Select.Trigger id="carrier">
                <Select.Value placeholder="Select carrier" />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="shiprocket">Shiprocket</Select.Item>
                <Select.Item value="delhivery">Delhivery</Select.Item>
                <Select.Item value="dtdc">DTDC</Select.Item>
              </Select.Content>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label size="small" htmlFor="weight">Weight (grams)</Label>
            <Input id="weight" type="number" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="500" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="flex flex-col gap-1">
              <Label size="small" htmlFor="length">Length (cm)</Label>
              <Input id="length" type="number" value={length} onChange={(e) => setLength(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label size="small" htmlFor="breadth">Breadth (cm)</Label>
              <Input id="breadth" type="number" value={breadth} onChange={(e) => setBreadth(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label size="small" htmlFor="height">Height (cm)</Label>
              <Input id="height" type="number" value={height} onChange={(e) => setHeight(e.target.value)} />
            </div>
          </div>
          {carrier === "shiprocket" && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <Label size="small" htmlFor="courier">Courier</Label>
                <Button
                  variant="transparent"
                  size="small"
                  type="button"
                  onClick={handleGetRates}
                  isLoading={isFetchingRates}
                >
                  Get rates
                </Button>
              </div>
              {rates && rates.length > 0 ? (
                <Select value={courier} onValueChange={setCourier}>
                  <Select.Trigger id="courier">
                    <Select.Value placeholder="Select a courier" />
                  </Select.Trigger>
                  <Select.Content>
                    {rates.map((r) => (
                      <Select.Item key={String(r.courier_id)} value={String(r.courier_id)}>
                        {r.courier_name} — ₹{r.amount}
                        {r.estimated_days ? ` · ${r.estimated_days}d` : ""}
                        {r.is_recommended ? " · recommended" : ""}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              ) : (
                <Input
                  id="courier"
                  value={courier}
                  onChange={(e) => setCourier(e.target.value)}
                  placeholder="Courier ID (optional) — or click Get rates"
                />
              )}
            </div>
          )}
          {/* DTDC has no pickup scheduling (and no rates) — hide the date. */}
          {carrier !== "dtdc" && (
          <div className="flex flex-col gap-1">
            <Label size="small" htmlFor="pickup_date">Pickup date</Label>
            <DatePicker
              id="pickup_date"
              value={pickupDate ? new Date(`${pickupDate}T00:00:00`) : null}
              onChange={(d) => setPickupDate(d ? toYMD(d) : "")}
            />
            <Text size="xsmall" className="text-ui-fg-subtle">
              Optional — leave blank to let the courier pick the earliest slot.
            </Text>
          </div>
          )}
          <div className="flex flex-col gap-1">
            <Label size="small" htmlFor="declared_value">Declared value (₹)</Label>
            <Input
              id="declared_value"
              type="number"
              min={1}
              value={declaredValue}
              onChange={(e) => setDeclaredValue(e.target.value)}
              placeholder={orderTotal ? String(orderTotal) : "Order total"}
            />
            <Text size="xsmall" className="text-ui-fg-subtle">
              Optional. Leave blank to declare the order total.
            </Text>
          </div>
          <div className="flex flex-col gap-1">
            <Label size="small" htmlFor="eway_bill">
              E-way bill number{needsEwayBill ? " (required)" : ""}
            </Label>
            <Input
              id="eway_bill"
              inputMode="numeric"
              value={ewayBill}
              onChange={(e) => setEwayBill(e.target.value)}
              placeholder="12 digits"
            />
            <Text size="xsmall" className={needsEwayBill ? "text-ui-fg-error" : "text-ui-fg-subtle"}>
              {needsEwayBill
                ? `Declared at ₹${effectiveValue.toLocaleString("en-IN")}, above ₹50,000. Enter the e-way bill number, or lower the declared value to ₹50,000 or less.`
                : "Only needed above ₹50,000."}
            </Text>
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">Cancel</Button>
          </Drawer.Close>
          <Button size="small" onClick={handleSubmit} isLoading={isPending}>
            Create shipment
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  );
};

export default InventoryOrderShipmentModal;
