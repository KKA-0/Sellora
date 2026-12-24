import { OrderItem, OrderStatus, ReturnStatus } from "../types";

export const API_BASE = "http://127.0.0.1:8000";

export const DEFAULT_SAMPLE_ORDERS: OrderItem[] = [
  {
    id: "ord-1",
    orderId: "403-8821943-1940212",
    date: "2026-11-18",
    channel: "Amazon",
    sku: "AMZ-COT-SHT-BLU-M",
    title: "Men Pure Cotton Regular Fit Shirt - Sky Blue (M)",
    quantity: 1,
    orderValue: 899,
    customerState: "Maharashtra",
    status: "delivered",
  },
  {
    id: "ord-2",
    orderId: "OD39102948201948",
    date: "2026-11-16",
    channel: "Flipkart",
    sku: "FK-RUN-SHO-BLK-09",
    title: "Lightweight Breathable Running Shoes - Black (UK 9)",
    quantity: 1,
    orderValue: 1249,
    customerState: "Karnataka",
    status: "customer_return",
    returnDetails: {
      returnType: "customer_return",
      initiatedDate: "2026-11-18",
      returnReason: "Size too small / tight fit",
      returnStatus: "in_transit",
      reverseShippingFee: 110,
      claimStatus: "not_required",
      notes: "Customer ordered UK 9, requesting replacement or refund",
    },
  },
  {
    id: "ord-3",
    orderId: "MEE-91048201",
    date: "2026-11-15",
    channel: "Meesho",
    sku: "MSH-SLK-SAREE-RED",
    title: "Traditional Kanjivaram Art Silk Saree with Blouse Piece",
    quantity: 2,
    orderValue: 1298,
    customerState: "Uttar Pradesh",
    status: "rto",
    returnDetails: {
      returnType: "rto",
      initiatedDate: "2026-11-17",
      returnReason: "Customer refused delivery at doorstep (COD)",
      returnStatus: "received",
      reverseShippingFee: 95,
      claimStatus: "not_required",
      notes: "COD order rejected at delivery attempt",
    },
  },
  {
    id: "ord-4",
    orderId: "404-1029481-9920145",
    date: "2026-11-14",
    channel: "Amazon",
    sku: "AMZ-SS-WAT-BTL-1L",
    title: "Insulated Stainless Steel Water Bottle - 1000ml Matte",
    quantity: 1,
    orderValue: 499,
    customerState: "Delhi",
    status: "customer_return",
    returnDetails: {
      returnType: "customer_return",
      initiatedDate: "2026-11-16",
      returnReason: "Damaged / dented upon arrival",
      returnStatus: "damaged",
      reverseShippingFee: 85,
      claimStatus: "pending",
      claimAmount: 499,
      notes: "Bottle arrived badly dented in transit. Filed Amazon SAFE-T claim.",
    },
  },
  {
    id: "ord-5",
    orderId: "OD99281740192837",
    date: "2026-11-17",
    channel: "Flipkart",
    sku: "FK-WL-TWS-EAR-WHT",
    title: "True Wireless Earbuds with ENC 30Hr Playtime - White",
    quantity: 1,
    orderValue: 1099,
    customerState: "Gujarat",
    status: "shipped",
  },
  {
    id: "ord-6",
    orderId: "MEE-84729103",
    date: "2026-11-12",
    channel: "Meesho",
    sku: "MSH-SLK-SAREE-RED",
    title: "Traditional Kanjivaram Art Silk Saree with Blouse Piece",
    quantity: 1,
    orderValue: 649,
    customerState: "Rajasthan",
    status: "customer_return",
    returnDetails: {
      returnType: "customer_return",
      initiatedDate: "2026-11-14",
      returnReason: "Color mismatch with product image",
      returnStatus: "restocked",
      reverseShippingFee: 75,
      claimStatus: "not_required",
      notes: "Item verified in good condition and returned to active stock.",
    },
  },
  {
    id: "ord-7",
    orderId: "402-9918274-1029384",
    date: "2026-11-18",
    channel: "Amazon",
    sku: "AMZ-COT-SHT-BLU-M",
    title: "Men Pure Cotton Regular Fit Shirt - Sky Blue (M)",
    quantity: 2,
    orderValue: 1798,
    customerState: "Tamil Nadu",
    status: "delivered",
  },
  {
    id: "ord-8",
    orderId: "MEE-77412098",
    date: "2026-11-19",
    channel: "Meesho",
    sku: "MSH-KURTI-PNK-L",
    title: "Embroidered Rayon Anarkali Kurti - Rose Pink (L)",
    quantity: 1,
    orderValue: 749,
    customerState: "Maharashtra",
    status: "pending",
  },
];

export function getOrdersStorageKey(businessName?: string): string {
  return `sellora_orders_${businessName || "default"}`;
}

export function loadOrdersFromStorage(businessName?: string): OrderItem[] {
  const storageKey = getOrdersStorageKey(businessName);
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_SAMPLE_ORDERS;
}

export function saveOrdersToStorage(orders: OrderItem[], businessName?: string): void {
  const storageKey = getOrdersStorageKey(businessName);
  try {
    localStorage.setItem(storageKey, JSON.stringify(orders));
  } catch (e) {
    console.error("Failed to save orders:", e);
  }
}

export function shouldAutoDeleteVideos(
  orderStatus?: OrderStatus,
  returnStatus?: ReturnStatus
): boolean {
  return (
    orderStatus === "delivered" ||
    returnStatus === "correct_return" ||
    returnStatus === "return_resolved"
  );
}

export async function deleteVideosForOrderApi(
  orderId: string,
  businessName?: string
): Promise<number> {
  try {
    const params = new URLSearchParams();
    if (businessName) params.set("business_name", businessName);
    const qs = params.toString();
    const res = await fetch(
      `${API_BASE}/api/packaging/orders/${encodeURIComponent(orderId)}/videos${qs ? `?${qs}` : ""}`,
      { method: "DELETE" }
    );
    if (!res.ok) return 0;
    const data = await res.json();
    return Number(data.deleted_count || 0);
  } catch {
    return 0;
  }
}

export async function reconcileVideosForOrdersApi(
  orders: OrderItem[],
  businessName?: string
): Promise<{ deletedCount: number; deletedOrderIds: string[] }> {
  try {
    const res = await fetch(`${API_BASE}/api/packaging/reconcile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        business_name: businessName || "default",
        orders: orders.map((o) => ({
          order_id: o.orderId,
          status: o.status,
          return_status: o.returnDetails?.returnStatus || null,
        })),
      }),
    });
    if (!res.ok) return { deletedCount: 0, deletedOrderIds: [] };
    const data = await res.json();
    return {
      deletedCount: Number(data.deleted_count || 0),
      deletedOrderIds: Array.isArray(data.deleted_order_ids) ? data.deleted_order_ids : [],
    };
  } catch {
    return { deletedCount: 0, deletedOrderIds: [] };
  }
}
