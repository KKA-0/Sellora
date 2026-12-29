import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  RotateCcw,
  Truck,
  BarChart3,
  Layers,
  AlertTriangle,
} from "lucide-react";
import { OrderItem, InventoryItem } from "../types";

interface OverviewOrdersAnalyticsProps {
  orders: OrderItem[];
  inventory: InventoryItem[];
  selectedChannel: string;
  startDate: string;
  endDate: string;
  hideValuations?: boolean;
  onOpenOrders?: () => void;
  onOpenReturns?: () => void;
}

interface BucketStats {
  key: string;
  label: string;
  successful: number;
  customerReturns: number;
  rto: number;
  inProgress: number;
  cancelled: number;
  total: number;
  value: number;
}

function classifyOrder(order: OrderItem): "successful" | "customer_return" | "rto" | "cancelled" | "in_progress" {
  if (order.status === "customer_return") return "customer_return";
  if (order.status === "rto") return "rto";
  if (order.status === "cancelled") return "cancelled";
  if (order.status === "delivered") {
    return order.returnDetails ? "customer_return" : "successful";
  }
  return "in_progress";
}

function formatShortDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export const OverviewOrdersAnalytics: React.FC<OverviewOrdersAnalyticsProps> = ({
  orders,
  inventory,
  selectedChannel,
  startDate,
  endDate,
  hideValuations = false,
  onOpenOrders,
  onOpenReturns,
}) => {
  const [trendMode, setTrendMode] = useState<"date" | "channel">("date");
  const [hoveredTrendKey, setHoveredTrendKey] = useState<string | null>(null);
  const [hoveredCategoryKey, setHoveredCategoryKey] = useState<string | null>(null);

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      if (selectedChannel !== "All Channels" && order.channel !== selectedChannel) {
        return false;
      }
      if (startDate && order.date < startDate) return false;
      if (endDate && order.date > endDate) return false;
      return true;
    });
  }, [orders, selectedChannel, startDate, endDate]);

  const skuToCategory = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of inventory) {
      if (item.sku && item.category && item.category.trim()) {
        map.set(item.sku.trim().toLowerCase(), item.category.trim());
      }
    }
    return map;
  }, [inventory]);

  const summary = useMemo(() => {
    let successfulOrders = 0;
    let successfulUnits = 0;
    let successfulValue = 0;
    let customerReturns = 0;
    let rtoReturns = 0;
    let returnsValue = 0;
    let inProgressOrders = 0;
    let cancelledOrders = 0;

    for (const order of filteredOrders) {
      const kind = classifyOrder(order);
      if (kind === "successful") {
        successfulOrders += 1;
        successfulUnits += order.quantity || 1;
        successfulValue += order.orderValue || 0;
      } else if (kind === "customer_return") {
        customerReturns += 1;
        returnsValue += order.orderValue || 0;
      } else if (kind === "rto") {
        rtoReturns += 1;
        returnsValue += order.orderValue || 0;
      } else if (kind === "cancelled") {
        cancelledOrders += 1;
      } else {
        inProgressOrders += 1;
      }
    }

    const totalOrders = filteredOrders.length;
    const totalReturns = customerReturns + rtoReturns;
    // Orders delivered to the customer include kept deliveries + customer returns (excludes RTO & in-transit)
    const totalDelivered = successfulOrders + customerReturns;
    const successRate =
      totalDelivered > 0 ? Math.round((successfulOrders / totalDelivered) * 100) : 0;
    const returnRate =
      totalOrders > 0 ? ((totalReturns / totalOrders) * 100).toFixed(1) : "0.0";
    const deliveredShare =
      totalOrders > 0 ? Math.round((totalDelivered / totalOrders) * 100) : 0;

    return {
      totalOrders,
      successfulOrders,
      successfulUnits,
      successfulValue,
      totalReturns,
      customerReturns,
      rtoReturns,
      returnsValue,
      totalDelivered,
      inProgressOrders,
      cancelledOrders,
      successRate,
      returnRate,
      deliveredShare,
    };
  }, [filteredOrders]);

  const trendBuckets = useMemo<BucketStats[]>(() => {
    const map = new Map<string, BucketStats>();

    for (const order of filteredOrders) {
      const key = trendMode === "date" ? order.date : order.channel || "Other";
      const label = trendMode === "date" ? formatShortDate(order.date) : key;
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          key,
          label,
          successful: 0,
          customerReturns: 0,
          rto: 0,
          inProgress: 0,
          cancelled: 0,
          total: 0,
          value: 0,
        };
        map.set(key, bucket);
      }

      const kind = classifyOrder(order);
      if (kind === "successful") bucket.successful += 1;
      else if (kind === "customer_return") bucket.customerReturns += 1;
      else if (kind === "rto") bucket.rto += 1;
      else if (kind === "cancelled") bucket.cancelled += 1;
      else bucket.inProgress += 1;

      bucket.total += 1;
      bucket.value += order.orderValue || 0;
    }

    const list = Array.from(map.values());
    if (trendMode === "date") {
      list.sort((a, b) => a.key.localeCompare(b.key));
    } else {
      list.sort((a, b) => b.total - a.total);
    }
    return list;
  }, [filteredOrders, trendMode]);

  const categoryBuckets = useMemo<BucketStats[]>(() => {
    const map = new Map<string, BucketStats>();

    for (const order of filteredOrders) {
      const cat =
        skuToCategory.get((order.sku || "").trim().toLowerCase()) || "Uncategorized";
      let bucket = map.get(cat);
      if (!bucket) {
        bucket = {
          key: cat,
          label: cat,
          successful: 0,
          customerReturns: 0,
          rto: 0,
          inProgress: 0,
          cancelled: 0,
          total: 0,
          value: 0,
        };
        map.set(cat, bucket);
      }

      const kind = classifyOrder(order);
      if (kind === "successful") bucket.successful += 1;
      else if (kind === "customer_return") bucket.customerReturns += 1;
      else if (kind === "rto") bucket.rto += 1;
      else if (kind === "cancelled") bucket.cancelled += 1;
      else bucket.inProgress += 1;

      bucket.total += 1;
      bucket.value += order.orderValue || 0;
    }

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filteredOrders, skuToCategory]);

  const maxTrendTotal = useMemo(
    () => Math.max(1, ...trendBuckets.map((b) => b.successful + b.customerReturns + b.rto)),
    [trendBuckets]
  );

  const maxCategoryTotal = useMemo(
    () => Math.max(1, ...categoryBuckets.map((b) => b.total)),
    [categoryBuckets]
  );

  const activeTrendBucket = hoveredTrendKey
    ? trendBuckets.find((b) => b.key === hoveredTrendKey) || null
    : null;
  const activeCategoryBucket = hoveredCategoryKey
    ? categoryBuckets.find((b) => b.key === hoveredCategoryKey) || null
    : null;

  return (
    <div className="space-y-3">
      {/* KPI Row: Successful Orders, Returns, Orders Delivered */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Total Successful Orders */}
        <button
          type="button"
          onClick={onOpenOrders}
          className="text-left bg-white border border-zinc-200/90 hover:border-emerald-300 p-3.5 rounded-lg shadow-2xs transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500">Total Successful Orders</span>
            <span className="p-1 rounded bg-emerald-50 text-emerald-600 border border-emerald-200/70">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="text-2xl font-bold font-mono text-zinc-900">
              {summary.successfulOrders.toLocaleString("en-IN")}
            </span>
            <span className="text-[10px] font-semibold font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
              {summary.successRate}% kept
            </span>
          </div>
          <div className="text-[10px] text-zinc-500 mt-1 flex items-center justify-between font-mono">
            <span>{summary.successfulUnits} units • No returns</span>
            <span>
              {hideValuations ? "₹ ••••" : `₹ ${summary.successfulValue.toLocaleString("en-IN")}`}
            </span>
          </div>
        </button>

        {/* Total Returns */}
        <button
          type="button"
          onClick={onOpenReturns}
          className="text-left bg-white border border-zinc-200/90 hover:border-rose-300 p-3.5 rounded-lg shadow-2xs transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500">Total Returns</span>
            <span className="p-1 rounded bg-rose-50 text-rose-600 border border-rose-200/70">
              <RotateCcw className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="text-2xl font-bold font-mono text-zinc-900">
              {summary.totalReturns.toLocaleString("en-IN")}
            </span>
            <span className="text-[10px] font-semibold font-mono text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.2 rounded">
              {summary.returnRate}% rate
            </span>
          </div>
          <div className="text-[10px] text-zinc-500 mt-1 flex items-center justify-between font-mono">
            <span>
              {summary.customerReturns} Customer • {summary.rtoReturns} RTO
            </span>
            <span>
              {hideValuations ? "₹ ••••" : `₹ ${summary.returnsValue.toLocaleString("en-IN")}`}
            </span>
          </div>
        </button>

        {/* Total Orders Delivered */}
        <button
          type="button"
          onClick={onOpenOrders}
          className="text-left bg-white border border-zinc-200/90 hover:border-blue-300 p-3.5 rounded-lg shadow-2xs transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500">Total Orders Delivered</span>
            <span className="p-1 rounded bg-blue-50 text-blue-600 border border-blue-200/70">
              <Truck className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="text-2xl font-bold font-mono text-zinc-900">
              {summary.totalDelivered.toLocaleString("en-IN")}
            </span>
            <span className="text-[10px] font-semibold font-mono text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.2 rounded">
              {summary.deliveredShare}% of total
            </span>
          </div>
          <div className="text-[10px] text-zinc-500 mt-1 flex items-center justify-between font-mono">
            <span>of {summary.totalOrders} orders ({summary.inProgressOrders} in transit/pending)</span>
            <span>Excl. RTO</span>
          </div>
        </button>
      </div>

      {/* Charts Grid */}
      {filteredOrders.length === 0 ? (
        <div className="bg-zinc-50 border border-dashed border-zinc-300 rounded-lg p-6 text-center">
          <AlertTriangle className="w-5 h-5 text-amber-500 mx-auto mb-1.5" />
          <div className="text-xs font-semibold text-zinc-800">
            No orders found for the selected filter
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {orders.length > 0
              ? `Try switching the date range (${startDate} → ${endDate}) or channel (${selectedChannel}) to view graphs.`
              : "Add or sync orders to see success vs. returns and category charts."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {/* Chart 1: Success vs. Returns (By Date / By Channel) */}
          <div className="bg-white border border-zinc-200/90 rounded-lg p-4 shadow-2xs flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                  <BarChart3 className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Success vs. Returns</span>
                </div>
                <p className="text-[10px] text-zinc-500 mt-0.5">
                  Comparison of kept deliveries, customer returns &amp; RTO
                </p>
              </div>
              <div className="flex items-center bg-zinc-100 p-0.5 rounded border border-zinc-200 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTrendMode("date")}
                  className={`px-2 py-0.5 rounded font-medium transition cursor-pointer ${
                    trendMode === "date"
                      ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  By Date
                </button>
                <button
                  type="button"
                  onClick={() => setTrendMode("channel")}
                  className={`px-2 py-0.5 rounded font-medium transition cursor-pointer ${
                    trendMode === "channel"
                      ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  By Channel
                </button>
              </div>
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-3 text-[10px] text-zinc-500 mb-3">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-emerald-500 inline-block" />
                Successful ({summary.successfulOrders})
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-rose-500 inline-block" />
                Customer Return ({summary.customerReturns})
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-amber-500 inline-block" />
                RTO ({summary.rtoReturns})
              </span>
            </div>

            {/* Grouped/Stacked Vertical Bar Chart */}
            <div className="relative flex-1 min-h-[180px] flex flex-col justify-end">
              {/* Grid lines */}
              <div className="absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between pointer-events-none">
                {[maxTrendTotal, Math.ceil(maxTrendTotal / 2), 0].map((tick, idx) => (
                  <div key={`${tick}-${idx}`} className="flex items-center gap-2">
                    <span className="text-[9px] font-mono text-zinc-400 w-4 text-right">
                      {tick}
                    </span>
                    <div className="flex-1 border-b border-dashed border-zinc-200/80" />
                  </div>
                ))}
              </div>

              <div className="relative z-10 pl-6 h-[160px] flex items-end justify-around gap-2 pt-2">
                {trendBuckets.map((bucket) => {
                  const outcomeTotal = bucket.successful + bucket.customerReturns + bucket.rto;
                  const successPct = (bucket.successful / maxTrendTotal) * 100;
                  const custRetPct = (bucket.customerReturns / maxTrendTotal) * 100;
                  const rtoPct = (bucket.rto / maxTrendTotal) * 100;
                  const isHovered = hoveredTrendKey === bucket.key;

                  return (
                    <div
                      key={bucket.key}
                      onMouseEnter={() => setHoveredTrendKey(bucket.key)}
                      onMouseLeave={() => setHoveredTrendKey(null)}
                      className="flex-1 max-w-[56px] h-full flex flex-col items-center justify-end group cursor-pointer"
                    >
                      <div
                        className={`w-full max-w-[30px] h-full flex flex-col justify-end items-stretch rounded-t transition-opacity ${
                          hoveredTrendKey && !isHovered ? "opacity-45" : "opacity-100"
                        }`}
                      >
                        {outcomeTotal === 0 ? (
                          <div className="w-full h-1 bg-zinc-200 rounded-full" />
                        ) : (
                          <div className="w-full flex flex-col justify-end h-full">
                            {bucket.rto > 0 && (
                              <div
                                style={{ height: `${rtoPct}%`, minHeight: "6px" }}
                                className="w-full bg-amber-500 first:rounded-t-xs transition-all"
                              />
                            )}
                            {bucket.customerReturns > 0 && (
                              <div
                                style={{ height: `${custRetPct}%`, minHeight: "6px" }}
                                className={`w-full bg-rose-500 transition-all ${
                                  bucket.rto === 0 ? "rounded-t-xs" : ""
                                }`}
                              />
                            )}
                            {bucket.successful > 0 && (
                              <div
                                style={{ height: `${successPct}%`, minHeight: "6px" }}
                                className={`w-full bg-emerald-500 transition-all ${
                                  bucket.rto === 0 && bucket.customerReturns === 0
                                    ? "rounded-t-xs"
                                    : ""
                                }`}
                              />
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* X-Axis labels */}
              <div className="pl-6 h-6 flex items-center justify-around gap-2 border-t border-zinc-200">
                {trendBuckets.map((bucket) => (
                  <span
                    key={bucket.key}
                    className={`flex-1 max-w-[56px] text-center text-[10px] font-mono truncate ${
                      hoveredTrendKey === bucket.key
                        ? "text-zinc-900 font-semibold"
                        : "text-zinc-500"
                    }`}
                    title={bucket.label}
                  >
                    {bucket.label}
                  </span>
                ))}
              </div>
            </div>

            {/* Detail Footer Bar (acts as clean desktop tooltip without clipping) */}
            <div className="mt-2.5 px-2.5 py-1.5 rounded bg-zinc-50 border border-zinc-200/70 text-[10px] font-mono text-zinc-600 flex items-center justify-between min-h-[26px]">
              {activeTrendBucket ? (
                <>
                  <span className="font-semibold text-zinc-900">{activeTrendBucket.label}</span>
                  <div className="flex items-center gap-2.5">
                    <span className="text-emerald-700">
                      Success: {activeTrendBucket.successful}
                    </span>
                    <span className="text-rose-600">
                      Cust Ret: {activeTrendBucket.customerReturns}
                    </span>
                    <span className="text-amber-600">RTO: {activeTrendBucket.rto}</span>
                    {activeTrendBucket.inProgress > 0 && (
                      <span className="text-zinc-400">
                        Active: {activeTrendBucket.inProgress}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <span className="text-zinc-400">Hover a bar to inspect counts</span>
                  <span>
                    Net Outcomes:{" "}
                    {summary.successfulOrders + summary.totalReturns} orders
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Chart 2: Success & Returns by Category */}
          <div className="bg-white border border-zinc-200/90 rounded-lg p-4 shadow-2xs flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                  <Layers className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Orders &amp; Returns by Category</span>
                </div>
                <p className="text-[10px] text-zinc-500 mt-0.5">
                  Mapped from Inventory SKUs • Grouped by success, returns &amp; in-progress
                </p>
              </div>
              <span className="text-[10px] font-mono text-zinc-500 bg-zinc-50 border border-zinc-200 px-1.5 py-0.5 rounded">
                {categoryBuckets.length}{" "}
                {categoryBuckets.length === 1 ? "category" : "categories"}
              </span>
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-3 text-[10px] text-zinc-500 mb-3">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-emerald-500 inline-block" />
                Successful
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-rose-500 inline-block" />
                Customer Return
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-amber-500 inline-block" />
                RTO
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-zinc-300 inline-block" />
                In Transit / Pending
              </span>
            </div>

            {/* Horizontal Stacked Bars */}
            <div className="flex-1 space-y-2.5">
              {categoryBuckets.map((cat) => {
                const returnsCount = cat.customerReturns + cat.rto;
                const catReturnRate =
                  cat.total > 0 ? Math.round((returnsCount / cat.total) * 100) : 0;
                const barWidthPct = (cat.total / maxCategoryTotal) * 100;
                const isHovered = hoveredCategoryKey === cat.key;

                const sShare = cat.total > 0 ? (cat.successful / cat.total) * 100 : 0;
                const crShare = cat.total > 0 ? (cat.customerReturns / cat.total) * 100 : 0;
                const rtoShare = cat.total > 0 ? (cat.rto / cat.total) * 100 : 0;
                const ipShare = cat.total > 0 ? (cat.inProgress / cat.total) * 100 : 0;

                return (
                  <div
                    key={cat.key}
                    onMouseEnter={() => setHoveredCategoryKey(cat.key)}
                    onMouseLeave={() => setHoveredCategoryKey(null)}
                    className={`rounded-md px-1.5 py-1 transition cursor-pointer ${
                      isHovered ? "bg-zinc-50" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="font-medium text-zinc-800 truncate pr-2">
                        {cat.label}
                      </span>
                      <div className="flex items-center gap-2 font-mono text-[10px] shrink-0">
                        <span className="text-emerald-700 font-semibold">
                          {cat.successful} ok
                        </span>
                        <span className={returnsCount > 0 ? "text-rose-600 font-semibold" : "text-zinc-400"}>
                          {returnsCount} ret
                        </span>
                        <span className="text-zinc-400">({catReturnRate}%)</span>
                      </div>
                    </div>

                    <div className="w-full h-3 bg-zinc-100 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${Math.max(barWidthPct, 4)}%` }}
                        className="h-full flex rounded-full overflow-hidden transition-all"
                      >
                        {cat.successful > 0 && (
                          <div
                            style={{ width: `${sShare}%` }}
                            className="h-full bg-emerald-500"
                          />
                        )}
                        {cat.customerReturns > 0 && (
                          <div
                            style={{ width: `${crShare}%` }}
                            className="h-full bg-rose-500"
                          />
                        )}
                        {cat.rto > 0 && (
                          <div
                            style={{ width: `${rtoShare}%` }}
                            className="h-full bg-amber-500"
                          />
                        )}
                        {cat.inProgress > 0 && (
                          <div
                            style={{ width: `${ipShare}%` }}
                            className="h-full bg-zinc-300"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Category Detail Footer */}
            <div className="mt-3 px-2.5 py-1.5 rounded bg-zinc-50 border border-zinc-200/70 text-[10px] font-mono text-zinc-600 flex items-center justify-between min-h-[26px]">
              {activeCategoryBucket ? (
                <>
                  <span className="font-semibold text-zinc-900 truncate max-w-[140px]">
                    {activeCategoryBucket.label}
                  </span>
                  <div className="flex items-center gap-2">
                    <span>Total: {activeCategoryBucket.total}</span>
                    <span>
                      {hideValuations
                        ? "₹ ••••"
                        : `₹ ${activeCategoryBucket.value.toLocaleString("en-IN")}`}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <span className="text-zinc-400">Hover a category for order value</span>
                  <span>
                    Top:{" "}
                    <span className="font-semibold text-zinc-700">
                      {categoryBuckets[0]?.label || "-"}
                    </span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
