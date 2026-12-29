import React, { useState, useRef, useEffect } from "react";
import {
  ShoppingBag,
  RotateCcw,
  Search,
  UploadCloud,
  Download,
  CheckCircle2,
  AlertTriangle,
  Truck,
  ShieldAlert,
  X,
  PackageCheck,
  ChevronDown,
  Package,
  Video,
  ArrowRight,
  Clock,
  Film,
  ShieldCheck,
  Inbox,
} from "lucide-react";
import Papa from "papaparse";
import {
  OrderItem,
  OrderStatus,
  PackagingVideo,
  ReturnStatus,
  WorkspaceSession,
} from "../types";
import {
  API_BASE,
  deleteVideosForOrderApi,
  loadOrdersFromStorage,
  saveOrdersToStorage,
  shouldAutoDeleteVideos,
} from "../utils/ordersStorage";
import { PackagingView } from "./PackagingView";

type OrderStepTab = "to_pack" | "packaging" | "ready_to_handover" | "all";
type ReturnStepTab =
  | "requested"
  | "received"
  | "unpacking_video"
  | "verify"
  | "claim"
  | "all";

interface OrdersViewProps {
  session: WorkspaceSession;
  initialTab?: "orders" | "returns";
}

export const OrdersView: React.FC<OrdersViewProps> = ({ session, initialTab = "orders" }) => {
  const businessName = session.businessName || "default";

  const [orders, setOrders] = useState<OrderItem[]>(() =>
    loadOrdersFromStorage(businessName)
  );

  const [activeTab, setActiveTab] = useState<"orders" | "returns">(initialTab);
  const [orderStepTab, setOrderStepTab] = useState<OrderStepTab>("to_pack");
  const [returnStepTab, setReturnStepTab] = useState<ReturnStepTab>("requested");
  const [selectedPackagingOrderId, setSelectedPackagingOrderId] = useState<string | null>(null);
  const [selectedReturnOrderId, setSelectedReturnOrderId] = useState<string | null>(null);
  const [handoverNotice, setHandoverNotice] = useState<string | null>(null);
  const [returnNotice, setReturnNotice] = useState<string | null>(null);
  const [videoCountsByOrderId, setVideoCountsByOrderId] = useState<Record<string, number>>({});
  const [returnVideoCountsByOrderId, setReturnVideoCountsByOrderId] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const enabledChannels = ["Amazon", "Flipkart", "Meesho"].filter((ch) =>
    (session.channels ?? ["Amazon", "Flipkart", "Meesho"]).includes(ch)
  );
  const [channelFilter, setChannelFilter] = useState("All");
  const effectiveChannelFilter =
    channelFilter !== "All" && !enabledChannels.includes(channelFilter)
      ? "All"
      : channelFilter;
  const [orderStatusFilter, setOrderStatusFilter] = useState("All");
  const [returnStatusFilter, setReturnStatusFilter] = useState("All");

  // Claim modal state
  const [selectedOrderForClaim, setSelectedOrderForClaim] = useState<OrderItem | null>(null);
  const [claimAmountInput, setClaimAmountInput] = useState(0);
  const [claimNotesInput, setClaimNotesInput] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Save to localStorage
  useEffect(() => {
    saveOrdersToStorage(orders, businessName);
  }, [orders, businessName]);

  // Keep activeTab synced when navigating between sidebar Orders and Returns & RTO
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Fetch video proof counts for order step badges
  const refreshVideoCounts = async () => {
    try {
      const params = new URLSearchParams({ business_name: businessName });
      const res = await fetch(`${API_BASE}/api/packaging/videos?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      const list: PackagingVideo[] = Array.isArray(data.videos) ? data.videos : [];
      const packCounts: Record<string, number> = {};
      const retCounts: Record<string, number> = {};
      for (const v of list) {
        if (v.video_type === "pack") {
          packCounts[v.order_id] = (packCounts[v.order_id] || 0) + 1;
        } else if (v.video_type === "return") {
          retCounts[v.order_id] = (retCounts[v.order_id] || 0) + 1;
        }
      }
      setVideoCountsByOrderId(packCounts);
      setReturnVideoCountsByOrderId(retCounts);
    } catch {
      // ignore if backend is offline
    }
  };

  useEffect(() => {
    void refreshVideoCounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessName, orderStepTab, returnStepTab, activeTab]);

  // Calculations & KPIs (scoped to enabled channels)
  const enabledChannelOrders = orders.filter(
    (o) =>
      !["Amazon", "Flipkart", "Meesho"].includes(o.channel) ||
      enabledChannels.includes(o.channel)
  );
  const totalOrders = enabledChannelOrders.length;
  const grossSales = enabledChannelOrders
    .filter((o) => o.status !== "cancelled")
    .reduce((acc, curr) => acc + curr.orderValue, 0);

  const returnsAndRTOList = enabledChannelOrders.filter(
    (o) => o.status === "customer_return" || o.status === "rto"
  );
  const totalReturnsCount = returnsAndRTOList.length;

  const totalReverseShippingLeakage = returnsAndRTOList.reduce(
    (acc, curr) => acc + (curr.returnDetails?.reverseShippingFee || 0),
    0
  );

  const pendingClaimsCount = returnsAndRTOList.filter(
    (o) => o.returnDetails?.claimStatus === "pending"
  ).length;

  const pendingClaimsAmount = returnsAndRTOList
    .filter((o) => o.returnDetails?.claimStatus === "pending")
    .reduce((acc, curr) => acc + (curr.returnDetails?.claimAmount || curr.orderValue), 0);

  // Step-by-step Orders fulfillment counts
  const toPackOrders = enabledChannelOrders.filter((o) => o.status === "pending");
  const packagingOrders = enabledChannelOrders.filter(
    (o) => o.status === "pending" || o.status === "packing"
  );
  const readyToHandoverOrders = enabledChannelOrders.filter(
    (o) => o.status === "ready_to_handover"
  );

  const handleStartPackagingOrder = (orderId: string) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.orderId === orderId && o.status === "pending"
          ? { ...o, status: "packing" }
          : o
      )
    );
    setSelectedPackagingOrderId(orderId);
    setOrderStepTab("packaging");
  };

  const handleOrderMarkedReadyToHandover = (orderId: string) => {
    setHandoverNotice(`Order ${orderId} marked as Ready to Handover.`);
    void refreshVideoCounts();
  };

  // Step-by-step Returns & RTO fulfillment buckets
  const returnRequestedOrders = returnsAndRTOList.filter((o) => {
    const rs = o.returnDetails?.returnStatus;
    return !rs || rs === "in_transit";
  });
  const returnReceivedOrders = returnsAndRTOList.filter(
    (o) => o.returnDetails?.returnStatus === "received"
  );
  const returnUnpackingOrders = returnsAndRTOList.filter((o) => {
    const rs = o.returnDetails?.returnStatus;
    return rs === "received" || rs === "awaiting_check";
  });
  const returnVerifyOrders = returnsAndRTOList.filter(
    (o) => o.returnDetails?.returnStatus === "awaiting_check"
  );
  const returnClaimOrders = returnsAndRTOList.filter((o) => {
    const rs = o.returnDetails?.returnStatus;
    return (
      rs === "damaged" ||
      rs === "disputed" ||
      rs === "claim_filed" ||
      rs === "claim_approved"
    );
  });

  const handleOpenReturnUnpacking = (orderId: string) => {
    setSelectedReturnOrderId(orderId);
    setReturnStepTab("unpacking_video");
  };

  const handleProceedReturnVerify = (orderId: string) => {
    setReturnNotice(`Return ${orderId} moved to "Is Return Correct?" for verification.`);
    setReturnStepTab("verify");
    void refreshVideoCounts();
  };

  const handleMarkReturnCorrect = (orderId: string) => {
    updateReturnStatus(orderId, "correct_return");
    setReturnNotice(`Return ${orderId} verified as correct. Linked unpacking video auto-cleaned.`);
  };

  const handleFlagReturnClaim = (order: OrderItem) => {
    updateReturnStatus(order.orderId, "damaged");
    setReturnStepTab("claim");
    handleOpenClaimModal(order);
  };

  const updateOrderStatus = (orderId: string, newStatus: OrderStatus) => {
    setOrders((prev) =>
      prev.map((o) => (o.orderId === orderId ? { ...o, status: newStatus } : o))
    );
    if (shouldAutoDeleteVideos(newStatus, undefined)) {
      void deleteVideosForOrderApi(orderId, businessName);
    }
  };

  const updateReturnStatus = (orderId: string, newReturnStatus: ReturnStatus) => {
    setOrders((prev) =>
      prev.map((o) => {
        if (o.orderId === orderId && o.returnDetails) {
          return {
            ...o,
            returnDetails: {
              ...o.returnDetails,
              returnStatus: newReturnStatus
            }
          };
        }
        return o;
      })
    );
    if (shouldAutoDeleteVideos(undefined, newReturnStatus)) {
      void deleteVideosForOrderApi(orderId, businessName);
    }
  };

  const handleOpenClaimModal = (order: OrderItem) => {
    setSelectedOrderForClaim(order);
    setClaimAmountInput(order.returnDetails?.claimAmount || order.orderValue);
    setClaimNotesInput(order.returnDetails?.notes || "");
  };

  const handleSaveClaim = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderForClaim) return;

    setOrders((prev) =>
      prev.map((o) => {
        if (o.id === selectedOrderForClaim.id && o.returnDetails) {
          return {
            ...o,
            returnDetails: {
              ...o.returnDetails,
              returnStatus: "claim_filed",
              claimStatus: "pending",
              claimAmount: claimAmountInput,
              notes: claimNotesInput
            }
          };
        }
        return o;
      })
    );

    setSelectedOrderForClaim(null);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: true,
      complete: (results) => {
        if (!results.data || results.data.length === 0) return;

        const imported: OrderItem[] = (results.data as Record<string, any>[])
          .filter((row) => row.order_id || row.OrderID || row["Order ID"])
          .map((row, idx) => {
            const orderId = String(
              row.order_id || row.OrderID || row["Order ID"] || `ORD-${Date.now()}-${idx}`
            ).trim();

            const sku = String(
              row.sku || row.SKU || row["Seller SKU"] || "SKU-GEN"
            ).trim();

            const title = String(
              row.title || row.Title || row["Item Name"] || `Item ${sku}`
            ).trim();

            const channel = String(
              row.channel || row.Channel || row.Marketplace || "Amazon"
            ).trim();

            const orderValue =
              parseFloat(
                String(row.order_value || row.Amount || row.Price || 0).replace(/[^0-9.]/g, "")
              ) || 0;

            const quantity =
              parseInt(
                String(row.quantity || row.Qty || 1).replace(/[^0-9]/g, ""),
                10
              ) || 1;

            const customerState = String(
              row.state || row.State || row["Customer State"] || "Delhi"
            ).trim();

            const rawStatus = String(row.status || row.Status || "delivered").toLowerCase();

            let status: OrderStatus = "delivered";
            if (rawStatus.includes("return") || rawStatus.includes("refund")) {
              status = "customer_return";
            } else if (rawStatus.includes("rto") || rawStatus.includes("undelivered")) {
              status = "rto";
            } else if (rawStatus.includes("ship")) {
              status = "shipped";
            } else if (rawStatus.includes("cancel")) {
              status = "cancelled";
            }

            const returnDetails =
              status === "customer_return" || status === "rto"
                ? {
                    returnType: status === "rto" ? ("rto" as const) : ("customer_return" as const),
                    initiatedDate: new Date().toISOString().split("T")[0],
                    returnReason: String(row.return_reason || "Customer return"),
                    returnStatus: "in_transit" as const,
                    reverseShippingFee: 85,
                    claimStatus: "not_required" as const
                  }
                : undefined;

            return {
              id: `imp-ord-${Date.now()}-${idx}`,
              orderId,
              date: String(row.date || new Date().toISOString().split("T")[0]),
              channel,
              sku,
              title,
              quantity,
              orderValue,
              customerState,
              status,
              returnDetails
            };
          });

        setOrders((prev) => [...imported, ...prev]);
      }
    });

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const downloadSampleTemplate = () => {
    const csvContent =
      "data:text/csv;charset=utf-8," +
      "Order_ID,Date,Channel,SKU,Title,Quantity,Order_Value,Customer_State,Status,Return_Reason\n" +
      "402-1928472-1029381,2026-11-18,Amazon,AMZ-COT-SHT-BLU-M,Men Pure Cotton Regular Fit Shirt,1,899,Delhi,delivered,\n" +
      "OD49201948201948,2026-11-17,Flipkart,FK-RUN-SHO-BLK-09,Running Shoes - Black (UK 9),1,1249,Maharashtra,customer_return,Size too small\n" +
      "MEE-84729103,2026-11-16,Meesho,MSH-SLK-SAREE-RED,Kanjivaram Art Silk Saree,1,649,Rajasthan,rto,Customer refused COD delivery\n";

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "sellora_orders_returns_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredOrders = orders.filter((o) => {
    const matchesSearch =
      o.orderId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      o.sku.toLowerCase().includes(searchQuery.toLowerCase()) ||
      o.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      o.customerState.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesChannel =
      effectiveChannelFilter === "All"
        ? !["Amazon", "Flipkart", "Meesho"].includes(o.channel) ||
          enabledChannels.includes(o.channel)
        : o.channel === effectiveChannelFilter;

    if (activeTab === "returns") {
      const isReturn = o.status === "customer_return" || o.status === "rto";
      if (!isReturn) return false;

      const rs = o.returnDetails?.returnStatus;
      if (returnStepTab === "requested") {
        return matchesSearch && matchesChannel && (!rs || rs === "in_transit");
      }
      if (returnStepTab === "received") {
        return matchesSearch && matchesChannel && rs === "received";
      }
      if (returnStepTab === "verify") {
        return matchesSearch && matchesChannel && rs === "awaiting_check";
      }
      if (returnStepTab === "claim") {
        return (
          matchesSearch &&
          matchesChannel &&
          (rs === "damaged" ||
            rs === "disputed" ||
            rs === "claim_filed" ||
            rs === "claim_approved")
        );
      }

      const matchesReturnStatus =
        returnStatusFilter === "All" || rs === returnStatusFilter;

      return matchesSearch && matchesChannel && matchesReturnStatus;
    }

    if (orderStepTab === "to_pack") {
      return matchesSearch && matchesChannel && o.status === "pending";
    }
    if (orderStepTab === "ready_to_handover") {
      return matchesSearch && matchesChannel && o.status === "ready_to_handover";
    }

    const matchesOrderStatus =
      orderStatusFilter === "All" ||
      (orderStatusFilter === "pending" && o.status === "pending") ||
      (orderStatusFilter === "packing" && o.status === "packing") ||
      (orderStatusFilter === "ready_to_handover" &&
        o.status === "ready_to_handover") ||
      (orderStatusFilter === "delivered" && o.status === "delivered") ||
      (orderStatusFilter === "shipped" && o.status === "shipped") ||
      (orderStatusFilter === "returns" &&
        (o.status === "customer_return" || o.status === "rto")) ||
      (orderStatusFilter === "cancelled" && o.status === "cancelled");

    return matchesSearch && matchesChannel && matchesOrderStatus;
  });

  return (
    <div className="space-y-3 font-sans">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".csv,.tsv,.txt"
        className="hidden"
      />

      {/* ================= COMPACT DESKTOP STAT RIBBON ================= */}
      {activeTab === "orders" ? (
        <div className="space-y-2.5">
          {/* 3-Step Fulfillment Process Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-50 border border-zinc-200/90 rounded-lg p-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setOrderStepTab("to_pack")}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  orderStepTab === "to_pack"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                    orderStepTab === "to_pack"
                      ? "bg-zinc-900 text-white"
                      : "bg-zinc-200 text-zinc-600"
                  }`}
                >
                  1
                </span>
                <Package className="w-3.5 h-3.5" />
                <span>To Pack</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    orderStepTab === "to_pack"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-zinc-200/80 text-zinc-600"
                  }`}
                >
                  {toPackOrders.length}
                </span>
              </button>

              <ArrowRight className="w-3 h-3 text-zinc-300 hidden sm:block" />

              <button
                type="button"
                onClick={() => setOrderStepTab("packaging")}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  orderStepTab === "packaging"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                    orderStepTab === "packaging"
                      ? "bg-blue-600 text-white"
                      : "bg-zinc-200 text-zinc-600"
                  }`}
                >
                  2
                </span>
                <Video className="w-3.5 h-3.5" />
                <span>Packaging</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    orderStepTab === "packaging"
                      ? "bg-blue-100 text-blue-800"
                      : "bg-zinc-200/80 text-zinc-600"
                  }`}
                >
                  {packagingOrders.length}
                </span>
              </button>

              <ArrowRight className="w-3 h-3 text-zinc-300 hidden sm:block" />

              <button
                type="button"
                onClick={() => setOrderStepTab("ready_to_handover")}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  orderStepTab === "ready_to_handover"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                    orderStepTab === "ready_to_handover"
                      ? "bg-emerald-600 text-white"
                      : "bg-zinc-200 text-zinc-600"
                  }`}
                >
                  3
                </span>
                <PackageCheck className="w-3.5 h-3.5" />
                <span>Ready to Handover</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    orderStepTab === "ready_to_handover"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-zinc-200/80 text-zinc-600"
                  }`}
                >
                  {readyToHandoverOrders.length}
                </span>
              </button>

              <div className="h-4 w-px bg-zinc-200 mx-1 hidden sm:block" />

              <button
                type="button"
                onClick={() => setOrderStepTab("all")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  orderStepTab === "all"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <ShoppingBag className="w-3 h-3" />
                <span>All Orders</span>
                <span className="text-[10px] font-mono text-zinc-400">
                  {totalOrders}
                </span>
              </button>
            </div>

            <div className="hidden lg:flex items-center gap-3 px-2 font-mono text-[11px] text-zinc-500">
              <span>Gross: <strong className="text-zinc-900">₹ {grossSales.toLocaleString("en-IN")}</strong></span>
              <span className="text-zinc-300">|</span>
              <span>Shipped: <strong className="text-zinc-900">{enabledChannelOrders.filter((o) => o.status === "shipped").length}</strong></span>
            </div>
          </div>

          {handoverNotice && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{handoverNotice}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {orderStepTab !== "ready_to_handover" && (
                  <button
                    type="button"
                    onClick={() => {
                      setOrderStepTab("ready_to_handover");
                      setHandoverNotice(null);
                    }}
                    className="text-[11px] font-semibold text-emerald-800 hover:text-emerald-950 underline cursor-pointer"
                  >
                    View Ready to Handover
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHandoverNotice(null)}
                  className="text-emerald-700 hover:text-emerald-950 p-0.5 rounded cursor-pointer"
                  aria-label="Dismiss notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* 5-Step Returns & RTO Process Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-50 border border-zinc-200/90 rounded-lg p-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setReturnStepTab("requested")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  returnStepTab === "requested"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                    returnStepTab === "requested"
                      ? "bg-zinc-900 text-white"
                      : "bg-zinc-200 text-zinc-600"
                  }`}
                >
                  1
                </span>
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Return Requested</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    returnStepTab === "requested"
                      ? "bg-blue-100 text-blue-800"
                      : "bg-zinc-200/80 text-zinc-600"
                  }`}
                >
                  {returnRequestedOrders.length}
                </span>
              </button>

              <ArrowRight className="w-3 h-3 text-zinc-300 hidden sm:block" />

              <button
                type="button"
                onClick={() => setReturnStepTab("received")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  returnStepTab === "received"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                    returnStepTab === "received"
                      ? "bg-amber-600 text-white"
                      : "bg-zinc-200 text-zinc-600"
                  }`}
                >
                  2
                </span>
                <Inbox className="w-3.5 h-3.5" />
                <span>Return Received</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    returnStepTab === "received"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-zinc-200/80 text-zinc-600"
                  }`}
                >
                  {returnReceivedOrders.length}
                </span>
              </button>

              <ArrowRight className="w-3 h-3 text-zinc-300 hidden sm:block" />

              <button
                type="button"
                onClick={() => setReturnStepTab("unpacking_video")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  returnStepTab === "unpacking_video"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                    returnStepTab === "unpacking_video"
                      ? "bg-blue-600 text-white"
                      : "bg-zinc-200 text-zinc-600"
                  }`}
                >
                  3
                </span>
                <Video className="w-3.5 h-3.5" />
                <span>Unpacking Video</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    returnStepTab === "unpacking_video"
                      ? "bg-blue-100 text-blue-800"
                      : "bg-zinc-200/80 text-zinc-600"
                  }`}
                >
                  {returnUnpackingOrders.length}
                </span>
              </button>

              <ArrowRight className="w-3 h-3 text-zinc-300 hidden sm:block" />

              <button
                type="button"
                onClick={() => setReturnStepTab("verify")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  returnStepTab === "verify"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                    returnStepTab === "verify"
                      ? "bg-emerald-600 text-white"
                      : "bg-zinc-200 text-zinc-600"
                  }`}
                >
                  4
                </span>
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Is Return Correct?</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    returnStepTab === "verify"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-zinc-200/80 text-zinc-600"
                  }`}
                >
                  {returnVerifyOrders.length}
                </span>
              </button>

              <ArrowRight className="w-3 h-3 text-zinc-300 hidden sm:block" />

              <button
                type="button"
                onClick={() => setReturnStepTab("claim")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  returnStepTab === "claim"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                    returnStepTab === "claim"
                      ? "bg-rose-600 text-white"
                      : "bg-zinc-200 text-zinc-600"
                  }`}
                >
                  5
                </span>
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Request Claim</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    returnStepTab === "claim"
                      ? "bg-rose-100 text-rose-800"
                      : "bg-zinc-200/80 text-zinc-600"
                  }`}
                >
                  {returnClaimOrders.length}
                </span>
              </button>

              <div className="h-4 w-px bg-zinc-200 mx-1 hidden sm:block" />

              <button
                type="button"
                onClick={() => setReturnStepTab("all")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  returnStepTab === "all"
                    ? "bg-white text-zinc-900 shadow-2xs border border-zinc-200/90 font-semibold"
                    : "text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200/50 border border-transparent"
                }`}
              >
                <span>All</span>
                <span className="text-[10px] font-mono text-zinc-400">
                  {totalReturnsCount}
                </span>
              </button>
            </div>

            <div className="hidden xl:flex items-center gap-3 px-2 font-mono text-[11px] text-zinc-500">
              <span>Rev. Fee: <strong className="text-rose-600">-₹{totalReverseShippingLeakage.toLocaleString("en-IN")}</strong></span>
              <span className="text-zinc-300">|</span>
              <span>Claims: <strong className="text-amber-700">{pendingClaimsCount} (₹{pendingClaimsAmount})</strong></span>
            </div>
          </div>

          {returnNotice && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{returnNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setReturnNotice(null)}
                className="text-emerald-700 hover:text-emerald-950 p-0.5 rounded cursor-pointer"
                aria-label="Dismiss notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================= STEP 2: PACKAGING VIDEO STUDIO / STEP 3: RETURN UNPACKING STUDIO ================= */}
      {activeTab === "orders" && orderStepTab === "packaging" ? (
        <PackagingView
          session={session}
          orders={orders}
          onOrdersChange={setOrders}
          embeddedInOrders={true}
          embeddedVideoType="pack"
          preselectedOrderId={selectedPackagingOrderId}
          onMarkReadyToHandover={handleOrderMarkedReadyToHandover}
        />
      ) : activeTab === "returns" && returnStepTab === "unpacking_video" ? (
        <PackagingView
          session={session}
          orders={orders}
          onOrdersChange={setOrders}
          embeddedVideoType="return"
          preselectedOrderId={selectedReturnOrderId}
          onProceedReturnCheck={handleProceedReturnVerify}
        />
      ) : (
      <>
      {/* ================= DENSE TOOLBAR ================= */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 bg-white border border-zinc-200/90 rounded-lg p-2 shadow-2xs">
        {/* Left: Search & Filters */}
        <div className="flex items-center gap-2 flex-1 flex-wrap">

          {/* Search Box */}
          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Order ID, SKU, State..."
              className="w-full pl-8 pr-2.5 py-1 bg-zinc-50 border border-zinc-200 rounded text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:bg-white transition"
            />
          </div>

          {/* Channel Filter */}
          <div className="flex items-center bg-zinc-100 p-0.5 rounded border border-zinc-200 text-xs">
            {["All", ...enabledChannels].map((ch) => (
              <button
                key={ch}
                onClick={() => setChannelFilter(ch)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition ${
                  effectiveChannelFilter === ch
                    ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                {ch}
              </button>
            ))}
          </div>

          {/* Status selector */}
          {activeTab === "orders" && orderStepTab === "all" ? (
            <select
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value)}
              className="bg-zinc-50 border border-zinc-200 rounded px-2 py-1 text-xs text-zinc-700 focus:outline-none"
            >
              <option value="All">All Statuses</option>
              <option value="pending">To Pack (Pending)</option>
              <option value="packing">Packaging</option>
              <option value="ready_to_handover">Ready to Handover</option>
              <option value="shipped">Shipped</option>
              <option value="delivered">Delivered</option>
              <option value="returns">Returns / RTO</option>
              <option value="cancelled">Cancelled</option>
            </select>
          ) : activeTab === "returns" && returnStepTab === "all" ? (
            <select
              value={returnStatusFilter}
              onChange={(e) => setReturnStatusFilter(e.target.value)}
              className="bg-zinc-50 border border-zinc-200 rounded px-2 py-1 text-xs text-zinc-700 focus:outline-none"
            >
              <option value="All">All Return Stages</option>
              <option value="in_transit">Return Requested (In-Transit)</option>
              <option value="received">Return Received</option>
              <option value="awaiting_check">Awaiting Check</option>
              <option value="correct_return">Correct Return</option>
              <option value="damaged">Damaged Box</option>
              <option value="claim_filed">Claim Filed</option>
              <option value="restocked">Restocked</option>
              <option value="return_resolved">Resolved</option>
            </select>
          ) : null}
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={downloadSampleTemplate}
            title="Download CSV Template"
            className="flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-900 bg-white hover:bg-zinc-100 border border-zinc-200 px-2.5 py-1 rounded transition"
          >
            <Download className="w-3 h-3 text-zinc-400" />
            <span>Template</span>
          </button>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 text-[11px] font-medium text-white bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1 rounded transition"
          >
            <UploadCloud className="w-3 h-3" />
            <span>Upload Orders Sheet</span>
          </button>
        </div>
      </div>

      {/* ================= DATA GRID / ORDERS TABLE ================= */}
      <div className="bg-white border border-zinc-200/90 rounded-lg overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200/90 bg-zinc-50 text-[10px] font-semibold text-zinc-400 uppercase tracking-wider font-mono">
                <th className="py-2 px-3">Order ID & Date</th>
                <th className="py-2 px-3">Channel</th>
                <th className="py-2 px-3">SKU & Item</th>
                <th className="py-2 px-3 text-center">Qty</th>
                <th className="py-2 px-3 text-right">Order Value</th>
                <th className="py-2 px-3">Destination</th>
                {activeTab === "orders" ? (
                  orderStepTab === "to_pack" || orderStepTab === "ready_to_handover" ? (
                    <>
                      <th className="py-2 px-3 text-center">Video Proof</th>
                      <th className="py-2 px-3 text-right">Next Step</th>
                    </>
                  ) : (
                    <th className="py-2 px-3 text-center">Status</th>
                  )
                ) : (
                  <>
                    <th className="py-2 px-3">Return Reason</th>
                    <th className="py-2 px-3 text-right">Courier Fee</th>
                    {returnStepTab === "received" || returnStepTab === "verify" ? (
                      <>
                        <th className="py-2 px-3 text-center">Unpacking Video</th>
                        <th className="py-2 px-3 text-right">Next Step</th>
                      </>
                    ) : returnStepTab === "requested" ? (
                      <th className="py-2 px-3 text-right">Next Step</th>
                    ) : returnStepTab === "claim" ? (
                      <>
                        <th className="py-2 px-3 text-center">Claim Status</th>
                        <th className="py-2 px-3 text-right">Action</th>
                      </>
                    ) : (
                      <th className="py-2 px-3 text-center w-36">Return Stage</th>
                    )}
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs text-zinc-800 font-sans">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={
                      activeTab === "orders"
                        ? orderStepTab === "to_pack" || orderStepTab === "ready_to_handover"
                          ? 8
                          : 7
                        : returnStepTab === "received" ||
                          returnStepTab === "verify" ||
                          returnStepTab === "claim"
                        ? 10
                        : 9
                    }
                    className="text-center py-12 text-zinc-400"
                  >
                    <ShoppingBag className="w-6 h-6 mx-auto text-zinc-300 mb-1" />
                    <div className="text-xs">
                      {activeTab === "orders" && orderStepTab === "to_pack"
                        ? "No orders waiting to be packed."
                        : activeTab === "orders" && orderStepTab === "ready_to_handover"
                        ? "No orders ready to handover yet. Record packing videos in the Packaging step."
                        : activeTab === "returns" && returnStepTab === "requested"
                        ? "No return requests in transit."
                        : activeTab === "returns" && returnStepTab === "received"
                        ? "No received returns awaiting unpacking video."
                        : activeTab === "returns" && returnStepTab === "verify"
                        ? "No returns awaiting verification right now."
                        : activeTab === "returns" && returnStepTab === "claim"
                        ? "No damaged or disputed returns needing a claim."
                        : "No orders matching filter criteria"}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  return (
                    <tr
                      key={order.id}
                      className="hover:bg-zinc-50/80 transition-colors"
                    >
                      {/* Order ID & Date */}
                      <td className="py-1.5 px-3">
                        <div className="font-mono text-[11px] font-semibold text-zinc-900">
                          {order.orderId}
                        </div>
                        <div className="text-[10px] text-zinc-400 font-mono">
                          {order.date}
                        </div>
                      </td>

                      {/* Channel */}
                      <td className="py-1.5 px-3">
                        <span className="inline-block px-1.5 py-0.2 rounded text-[10px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200">
                          {order.channel}
                        </span>
                      </td>

                      {/* SKU & Title */}
                      <td className="py-1.5 px-3 max-w-xs">
                        <div className="font-mono text-[11px] font-medium text-zinc-900">
                          {order.sku}
                        </div>
                        <div className="truncate text-xs text-zinc-600" title={order.title}>
                          {order.title}
                        </div>
                      </td>

                      {/* Qty */}
                      <td className="py-1.5 px-3 text-center font-mono text-zinc-700">
                        {order.quantity}
                      </td>

                      {/* Value */}
                      <td className="py-1.5 px-3 text-right font-mono font-semibold text-zinc-900">
                        ₹ {order.orderValue}
                      </td>

                      {/* Destination */}
                      <td className="py-1.5 px-3 text-xs text-zinc-600">
                        {order.customerState}
                      </td>

                      {/* Order Step / Status */}
                      {activeTab === "orders" &&
                        (orderStepTab === "to_pack" || orderStepTab === "ready_to_handover" ? (
                          <>
                            <td className="py-1.5 px-3 text-center font-mono text-[10px] whitespace-nowrap">
                              {(videoCountsByOrderId[order.orderId] || 0) > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                                  <Film className="w-2.5 h-2.5" />
                                  {videoCountsByOrderId[order.orderId]} video
                                  {videoCountsByOrderId[order.orderId] > 1 ? "s" : ""}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-50 text-zinc-400 border border-dashed border-zinc-200">
                                  Needs video
                                </span>
                              )}
                            </td>

                            <td className="py-1.5 px-3 text-right whitespace-nowrap">
                              {orderStepTab === "to_pack" ? (
                                <button
                                  type="button"
                                  onClick={() => handleStartPackagingOrder(order.orderId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-zinc-900 hover:bg-zinc-800 text-white transition cursor-pointer"
                                >
                                  <Video className="w-3 h-3" />
                                  <span>Start Packaging</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleStartPackagingOrder(order.orderId)}
                                    className="px-2 py-1 rounded-md text-[11px] font-medium text-zinc-600 hover:text-zinc-900 bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 transition cursor-pointer"
                                  >
                                    Re-pack
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => updateOrderStatus(order.orderId, "shipped")}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                                  >
                                    <Truck className="w-3 h-3" />
                                    <span>Mark Shipped</span>
                                  </button>
                                </div>
                              )}
                            </td>
                          </>
                        ) : (
                          <td className="py-1.5 px-3 text-center font-mono text-[10px]">
                            <div className="inline-flex items-center justify-center gap-1">
                              {order.status === "delivered" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                  Delivered
                                </span>
                              )}
                              {order.status === "shipped" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 font-medium">
                                  <Truck className="w-2.5 h-2.5" />
                                  Shipped
                                </span>
                              )}
                              {order.status === "ready_to_handover" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-violet-50 text-violet-700 border border-violet-200 font-medium">
                                  <PackageCheck className="w-2.5 h-2.5" />
                                  Ready
                                </span>
                              )}
                              {order.status === "packing" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 border border-sky-200 font-medium">
                                  <Video className="w-2.5 h-2.5" />
                                  Packaging
                                </span>
                              )}
                              {order.status === "pending" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200 font-medium">
                                  <Clock className="w-2.5 h-2.5" />
                                  To Pack
                                </span>
                              )}
                              {order.status === "customer_return" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200 font-medium">
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  Cust Return
                                </span>
                              )}
                              {order.status === "rto" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 font-medium">
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  Courier RTO
                                </span>
                              )}
                              {order.status === "cancelled" && (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-zinc-100 text-zinc-500 font-medium">
                                  Cancelled
                                </span>
                              )}
                              <div className="relative group/ordmenu inline-block text-left">
                                <button className="p-0.5 rounded text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100">
                                  <ChevronDown className="w-3 h-3" />
                                </button>
                                <div className="hidden group-hover/ordmenu:block absolute right-0 mt-0.5 w-40 bg-white border border-zinc-200 rounded shadow-lg py-1 z-30 text-left text-xs font-sans">
                                  <button
                                    onClick={() => updateOrderStatus(order.orderId, "pending")}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-zinc-700 text-left text-[11px]"
                                  >
                                    Mark To Pack
                                  </button>
                                  <button
                                    onClick={() => handleStartPackagingOrder(order.orderId)}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-sky-700 text-left text-[11px]"
                                  >
                                    Open in Packaging
                                  </button>
                                  <button
                                    onClick={() => updateOrderStatus(order.orderId, "ready_to_handover")}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-violet-700 text-left text-[11px]"
                                  >
                                    Mark Ready to Handover
                                  </button>
                                  <button
                                    onClick={() => updateOrderStatus(order.orderId, "shipped")}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-blue-700 text-left text-[11px]"
                                  >
                                    Mark Shipped
                                  </button>
                                  <button
                                    onClick={() => updateOrderStatus(order.orderId, "delivered")}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-emerald-700 text-left text-[11px]"
                                  >
                                    Mark Delivered
                                  </button>
                                </div>
                              </div>
                            </div>
                          </td>
                        ))}

                      {/* Returns Columns */}
                      {activeTab === "returns" && (
                        <>
                          <td className="py-1.5 px-3 max-w-xs">
                            <div className="flex items-center gap-1 mb-0.5">
                              {order.status === "rto" ? (
                                <span className="px-1 py-0.2 rounded text-[9px] font-mono font-bold uppercase bg-rose-100 text-rose-800">
                                  RTO
                                </span>
                              ) : (
                                <span className="px-1 py-0.2 rounded text-[9px] font-mono font-bold uppercase bg-amber-100 text-amber-800">
                                  Return
                                </span>
                              )}
                            </div>
                            <div className="text-zinc-700 truncate text-[11px]" title={order.returnDetails?.returnReason}>
                              {order.returnDetails?.returnReason || "Customer return"}
                            </div>
                          </td>

                          <td className="py-1.5 px-3 text-right font-mono text-rose-600 font-medium">
                            - ₹ {order.returnDetails?.reverseShippingFee || 0}
                          </td>

                          {returnStepTab === "requested" ? (
                            <td className="py-1.5 px-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  updateReturnStatus(order.orderId, "received");
                                  setReturnNotice(
                                    `Return ${order.orderId} marked as Received. Next: record unpacking video.`
                                  );
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-zinc-900 hover:bg-zinc-800 text-white transition cursor-pointer"
                              >
                                <Inbox className="w-3 h-3" />
                                <span>Mark Received</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            </td>
                          ) : returnStepTab === "received" ? (
                            <>
                              <td className="py-1.5 px-3 text-center font-mono text-[10px] whitespace-nowrap">
                                {(returnVideoCountsByOrderId[order.orderId] || 0) > 0 ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                                    <Film className="w-2.5 h-2.5" />
                                    {returnVideoCountsByOrderId[order.orderId]} video
                                    {returnVideoCountsByOrderId[order.orderId] > 1 ? "s" : ""}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-50 text-zinc-400 border border-dashed border-zinc-200">
                                    Needs video
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleOpenReturnUnpacking(order.orderId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer"
                                >
                                  <Video className="w-3 h-3" />
                                  <span>Unpacking Video</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              </td>
                            </>
                          ) : returnStepTab === "verify" ? (
                            <>
                              <td className="py-1.5 px-3 text-center font-mono text-[10px] whitespace-nowrap">
                                {(returnVideoCountsByOrderId[order.orderId] || 0) > 0 ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                                    <Film className="w-2.5 h-2.5" />
                                    {returnVideoCountsByOrderId[order.orderId]} video
                                    {returnVideoCountsByOrderId[order.orderId] > 1 ? "s" : ""}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenReturnUnpacking(order.orderId)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                                  >
                                    Add video
                                  </button>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleMarkReturnCorrect(order.orderId)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Yes, Correct</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleFlagReturnClaim(order)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white transition cursor-pointer"
                                  >
                                    <ShieldAlert className="w-3 h-3" />
                                    <span>No, Claim</span>
                                  </button>
                                </div>
                              </td>
                            </>
                          ) : returnStepTab === "claim" ? (
                            <>
                              <td className="py-1.5 px-3 text-center font-mono text-[10px] whitespace-nowrap">
                                {order.returnDetails?.returnStatus === "claim_filed" ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 font-semibold">
                                    Claim Filed • ₹{order.returnDetails.claimAmount || order.orderValue}
                                  </span>
                                ) : order.returnDetails?.returnStatus === "claim_approved" ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                                    Approved
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
                                    Needs Claim
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenClaimModal(order)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white transition cursor-pointer"
                                  >
                                    <ShieldAlert className="w-3 h-3" />
                                    <span>
                                      {order.returnDetails?.returnStatus === "claim_filed"
                                        ? "Update Claim"
                                        : "Request Claim"}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateReturnStatus(order.orderId, "return_resolved");
                                      setReturnNotice(`Return ${order.orderId} marked as Resolved.`);
                                    }}
                                    className="px-2 py-1 rounded-md text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 bg-emerald-50 border border-emerald-200 transition cursor-pointer"
                                  >
                                    Resolve
                                  </button>
                                </div>
                              </td>
                            </>
                          ) : (
                          <td className="py-1.5 px-3 text-center">
                            <div className="flex items-center justify-center gap-1 font-mono text-[10px]">
                              {order.returnDetails?.returnStatus === "in_transit" && (
                                <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 font-medium">
                                  In Transit
                                </span>
                              )}
                              {order.returnDetails?.returnStatus === "received" && (
                                <span className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200 font-medium">
                                  Received
                                </span>
                              )}
                              {order.returnDetails?.returnStatus === "awaiting_check" && (
                                <span className="px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 border border-sky-200 font-medium">
                                  Verify Return
                                </span>
                              )}
                              {order.returnDetails?.returnStatus === "restocked" && (
                                <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                                  Restocked
                                </span>
                              )}
                              {order.returnDetails?.returnStatus === "damaged" && (
                                <span className="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 font-medium">
                                  Damaged
                                </span>
                              )}
                              {order.returnDetails?.returnStatus === "claim_filed" && (
                                <span className="px-1.5 py-0.2 rounded bg-purple-50 text-purple-700 border border-purple-200 font-medium">
                                  Claim Filed
                                </span>
                              )}
                              {order.returnDetails?.returnStatus === "correct_return" && (
                                <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                                  Correct Return
                                </span>
                              )}
                              {order.returnDetails?.returnStatus === "return_resolved" && (
                                <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                                  Return Resolved
                                </span>
                              )}

                              <div className="relative group/menu inline-block text-left">
                                <button className="p-0.5 rounded text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100">
                                  <ChevronDown className="w-3 h-3" />
                                </button>
                                <div className="hidden group-hover/menu:block absolute right-0 mt-0.5 w-44 bg-white border border-zinc-200 rounded shadow-lg py-1 z-30 text-left text-xs font-sans">
                                  <button
                                    onClick={() => updateReturnStatus(order.orderId, "received")}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-zinc-700 text-left text-[11px]"
                                  >
                                    Mark Received
                                  </button>
                                  <button
                                    onClick={() => handleOpenReturnUnpacking(order.orderId)}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-blue-700 text-left text-[11px] flex items-center gap-1"
                                  >
                                    <Video className="w-3 h-3" />
                                    <span>Record Unpacking Video</span>
                                  </button>
                                  <button
                                    onClick={() => updateReturnStatus(order.orderId, "awaiting_check")}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-sky-700 text-left text-[11px] flex items-center gap-1"
                                  >
                                    <ShieldCheck className="w-3 h-3" />
                                    <span>Move to Verify</span>
                                  </button>
                                  <button
                                    onClick={() => handleMarkReturnCorrect(order.orderId)}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-emerald-700 text-left text-[11px] flex items-center gap-1"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Correct Return</span>
                                  </button>
                                  <button
                                    onClick={() => updateReturnStatus(order.orderId, "return_resolved")}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-emerald-700 text-left text-[11px] flex items-center gap-1"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Return Resolved</span>
                                  </button>
                                  <button
                                    onClick={() => updateReturnStatus(order.orderId, "restocked")}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-emerald-700 text-left text-[11px] flex items-center gap-1"
                                  >
                                    <PackageCheck className="w-3 h-3" />
                                    <span>Verify & Restock</span>
                                  </button>
                                  <button
                                    onClick={() => handleFlagReturnClaim(order)}
                                    className="w-full px-2.5 py-1 hover:bg-zinc-50 text-rose-700 text-left text-[11px] flex items-center gap-1"
                                  >
                                    <ShieldAlert className="w-3 h-3" />
                                    <span>Request Claim</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          </td>
                          )}
                        </>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ================= MODAL: File Marketplace Claim ================= */}
      </>
      )}
      {selectedOrderForClaim && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white border border-zinc-200/90 rounded-xl max-w-sm w-full p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
              <div>
                <h3 className="font-semibold text-xs text-zinc-900 uppercase tracking-wider font-mono">
                  File Dispute / Claim
                </h3>
                <p className="text-[10px] text-zinc-400 font-mono mt-0.5">
                  Order {selectedOrderForClaim.orderId} • {selectedOrderForClaim.channel}
                </p>
              </div>
              <button
                onClick={() => setSelectedOrderForClaim(null)}
                className="text-zinc-400 hover:text-zinc-700 p-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <form onSubmit={handleSaveClaim} className="space-y-2.5 text-xs">
              <div className="p-2 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-800">
                <span className="font-bold">
                  {selectedOrderForClaim.channel === "Amazon"
                    ? "Amazon SAFE-T Claim"
                    : selectedOrderForClaim.channel === "Flipkart"
                    ? "Flipkart SPF Protection"
                    : "Meesho Dispute Ticket"}
                </span>
                <p className="text-[10px] text-amber-700 mt-0.5">
                  Submit claim for wrong or damaged items delivered back to warehouse.
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-zinc-700 font-mono">
                  Claim Value (₹)
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={claimAmountInput}
                  onChange={(e) => setClaimAmountInput(parseFloat(e.target.value) || 0)}
                  className="w-full bg-zinc-50 border border-zinc-200 rounded px-2.5 py-1 font-mono focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-zinc-700">
                  Damage Notes / Ticket ID
                </label>
                <textarea
                  rows={2}
                  value={claimNotesInput}
                  onChange={(e) => setClaimNotesInput(e.target.value)}
                  placeholder="e.g. Package seal broken, empty box returned."
                  className="w-full bg-zinc-50 border border-zinc-200 rounded px-2.5 py-1 focus:bg-white focus:outline-none text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setSelectedOrderForClaim(null)}
                  className="px-2.5 py-1 text-xs text-zinc-600 hover:text-zinc-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded transition"
                >
                  Record Claim
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
