import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { sdk } from "../../lib/config";
import { inventoryOrderQueryKeys } from "./inventory-orders";

/**
 * #2732 S1c — the admin side of a producer's purchase: our quality check, a
 * replacement from another supplier, money back, refunds recorded.
 *
 * Every rule lives on the server. `actions.*.allowed` comes from the same
 * asserts the write routes run, so the screen only offers what will succeed.
 */

export type ActionState = { allowed: boolean; reason: string | null };

export type AdminQualityCheck = {
  id: string;
  result: "passed" | "failed";
  outcome: "replace" | "partial_credit" | null;
  credit_amount: number | null;
  notes: string | null;
  photos: string[];
  decided_by: string | null;
  /** What a "replace" took out of the producer's warehouse (goods back to the weaver). */
  stock_moves: {
    location_id: string;
    removed: Array<{ inventory_item_id: string; quantity: number }>;
    restored_at: string | null;
  } | null;
  created_at: string;
};

export type AdminPurchaseBill = {
  id: string;
  status: string;
  currency_code: string;
  total: number;
  paid: number;
  credits: number;
  refunded: number;
  owed_total: number;
  refund_due: number;
  payment_mode: string;
  orders: Array<{ id: string; status: string; total_price: number; replaces_order_id: string | null; supplier: { id: string; name: string | null } | null }>;
  payments: Array<{ id: string; kind: string; amount: number; status: string; paid_at: string | null }>;
  adjustments: Array<{
    id: string;
    kind: "credit" | "refund";
    reason: string;
    amount: number;
    inventory_order_id: string | null;
    method: string | null;
    reference: string | null;
    notes: string | null;
    created_at: string;
  }>;
};

export type AdminProducerPurchase =
  | { is_producer_purchase: false; id: string }
  | {
      is_producer_purchase: true;
      id: string;
      status: string;
      currency_code: string;
      buyer: { id: string; name: string | null };
      supplier: { id: string; name: string | null } | null;
      lines: Array<{ id: string; inventory_item_id: string | null; title: string | null; quantity: number; price: number }>;
      budget: number;
      try_number: number;
      max_tries: number;
      chain: Array<{ id: string; status: string; try_number: number; supplier: { id: string; name: string | null } | null }>;
      replaced_by: string | null;
      excluded_supplier_ids: string[];
      credits: Array<{ id: string; reason: string; amount: number; notes: string | null }>;
      latest_check: AdminQualityCheck | null;
      goods_out: AdminQualityCheck["stock_moves"];
      checks: AdminQualityCheck[];
      bill: AdminPurchaseBill | null;
      actions: {
        record_check: ActionState;
        replace: ActionState;
        return_money: ActionState;
        record_refund: ActionState;
      };
    };

const purchaseKey = (id: string) => [...inventoryOrderQueryKeys.detail(id), "producer-purchase"];

/** Display query: loads with the page. */
export const useProducerPurchase = (id: string) => {
  const { data, ...rest } = useQuery({
    queryKey: purchaseKey(id),
    queryFn: async () =>
      sdk.client.fetch<{ purchase: AdminProducerPurchase }>(`/admin/inventory-orders/${id}/producer-purchase`, {
        method: "GET",
      }),
    enabled: !!id,
  });
  return { purchase: data?.purchase, ...rest };
};

/** A decision changes the order, its bill, its timeline and possibly a replacement. */
const useRefresh = () => {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: inventoryOrderQueryKeys.details() });
    queryClient.invalidateQueries({ queryKey: inventoryOrderQueryKeys.lists() });
  };
};

export type RecordQualityCheckBody = {
  result: "passed" | "failed";
  outcome?: "replace" | "partial_credit";
  credit_amount?: number;
  notes?: string;
  photos?: string[];
};

export const useRecordQualityCheck = (id: string) => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: RecordQualityCheckBody) =>
      sdk.client.fetch(`/admin/inventory-orders/${id}/quality-checks`, { method: "POST", body }),
    onSuccess: refresh,
  });
};

export type ReplacePurchaseBody = {
  supplier_partner_id: string;
  order_lines: Array<{ inventory_item_id: string; quantity: number; price: number }>;
  notes?: string;
};

export const useReplaceProducerPurchase = (id: string) => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: ReplacePurchaseBody) =>
      sdk.client.fetch<{ replacement: { replacement_id: string; try_number: number; sent_to_supplier: boolean } }>(
        `/admin/inventory-orders/${id}/replacements`,
        { method: "POST", body },
      ),
    onSuccess: refresh,
  });
};

export const useReturnProducerPurchaseMoney = (id: string) => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: { notes: string }) =>
      sdk.client.fetch(`/admin/inventory-orders/${id}/return-to-producer`, { method: "POST", body }),
    onSuccess: refresh,
  });
};

export const REFUND_METHODS = [
  { value: "payu_refund", label: "PayU refund" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "upi", label: "UPI" },
  { value: "other", label: "Other" },
] as const;

export const useRecordPurchaseBillRefund = (billId: string | null) => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: { amount: number; method: string; reference?: string; notes?: string }) =>
      sdk.client.fetch(`/admin/purchase-bills/${billId}/refunds`, { method: "POST", body }),
    onSuccess: refresh,
  });
};

/** Modal-only: loads when the replacement form opens. */
export const useReplacementSuppliers = (id: string, enabled: boolean) => {
  const { data, ...rest } = useQuery({
    queryKey: [...purchaseKey(id), "suppliers"],
    queryFn: async () =>
      sdk.client.fetch<{ suppliers: Array<{ id: string; name: string }> }>(
        `/admin/inventory-orders/${id}/replacement-suppliers`,
        { method: "GET" },
      ),
    enabled: !!id && enabled,
  });
  return { suppliers: data?.suppliers ?? [], ...rest };
};

export const useReplacementSupplierMaterials = (id: string, supplierId: string | null) => {
  const { data, ...rest } = useQuery({
    queryKey: [...purchaseKey(id), "suppliers", supplierId, "materials"],
    queryFn: async () =>
      sdk.client.fetch<{ materials: Array<{ id: string; title: string; sku: string | null; unit: string | null; color: string | null }> }>(
        `/admin/inventory-orders/${id}/replacement-suppliers/${supplierId}/materials`,
        { method: "GET" },
      ),
    enabled: !!id && !!supplierId,
  });
  return { materials: data?.materials ?? [], ...rest };
};
