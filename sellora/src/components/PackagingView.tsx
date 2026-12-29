import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Video,
  Package,
  RotateCcw,
  Search,
  UploadCloud,
  CheckCircle2,
  Trash2,
  X,
  Film,
  Truck,
  Clock,
  AlertTriangle,
  Loader2,
  ShieldCheck,
  Smartphone,
  Copy,
  Check,
  ExternalLink,
  Circle,
  Square,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  FileVideo,
  Wifi,
  Store,
  ArrowRight,
  PackageCheck,
} from "lucide-react";
import {
  OrderItem,
  OrderStatus,
  PackagingVideo,
  PackagingVideoType,
  ReturnStatus,
  WorkspaceSession,
} from "../types";
import {
  API_BASE,
  deleteVideosForOrderApi,
  loadOrdersFromStorage,
  reconcileVideosForOrdersApi,
  saveOrdersToStorage,
  shouldAutoDeleteVideos,
} from "../utils/ordersStorage";

interface PackagingViewProps {
  session: WorkspaceSession;
  orders?: OrderItem[];
  onOrdersChange?: React.Dispatch<React.SetStateAction<OrderItem[]>>;
  embeddedInOrders?: boolean;
  embeddedVideoType?: PackagingVideoType;
  preselectedOrderId?: string | null;
  onMarkReadyToHandover?: (orderId: string) => void;
  onProceedReturnCheck?: (orderId: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function getChannelBadgeClasses(channel: string): string {
  switch (channel) {
    case "Amazon":
      return "bg-amber-50 text-amber-800 border-amber-200/80";
    case "Flipkart":
      return "bg-sky-50 text-sky-800 border-sky-200/80";
    case "Meesho":
      return "bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200/80";
    default:
      return "bg-zinc-100 text-zinc-700 border-zinc-200";
  }
}

interface FilterDropdownOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  count?: number;
  dotColor?: string;
  icon?: React.ReactNode;
}

interface FilterDropdownProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: FilterDropdownOption<T>[];
  icon?: React.ReactNode;
  ariaLabel: string;
  isFiltered?: boolean;
  align?: "left" | "right";
  menuHeader?: string;
}

function FilterDropdown<T extends string>({
  value,
  onChange,
  options,
  icon,
  ariaLabel,
  isFiltered = false,
  align = "left",
  menuHeader,
}: FilterDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selectedOption =
    options.find((opt) => opt.value === value) || options[0];

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer select-none whitespace-nowrap ${
          open
            ? "bg-white border-zinc-400 text-zinc-900 ring-2 ring-zinc-900/5"
            : isFiltered
            ? "bg-zinc-900/[0.04] border-zinc-400/80 text-zinc-900 hover:bg-zinc-900/[0.07]"
            : "bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-white hover:border-zinc-300"
        }`}
      >
        {selectedOption?.dotColor ? (
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${selectedOption.dotColor}`}
          />
        ) : icon ? (
          <span className="text-zinc-400 shrink-0">{icon}</span>
        ) : null}
        <span>{selectedOption?.label}</span>
        {typeof selectedOption?.count === "number" && isFiltered && (
          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-zinc-200/80 text-zinc-700">
            {selectedOption.count}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-zinc-700" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute ${
            align === "right" ? "right-0" : "left-0"
          } mt-1.5 min-w-[200px] bg-white border border-zinc-200/90 rounded-xl shadow-lg shadow-zinc-900/10 p-1 z-30`}
        >
          {menuHeader && (
            <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
              {menuHeader}
            </div>
          )}
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left text-xs transition cursor-pointer ${
                  isSelected
                    ? "bg-zinc-100 text-zinc-950 font-semibold"
                    : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {opt.dotColor ? (
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${opt.dotColor}`}
                    />
                  ) : opt.icon ? (
                    <span className="shrink-0 text-zinc-500">{opt.icon}</span>
                  ) : null}
                  <div className="min-w-0">
                    <div className="truncate leading-tight">{opt.label}</div>
                    {opt.description && (
                      <div className="text-[10px] text-zinc-400 font-normal leading-tight mt-0.5">
                        {opt.description}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {typeof opt.count === "number" && (
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                        isSelected
                          ? "bg-white text-zinc-800 border border-zinc-200/80"
                          : "bg-zinc-100 text-zinc-500"
                      }`}
                    >
                      {opt.count}
                    </span>
                  )}
                  <Check
                    className={`w-3.5 h-3.5 text-zinc-900 ${
                      isSelected ? "opacity-100" : "opacity-0"
                    }`}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export const PackagingView: React.FC<PackagingViewProps> = ({
  session,
  orders: controlledOrders,
  onOrdersChange,
  embeddedInOrders = false,
  embeddedVideoType,
  preselectedOrderId = null,
  onMarkReadyToHandover,
  onProceedReturnCheck,
}) => {
  const businessName = session.businessName || "default";
  const isEmbeddedReturn = embeddedVideoType === "return";
  const isEmbedded = embeddedInOrders || isEmbeddedReturn;

  const [internalOrders, setInternalOrders] = useState<OrderItem[]>(() =>
    loadOrdersFromStorage(businessName)
  );
  const orders = controlledOrders ?? internalOrders;
  const setOrders = onOrdersChange ?? setInternalOrders;
  const [activeTab, setActiveTab] = useState<PackagingVideoType>(
    embeddedVideoType || "pack"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [channelFilter, setChannelFilter] = useState("All");
  const [packStatusFilter, setPackStatusFilter] = useState<"to_pack" | "all">("to_pack");
  const [videoFilter, setVideoFilter] = useState<"all" | "missing" | "linked">("all");

  // Selected order opens the sticky Video Studio panel on the right
  const [checkedOrderId, setCheckedOrderId] = useState<string | null>(
    preselectedOrderId || null
  );
  const [copiedOrderId, setCopiedOrderId] = useState(false);

  // Saved videos from backend
  const [videos, setVideos] = useState<PackagingVideo[]>([]);
  const [isLoadingVideos, setIsLoadingVideos] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [videoNotes, setVideoNotes] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [autoDeleteNotice, setAutoDeleteNotice] = useState<string | null>(null);
  const [confirmDeleteVideoId, setConfirmDeleteVideoId] = useState<string | null>(null);

  // Persistent phone camera station state (connect once, reuse across all orders)
  const [recordSession, setRecordSession] = useState<{
    session_id: string;
    url: string;
    qr_data_uri: string;
    status: "waiting" | "active" | "cancelled";
    phone_connected: boolean;
    recording_state: "waiting_phone" | "ready" | "recording" | "uploading";
    upload_seq: number;
  } | null>(null);
  const [isStartingRecordSession, setIsStartingRecordSession] = useState(false);
  const [isSendingCommand, setIsSendingCommand] = useState(false);
  const [copiedRecordUrl, setCopiedRecordUrl] = useState(false);
  const [lastSavedNotice, setLastSavedNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recordPollRef = useRef<number | null>(null);

  // Persist orders changes (when uncontrolled)
  useEffect(() => {
    if (!controlledOrders) {
      saveOrdersToStorage(orders, businessName);
    }
  }, [orders, businessName, controlledOrders]);

  // Reload orders if businessName changes (when uncontrolled)
  useEffect(() => {
    if (!controlledOrders) {
      setInternalOrders(loadOrdersFromStorage(businessName));
      setCheckedOrderId(null);
    }
  }, [businessName, controlledOrders]);

  // Sync activeTab when embeddedVideoType changes
  useEffect(() => {
    if (embeddedVideoType) {
      setActiveTab(embeddedVideoType);
    }
  }, [embeddedVideoType]);

  // Sync preselected order when coming from Orders "To Pack" or Returns "Received" step
  useEffect(() => {
    if (preselectedOrderId) {
      setCheckedOrderId(preselectedOrderId);
    }
  }, [preselectedOrderId]);

  const fetchVideosAndReconcile = async (currentOrders: OrderItem[]) => {
    setIsLoadingVideos(true);
    try {
      const reconcileResult = await reconcileVideosForOrdersApi(
        currentOrders,
        businessName
      );
      if (reconcileResult.deletedCount > 0) {
        setAutoDeleteNotice(
          `Auto-deleted ${reconcileResult.deletedCount} saved video${
            reconcileResult.deletedCount > 1 ? "s" : ""
          } for completed orders (${reconcileResult.deletedOrderIds.join(", ")}).`
        );
      }

      const params = new URLSearchParams({ business_name: businessName });
      const res = await fetch(`${API_BASE}/api/packaging/videos?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setVideos(Array.isArray(data.videos) ? data.videos : []);
      }
    } catch {
      // Ignore if backend is offline
    } finally {
      setIsLoadingVideos(false);
    }
  };

  useEffect(() => {
    fetchVideosAndReconcile(orders);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessName]);

  // Poll active persistent phone camera session
  useEffect(() => {
    if (!recordSession || recordSession.status === "cancelled") {
      if (recordPollRef.current !== null) {
        window.clearInterval(recordPollRef.current);
        recordPollRef.current = null;
      }
      return;
    }

    const poll = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/packaging/record-session/${recordSession.session_id}`
        );
        if (!res.ok) return;
        const data = await res.json();
        const sess = data.session;
        if (sess) {
          if (sess.uploaded_video) {
            setVideos((prev) => {
              if (prev.some((v) => v.id === sess.uploaded_video.id)) return prev;
              return [sess.uploaded_video, ...prev];
            });
          }
          setRecordSession((prev) => {
            if (!prev) return null;
            if (sess.upload_seq > prev.upload_seq && sess.uploaded_video) {
              setLastSavedNotice(
                `Saved video to order ${sess.uploaded_video.order_id}. Ready for next order.`
              );
            }
            return {
              ...prev,
              status: sess.status,
              phone_connected: Boolean(sess.phone_connected),
              recording_state: sess.recording_state || prev.recording_state,
              upload_seq: Number(sess.upload_seq || 0),
            };
          });
        }
      } catch {
        // ignore transient poll errors
      }
    };

    recordPollRef.current = window.setInterval(poll, 1000);
    return () => {
      if (recordPollRef.current !== null) {
        window.clearInterval(recordPollRef.current);
        recordPollRef.current = null;
      }
    };
  }, [recordSession?.session_id, recordSession?.status]);

  // Map orderId -> linked videos
  const videosByOrderId = useMemo(() => {
    const map: Record<string, PackagingVideo[]> = {};
    for (const v of videos) {
      if (!map[v.order_id]) map[v.order_id] = [];
      map[v.order_id].push(v);
    }
    return map;
  }, [videos]);

  // Orders for Pack Orders tab vs Return Order Videos tab
  const packOrdersList = useMemo(() => {
    return orders.filter((o) => {
      if (
        o.status === "customer_return" ||
        o.status === "rto" ||
        o.status === "cancelled"
      ) {
        return false;
      }
      if (embeddedInOrders) {
        if (packStatusFilter === "to_pack") {
          return o.status === "pending" || o.status === "packing";
        }
        return (
          o.status === "pending" ||
          o.status === "packing" ||
          o.status === "ready_to_handover"
        );
      }
      if (packStatusFilter === "to_pack") {
        return (
          o.status === "pending" ||
          o.status === "packing" ||
          o.status === "ready_to_handover" ||
          o.status === "shipped"
        );
      }
      return true;
    });
  }, [orders, packStatusFilter, embeddedInOrders]);

  const returnOrdersList = useMemo(() => {
    return orders.filter(
      (o) => o.status === "customer_return" || o.status === "rto"
    );
  }, [orders]);

  // Coverage stats
  const packOrdersCovered = useMemo(
    () =>
      packOrdersList.filter((o) =>
        (videosByOrderId[o.orderId] || []).some((v) => v.video_type === "pack")
      ).length,
    [packOrdersList, videosByOrderId]
  );

  const returnOrdersCovered = useMemo(
    () =>
      returnOrdersList.filter((o) =>
        (videosByOrderId[o.orderId] || []).some((v) => v.video_type === "return")
      ).length,
    [returnOrdersList, videosByOrderId]
  );

  const packCoveragePct =
    packOrdersList.length > 0
      ? Math.round((packOrdersCovered / packOrdersList.length) * 100)
      : 0;
  const returnCoveragePct =
    returnOrdersList.length > 0
      ? Math.round((returnOrdersCovered / returnOrdersList.length) * 100)
      : 0;

  const visibleOrders = useMemo(() => {
    const source = activeTab === "pack" ? packOrdersList : returnOrdersList;
    const q = searchQuery.trim().toLowerCase();
    return source.filter((o) => {
      const matchesChannel =
        channelFilter === "All" || o.channel === channelFilter;
      if (!matchesChannel) return false;

      const linkedCount = (videosByOrderId[o.orderId] || []).filter(
        (v) => v.video_type === activeTab
      ).length;
      if (videoFilter === "missing" && linkedCount > 0) return false;
      if (videoFilter === "linked" && linkedCount === 0) return false;

      if (!q) return true;
      return (
        o.orderId.toLowerCase().includes(q) ||
        o.sku.toLowerCase().includes(q) ||
        o.title.toLowerCase().includes(q) ||
        o.customerState.toLowerCase().includes(q)
      );
    });
  }, [
    activeTab,
    packOrdersList,
    returnOrdersList,
    searchQuery,
    channelFilter,
    videoFilter,
    videosByOrderId,
  ]);

  const checkedOrder = useMemo(
    () => orders.find((o) => o.orderId === checkedOrderId) || null,
    [orders, checkedOrderId]
  );

  const checkedOrderIndex = useMemo(
    () =>
      checkedOrderId
        ? visibleOrders.findIndex((o) => o.orderId === checkedOrderId)
        : -1,
    [visibleOrders, checkedOrderId]
  );

  // Automatically retarget the connected phone camera whenever a different order or tab is selected
  useEffect(() => {
    if (!recordSession || recordSession.status === "cancelled" || !checkedOrder)
      return;
    setLastSavedNotice(null);
    void fetch(
      `${API_BASE}/api/packaging/record-session/${recordSession.session_id}/target`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id: checkedOrder.orderId,
          video_type: activeTab,
          business_name: businessName,
          order_title: checkedOrder.title,
          sku: checkedOrder.sku,
          channel: checkedOrder.channel,
        }),
      }
    );
  }, [
    recordSession?.session_id,
    recordSession?.status,
    checkedOrder?.orderId,
    activeTab,
    businessName,
  ]);

  const checkedOrderVideos = useMemo(() => {
    if (!checkedOrder) return [];
    return (videosByOrderId[checkedOrder.orderId] || []).filter(
      (v) => v.video_type === activeTab
    );
  }, [checkedOrder, videosByOrderId, activeTab]);

  // Live counts for custom dropdown menus
  const activeTabSourceOrders = useMemo(
    () => (activeTab === "pack" ? packOrdersList : returnOrdersList),
    [activeTab, packOrdersList, returnOrdersList]
  );

  const channelCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: activeTabSourceOrders.length,
      Amazon: 0,
      Flipkart: 0,
      Meesho: 0,
    };
    for (const o of activeTabSourceOrders) {
      if (counts[o.channel] !== undefined) counts[o.channel] += 1;
    }
    return counts;
  }, [activeTabSourceOrders]);

  const proofCounts = useMemo(() => {
    let missing = 0;
    let linked = 0;
    for (const o of activeTabSourceOrders) {
      const hasVideo = (videosByOrderId[o.orderId] || []).some(
        (v) => v.video_type === activeTab
      );
      if (hasVideo) linked += 1;
      else missing += 1;
    }
    return { all: activeTabSourceOrders.length, missing, linked };
  }, [activeTabSourceOrders, videosByOrderId, activeTab]);

  const packStatusCounts = useMemo(() => {
    let toPack = 0;
    let all = 0;
    for (const o of orders) {
      if (
        o.status === "customer_return" ||
        o.status === "rto" ||
        o.status === "cancelled"
      ) {
        continue;
      }
      if (embeddedInOrders) {
        if (
          o.status === "pending" ||
          o.status === "packing" ||
          o.status === "ready_to_handover"
        ) {
          all += 1;
        }
        if (o.status === "pending" || o.status === "packing") toPack += 1;
      } else {
        all += 1;
        if (
          o.status === "pending" ||
          o.status === "packing" ||
          o.status === "ready_to_handover" ||
          o.status === "shipped"
        ) {
          toPack += 1;
        }
      }
    }
    return { toPack, all };
  }, [orders, embeddedInOrders]);

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    channelFilter !== "All" ||
    videoFilter !== "all" ||
    (activeTab === "pack" && packStatusFilter !== "to_pack");

  const handleClearFilters = () => {
    setSearchQuery("");
    setChannelFilter("All");
    setVideoFilter("all");
    if (activeTab === "pack") setPackStatusFilter("to_pack");
  };

  const resetComposerState = () => {
    setUploadError(null);
    setSelectedFile(null);
    setVideoNotes("");
    setLastSavedNotice(null);
    setConfirmDeleteVideoId(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleToggleOrderCheck = (orderId: string) => {
    resetComposerState();
    setCheckedOrderId((prev) => (prev === orderId ? null : orderId));
  };

  const handleSelectOrderByOffset = (offset: number) => {
    if (visibleOrders.length === 0) return;
    if (checkedOrderIndex === -1) {
      resetComposerState();
      setCheckedOrderId(visibleOrders[0].orderId);
      return;
    }
    const nextIdx = checkedOrderIndex + offset;
    if (nextIdx >= 0 && nextIdx < visibleOrders.length) {
      resetComposerState();
      setCheckedOrderId(visibleOrders[nextIdx].orderId);
    }
  };

  const handleTabChange = (tab: PackagingVideoType) => {
    setActiveTab(tab);
    setCheckedOrderId(null);
    resetComposerState();
  };

  const handleCopyOrderId = async (orderId: string) => {
    try {
      await navigator.clipboard.writeText(orderId);
      setCopiedOrderId(true);
      window.setTimeout(() => setCopiedOrderId(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleStartPhoneRecording = async () => {
    if (recordSession && recordSession.status !== "cancelled") return;
    setIsStartingRecordSession(true);
    setUploadError(null);
    setCopiedRecordUrl(false);
    setLastSavedNotice(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${API_BASE}/api/packaging/record-session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          order_id: checkedOrder?.orderId || "",
          video_type: activeTab,
          business_name: businessName,
          order_title: checkedOrder?.title || "",
          sku: checkedOrder?.sku || "",
          channel: checkedOrder?.channel || "",
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(
          errBody.detail || "Failed to start phone recording server."
        );
      }
      const data = await res.json();
      setRecordSession({
        session_id: data.session.session_id,
        url: data.url,
        qr_data_uri: data.qr_data_uri || "",
        status: "waiting",
        phone_connected: false,
        recording_state: "waiting_phone",
        upload_seq: 0,
      });
    } catch (err: any) {
      if (err?.name === "AbortError") {
        setUploadError(
          "Backend API (port 8000) did not respond in time. Please restart Sellora or the API server."
        );
      } else {
        setUploadError(
          err?.message || "Failed to start phone recording session."
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsStartingRecordSession(false);
    }
  };

  const handleDisconnectPhone = async () => {
    if (!recordSession) return;
    const sid = recordSession.session_id;
    setRecordSession(null);
    setLastSavedNotice(null);
    try {
      await fetch(`${API_BASE}/api/packaging/record-session/${sid}`, {
        method: "DELETE",
      });
    } catch {
      // ignore
    }
  };

  const handleDesktopRecordCommand = async (action: "start" | "stop") => {
    if (!recordSession) return;
    setIsSendingCommand(true);
    try {
      const res = await fetch(
        `${API_BASE}/api/packaging/record-session/${recordSession.session_id}/command`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }
      );
      if (res.ok) {
        setRecordSession((prev) =>
          prev
            ? {
                ...prev,
                recording_state: action === "start" ? "recording" : "uploading",
              }
            : null
        );
      }
    } catch {
      // ignore
    } finally {
      setIsSendingCommand(false);
    }
  };

  const handleCopyRecordUrl = async () => {
    if (!recordSession?.url) return;
    try {
      await navigator.clipboard.writeText(recordSession.url);
      setCopiedRecordUrl(true);
      window.setTimeout(() => setCopiedRecordUrl(false), 2000);
    } catch {
      // ignore clipboard failure
    }
  };

  const handleFileDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
    const f = e.dataTransfer.files?.[0];
    if (f) {
      setSelectedFile(f);
      setUploadError(null);
    }
  };

  const handleUploadVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkedOrder || !selectedFile) return;

    setIsUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.append("order_id", checkedOrder.orderId);
      formData.append("video_type", activeTab);
      formData.append("business_name", businessName);
      if (videoNotes.trim()) {
        formData.append("notes", videoNotes.trim());
      }
      formData.append("file", selectedFile);

      const res = await fetch(`${API_BASE}/api/packaging/videos/upload`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to upload video.");
      }

      const data = await res.json();
      if (data.video) {
        setVideos((prev) => [data.video, ...prev]);
      }
      setSelectedFile(null);
      setVideoNotes("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err: any) {
      setUploadError(err?.message || "Failed to upload video.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteSingleVideo = async (videoId: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/packaging/videos/${videoId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setVideos((prev) => prev.filter((v) => v.id !== videoId));
        setConfirmDeleteVideoId(null);
      }
    } catch {
      // ignore
    }
  };

  const handleMarkOrderStatus = async (
    orderId: string,
    newStatus: OrderStatus
  ) => {
    setOrders((prev) =>
      prev.map((o) => (o.orderId === orderId ? { ...o, status: newStatus } : o))
    );

    if (newStatus === "ready_to_handover") {
      if (checkedOrderId === orderId) {
        setCheckedOrderId(null);
      }
      if (onMarkReadyToHandover) {
        onMarkReadyToHandover(orderId);
      } else {
        setAutoDeleteNotice(
          `Order ${orderId} marked as Ready to Handover.`
        );
      }
      return;
    }

    if (shouldAutoDeleteVideos(newStatus, undefined)) {
      const deletedCount = await deleteVideosForOrderApi(orderId, businessName);
      setVideos((prev) => prev.filter((v) => v.order_id !== orderId));
      if (checkedOrderId === orderId) {
        setCheckedOrderId(null);
      }
      if (deletedCount > 0) {
        setAutoDeleteNotice(
          `Order ${orderId} marked as Delivered — automatically deleted ${deletedCount} saved video${
            deletedCount > 1 ? "s" : ""
          }.`
        );
      }
    }
  };

  const handleMarkReturnStatus = async (
    orderId: string,
    newReturnStatus: ReturnStatus
  ) => {
    setOrders((prev) =>
      prev.map((o) => {
        if (o.orderId === orderId && o.returnDetails) {
          return {
            ...o,
            returnDetails: {
              ...o.returnDetails,
              returnStatus: newReturnStatus,
            },
          };
        }
        return o;
      })
    );

    if (shouldAutoDeleteVideos(undefined, newReturnStatus)) {
      const deletedCount = await deleteVideosForOrderApi(orderId, businessName);
      setVideos((prev) => prev.filter((v) => v.order_id !== orderId));
      if (checkedOrderId === orderId) {
        setCheckedOrderId(null);
      }
      const label =
        newReturnStatus === "correct_return"
          ? "Correct Return"
          : "Return Resolved";
      if (deletedCount > 0) {
        setAutoDeleteNotice(
          `Order ${orderId} marked as ${label} — automatically deleted ${deletedCount} saved video${
            deletedCount > 1 ? "s" : ""
          }.`
        );
      }
    }
  };

  const packVideosCount = videos.filter((v) => v.video_type === "pack").length;
  const returnVideosCount = videos.filter(
    (v) => v.video_type === "return"
  ).length;

  return (
    <div className="space-y-4 font-sans">
      {/* ================= KPI STAT CARDS ================= */}
      {!isEmbedded && (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Pack Orders */}
        <div className="bg-white border border-zinc-200/90 rounded-xl p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wide font-mono">
              Pack Orders
            </span>
            <span className="w-7 h-7 rounded-lg bg-zinc-100 text-zinc-700 flex items-center justify-center">
              <Package className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-zinc-900 font-mono">
              {packOrdersList.length}
            </span>
            <span className="text-[11px] text-zinc-400">
              {packOrdersCovered}/{packOrdersList.length} covered
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-zinc-900 transition-all duration-300"
              style={{ width: `${packCoveragePct}%` }}
            />
          </div>
        </div>

        {/* Packing Videos */}
        <div className="bg-white border border-zinc-200/90 rounded-xl p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wide font-mono">
              Packing Videos
            </span>
            <span className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Film className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-blue-600 font-mono">
              {packVideosCount}
            </span>
            <span className="text-[11px] text-zinc-400">saved proofs</span>
          </div>
          <div className="mt-2.5 text-[11px] text-zinc-500">
            {packOrdersList.length - packOrdersCovered > 0 ? (
              <span className="text-amber-700 font-medium">
                {packOrdersList.length - packOrdersCovered} still need video
              </span>
            ) : packOrdersList.length > 0 ? (
              <span className="text-emerald-700 font-medium">
                All pack orders covered
              </span>
            ) : (
              <span className="text-zinc-400">No active pack orders</span>
            )}
          </div>
        </div>

        {/* Return Orders */}
        <div className="bg-white border border-zinc-200/90 rounded-xl p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wide font-mono">
              Return Orders
            </span>
            <span className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
              <RotateCcw className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-amber-700 font-mono">
              {returnOrdersList.length}
            </span>
            <span className="text-[11px] text-zinc-400">
              {returnOrdersCovered}/{returnOrdersList.length} covered
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full rounded-full bg-amber-100/70 overflow-hidden">
            <div
              className="h-full rounded-full bg-amber-500 transition-all duration-300"
              style={{ width: `${returnCoveragePct}%` }}
            />
          </div>
        </div>

        {/* Return Videos & Auto-cleanup */}
        <div className="bg-white border border-zinc-200/90 rounded-xl p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wide font-mono">
              Return Videos
            </span>
            <span className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <ShieldCheck className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-emerald-700 font-mono">
              {returnVideosCount}
            </span>
            <span className="text-[11px] text-zinc-400">saved proofs</span>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>Auto-cleanup active</span>
          </div>
        </div>
      </div>
      )}

      {/* ================= NOTICES ================= */}
      {autoDeleteNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{autoDeleteNotice}</span>
          </div>
          <button
            onClick={() => setAutoDeleteNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 p-1 rounded hover:bg-emerald-100 transition cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {uploadError && !checkedOrder && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{uploadError}</span>
          </div>
          <button
            onClick={() => setUploadError(null)}
            className="text-rose-600 hover:text-rose-900 p-1 rounded hover:bg-rose-100 transition cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================= UNIFIED TOOLBAR ================= */}
      <div className="bg-white border border-zinc-200/90 rounded-xl p-2.5 shadow-2xs space-y-2">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Sub-tabs */}
          {isEmbedded ? (
            <div className="flex items-center gap-2 text-xs text-zinc-700 px-1">
              <span
                className={`w-6 h-6 rounded-md text-white flex items-center justify-center shrink-0 ${
                  isEmbeddedReturn ? "bg-amber-600" : "bg-blue-600"
                }`}
              >
                <Video className="w-3.5 h-3.5" />
              </span>
              <div>
                <div className="font-semibold text-zinc-900 leading-tight">
                  {isEmbeddedReturn
                    ? "Return Unpacking Video Studio"
                    : "Packaging Video Studio"}
                </div>
                <div className="text-[10px] text-zinc-500">
                  {isEmbeddedReturn
                    ? "Select a received return to record/upload unpacking proof, then verify if the item is correct."
                    : "Select an order to record/upload packing proof, then mark ready to handover."}
                </div>
              </div>
            </div>
          ) : (
          <div className="inline-flex items-center gap-1 bg-zinc-100/90 p-1 rounded-lg border border-zinc-200/70 self-start">
            <button
              onClick={() => handleTabChange("pack")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                activeTab === "pack"
                  ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>Pack Orders</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                  activeTab === "pack"
                    ? "bg-zinc-900 text-white"
                    : "bg-zinc-200/80 text-zinc-600"
                }`}
              >
                {packOrdersList.length}
              </span>
            </button>
            <button
              onClick={() => handleTabChange("return")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                activeTab === "return"
                  ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Return Order Videos</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                  activeTab === "return"
                    ? "bg-amber-600 text-white"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {returnOrdersList.length}
              </span>
            </button>
          </div>
          )}

          {/* Right Controls: Phone Camera + Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Order ID, SKU, Item..."
                className="pl-8 pr-7 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-zinc-400 focus:outline-none w-52 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <FilterDropdown
              value={channelFilter}
              onChange={setChannelFilter}
              ariaLabel="Filter by sales channel"
              menuHeader="Sales Channel"
              icon={<Store className="w-3.5 h-3.5" />}
              isFiltered={channelFilter !== "All"}
              options={[
                {
                  value: "All",
                  label: "All Channels",
                  count: channelCounts.All,
                },
                {
                  value: "Amazon",
                  label: "Amazon",
                  dotColor: "bg-amber-500",
                  count: channelCounts.Amazon,
                },
                {
                  value: "Flipkart",
                  label: "Flipkart",
                  dotColor: "bg-sky-500",
                  count: channelCounts.Flipkart,
                },
                {
                  value: "Meesho",
                  label: "Meesho",
                  dotColor: "bg-fuchsia-500",
                  count: channelCounts.Meesho,
                },
              ]}
            />

            <FilterDropdown<"all" | "missing" | "linked">
              value={videoFilter}
              onChange={setVideoFilter}
              ariaLabel="Filter by video proof status"
              menuHeader="Video Proof"
              icon={<Film className="w-3.5 h-3.5" />}
              isFiltered={videoFilter !== "all"}
              options={[
                {
                  value: "all",
                  label: "All Proof Status",
                  count: proofCounts.all,
                },
                {
                  value: "missing",
                  label: "Needs Video",
                  description: "No video linked yet",
                  dotColor: "bg-amber-500",
                  count: proofCounts.missing,
                },
                {
                  value: "linked",
                  label: "Has Video",
                  description: "Proof uploaded or recorded",
                  dotColor: "bg-emerald-500",
                  count: proofCounts.linked,
                },
              ]}
            />

            {activeTab === "pack" && (
              <FilterDropdown<"to_pack" | "all">
                value={packStatusFilter}
                onChange={setPackStatusFilter}
                ariaLabel="Filter by pack order status"
                menuHeader="Order Status"
                icon={<Clock className="w-3.5 h-3.5" />}
                isFiltered={packStatusFilter !== "to_pack"}
                align="right"
                options={
                  embeddedInOrders
                    ? [
                        {
                          value: "to_pack",
                          label: "In Packaging",
                          description: "Pending & packing orders",
                          dotColor: "bg-blue-500",
                          count: packStatusCounts.toPack,
                        },
                        {
                          value: "all",
                          label: "Include Ready",
                          description: "Also show ready to handover",
                          dotColor: "bg-emerald-500",
                          count: packStatusCounts.all,
                        },
                      ]
                    : [
                        {
                          value: "to_pack",
                          label: "To Pack",
                          description: "Pending & shipped orders",
                          dotColor: "bg-blue-500",
                          count: packStatusCounts.toPack,
                        },
                        {
                          value: "all",
                          label: "Include Delivered",
                          description: "Show all pack orders",
                          dotColor: "bg-emerald-500",
                          count: packStatusCounts.all,
                        },
                      ]
                }
              />
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition cursor-pointer"
                title="Reset all filters"
              >
                <X className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}

            {/* Phone Camera Station Pill */}
            {!recordSession ? (
              <button
                type="button"
                onClick={handleStartPhoneRecording}
                disabled={isStartingRecordSession}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white shadow-2xs transition cursor-pointer"
              >
                {isStartingRecordSession ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Starting...</span>
                  </>
                ) : (
                  <>
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Phone Camera</span>
                  </>
                )}
              </button>
            ) : (
              <div
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  recordSession.phone_connected
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-blue-50 text-blue-800 border-blue-200"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    recordSession.recording_state === "recording"
                      ? "bg-rose-500 animate-pulse"
                      : recordSession.phone_connected
                      ? "bg-emerald-500"
                      : "bg-amber-400 animate-pulse"
                  }`}
                />
                <span>
                  {recordSession.recording_state === "recording"
                    ? "Recording..."
                    : recordSession.phone_connected
                    ? "Phone Live"
                    : "Waiting for QR"}
                </span>
                <button
                  type="button"
                  onClick={handleDisconnectPhone}
                  className="text-[11px] text-zinc-500 hover:text-rose-700 font-medium cursor-pointer"
                  title="Disconnect phone camera"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Subtle inline policy strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-zinc-100 text-[11px] text-zinc-500">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              Click any order to open the Video Studio. Saved videos auto-delete when marked{" "}
              <span className="font-mono text-zinc-700">Delivered</span>,{" "}
              <span className="font-mono text-zinc-700">Correct Return</span>, or{" "}
              <span className="font-mono text-zinc-700">Return Resolved</span>.
            </span>
          </div>
          <div className="flex items-center gap-2">
            {isLoadingVideos && (
              <span className="flex items-center gap-1 text-zinc-400 font-mono text-[10px]">
                <Loader2 className="w-3 h-3 animate-spin" />
                Syncing...
              </span>
            )}
            <span className="font-mono text-[10px] text-zinc-400">
              Showing {visibleOrders.length} order
              {visibleOrders.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      </div>

      {/* ================= PHONE CAMERA QR SETUP (when no order panel open or phone not yet connected) ================= */}
      {recordSession && (!checkedOrder || !recordSession.phone_connected) && (
        <div className="rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50/90 to-white p-4 shadow-2xs">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 flex-1">
              {recordSession.phone_connected ? (
                <div className="relative w-44 rounded-lg overflow-hidden border border-blue-300 bg-black shrink-0 shadow-xs">
                  <img
                    src={`${API_BASE}/api/packaging/record-session/${recordSession.session_id}/stream`}
                    alt="Live phone camera preview"
                    className="w-full h-36 object-cover"
                  />
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-600/90 text-white font-mono text-[10px] font-semibold">
                    <Wifi className="w-2.5 h-2.5" />
                    LIVE
                  </span>
                </div>
              ) : (
                recordSession.qr_data_uri && (
                  <img
                    src={recordSession.qr_data_uri}
                    alt="Scan QR code to connect phone camera"
                    className="w-32 h-32 bg-white p-1.5 rounded-xl border border-blue-200 shrink-0 shadow-xs"
                  />
                )
              )}

              <div className="space-y-2 text-center sm:text-left">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-950">
                  <Smartphone className="w-4 h-4 text-blue-600" />
                  <span>
                    {recordSession.phone_connected
                      ? "Phone camera is live — select any order below to record"
                      : "Scan QR once with your phone camera"}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-600 max-w-xl leading-relaxed">
                  {recordSession.phone_connected
                    ? "Your phone stays connected across orders. Click an order row to retarget the camera and record with one click."
                    : "Connect on the same Wi-Fi network. It stays linked across every order you select. If your phone browser shows a local certificate warning, tap Advanced → Proceed."}
                </p>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={handleCopyRecordUrl}
                    className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 hover:bg-blue-50 text-blue-800 text-[11px] font-medium flex items-center gap-1.5 transition cursor-pointer"
                  >
                    {copiedRecordUrl ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>Copied Link</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                  <a
                    href={recordSession.url}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 hover:bg-blue-50 text-blue-800 text-[11px] font-medium flex items-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open in Browser</span>
                  </a>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDisconnectPhone}
              className="text-zinc-400 hover:text-zinc-800 p-1 rounded-lg hover:bg-blue-100/70 transition cursor-pointer"
              title="Disconnect phone camera"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ================= MASTER / DETAIL WORKSPACE ================= */}
      <div
        className={`grid gap-4 items-start ${
          checkedOrder ? "grid-cols-1 xl:grid-cols-[1fr_400px]" : "grid-cols-1"
        }`}
      >
        {/* ---- LEFT: ORDERS TABLE ---- */}
        <div className="bg-white border border-zinc-200/90 rounded-xl overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-zinc-50/90 border-b border-zinc-200 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  <th className="py-2.5 px-3 w-10 text-center">Sel</th>
                  <th className="py-2.5 px-3">Order ID</th>
                  <th className="py-2.5 px-3">Channel</th>
                  <th className="py-2.5 px-3">SKU / Product</th>
                  <th className="py-2.5 px-3 text-center">Qty</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-center">Video Proof</th>
                  <th className="py-2.5 px-3 text-right">Quick Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {visibleOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 px-4 text-center">
                      <div className="flex flex-col items-center gap-2 text-zinc-400">
                        <div className="w-10 h-10 rounded-full bg-zinc-100 flex items-center justify-center">
                          {activeTab === "pack" ? (
                            <Package className="w-5 h-5 text-zinc-400" />
                          ) : (
                            <RotateCcw className="w-5 h-5 text-zinc-400" />
                          )}
                        </div>
                        <p className="text-xs font-medium text-zinc-600">
                          {activeTab === "pack"
                            ? "No orders waiting to be packed."
                            : "No return or RTO orders found."}
                        </p>
                        {hasActiveFilters && (
                          <button
                            type="button"
                            onClick={handleClearFilters}
                            className="mt-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-700 transition cursor-pointer"
                          >
                            Clear filters
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  visibleOrders.map((order) => {
                    const isChecked = checkedOrderId === order.orderId;
                    const orderVideos = (
                      videosByOrderId[order.orderId] || []
                    ).filter((v) => v.video_type === activeTab);

                    return (
                      <tr
                        key={order.id}
                        onClick={() => handleToggleOrderCheck(order.orderId)}
                        className={`cursor-pointer transition group ${
                          isChecked
                            ? "bg-blue-50/70 hover:bg-blue-50 shadow-[inset_3px_0_0_#2563eb]"
                            : "hover:bg-zinc-50/90"
                        }`}
                      >
                        <td
                          className="py-2.5 px-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() =>
                              handleToggleOrderCheck(order.orderId)
                            }
                            aria-label={`Select order ${order.orderId} to upload video`}
                            className="w-3.5 h-3.5 rounded border-zinc-300 text-zinc-900 focus:ring-blue-500 cursor-pointer"
                          />
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-mono font-semibold text-zinc-900">
                            {order.orderId}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-400 mt-0.5">
                            {order.date}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-semibold ${getChannelBadgeClasses(
                              order.channel
                            )}`}
                          >
                            {order.channel}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 max-w-[220px]">
                          <div className="font-mono text-[10px] text-zinc-500 truncate">
                            {order.sku}
                          </div>
                          <div
                            className="text-zinc-800 truncate mt-0.5 font-medium"
                            title={order.title}
                          >
                            {order.title}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-center font-mono text-zinc-700">
                          {order.quantity}
                        </td>

                        <td className="py-2.5 px-3 text-center font-mono text-[10px] whitespace-nowrap">
                          {activeTab === "pack" ? (
                            order.status === "pending" ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-medium">
                                <Clock className="w-2.5 h-2.5" />
                                To Pack
                              </span>
                            ) : order.status === "packing" ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-medium">
                                <Video className="w-2.5 h-2.5" />
                                Packaging
                              </span>
                            ) : order.status === "ready_to_handover" ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 font-medium">
                                <PackageCheck className="w-2.5 h-2.5" />
                                Ready
                              </span>
                            ) : order.status === "shipped" ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 font-medium">
                                <Truck className="w-2.5 h-2.5" />
                                Shipped
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                Delivered
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-medium capitalize">
                              <AlertTriangle className="w-2.5 h-2.5" />
                              {order.returnDetails?.returnStatus?.replace(
                                /_/g,
                                " "
                              ) || order.status}
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-center font-mono text-[10px] whitespace-nowrap">
                          {orderVideos.length > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                              <Film className="w-2.5 h-2.5" />
                              {orderVideos.length} saved
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-50 text-zinc-400 border border-dashed border-zinc-200">
                              Needs video
                            </span>
                          )}
                        </td>

                        <td
                          className="py-2.5 px-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {activeTab === "pack" ? (
                            embeddedInOrders ? (
                              order.status !== "ready_to_handover" &&
                              order.status !== "delivered" &&
                              order.status !== "shipped" ? (
                                <button
                                  onClick={() =>
                                    handleMarkOrderStatus(
                                      order.orderId,
                                      "ready_to_handover"
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-zinc-900 hover:bg-zinc-800 text-white transition cursor-pointer"
                                >
                                  <span>Ready to Handover</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-violet-700 bg-violet-50 border border-violet-200 px-2 py-0.5 rounded-full">
                                  <PackageCheck className="w-2.5 h-2.5" />
                                  Ready
                                </span>
                              )
                            ) : order.status !== "delivered" ? (
                              <button
                                onClick={() =>
                                  handleMarkOrderStatus(
                                    order.orderId,
                                    "delivered"
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition cursor-pointer"
                              >
                                Mark Delivered
                              </button>
                            ) : (
                              <span className="text-[10px] font-mono text-zinc-400">
                                Delivered
                              </span>
                            )
                          ) : isEmbeddedReturn ? (
                            <button
                              type="button"
                              onClick={() => {
                                handleMarkReturnStatus(
                                  order.orderId,
                                  "awaiting_check"
                                );
                                if (checkedOrderId === order.orderId) {
                                  setCheckedOrderId(null);
                                }
                                if (onProceedReturnCheck) {
                                  onProceedReturnCheck(order.orderId);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 text-white transition cursor-pointer"
                            >
                              <span>Verify Return</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() =>
                                  handleMarkReturnStatus(
                                    order.orderId,
                                    "correct_return"
                                  )
                                }
                                className="px-2 py-1 rounded-lg text-[11px] font-medium bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition cursor-pointer"
                              >
                                Correct
                              </button>
                              <button
                                onClick={() =>
                                  handleMarkReturnStatus(
                                    order.orderId,
                                    "return_resolved"
                                  )
                                }
                                className="px-2 py-1 rounded-lg text-[11px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-800 border border-zinc-200 transition cursor-pointer"
                              >
                                Resolved
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* ---- RIGHT: STICKY VIDEO CAPTURE STUDIO ---- */}
        {checkedOrder && (
          <aside className="xl:sticky xl:top-0 bg-white border border-zinc-200/90 rounded-xl shadow-sm overflow-hidden flex flex-col">
            {/* Studio Header */}
            <div className="p-3.5 bg-zinc-50 border-b border-zinc-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold shrink-0 ${
                      activeTab === "pack"
                        ? "bg-zinc-900 text-white"
                        : "bg-amber-600 text-white"
                    }`}
                  >
                    <Video className="w-3 h-3" />
                    {activeTab === "pack" ? "PACK" : "RETURN"}
                  </span>
                  <span className="font-mono text-xs font-bold text-zinc-900 truncate">
                    {checkedOrder.orderId}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyOrderId(checkedOrder.orderId)}
                    className="text-zinc-400 hover:text-zinc-700 p-0.5 rounded cursor-pointer shrink-0"
                    title="Copy Order ID"
                  >
                    {copiedOrderId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSelectOrderByOffset(-1)}
                    disabled={checkedOrderIndex <= 0}
                    className="p-1 rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70 disabled:opacity-30 transition cursor-pointer"
                    title="Previous order"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectOrderByOffset(1)}
                    disabled={
                      checkedOrderIndex === -1 ||
                      checkedOrderIndex >= visibleOrders.length - 1
                    }
                    className="p-1 rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70 disabled:opacity-30 transition cursor-pointer"
                    title="Next order"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckedOrderId(null)}
                    className="p-1 rounded-md text-zinc-400 hover:text-zinc-900 hover:bg-zinc-200/70 transition cursor-pointer ml-0.5"
                    title="Close Video Studio"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex items-start justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="text-zinc-800 font-medium line-clamp-2 leading-snug">
                    {checkedOrder.title}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-zinc-500">
                    <span
                      className={`px-1.5 py-0.2 rounded border font-sans font-semibold ${getChannelBadgeClasses(
                        checkedOrder.channel
                      )}`}
                    >
                      {checkedOrder.channel}
                    </span>
                    <span>{checkedOrder.sku}</span>
                    <span>•</span>
                    <span>Qty {checkedOrder.quantity}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3.5 space-y-4">
              {/* Live Phone Camera Section */}
              {recordSession && recordSession.phone_connected ? (
                <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-blue-950 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-blue-600" />
                      <span>Live Phone Camera</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full ${
                        recordSession.recording_state === "recording"
                          ? "bg-rose-100 text-rose-700"
                          : recordSession.recording_state === "uploading"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-100 text-emerald-700"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          recordSession.recording_state === "recording"
                            ? "bg-rose-600 animate-pulse"
                            : recordSession.recording_state === "uploading"
                            ? "bg-amber-600 animate-pulse"
                            : "bg-emerald-600"
                        }`}
                      />
                      {recordSession.recording_state === "recording"
                        ? "REC"
                        : recordSession.recording_state === "uploading"
                        ? "SAVING"
                        : "READY"}
                    </span>
                  </div>

                  <div className="relative w-full rounded-lg overflow-hidden border border-blue-200 bg-black">
                    <img
                      src={`${API_BASE}/api/packaging/record-session/${recordSession.session_id}/stream`}
                      alt="Live phone camera preview"
                      className="w-full h-48 object-cover"
                    />
                    {recordSession.recording_state === "recording" && (
                      <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white font-mono text-[10px] font-bold shadow">
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                        REC
                      </span>
                    )}
                  </div>

                  {lastSavedNotice && (
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-800 font-medium bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>{lastSavedNotice}</span>
                    </div>
                  )}

                  {recordSession.recording_state !== "recording" ? (
                    <button
                      type="button"
                      disabled={
                        isSendingCommand ||
                        recordSession.recording_state === "uploading"
                      }
                      onClick={() => handleDesktopRecordCommand("start")}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white shadow-2xs transition cursor-pointer"
                    >
                      {recordSession.recording_state === "uploading" ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Saving video...</span>
                        </>
                      ) : (
                        <>
                          <Circle className="w-3.5 h-3.5 fill-current" />
                          <span>Start Recording for {checkedOrder.orderId}</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSendingCommand}
                      onClick={() => handleDesktopRecordCommand("stop")}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-white shadow-2xs transition cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop &amp; Save Video</span>
                    </button>
                  )}
                </div>
              ) : (
                !recordSession && (
                  <button
                    type="button"
                    onClick={handleStartPhoneRecording}
                    disabled={isStartingRecordSession}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-blue-50/70 hover:bg-blue-50 border border-blue-200/80 text-blue-900 transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-left">
                      <span className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                        <Smartphone className="w-3.5 h-3.5" />
                      </span>
                      <div>
                        <div className="text-xs font-semibold">
                          Record from Phone Camera
                        </div>
                        <div className="text-[10px] text-blue-700/80">
                          Scan QR once to stream &amp; record directly
                        </div>
                      </div>
                    </div>
                    {isStartingRecordSession ? (
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-blue-500 shrink-0" />
                    )}
                  </button>
                )
              )}

              {/* Upload Video Form */}
              <form onSubmit={handleUploadVideo} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-700 uppercase tracking-wider font-mono">
                    Upload File
                  </span>
                  <span className="text-[10px] text-zinc-400">
                    MP4, MOV, WebM
                  </span>
                </div>

                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(true);
                  }}
                  onDragLeave={() => setIsDraggingFile(false)}
                  onDrop={handleFileDrop}
                  className={`flex flex-col items-center justify-center border-2 border-dashed rounded-xl p-4 cursor-pointer transition ${
                    isDraggingFile
                      ? "border-blue-500 bg-blue-50/70"
                      : selectedFile
                      ? "border-emerald-300 bg-emerald-50/40"
                      : "border-zinc-200 hover:border-zinc-400 bg-zinc-50/60 hover:bg-zinc-50"
                  }`}
                >
                  {selectedFile ? (
                    <div className="w-full flex items-center justify-between gap-2 text-left">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                          <FileVideo className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-zinc-900 truncate">
                            {selectedFile.name}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-500">
                            {formatBytes(selectedFile.size)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setSelectedFile(null);
                          if (fileInputRef.current)
                            fileInputRef.current.value = "";
                        }}
                        className="p-1 rounded-md text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                        title="Remove selected file"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <UploadCloud
                        className={`w-6 h-6 mb-1.5 ${
                          isDraggingFile ? "text-blue-600" : "text-zinc-400"
                        }`}
                      />
                      <span className="text-xs font-medium text-zinc-800">
                        Drop video here or click to browse
                      </span>
                      <span className="text-[10px] text-zinc-400 mt-0.5">
                        Linked directly to {checkedOrder.orderId}
                      </span>
                    </>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setSelectedFile(f);
                      setUploadError(null);
                    }}
                    className="hidden"
                  />
                </label>

                <input
                  type="text"
                  value={videoNotes}
                  onChange={(e) => setVideoNotes(e.target.value)}
                  placeholder={
                    activeTab === "pack"
                      ? "Optional note (e.g. Bubble wrapped + invoice)"
                      : "Optional note (e.g. Seal intact, SKU matched)"
                  }
                  className="w-full text-xs bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2 focus:bg-white focus:border-zinc-400 focus:outline-none transition"
                />

                {uploadError && (
                  <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-2 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{uploadError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!selectedFile || isUploading}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-white shadow-2xs transition cursor-pointer"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Uploading &amp; Linking...</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>Upload &amp; Link Video</span>
                    </>
                  )}
                </button>
              </form>

              {/* Linked Videos List */}
              <div className="border-t border-zinc-200 pt-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-700 uppercase tracking-wider font-mono">
                    Linked Videos
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-zinc-100 text-zinc-600 font-semibold">
                    {checkedOrderVideos.length}
                  </span>
                </div>

                {checkedOrderVideos.length === 0 ? (
                  <div className="text-[11px] text-zinc-400 py-6 text-center border border-dashed border-zinc-200 rounded-xl bg-zinc-50/50">
                    No {activeTab === "pack" ? "packing" : "return"} videos linked yet.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-80 overflow-y-auto pr-0.5">
                    {checkedOrderVideos.map((vid) => (
                      <div
                        key={vid.id}
                        className="border border-zinc-200 rounded-xl p-2 space-y-1.5 bg-zinc-50/60"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Film className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span
                              className="font-medium text-zinc-800 truncate"
                              title={vid.filename}
                            >
                              {vid.filename}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                              {formatBytes(vid.size_bytes)}
                            </span>
                          </div>
                          {confirmDeleteVideoId === vid.id ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleDeleteSingleVideo(vid.id)}
                                className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteVideoId(null)}
                                className="px-1.5 py-0.5 rounded bg-zinc-200 hover:bg-zinc-300 text-zinc-700 text-[10px] font-medium cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteVideoId(vid.id)}
                              className="text-zinc-400 hover:text-rose-600 p-1 rounded-md hover:bg-rose-50 transition cursor-pointer shrink-0"
                              title="Delete video"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {vid.notes && (
                          <p className="text-[11px] text-zinc-600 px-0.5">
                            {vid.notes}
                          </p>
                        )}
                        <video
                          controls
                          preload="metadata"
                          src={`${API_BASE}/api/packaging/videos/${vid.id}/stream`}
                          className="w-full max-h-44 rounded-lg bg-black"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* Step Action: Proceed to Return Check (in Returns workflow) */}
              {isEmbeddedReturn && (
                <div className="border-t border-zinc-200 pt-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      handleMarkReturnStatus(
                        checkedOrder.orderId,
                        "awaiting_check"
                      );
                      setCheckedOrderId(null);
                      if (onProceedReturnCheck) {
                        onProceedReturnCheck(checkedOrder.orderId);
                      }
                    }}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white shadow-2xs transition cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Next: Is Return Correct?</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  {checkedOrderVideos.length === 0 && (
                    <p className="text-[10px] text-amber-700 text-center mt-1.5">
                      Tip: Record or upload an unpacking video first for claim protection.
                    </p>
                  )}
                </div>
              )}

              {/* Step Action: Mark Ready to Handover (in Orders workflow) */}
              {embeddedInOrders &&
                !isEmbeddedReturn &&
                checkedOrder.status !== "ready_to_handover" &&
                checkedOrder.status !== "shipped" &&
                checkedOrder.status !== "delivered" && (
                  <div className="border-t border-zinc-200 pt-3.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleMarkOrderStatus(
                          checkedOrder.orderId,
                          "ready_to_handover"
                        )
                      }
                      className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition cursor-pointer"
                    >
                      <PackageCheck className="w-4 h-4" />
                      <span>Mark as Ready to Handover</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {checkedOrderVideos.length === 0 && (
                      <p className="text-[10px] text-amber-700 text-center mt-1.5">
                        Tip: Record or upload a packing video before handing over.
                      </p>
                    )}
                  </div>
                )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
