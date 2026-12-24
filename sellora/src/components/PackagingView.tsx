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

export const PackagingView: React.FC<PackagingViewProps> = ({ session }) => {
  const businessName = session.businessName || "default";

  const [orders, setOrders] = useState<OrderItem[]>(() =>
    loadOrdersFromStorage(businessName)
  );
  const [activeTab, setActiveTab] = useState<PackagingVideoType>("pack");
  const [searchQuery, setSearchQuery] = useState("");
  const [channelFilter, setChannelFilter] = useState("All");
  const [packStatusFilter, setPackStatusFilter] = useState<"to_pack" | "all">("to_pack");

  // Checked order opens the upload & linked videos panel
  const [checkedOrderId, setCheckedOrderId] = useState<string | null>(null);

  // Saved videos from backend
  const [videos, setVideos] = useState<PackagingVideo[]>([]);
  const [isLoadingVideos, setIsLoadingVideos] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [videoNotes, setVideoNotes] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [autoDeleteNotice, setAutoDeleteNotice] = useState<string | null>(null);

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

  // Persist orders changes
  useEffect(() => {
    saveOrdersToStorage(orders, businessName);
  }, [orders, businessName]);

  // Reload orders if businessName changes
  useEffect(() => {
    setOrders(loadOrdersFromStorage(businessName));
    setCheckedOrderId(null);
  }, [businessName]);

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

  // Map orderId -> linked videos for current tab or all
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
      if (o.status === "customer_return" || o.status === "rto" || o.status === "cancelled") {
        return false;
      }
      if (packStatusFilter === "to_pack") {
        return o.status === "pending" || o.status === "shipped";
      }
      return true;
    });
  }, [orders, packStatusFilter]);

  const returnOrdersList = useMemo(() => {
    return orders.filter(
      (o) => o.status === "customer_return" || o.status === "rto"
    );
  }, [orders]);

  const visibleOrders = useMemo(() => {
    const source = activeTab === "pack" ? packOrdersList : returnOrdersList;
    const q = searchQuery.trim().toLowerCase();
    return source.filter((o) => {
      const matchesChannel =
        channelFilter === "All" || o.channel === channelFilter;
      if (!matchesChannel) return false;
      if (!q) return true;
      return (
        o.orderId.toLowerCase().includes(q) ||
        o.sku.toLowerCase().includes(q) ||
        o.title.toLowerCase().includes(q) ||
        o.customerState.toLowerCase().includes(q)
      );
    });
  }, [activeTab, packOrdersList, returnOrdersList, searchQuery, channelFilter]);

  const checkedOrder = useMemo(
    () => orders.find((o) => o.orderId === checkedOrderId) || null,
    [orders, checkedOrderId]
  );

  // Automatically retarget the connected phone camera whenever a different order or tab is selected
  useEffect(() => {
    if (!recordSession || recordSession.status === "cancelled" || !checkedOrder) return;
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
  }, [recordSession?.session_id, recordSession?.status, checkedOrder?.orderId, activeTab, businessName]);

  const checkedOrderVideos = useMemo(() => {
    if (!checkedOrder) return [];
    return (videosByOrderId[checkedOrder.orderId] || []).filter(
      (v) => v.video_type === activeTab
    );
  }, [checkedOrder, videosByOrderId, activeTab]);

  const handleToggleOrderCheck = (orderId: string) => {
    setUploadError(null);
    setSelectedFile(null);
    setVideoNotes("");
    setLastSavedNotice(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setCheckedOrderId((prev) => (prev === orderId ? null : orderId));
  };

  const handleTabChange = (tab: PackagingVideoType) => {
    setActiveTab(tab);
    setCheckedOrderId(null);
    setSelectedFile(null);
    setVideoNotes("");
    setUploadError(null);
    setLastSavedNotice(null);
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
        throw new Error(errBody.detail || "Failed to start phone recording server.");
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
        setUploadError(err?.message || "Failed to start phone recording session.");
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
      }
    } catch {
      // ignore
    }
  };

  const handleMarkOrderStatus = async (orderId: string, newStatus: OrderStatus) => {
    setOrders((prev) =>
      prev.map((o) => (o.orderId === orderId ? { ...o, status: newStatus } : o))
    );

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

  const handleMarkReturnStatus = async (orderId: string, newReturnStatus: ReturnStatus) => {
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
        newReturnStatus === "correct_return" ? "Correct Return" : "Return Resolved";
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
  const returnVideosCount = videos.filter((v) => v.video_type === "return").length;

  return (
    <div className="space-y-3 font-sans">
      {/* ================= STAT RIBBON ================= */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-zinc-50 border border-zinc-200/90 rounded-lg p-2.5 font-mono text-xs">
        <div className="border-r border-zinc-200/80 pr-2">
          <div className="text-[10px] text-zinc-400 uppercase">Pack Orders</div>
          <div className="font-semibold text-zinc-900 mt-0.5">
            {packOrdersList.length} Orders{" "}
            <span className="text-[10px] text-zinc-400 font-normal">ready / active</span>
          </div>
        </div>
        <div className="border-r border-zinc-200/80 pr-2">
          <div className="text-[10px] text-zinc-400 uppercase">Packing Videos</div>
          <div className="font-semibold text-blue-600 mt-0.5">
            {packVideosCount} Saved{" "}
            <span className="text-[10px] text-zinc-400 font-normal">linked</span>
          </div>
        </div>
        <div className="border-r border-zinc-200/80 pr-2">
          <div className="text-[10px] text-zinc-400 uppercase">Return Orders</div>
          <div className="font-semibold text-amber-700 mt-0.5">
            {returnOrdersList.length} Returns{" "}
            <span className="text-[10px] text-zinc-400 font-normal">RTO &amp; customer</span>
          </div>
        </div>
        <div>
          <div className="text-[10px] text-zinc-400 uppercase">Return Videos</div>
          <div className="font-semibold text-emerald-700 mt-0.5">
            {returnVideosCount} Saved{" "}
            <span className="text-[10px] text-zinc-400 font-normal">auto-cleanup on</span>
          </div>
        </div>
      </div>

      {/* ================= AUTO-DELETE POLICY & NOTICE ================= */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-50 border border-zinc-200/80 rounded-lg px-3 py-2 text-[11px] text-zinc-600">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>
            Check any order to open the video uploader. Saved videos are{" "}
            <strong className="text-zinc-900">automatically deleted</strong> when an order is marked{" "}
            <span className="font-mono text-emerald-700">Delivered</span>,{" "}
            <span className="font-mono text-emerald-700">Correct Return</span>, or{" "}
            <span className="font-mono text-emerald-700">Return Resolved</span>.
          </span>
        </div>
        {isLoadingVideos && (
          <span className="flex items-center gap-1 text-zinc-400 font-mono text-[10px]">
            <Loader2 className="w-3 h-3 animate-spin" />
            Syncing videos...
          </span>
        )}
      </div>

      {autoDeleteNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center justify-between text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{autoDeleteNotice}</span>
          </div>
          <button
            onClick={() => setAutoDeleteNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 p-0.5"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {uploadError && !checkedOrder && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 flex items-center justify-between text-xs text-rose-800">
          <span>{uploadError}</span>
          <button
            onClick={() => setUploadError(null)}
            className="text-rose-600 hover:text-rose-900 p-0.5"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================= SUB-TABS & FILTERS ================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-zinc-200/80 rounded-lg p-2">
        <div className="flex items-center gap-1 bg-zinc-100 p-0.5 rounded-md border border-zinc-200/80">
          <button
            onClick={() => handleTabChange("pack")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
              activeTab === "pack"
                ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                : "text-zinc-500 hover:text-zinc-800"
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Pack Orders</span>
            <span className="text-[10px] font-mono bg-zinc-200/80 text-zinc-700 px-1.5 rounded-full">
              {packOrdersList.length}
            </span>
          </button>
          <button
            onClick={() => handleTabChange("return")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
              activeTab === "return"
                ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                : "text-zinc-500 hover:text-zinc-800"
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Return Order Videos</span>
            <span className="text-[10px] font-mono bg-amber-100 text-amber-800 px-1.5 rounded-full">
              {returnOrdersList.length}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!recordSession ? (
            <button
              type="button"
              onClick={handleStartPhoneRecording}
              disabled={isStartingRecordSession}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition cursor-pointer"
            >
              {isStartingRecordSession ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Connecting...</span>
                </>
              ) : (
                <>
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Connect Phone Camera</span>
                </>
              )}
            </button>
          ) : (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
              <span
                className={`w-2 h-2 rounded-full ${
                  recordSession.phone_connected
                    ? "bg-emerald-500"
                    : "bg-amber-400 animate-pulse"
                }`}
              />
              <span>
                {recordSession.phone_connected
                  ? "Phone Connected"
                  : "Waiting for QR Scan"}
              </span>
              <button
                type="button"
                onClick={handleDisconnectPhone}
                className="ml-1 text-[11px] text-zinc-500 hover:text-rose-700 underline cursor-pointer"
              >
                Disconnect
              </button>
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Order ID, SKU, Item..."
              className="pl-7 pr-2.5 py-1 text-xs bg-zinc-50 border border-zinc-200 rounded-md focus:bg-white focus:outline-none w-48"
            />
          </div>

          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="text-xs bg-zinc-50 border border-zinc-200 rounded-md px-2 py-1 focus:outline-none"
          >
            <option value="All">All Channels</option>
            <option value="Amazon">Amazon</option>
            <option value="Flipkart">Flipkart</option>
            <option value="Meesho">Meesho</option>
          </select>

          {activeTab === "pack" && (
            <select
              value={packStatusFilter}
              onChange={(e) =>
                setPackStatusFilter(e.target.value as "to_pack" | "all")
              }
              className="text-xs bg-zinc-50 border border-zinc-200 rounded-md px-2 py-1 focus:outline-none"
            >
              <option value="to_pack">To Pack (Pending / Shipped)</option>
              <option value="all">Include Delivered</option>
            </select>
          )}
        </div>
      </div>

      {/* ================= PERSISTENT PHONE CAMERA STATION (QR / LIVE PREVIEW) ================= */}
      {recordSession && (!checkedOrder || !recordSession.phone_connected) && (
        <div className="p-3 rounded-lg border border-blue-200 bg-blue-50/70 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-blue-900 flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5" />
              {recordSession.phone_connected
                ? "Phone camera connected — check any order below to record"
                : "Scan QR code once with your phone camera (stays connected for all orders):"}
            </span>
            <button
              type="button"
              onClick={handleDisconnectPhone}
              className="text-blue-600 hover:text-blue-900 p-0.5"
              title="Disconnect phone camera"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3">
            {recordSession.phone_connected ? (
              <div className="relative w-44 rounded-lg overflow-hidden border border-blue-300 bg-black shrink-0">
                <img
                  src={`${API_BASE}/api/packaging/record-session/${recordSession.session_id}/stream`}
                  alt="Live phone camera preview"
                  className="w-full h-40 object-cover"
                />
              </div>
            ) : (
              recordSession.qr_data_uri && (
                <img
                  src={recordSession.qr_data_uri}
                  alt="Scan QR code to connect phone camera"
                  className="w-36 h-36 bg-white p-1.5 rounded-lg border border-blue-200 shrink-0 shadow-2xs"
                />
              )
            )}

            <div className="flex-1 space-y-2 text-center sm:text-left">
              <div className="flex items-center justify-center sm:justify-start gap-1.5 text-[11px] text-blue-800">
                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                <span>
                  {recordSession.phone_connected
                    ? "Live preview active. Check any order in the list below to start recording for that order."
                    : "Scan QR on your phone (same Wi-Fi). If prompted for a local certificate, tap Advanced → Proceed."}
                </span>
              </div>

              <div className="flex items-center justify-center sm:justify-start gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyRecordUrl}
                  className="px-2 py-1 rounded bg-white border border-blue-200 hover:bg-blue-100 text-blue-800 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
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
                  className="px-2 py-1 rounded bg-white border border-blue-200 hover:bg-blue-100 text-blue-800 text-[11px] font-medium flex items-center gap-1"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Open</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= CHECKED ORDER VIDEO UPLOAD PANEL ================= */}
      {checkedOrder && (
        <div className="bg-zinc-50 border border-zinc-300 rounded-lg p-3.5 shadow-2xs space-y-3">
          <div className="flex items-start justify-between gap-2 border-b border-zinc-200 pb-2.5">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-900 text-white text-[10px] font-mono font-semibold">
                  <Video className="w-3 h-3" />
                  {activeTab === "pack" ? "PACKING VIDEO" : "RETURN VIDEO"}
                </span>
                <span className="font-mono text-xs font-bold text-zinc-900">
                  {checkedOrder.orderId}
                </span>
                <span className="text-[11px] px-1.5 py-0.2 rounded bg-white border border-zinc-200 text-zinc-700">
                  {checkedOrder.channel}
                </span>
              </div>
              <p className="text-xs text-zinc-600 mt-1">
                <span className="font-mono text-zinc-500">{checkedOrder.sku}</span> •{" "}
                {checkedOrder.title} (Qty: {checkedOrder.quantity})
              </p>
            </div>
            <button
              onClick={() => setCheckedOrderId(null)}
              className="text-zinc-400 hover:text-zinc-800 p-1 rounded hover:bg-zinc-200/60"
              title="Uncheck order & close uploader"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* Upload Form */}
            <form
              onSubmit={handleUploadVideo}
              className="bg-white border border-zinc-200 rounded-lg p-3 space-y-2.5"
            >
              <div className="text-[11px] font-semibold text-zinc-800 uppercase tracking-wider font-mono">
                Upload &amp; Link Video to {checkedOrder.orderId}
              </div>

              <label className="flex flex-col items-center justify-center border-2 border-dashed border-zinc-300 hover:border-zinc-500 rounded-lg p-4 cursor-pointer bg-zinc-50/70 hover:bg-zinc-100/60 transition">
                <UploadCloud className="w-6 h-6 text-zinc-500 mb-1.5" />
                <span className="text-xs font-medium text-zinc-800">
                  {selectedFile
                    ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                    : "Click to choose a video file (.mp4, .mov, .webm)"}
                </span>
                <span className="text-[10px] text-zinc-400 mt-0.5">
                  Video will be stored and linked directly to this order
                </span>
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

              <div>
                <label className="text-[11px] font-medium text-zinc-600 block mb-1">
                  Video Notes (optional)
                </label>
                <input
                  type="text"
                  value={videoNotes}
                  onChange={(e) => setVideoNotes(e.target.value)}
                  placeholder={
                    activeTab === "pack"
                      ? "e.g. Packed with bubble wrap & invoice"
                      : "e.g. Return seal intact, item matches SKU"
                  }
                  className="w-full text-xs bg-zinc-50 border border-zinc-200 rounded px-2.5 py-1.5 focus:bg-white focus:outline-none"
                />
              </div>

              {uploadError && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded px-2.5 py-1.5">
                  {uploadError}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                {!recordSession ? (
                  <button
                    type="button"
                    onClick={handleStartPhoneRecording}
                    disabled={isStartingRecordSession}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition cursor-pointer"
                  >
                    {isStartingRecordSession ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Connecting...</span>
                      </>
                    ) : (
                      <>
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>Connect Phone Camera</span>
                      </>
                    )}
                  </button>
                ) : (
                  <span className="text-[11px] font-medium text-emerald-700 flex items-center gap-1">
                    <Smartphone className="w-3.5 h-3.5" />
                    {recordSession.phone_connected
                      ? "Phone camera linked to this order"
                      : "Scan QR above to connect phone"}
                  </span>
                )}

                <button
                  type="submit"
                  disabled={!selectedFile || isUploading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-white transition cursor-pointer"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>Upload &amp; Link Video</span>
                    </>
                  )}
                </button>
              </div>

              {recordSession && recordSession.phone_connected && (
                <div className="mt-2 p-3 rounded-lg border border-blue-200 bg-blue-50/70 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-blue-900 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5" />
                      Live Phone Camera • {checkedOrder.orderId}
                    </span>
                    <button
                      type="button"
                      onClick={handleDisconnectPhone}
                      className="text-blue-600 hover:text-blue-900 text-[11px] underline cursor-pointer"
                    >
                      Disconnect
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row items-start gap-3">
                    <div className="relative w-44 rounded-lg overflow-hidden border border-blue-300 bg-black shrink-0">
                      <img
                        src={`${API_BASE}/api/packaging/record-session/${recordSession.session_id}/stream`}
                        alt="Live phone camera preview"
                        className="w-full h-48 object-cover"
                      />
                      {recordSession.recording_state === "recording" && (
                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-600 text-white font-mono text-[10px] font-bold">
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          REC
                        </span>
                      )}
                    </div>

                    <div className="flex-1 space-y-2 text-center sm:text-left">
                      {lastSavedNotice && (
                        <div className="flex items-center justify-center sm:justify-start gap-1.5 text-[11px] text-emerald-700 font-medium bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{lastSavedNotice}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-center sm:justify-start gap-1.5 text-[11px] text-blue-900 font-medium">
                        {recordSession.recording_state === "recording" ? (
                          <>
                            <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
                            <span>Recording in progress on phone camera...</span>
                          </>
                        ) : recordSession.recording_state === "uploading" ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Saving &amp; linking video to {checkedOrder.orderId}...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Ready to record for {checkedOrder.orderId}.</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center justify-center sm:justify-start gap-2">
                        {recordSession.recording_state !== "recording" ? (
                          <button
                            type="button"
                            disabled={
                              isSendingCommand ||
                              recordSession.recording_state === "uploading"
                            }
                            onClick={() => handleDesktopRecordCommand("start")}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white transition cursor-pointer"
                          >
                            <Circle className="w-3 h-3 fill-current" />
                            <span>Start Recording</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isSendingCommand}
                            onClick={() => handleDesktopRecordCommand("stop")}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-white transition cursor-pointer"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop &amp; Save Video</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </form>

            {/* Linked Videos List */}
            <div className="bg-white border border-zinc-200 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-800 uppercase tracking-wider font-mono">
                  Linked Videos ({checkedOrderVideos.length})
                </span>
              </div>

              {checkedOrderVideos.length === 0 ? (
                <div className="text-xs text-zinc-400 py-8 text-center border border-dashed border-zinc-200 rounded-lg">
                  No videos linked to this order yet.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {checkedOrderVideos.map((vid) => (
                    <div
                      key={vid.id}
                      className="border border-zinc-200 rounded-lg p-2 space-y-1.5 bg-zinc-50/50"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Film className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span className="font-medium text-zinc-800 truncate">
                            {vid.filename}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                            {formatBytes(vid.size_bytes)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSingleVideo(vid.id)}
                          className="text-zinc-400 hover:text-rose-600 p-1 rounded hover:bg-rose-50 transition"
                          title="Delete video"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {vid.notes && (
                        <p className="text-[11px] text-zinc-600">{vid.notes}</p>
                      )}
                      <video
                        controls
                        preload="metadata"
                        src={`${API_BASE}/api/packaging/videos/${vid.id}/stream`}
                        className="w-full max-h-44 rounded bg-black"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= ORDERS TABLE ================= */}
      <div className="bg-white border border-zinc-200/90 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-200 text-[10px] font-mono uppercase text-zinc-500">
                <th className="py-2 px-3 w-10 text-center">Check</th>
                <th className="py-2 px-3">Order ID</th>
                <th className="py-2 px-3">Channel</th>
                <th className="py-2 px-3">SKU / Product</th>
                <th className="py-2 px-3 text-center">Qty</th>
                <th className="py-2 px-3 text-center">Status</th>
                <th className="py-2 px-3 text-center">Linked Videos</th>
                <th className="py-2 px-3 text-right">Quick Resolve / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {visibleOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-8 text-center text-xs text-zinc-400"
                  >
                    {activeTab === "pack"
                      ? "No orders waiting to be packed."
                      : "No return or RTO orders found."}
                  </td>
                </tr>
              ) : (
                visibleOrders.map((order) => {
                  const isChecked = checkedOrderId === order.orderId;
                  const orderVideos = (videosByOrderId[order.orderId] || []).filter(
                    (v) => v.video_type === activeTab
                  );
                  return (
                    <tr
                      key={order.id}
                      onClick={() => handleToggleOrderCheck(order.orderId)}
                      className={`cursor-pointer transition ${
                        isChecked
                          ? "bg-blue-50/60 hover:bg-blue-50"
                          : "hover:bg-zinc-50/80"
                      }`}
                    >
                      <td
                        className="py-2 px-3 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleOrderCheck(order.orderId)}
                          aria-label={`Select order ${order.orderId} to upload video`}
                          className="w-3.5 h-3.5 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-500 cursor-pointer"
                        />
                      </td>

                      <td className="py-2 px-3 font-mono font-semibold text-zinc-900 whitespace-nowrap">
                        <div>{order.orderId}</div>
                        <div className="text-[10px] font-normal text-zinc-400">
                          {order.date}
                        </div>
                      </td>

                      <td className="py-2 px-3 text-xs text-zinc-700">
                        {order.channel}
                      </td>

                      <td className="py-2 px-3 max-w-xs">
                        <div className="font-mono text-[11px] text-zinc-500">
                          {order.sku}
                        </div>
                        <div className="text-zinc-800 truncate" title={order.title}>
                          {order.title}
                        </div>
                      </td>

                      <td className="py-2 px-3 text-center font-mono text-zinc-700">
                        {order.quantity}
                      </td>

                      <td className="py-2 px-3 text-center font-mono text-[10px]">
                        {activeTab === "pack" ? (
                          order.status === "pending" ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-medium">
                              <Clock className="w-2.5 h-2.5" />
                              Pending Pack
                            </span>
                          ) : order.status === "shipped" ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-medium">
                              <Truck className="w-2.5 h-2.5" />
                              Shipped
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              Delivered
                            </span>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            {order.returnDetails?.returnStatus?.replace(/_/g, " ") ||
                              order.status}
                          </span>
                        )}
                      </td>

                      <td className="py-2 px-3 text-center font-mono text-[10px]">
                        {orderVideos.length > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
                            <Film className="w-2.5 h-2.5" />
                            {orderVideos.length} Video{orderVideos.length > 1 ? "s" : ""}
                          </span>
                        ) : (
                          <span className="text-zinc-400">No video</span>
                        )}
                      </td>

                      <td
                        className="py-2 px-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {activeTab === "pack" ? (
                          order.status !== "delivered" ? (
                            <button
                              onClick={() =>
                                handleMarkOrderStatus(order.orderId, "delivered")
                              }
                              className="px-2 py-1 rounded text-[11px] font-medium bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition cursor-pointer"
                            >
                              Mark Delivered
                            </button>
                          ) : (
                            <span className="text-[10px] font-mono text-zinc-400">
                              Delivered
                            </span>
                          )
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() =>
                                handleMarkReturnStatus(order.orderId, "correct_return")
                              }
                              className="px-2 py-1 rounded text-[11px] font-medium bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition cursor-pointer"
                            >
                              Correct Return
                            </button>
                            <button
                              onClick={() =>
                                handleMarkReturnStatus(order.orderId, "return_resolved")
                              }
                              className="px-2 py-1 rounded text-[11px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-800 border border-zinc-200 transition cursor-pointer"
                            >
                              Return Resolved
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
    </div>
  );
};
