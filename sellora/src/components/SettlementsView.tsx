import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  RefreshCw,
  Download,
  Search,
  ChevronDown,
  ChevronRight,
  Landmark,
  TrendingUp,
  TrendingDown,
  PackageCheck,
  RotateCcw,
  ExternalLink,
  AlertCircle,
  BarChart3,
  PieChart as PieChartIcon,
  Layers,
  Calendar,
} from "lucide-react";
import { WorkspaceSession } from "../types";

const API_BASE = "http://127.0.0.1:8000";

export type SettlementPlatform = "Meesho" | "Amazon" | "Flipkart";
export type PlatformFilter = "All Channels" | SettlementPlatform;
export type DatePreset = "all" | "7d" | "this_month" | "last_month" | "custom";

export interface MeeshoOrderSettlement {
  platform?: SettlementPlatform;
  date: string;
  raw_date: string;
  utr: string;
  order_no: string;
  sub_order_no: string;
  sku: string;
  contribution: string;
  order_amount: number;
  claims: number;
  recoveries: number;
  net_amount: number;
}

export interface MeeshoPayoutCycle {
  platform?: SettlementPlatform;
  date: string;
  raw_date: string;
  utr: string;
  order_amount: number;
  claims: number;
  recoveries: number;
  net_payout: number;
  orders_count: number;
  delivered_count: number;
  return_count: number;
  detail_url?: string | null;
  captured_at?: string | null;
  orders: MeeshoOrderSettlement[];
}

export interface MeeshoSkuBreakdown {
  sku: string;
  orders_count: number;
  delivered_count: number;
  return_count: number;
  delivered_amount: number;
  return_deductions: number;
  net_amount: number;
}

export interface MeeshoSettlementSummary {
  totals: {
    total_payouts: number;
    total_net_payout: number;
    total_order_amount: number;
    total_claims: number;
    total_recoveries: number;
    total_delivered_amount: number;
    total_return_deductions: number;
    total_orders: number;
    delivered_orders: number;
    return_orders: number;
    unique_skus: number;
    last_captured_at: string | null;
  };
  payouts: MeeshoPayoutCycle[];
  orders: MeeshoOrderSettlement[];
  sku_breakdown: MeeshoSkuBreakdown[];
}

interface SettlementsViewProps {
  session: WorkspaceSession;
  refreshToken?: number;
  selectedChannel?: string;
  onSelectChannel?: (channel: string) => void;
  onTriggerMeeshoSync?: () => void;
  hideValuations?: boolean;
}

const PLATFORMS: {
  id: PlatformFilter;
  label: string;
  dotClass: string;
  badgeClass: string;
  barClass: string;
}[] = [
  {
    id: "All Channels",
    label: "All Platforms",
    dotClass: "bg-emerald-500",
    badgeClass: "bg-zinc-100 text-zinc-700 border-zinc-200",
    barClass: "bg-zinc-900",
  },
  {
    id: "Meesho",
    label: "Meesho",
    dotClass: "bg-fuchsia-500",
    badgeClass: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
    barClass: "bg-fuchsia-600",
  },
  {
    id: "Amazon",
    label: "Amazon",
    dotClass: "bg-amber-500",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
    barClass: "bg-amber-500",
  },
  {
    id: "Flipkart",
    label: "Flipkart",
    dotClass: "bg-blue-500",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    barClass: "bg-blue-600",
  },
];

const formatINR = (amount: number, showSign = false): string => {
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (amount < 0) return `-₹${formatted}`;
  if (showSign && amount > 0) return `+₹${formatted}`;
  return `₹${formatted}`;
};

const formatCompactDate = (dateStr: string): string => {
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  return `${day} ${months[monthIdx] || parts[1]}`;
};

const toIsoDate = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const getPresetBounds = (preset: DatePreset): { start: string; end: string } | null => {
  if (preset === "all" || preset === "custom") return null;
  const now = new Date();
  if (preset === "7d") {
    const start = new Date(now);
    start.setDate(now.getDate() - 7);
    return { start: toIsoDate(start), end: toIsoDate(now) };
  }
  if (preset === "this_month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { start: toIsoDate(start), end: toIsoDate(end) };
  }
  if (preset === "last_month") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return { start: toIsoDate(start), end: toIsoDate(end) };
  }
  return null;
};

const getPlatformBadgeClass = (platform: SettlementPlatform): string => {
  const match = PLATFORMS.find((p) => p.id === platform);
  return match?.badgeClass || "bg-zinc-100 text-zinc-700 border-zinc-200";
};

export const SettlementsView: React.FC<SettlementsViewProps> = ({
  session,
  refreshToken = 0,
  selectedChannel,
  onSelectChannel,
  onTriggerMeeshoSync,
  hideValuations = false,
}) => {
  const maskMoney = (amount: number, showSign = false): string =>
    hideValuations ? "₹ ••••••" : formatINR(amount, showSign);
  const [data, setData] = useState<MeeshoSettlementSummary | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [localPlatform, setLocalPlatform] = useState<PlatformFilter>("All Channels");
  const [datePreset, setDatePreset] = useState<DatePreset>("this_month");
  const [customStartDate, setCustomStartDate] = useState<string>("2026-11-01");
  const [customEndDate, setCustomEndDate] = useState<string>(toIsoDate(new Date()));
  const [activeTab, setActiveTab] = useState<"payouts" | "orders">("payouts");
  const [chartMode, setChartMode] = useState<"net" | "split">("net");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"all" | "delivered" | "return">("all");
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);

  const enabledChannels = useMemo<SettlementPlatform[]>(() => {
    const list = session?.channels ?? ["Amazon", "Flipkart", "Meesho"];
    return (["Meesho", "Amazon", "Flipkart"] as SettlementPlatform[]).filter((ch) =>
      list.includes(ch)
    );
  }, [session?.channels]);

  const visiblePlatforms = useMemo(
    () =>
      PLATFORMS.filter(
        (p) => p.id === "All Channels" || enabledChannels.includes(p.id)
      ),
    [enabledChannels]
  );

  const rawActivePlatform: PlatformFilter =
    selectedChannel === "Meesho" ||
    selectedChannel === "Amazon" ||
    selectedChannel === "Flipkart" ||
    selectedChannel === "All Channels"
      ? selectedChannel
      : localPlatform;

  const activePlatform: PlatformFilter =
    rawActivePlatform !== "All Channels" && !enabledChannels.includes(rawActivePlatform)
      ? "All Channels"
      : rawActivePlatform;

  const setActivePlatform = (platform: PlatformFilter) => {
    setLocalPlatform(platform);
    onSelectChannel?.(platform);
  };

  const fetchSettlements = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/settlements/meesho`);
      if (!res.ok) {
        throw new Error(`Failed to load settlements (${res.status})`);
      }
      const payload = (await res.json()) as MeeshoSettlementSummary;
      const normalizedPayouts = (payload.payouts || []).map((p) => ({
        ...p,
        platform: p.platform || ("Meesho" as const),
        orders: (p.orders || []).map((o) => ({
          ...o,
          platform: o.platform || ("Meesho" as const),
        })),
      }));
      const normalizedOrders = (payload.orders || []).map((o) => ({
        ...o,
        platform: o.platform || ("Meesho" as const),
      }));
      setData({
        ...payload,
        payouts: normalizedPayouts,
        orders: normalizedOrders,
      });
      if (normalizedPayouts.length > 0) {
        setExpandedDates((prev) =>
          Object.keys(prev).length === 0 ? { [normalizedPayouts[0].date]: true } : prev
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach backend API.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettlements();
  }, [fetchSettlements, refreshToken]);

  const toggleDateExpand = (key: string) => {
    setExpandedDates((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const activeDateBounds = useMemo(() => {
    if (datePreset === "custom") {
      return {
        start: customStartDate || "0000-01-01",
        end: customEndDate || "9999-12-31",
      };
    }
    return getPresetBounds(datePreset);
  }, [datePreset, customStartDate, customEndDate]);

  // Date-filtered payouts (across enabled platforms) for platform-wise breakdown
  const dateFilteredPayouts = useMemo(() => {
    if (!data) return [];
    const channelFiltered = data.payouts.filter((p) =>
      enabledChannels.includes(p.platform || "Meesho")
    );
    if (!activeDateBounds) return channelFiltered;
    return channelFiltered.filter(
      (p) => p.date >= activeDateBounds.start && p.date <= activeDateBounds.end
    );
  }, [data, activeDateBounds, enabledChannels]);

  // Platform-wise breakdown (respecting active date filter)
  const platformBreakdown = useMemo(() => {
    const map: Record<
      SettlementPlatform,
      {
        platform: SettlementPlatform;
        netPayout: number;
        payoutsCount: number;
        ordersCount: number;
        deliveredAmount: number;
        returnDeductions: number;
      }
    > = {
      Meesho: {
        platform: "Meesho",
        netPayout: 0,
        payoutsCount: 0,
        ordersCount: 0,
        deliveredAmount: 0,
        returnDeductions: 0,
      },
      Amazon: {
        platform: "Amazon",
        netPayout: 0,
        payoutsCount: 0,
        ordersCount: 0,
        deliveredAmount: 0,
        returnDeductions: 0,
      },
      Flipkart: {
        platform: "Flipkart",
        netPayout: 0,
        payoutsCount: 0,
        ordersCount: 0,
        deliveredAmount: 0,
        returnDeductions: 0,
      },
    };

    for (const p of dateFilteredPayouts) {
      const plat: SettlementPlatform = p.platform || "Meesho";
      const target = map[plat];
      target.netPayout = Math.round((target.netPayout + p.net_payout) * 100) / 100;
      target.payoutsCount += 1;
      target.ordersCount += p.orders_count;
      for (const o of p.orders) {
        if (o.net_amount < 0 || o.contribution.toLowerCase().includes("return")) {
          target.returnDeductions =
            Math.round((target.returnDeductions + Math.abs(o.net_amount)) * 100) / 100;
        } else {
          target.deliveredAmount =
            Math.round((target.deliveredAmount + o.net_amount) * 100) / 100;
        }
      }
    }

    return map;
  }, [dateFilteredPayouts]);

  // Scoped payouts & orders (Platform + Date filters applied)
  const scopedPayouts = useMemo(() => {
    if (activePlatform === "All Channels") return dateFilteredPayouts;
    return dateFilteredPayouts.filter((p) => (p.platform || "Meesho") === activePlatform);
  }, [dateFilteredPayouts, activePlatform]);

  const scopedOrders = useMemo(() => {
    return scopedPayouts.flatMap((p) => p.orders);
  }, [scopedPayouts]);

  // Recomputed KPI totals & SKU breakdown for active platform + date filter
  const totals = useMemo(() => {
    let totalNetPayout = 0;
    let totalOrderAmount = 0;
    let totalClaims = 0;
    let totalRecoveries = 0;
    let totalDeliveredAmount = 0;
    let totalReturnDeductions = 0;
    let deliveredOrders = 0;
    let returnOrders = 0;
    let lastCapturedAt: string | null = null;
    const skuMap: Record<string, MeeshoSkuBreakdown> = {};

    for (const p of scopedPayouts) {
      totalNetPayout += p.net_payout;
      totalOrderAmount += p.order_amount;
      totalClaims += p.claims;
      totalRecoveries += p.recoveries;
      if (p.captured_at && (!lastCapturedAt || p.captured_at > lastCapturedAt)) {
        lastCapturedAt = p.captured_at;
      }

      for (const o of p.orders) {
        const isReturn = o.contribution.toLowerCase().includes("return") || o.net_amount < 0;
        if (isReturn) {
          returnOrders += 1;
          totalReturnDeductions += Math.abs(o.net_amount);
        } else {
          deliveredOrders += 1;
          totalDeliveredAmount += o.net_amount;
        }

        if (!skuMap[o.sku]) {
          skuMap[o.sku] = {
            sku: o.sku,
            orders_count: 0,
            delivered_count: 0,
            return_count: 0,
            delivered_amount: 0,
            return_deductions: 0,
            net_amount: 0,
          };
        }
        const entry = skuMap[o.sku];
        entry.orders_count += 1;
        entry.net_amount = Math.round((entry.net_amount + o.net_amount) * 100) / 100;
        if (isReturn) {
          entry.return_count += 1;
          entry.return_deductions =
            Math.round((entry.return_deductions + Math.abs(o.net_amount)) * 100) / 100;
        } else {
          entry.delivered_count += 1;
          entry.delivered_amount =
            Math.round((entry.delivered_amount + o.net_amount) * 100) / 100;
        }
      }
    }

    const skuBreakdown = Object.values(skuMap).sort(
      (a, b) => b.net_amount - a.net_amount || b.orders_count - a.orders_count
    );

    return {
      total_payouts: scopedPayouts.length,
      total_net_payout: Math.round(totalNetPayout * 100) / 100,
      total_order_amount: Math.round(totalOrderAmount * 100) / 100,
      total_claims: Math.round(totalClaims * 100) / 100,
      total_recoveries: Math.round(totalRecoveries * 100) / 100,
      total_delivered_amount: Math.round(totalDeliveredAmount * 100) / 100,
      total_return_deductions: Math.round(totalReturnDeductions * 100) / 100,
      total_orders: scopedOrders.length,
      delivered_orders: deliveredOrders,
      return_orders: returnOrders,
      unique_skus: skuBreakdown.length,
      last_captured_at: lastCapturedAt,
      skuBreakdown,
    };
  }, [scopedPayouts, scopedOrders.length]);

  // Chronological payouts for charts (oldest -> newest)
  const chartPayouts = useMemo(() => {
    return [...scopedPayouts]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((p) => {
        const deliveredAmt = p.orders
          .filter((o) => o.net_amount >= 0)
          .reduce((sum, o) => sum + o.net_amount, 0);
        const returnAmt = p.orders
          .filter((o) => o.net_amount < 0)
          .reduce((sum, o) => sum + Math.abs(o.net_amount), 0);
        return {
          ...p,
          deliveredAmt: Math.round(deliveredAmt * 100) / 100,
          returnAmt: Math.round(returnAmt * 100) / 100,
        };
      });
  }, [scopedPayouts]);

  const filteredPayouts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedPayouts.filter((p) => {
      if (statusFilter === "delivered" && p.delivered_count === 0) return false;
      if (statusFilter === "return" && p.return_count === 0) return false;
      if (!q) return true;
      if (
        p.date.toLowerCase().includes(q) ||
        p.raw_date.toLowerCase().includes(q) ||
        p.utr.toLowerCase().includes(q) ||
        (p.platform || "Meesho").toLowerCase().includes(q)
      ) {
        return true;
      }
      return p.orders.some(
        (o) =>
          o.order_no.toLowerCase().includes(q) ||
          o.sub_order_no.toLowerCase().includes(q) ||
          o.sku.toLowerCase().includes(q)
      );
    });
  }, [scopedPayouts, searchQuery, statusFilter]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      const isReturn = o.contribution.toLowerCase().includes("return") || o.net_amount < 0;
      if (statusFilter === "delivered" && isReturn) return false;
      if (statusFilter === "return" && !isReturn) return false;
      if (!q) return true;
      return (
        o.date.toLowerCase().includes(q) ||
        o.raw_date.toLowerCase().includes(q) ||
        o.utr.toLowerCase().includes(q) ||
        o.order_no.toLowerCase().includes(q) ||
        o.sub_order_no.toLowerCase().includes(q) ||
        o.sku.toLowerCase().includes(q) ||
        (o.platform || "Meesho").toLowerCase().includes(q)
      );
    });
  }, [scopedOrders, searchQuery, statusFilter]);

  const handleExportCsv = () => {
    if (filteredOrders.length === 0) return;
    const headers = [
      "Platform",
      "Date",
      "UTR",
      "Order No",
      "Sub Order No",
      "SKU",
      "Contribution",
      "Order Amount",
      "Claims",
      "Recoveries",
      "Net Amount",
    ];
    const rows = filteredOrders.map((o) => [
      o.platform || "Meesho",
      o.date,
      o.utr,
      o.order_no,
      o.sub_order_no,
      o.sku,
      o.contribution,
      o.order_amount.toFixed(2),
      o.claims.toFixed(2),
      o.recoveries.toFixed(2),
      o.net_amount.toFixed(2),
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `settlements-${activePlatform.toLowerCase().replace(/\s+/g, "-")}-${toIsoDate(
      new Date()
    )}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Chart Geometry
  const chartWidth = 640;
  const chartHeight = 210;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotW = chartWidth - padLeft - padRight;
  const plotH = chartHeight - padTop - padBottom;

  const maxChartVal = useMemo(() => {
    if (chartPayouts.length === 0) return 1000;
    const vals =
      chartMode === "net"
        ? chartPayouts.map((p) => Math.max(p.net_payout, 0))
        : chartPayouts.flatMap((p) => [p.deliveredAmt, p.returnAmt]);
    const rawMax = Math.max(...vals, 100);
    return Math.ceil((rawMax * 1.15) / 100) * 100;
  }, [chartPayouts, chartMode]);

  const avgPayout =
    totals.total_payouts > 0 ? totals.total_net_payout / totals.total_payouts : 0;

  const grossPositive = totals.total_delivered_amount;
  const totalDeductions = totals.total_return_deductions + Math.abs(totals.total_recoveries);
  const compositionTotal = grossPositive + totalDeductions;
  const deliveredSharePct =
    compositionTotal > 0 ? Math.round((grossPositive / compositionTotal) * 100) : 100;
  const deductionSharePct = compositionTotal > 0 ? 100 - deliveredSharePct : 0;

  const allPlatformsTotalNet =
    platformBreakdown.Meesho.netPayout +
    platformBreakdown.Amazon.netPayout +
    platformBreakdown.Flipkart.netPayout;

  if (isLoading && !data) {
    return (
      <div className="flex items-center justify-center h-64 text-xs text-zinc-500 font-mono">
        <RefreshCw className="w-4 h-4 animate-spin mr-2 text-zinc-400" />
        Loading settlement data...
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-full">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-zinc-900 tracking-tight">
              Settlements &amp; Payouts
            </h1>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                activePlatform === "All Channels"
                  ? "bg-zinc-100 text-zinc-700 border-zinc-200"
                  : getPlatformBadgeClass(activePlatform)
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  PLATFORMS.find((p) => p.id === activePlatform)?.dotClass || "bg-emerald-500"
                }`}
              />
              {activePlatform === "All Channels" ? "All Platforms" : activePlatform}
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5 font-mono">
            {totals.total_payouts} payout cycles &bull; {totals.total_orders} sub-orders
            {totals.last_captured_at
              ? ` • Last synced ${new Date(totals.last_captured_at).toLocaleString("en-IN", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}`
              : ""}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchSettlements}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>

          {filteredOrders.length > 0 && (
            <button
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          )}

          {onTriggerMeeshoSync && enabledChannels.includes("Meesho") && (
            <button
              onClick={onTriggerMeeshoSync}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium transition cursor-pointer"
            >
              <Landmark className="w-3.5 h-3.5" />
              <span>Sync Meesho Payments</span>
            </button>
          )}
        </div>
      </div>

      {/* Platform Tabs + Date Filters Toolbar */}
      <div className="bg-white border border-zinc-200/90 rounded-lg px-3 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shadow-2xs">
        {/* Platform Selector Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {visiblePlatforms.map((plat) => {
            const isSelected = activePlatform === plat.id;
            const platNet =
              plat.id === "All Channels"
                ? allPlatformsTotalNet
                : platformBreakdown[plat.id].netPayout;
            return (
              <button
                key={plat.id}
                onClick={() => setActivePlatform(plat.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition cursor-pointer ${
                  isSelected
                    ? "bg-zinc-900 text-white border-zinc-900 shadow-2xs"
                    : "bg-zinc-50 text-zinc-700 border-zinc-200/80 hover:bg-zinc-100"
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${plat.dotClass}`} />
                <span>{plat.label}</span>
                <span
                  className={`text-[10px] font-mono px-1 rounded ${
                    isSelected ? "bg-white/15 text-zinc-100" : "bg-white text-zinc-500"
                  }`}
                >
                  {maskMoney(platNet)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Date Filter Presets & Custom Range */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 text-[11px] text-zinc-500">
            <Calendar className="w-3.5 h-3.5 text-zinc-400" />
          </div>
          <div className="inline-flex items-center bg-zinc-100 p-0.5 rounded-md border border-zinc-200/80 text-[11px] font-medium">
            {(
              [
                { id: "all", label: "All Time" },
                { id: "7d", label: "7D" },
                { id: "this_month", label: "This Month" },
                { id: "last_month", label: "Last Month" },
                { id: "custom", label: "Custom" },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                onClick={() => setDatePreset(preset.id)}
                className={`px-2 py-0.5 rounded transition cursor-pointer ${
                  datePreset === preset.id
                    ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {datePreset === "custom" ? (
            <div className="flex items-center gap-1.5 text-[11px] font-mono">
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="bg-zinc-50 border border-zinc-200 rounded px-1.5 py-0.5 text-zinc-800 focus:outline-none focus:border-fuchsia-400"
              />
              <span className="text-zinc-400">-</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="bg-zinc-50 border border-zinc-200 rounded px-1.5 py-0.5 text-zinc-800 focus:outline-none focus:border-fuchsia-400"
              />
            </div>
          ) : (
            activeDateBounds && (
              <span className="text-[11px] font-mono text-zinc-500 bg-zinc-50 border border-zinc-200/70 px-2 py-0.5 rounded">
                {activeDateBounds.start} &rarr; {activeDateBounds.end}
              </span>
            )
          )}
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-md px-3 py-2 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Platform-Wise Separation Cards (shown in All Platforms view) */}
      {!error && activePlatform === "All Channels" && dateFilteredPayouts.length > 0 && enabledChannels.length > 0 && (
        <div
          className={`grid gap-3 ${
            enabledChannels.length === 1
              ? "grid-cols-1"
              : enabledChannels.length === 2
              ? "grid-cols-1 md:grid-cols-2"
              : "grid-cols-1 md:grid-cols-3"
          }`}
        >
          {enabledChannels.map((plat) => {
            const stats = platformBreakdown[plat];
            const sharePct =
              allPlatformsTotalNet > 0
                ? Math.round((stats.netPayout / allPlatformsTotalNet) * 100)
                : 0;
            const meta = PLATFORMS.find((p) => p.id === plat)!;
            return (
              <button
                key={plat}
                type="button"
                onClick={() => setActivePlatform(plat)}
                className="text-left bg-white border border-zinc-200/90 hover:border-zinc-300 rounded-lg p-3 shadow-2xs transition cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                    <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                    {plat}
                  </span>
                  <span className="text-[11px] font-mono text-zinc-500">{sharePct}% share</span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-base font-bold font-mono text-zinc-900">
                    {maskMoney(stats.netPayout)}
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">
                    {stats.payoutsCount} cycles &bull; {stats.ordersCount} orders
                  </span>
                </div>
                <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${meta.barClass}`}
                    style={{ width: `${Math.min(100, Math.max(0, sharePct))}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Empty State */}
      {!error && scopedPayouts.length === 0 ? (
        <div className="bg-white border border-zinc-200/90 rounded-lg p-10 text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-zinc-100 border border-zinc-200 flex items-center justify-center mx-auto text-zinc-500">
            <Landmark className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-zinc-900">
              {activePlatform === "All Channels"
                ? "No settlement data matches this date range"
                : `No ${activePlatform} settlement data for this filter`}
            </h2>
            <p className="text-xs text-zinc-500 max-w-md mx-auto">
              {enabledChannels.length === 0
                ? "All sales channels are currently disabled in Settings. Enable at least one channel under Settings → Channels to view settlements."
                : activePlatform === "Meesho" || (activePlatform === "All Channels" && enabledChannels.includes("Meesho"))
                ? "Try expanding the date filter to All Time, or run a Meesho Payments sync to capture new payouts."
                : enabledChannels.includes("Meesho")
                ? `${activePlatform} settlement ingestion is not connected yet. Switch to Meesho or All Platforms to view captured Meesho payouts.`
                : `${activePlatform} settlement ingestion is not connected yet.`}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            {datePreset !== "all" && (
              <button
                onClick={() => setDatePreset("all")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-medium transition cursor-pointer"
              >
                Reset Date Filter
              </button>
            )}
            {activePlatform !== "Meesho" && enabledChannels.includes("Meesho") && (
              <button
                onClick={() => setActivePlatform("Meesho")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-fuchsia-200 bg-fuchsia-50 hover:bg-fuchsia-100 text-fuchsia-700 text-xs font-semibold transition cursor-pointer"
              >
                View Meesho Settlements
              </button>
            )}
            {onTriggerMeeshoSync && enabledChannels.includes("Meesho") && (activePlatform === "Meesho" || activePlatform === "All Channels") && (
              <button
                onClick={onTriggerMeeshoSync}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-xs font-semibold transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Meesho Payments</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* 1. KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-zinc-200/90 p-3.5 rounded-lg shadow-2xs">
              <div className="flex items-center justify-between text-[11px] text-zinc-500 font-medium">
                <span>Total Net Bank Payout</span>
                <Landmark className="w-3.5 h-3.5 text-emerald-600" />
              </div>
              <div className="text-xl font-bold font-mono text-zinc-900 mt-1">
                {maskMoney(totals.total_net_payout)}
              </div>
              <div className="text-[10px] text-emerald-700 font-medium mt-1 font-mono">
                Across {totals.total_payouts} bank settlements
              </div>
            </div>

            <div className="bg-white border border-zinc-200/90 p-3.5 rounded-lg shadow-2xs">
              <div className="flex items-center justify-between text-[11px] text-zinc-500 font-medium">
                <span>Delivered Settlements</span>
                <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
              </div>
              <div className="text-xl font-bold font-mono text-zinc-900 mt-1">
                {maskMoney(totals.total_delivered_amount)}
              </div>
              <div className="text-[10px] text-zinc-500 mt-1 font-mono">
                {totals.delivered_orders} delivered sub-orders
              </div>
            </div>

            <div className="bg-white border border-zinc-200/90 p-3.5 rounded-lg shadow-2xs">
              <div className="flex items-center justify-between text-[11px] text-zinc-500 font-medium">
                <span>Return Deductions</span>
                <TrendingDown className="w-3.5 h-3.5 text-rose-600" />
              </div>
              <div className="text-xl font-bold font-mono text-rose-600 mt-1">
                {hideValuations ? "₹ ••••••" : `-${formatINR(totals.total_return_deductions)}`}
              </div>
              <div className="text-[10px] text-rose-600/90 mt-1 font-mono">
                {totals.return_orders} returned sub-orders
              </div>
            </div>

            <div className="bg-white border border-zinc-200/90 p-3.5 rounded-lg shadow-2xs">
              <div className="flex items-center justify-between text-[11px] text-zinc-500 font-medium">
                <span>Avg Payout / Cycle</span>
                <Layers className="w-3.5 h-3.5 text-zinc-500" />
              </div>
              <div className="text-xl font-bold font-mono text-zinc-900 mt-1">
                {maskMoney(avgPayout)}
              </div>
              <div className="text-[10px] text-zinc-500 mt-1 font-mono">
                {totals.unique_skus} unique SKUs settled
              </div>
            </div>
          </div>

          {/* 2. Graphs & Visual Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* Left 2/3: Payout Trend / Split Bar Chart */}
            <div className="lg:col-span-2 bg-white border border-zinc-200/90 rounded-lg p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                    <BarChart3 className="w-3.5 h-3.5 text-fuchsia-600" />
                    <span>Payout Timeline by Settlement Date</span>
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    {chartMode === "net"
                      ? "Net bank payout credited per settlement cycle"
                      : "Delivered earnings vs return deductions per cycle"}
                  </p>
                </div>

                <div className="inline-flex items-center bg-zinc-100 p-0.5 rounded-md border border-zinc-200/80 text-[11px] font-medium self-start">
                  <button
                    onClick={() => setChartMode("net")}
                    className={`px-2 py-1 rounded transition cursor-pointer ${
                      chartMode === "net"
                        ? "bg-white text-zinc-900 shadow-2xs"
                        : "text-zinc-500 hover:text-zinc-800"
                    }`}
                  >
                    Net Payout
                  </button>
                  <button
                    onClick={() => setChartMode("split")}
                    className={`px-2 py-1 rounded transition cursor-pointer ${
                      chartMode === "split"
                        ? "bg-white text-zinc-900 shadow-2xs"
                        : "text-zinc-500 hover:text-zinc-800"
                    }`}
                  >
                    Delivered vs Returns
                  </button>
                </div>
              </div>

              <div className="relative w-full">
                <svg
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  className="w-full h-52 overflow-visible select-none"
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = padTop + plotH * (1 - ratio);
                    const val = Math.round(maxChartVal * ratio);
                    return (
                      <g key={ratio}>
                        <line
                          x1={padLeft}
                          y1={y}
                          x2={chartWidth - padRight}
                          y2={y}
                          stroke={ratio === 0 ? "#d4d4d8" : "#f4f4f5"}
                          strokeWidth="1"
                        />
                        <text
                          x={padLeft - 8}
                          y={y + 3}
                          textAnchor="end"
                          className="fill-zinc-400 text-[10px] font-mono"
                        >
                          {hideValuations ? "₹•••" : `₹${val}`}
                        </text>
                      </g>
                    );
                  })}

                  {chartPayouts.map((p, idx) => {
                    const slotW = plotW / Math.max(chartPayouts.length, 1);
                    const cx = padLeft + slotW * idx + slotW / 2;
                    const barW = Math.min(34, Math.max(12, slotW * 0.45));
                    const isHovered = hoveredBarIdx === idx;

                    if (chartMode === "net") {
                      const barH = Math.max(
                        2,
                        (Math.max(p.net_payout, 0) / maxChartVal) * plotH
                      );
                      const y = padTop + plotH - barH;
                      return (
                        <g
                          key={`${p.platform}-${p.date}`}
                          onMouseEnter={() => setHoveredBarIdx(idx)}
                          onMouseLeave={() => setHoveredBarIdx(null)}
                          className="cursor-pointer"
                        >
                          {isHovered && (
                            <rect
                              x={cx - slotW / 2 + 2}
                              y={padTop}
                              width={slotW - 4}
                              height={plotH}
                              rx={4}
                              fill="#f4f4f5"
                              opacity={0.7}
                            />
                          )}
                          <rect
                            x={cx - barW / 2}
                            y={y}
                            width={barW}
                            height={barH}
                            rx={3}
                            fill={isHovered ? "#a21caf" : "#c026d3"}
                          />
                          <text
                            x={cx}
                            y={y - 5}
                            textAnchor="middle"
                            className="fill-zinc-600 text-[9px] font-mono font-semibold"
                          >
                            {hideValuations ? "₹•••" : `₹${Math.round(p.net_payout)}`}
                          </text>
                          <text
                            x={cx}
                            y={chartHeight - 10}
                            textAnchor="middle"
                            className="fill-zinc-500 text-[10px] font-mono"
                          >
                            {formatCompactDate(p.date)}
                          </text>
                        </g>
                      );
                    }

                    const subW = Math.min(18, Math.max(8, barW * 0.46));
                    const delH =
                      p.deliveredAmt > 0
                        ? Math.max(2, (p.deliveredAmt / maxChartVal) * plotH)
                        : 0;
                    const retH =
                      p.returnAmt > 0
                        ? Math.max(2, (p.returnAmt / maxChartVal) * plotH)
                        : 0;

                    return (
                      <g
                        key={`${p.platform}-${p.date}`}
                        onMouseEnter={() => setHoveredBarIdx(idx)}
                        onMouseLeave={() => setHoveredBarIdx(null)}
                        className="cursor-pointer"
                      >
                        {isHovered && (
                          <rect
                            x={cx - slotW / 2 + 2}
                            y={padTop}
                            width={slotW - 4}
                            height={plotH}
                            rx={4}
                            fill="#f4f4f5"
                            opacity={0.7}
                          />
                        )}
                        <rect
                          x={cx - subW - 1.5}
                          y={padTop + plotH - delH}
                          width={subW}
                          height={delH}
                          rx={2}
                          fill="#10b981"
                        />
                        <rect
                          x={cx + 1.5}
                          y={padTop + plotH - retH}
                          width={subW}
                          height={retH}
                          rx={2}
                          fill="#f43f5e"
                        />
                        <text
                          x={cx}
                          y={chartHeight - 10}
                          textAnchor="middle"
                          className="fill-zinc-500 text-[10px] font-mono"
                        >
                          {formatCompactDate(p.date)}
                        </text>
                      </g>
                    );
                  })}

                  {chartMode === "net" && chartPayouts.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#18181b"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                      opacity={0.45}
                      points={chartPayouts
                        .map((p, idx) => {
                          const slotW = plotW / chartPayouts.length;
                          const cx = padLeft + slotW * idx + slotW / 2;
                          const barH = (Math.max(p.net_payout, 0) / maxChartVal) * plotH;
                          const y = padTop + plotH - barH;
                          return `${cx},${y}`;
                        })
                        .join(" ")}
                    />
                  )}
                </svg>

                {hoveredBarIdx !== null && chartPayouts[hoveredBarIdx] && (
                  <div className="mt-2 px-3 py-1.5 rounded-md bg-zinc-900 text-white text-[11px] font-mono flex flex-wrap items-center justify-between gap-3">
                    <span className="font-semibold">
                      [{chartPayouts[hoveredBarIdx].platform || "Meesho"}]{" "}
                      {chartPayouts[hoveredBarIdx].raw_date}
                      {chartPayouts[hoveredBarIdx].utr
                        ? ` (${chartPayouts[hoveredBarIdx].utr})`
                        : ""}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-emerald-300">
                        Delivered: {maskMoney(chartPayouts[hoveredBarIdx].deliveredAmt)} (
                        {chartPayouts[hoveredBarIdx].delivered_count})
                      </span>
                      <span className="text-rose-300">
                        Returns: {hideValuations ? "₹ ••••••" : `-${formatINR(chartPayouts[hoveredBarIdx].returnAmt)}`} (
                        {chartPayouts[hoveredBarIdx].return_count})
                      </span>
                      <span className="font-bold text-white">
                        Net: {maskMoney(chartPayouts[hoveredBarIdx].net_payout)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right 1/3: Composition Ring + Top SKUs */}
            <div className="bg-white border border-zinc-200/90 rounded-lg p-4 shadow-2xs flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                  <PieChartIcon className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Settlement Composition</span>
                </div>

                <div className="flex items-center gap-4 mt-3">
                  <svg viewBox="0 0 100 100" className="w-20 h-20 shrink-0 -rotate-90">
                    <circle
                      cx="50"
                      cy="50"
                      r="38"
                      fill="none"
                      stroke="#f43f5e"
                      strokeWidth="12"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r="38"
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="12"
                      strokeDasharray={`${(deliveredSharePct / 100) * 238.76} 238.76`}
                    />
                  </svg>

                  <div className="space-y-1.5 text-xs min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-zinc-600">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        <span>Delivered</span>
                      </span>
                      <span className="font-mono font-semibold text-zinc-900">
                        {deliveredSharePct}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-zinc-600">
                        <span className="w-2 h-2 rounded-full bg-rose-500" />
                        <span>Returns</span>
                      </span>
                      <span className="font-mono font-semibold text-rose-600">
                        {deductionSharePct}%
                      </span>
                    </div>
                    <div className="pt-1 border-t border-zinc-100 text-[10px] text-zinc-500 font-mono">
                      Net Retention:{" "}
                      {grossPositive > 0
                        ? `${Math.round((totals.total_net_payout / grossPositive) * 100)}%`
                        : "—"}
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-zinc-100 space-y-2">
                <div className="text-[11px] font-semibold text-zinc-700 uppercase tracking-wider font-mono">
                  Top Settled SKUs
                </div>
                <div className="space-y-2">
                  {totals.skuBreakdown.slice(0, 4).map((sku) => {
                    const maxSkuNet = Math.max(
                      ...totals.skuBreakdown.map((s) => Math.abs(s.net_amount)),
                      1
                    );
                    const pct = Math.min(
                      100,
                      Math.round((Math.abs(sku.net_amount) / maxSkuNet) * 100)
                    );
                    return (
                      <div key={sku.sku} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span className="truncate text-zinc-700 max-w-[140px]" title={sku.sku}>
                            {sku.sku}
                          </span>
                          <span
                            className={`font-semibold ${
                              sku.net_amount >= 0 ? "text-zinc-900" : "text-rose-600"
                            }`}
                          >
                            {maskMoney(sku.net_amount)}
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              sku.net_amount >= 0 ? "bg-fuchsia-600" : "bg-rose-500"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* 3. Filter Bar & View Switcher */}
          <div className="bg-white border border-zinc-200/90 rounded-lg shadow-2xs overflow-hidden">
            <div className="px-4 py-2.5 border-b border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-zinc-50/70">
              <div className="inline-flex items-center bg-zinc-100 p-0.5 rounded-md border border-zinc-200/80 text-xs font-medium self-start">
                <button
                  onClick={() => setActiveTab("payouts")}
                  className={`px-2.5 py-1 rounded transition cursor-pointer ${
                    activeTab === "payouts"
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  Payout Cycles ({filteredPayouts.length})
                </button>
                <button
                  onClick={() => setActiveTab("orders")}
                  className={`px-2.5 py-1 rounded transition cursor-pointer ${
                    activeTab === "orders"
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  Order-Level Ledger ({filteredOrders.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search date, UTR, Order No, SKU..."
                    className="pl-8 pr-3 py-1.5 rounded-md border border-zinc-200 bg-white text-xs text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:border-fuchsia-400 w-56"
                  />
                </div>

                <div className="inline-flex items-center bg-zinc-100 p-0.5 rounded-md border border-zinc-200/80 text-[11px] font-medium">
                  {(["all", "delivered", "return"] as const).map((status) => (
                    <button
                      key={status}
                      onClick={() => setStatusFilter(status)}
                      className={`px-2 py-1 rounded capitalize transition cursor-pointer ${
                        statusFilter === status
                          ? "bg-white text-zinc-900 shadow-2xs"
                          : "text-zinc-500 hover:text-zinc-800"
                      }`}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 4A. Payout Cycles Table */}
            {activeTab === "payouts" ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200/80 text-[11px] font-mono uppercase text-zinc-400 bg-zinc-50/40">
                      <th className="py-2.5 px-4 font-medium w-8" />
                      <th className="py-2.5 px-3 font-medium">Platform</th>
                      <th className="py-2.5 px-3 font-medium">Payout Date</th>
                      <th className="py-2.5 px-3 font-medium">Bank UTR</th>
                      <th className="py-2.5 px-3 font-medium">Orders</th>
                      <th className="py-2.5 px-3 font-medium text-right">Order Amt</th>
                      <th className="py-2.5 px-3 font-medium text-right">Claims / Recov.</th>
                      <th className="py-2.5 px-4 font-medium text-right">Net Payout</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-xs">
                    {filteredPayouts.map((payout) => {
                      const plat: SettlementPlatform = payout.platform || "Meesho";
                      const rowKey = `${plat}-${payout.date}`;
                      const isExpanded = Boolean(expandedDates[rowKey] ?? expandedDates[payout.date]);
                      const claimsRecov = payout.claims + payout.recoveries;
                      return (
                        <React.Fragment key={rowKey}>
                          <tr
                            onClick={() => toggleDateExpand(rowKey)}
                            className="hover:bg-zinc-50/80 transition cursor-pointer"
                          >
                            <td className="py-2.5 px-4 text-zinc-400">
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${getPlatformBadgeClass(
                                  plat
                                )}`}
                              >
                                {plat}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-medium text-zinc-900">
                              <div>{payout.raw_date}</div>
                              <div className="text-[10px] text-zinc-400 font-mono">
                                {payout.date}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-zinc-600">
                              {payout.utr ? (
                                <span className="px-1.5 py-0.5 rounded bg-zinc-100 border border-zinc-200/80">
                                  {payout.utr}
                                </span>
                              ) : (
                                <span className="text-zinc-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1.5 text-[11px] font-mono">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                                  <PackageCheck className="w-3 h-3" />
                                  {payout.delivered_count}
                                </span>
                                {payout.return_count > 0 && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200/80">
                                    <RotateCcw className="w-3 h-3" />
                                    {payout.return_count}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-zinc-700">
                              {maskMoney(payout.order_amount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-zinc-500">
                              {claimsRecov !== 0 ? maskMoney(claimsRecov) : maskMoney(0)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-emerald-700">
                              {maskMoney(payout.net_payout)}
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-zinc-50/70">
                              <td colSpan={8} className="px-6 py-3 border-t border-zinc-200/60">
                                {payout.orders.length === 0 ? (
                                  <div className="text-[11px] text-zinc-500 font-mono py-1">
                                    No sub-order table captured for this date.
                                  </div>
                                ) : (
                                  <div className="space-y-2">
                                    <div className="flex items-center justify-between text-[11px] text-zinc-500 font-mono">
                                      <span>
                                        Sub-order breakdown ({payout.orders.length} items)
                                      </span>
                                      {payout.detail_url && (
                                        <a
                                          href={payout.detail_url}
                                          target="_blank"
                                          rel="noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          className="inline-flex items-center gap-1 text-fuchsia-600 hover:text-fuchsia-700"
                                        >
                                          <span>{plat} Panel</span>
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                      )}
                                    </div>
                                    <div className="overflow-x-auto rounded border border-zinc-200/80 bg-white">
                                      <table className="w-full text-left border-collapse text-[11px]">
                                        <thead>
                                          <tr className="border-b border-zinc-200/70 bg-zinc-50 text-zinc-400 font-mono uppercase text-[10px]">
                                            <th className="py-1.5 px-3 font-medium">Sub Order No.</th>
                                            <th className="py-1.5 px-3 font-medium">SKU</th>
                                            <th className="py-1.5 px-3 font-medium">Type</th>
                                            <th className="py-1.5 px-3 font-medium text-right">
                                              Order Amt
                                            </th>
                                            <th className="py-1.5 px-3 font-medium text-right">
                                              Claims/Recov.
                                            </th>
                                            <th className="py-1.5 px-3 font-medium text-right">
                                              Net Amount
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-zinc-100">
                                          {payout.orders.map((ord, oIdx) => {
                                            const isReturn =
                                              ord.contribution.toLowerCase().includes("return") ||
                                              ord.net_amount < 0;
                                            return (
                                              <tr key={`${ord.sub_order_no}-${oIdx}`}>
                                                <td className="py-1.5 px-3 font-mono text-zinc-700">
                                                  {ord.sub_order_no || ord.order_no}
                                                </td>
                                                <td className="py-1.5 px-3 font-mono text-zinc-800">
                                                  {ord.sku}
                                                </td>
                                                <td className="py-1.5 px-3">
                                                  <span
                                                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                                      isReturn
                                                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                                                        : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                    }`}
                                                  >
                                                    {ord.contribution}
                                                  </span>
                                                </td>
                                                <td className="py-1.5 px-3 text-right font-mono text-zinc-600">
                                                  {maskMoney(ord.order_amount)}
                                                </td>
                                                <td className="py-1.5 px-3 text-right font-mono text-zinc-500">
                                                  {maskMoney(ord.claims + ord.recoveries)}
                                                </td>
                                                <td
                                                  className={`py-1.5 px-3 text-right font-mono font-semibold ${
                                                    ord.net_amount < 0
                                                      ? "text-rose-600"
                                                      : "text-emerald-700"
                                                  }`}
                                                >
                                                  {maskMoney(ord.net_amount)}
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              /* 4B. Order-Level Ledger Table */
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200/80 text-[11px] font-mono uppercase text-zinc-400 bg-zinc-50/40">
                      <th className="py-2.5 px-4 font-medium">Platform</th>
                      <th className="py-2.5 px-3 font-medium">Date</th>
                      <th className="py-2.5 px-3 font-medium">Sub Order No.</th>
                      <th className="py-2.5 px-3 font-medium">SKU</th>
                      <th className="py-2.5 px-3 font-medium">Type</th>
                      <th className="py-2.5 px-3 font-medium">UTR</th>
                      <th className="py-2.5 px-3 font-medium text-right">Order Amt</th>
                      <th className="py-2.5 px-4 font-medium text-right">Net Settled</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-xs">
                    {filteredOrders.map((ord, idx) => {
                      const plat: SettlementPlatform = ord.platform || "Meesho";
                      const isReturn =
                        ord.contribution.toLowerCase().includes("return") || ord.net_amount < 0;
                      return (
                        <tr
                          key={`${plat}-${ord.date}-${ord.sub_order_no}-${idx}`}
                          className="hover:bg-zinc-50/80 transition"
                        >
                          <td className="py-2 px-4">
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border ${getPlatformBadgeClass(
                                plat
                              )}`}
                            >
                              {plat}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-zinc-600">
                            {ord.raw_date}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-zinc-800">
                            {ord.sub_order_no || ord.order_no}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-zinc-700">
                            {ord.sku}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                isReturn
                                  ? "bg-rose-50 text-rose-700 border border-rose-200"
                                  : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              }`}
                            >
                              {ord.contribution}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-zinc-500">
                            {ord.utr || "—"}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-zinc-600">
                            {maskMoney(ord.order_amount)}
                          </td>
                          <td
                            className={`py-2 px-4 text-right font-mono font-semibold ${
                              ord.net_amount < 0 ? "text-rose-600" : "text-emerald-700"
                            }`}
                          >
                            {maskMoney(ord.net_amount)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
