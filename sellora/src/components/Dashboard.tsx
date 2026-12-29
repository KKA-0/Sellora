import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  UploadCloud,
  FileSpreadsheet,
  Package,
  TrendingUp,
  Receipt,
  AlertTriangle,
  ArrowUpRight,
  SlidersHorizontal,
  Calendar,
  ShoppingBag,
  RotateCcw,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Command,
  Database,
  CheckCircle2,
  RefreshCw,
  X,
  Settings,
  ArrowLeft,
  Loader2,
  ChevronDown,
  Check,
  Plus,
  Eye,
  EyeOff,
  Video,
} from "lucide-react";
import { WorkspaceSession } from "../types";
import { InventoryView } from "./InventoryView";
import { OrdersView } from "./OrdersView";
import { GstView } from "./GstView";
import { SettingsView } from "./SettingsView";
import { SettlementsView } from "./SettlementsView";
import { PackagingView } from "./PackagingView";
import { OverviewOrdersAnalytics } from "./OverviewOrdersAnalytics";
import { loadOrdersFromStorage } from "../utils/ordersStorage";
import { loadInventoryFromStorage } from "../utils/inventoryStorage";
import { useAppUpdater } from "../utils/updater";

interface DashboardProps {
  session: WorkspaceSession;
  onExitSession: () => void;
}

type DatePreset = "today" | "7d" | "this_month" | "last_month" | "custom";
type MeeshoSyncSection = "orders" | "payments" | "returns" | "inventory";

const API_BASE = "http://127.0.0.1:8000";

const MEESHO_SYNC_OPTIONS: { id: MeeshoSyncSection; label: string; description: string }[] = [
  { id: "orders", label: "Orders", description: "Order list, status & dispatch details" },
  { id: "payments", label: "Payments", description: "Settlements, payouts & deductions" },
  { id: "returns", label: "Returns", description: "RTO & customer return tracking" },
  { id: "inventory", label: "Inventory", description: "Catalog SKUs & system stock counts" },
];

export const Dashboard: React.FC<DashboardProps> = ({ session, onExitSession }) => {
  const { updateInfo, currentVersion } = useAppUpdater();
  const [currentSession, setCurrentSession] = useState<WorkspaceSession>(session);
  const [selectedChannel, setSelectedChannel] = useState<string>("All Channels");
  const [activeNav, setActiveNav] = useState<string>("overview");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sellora_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });

  // Date Filter State
  const [datePreset, setDatePreset] = useState<DatePreset>("this_month");
  const [startDate, setStartDate] = useState<string>("2026-11-01");
  const [endDate, setEndDate] = useState<string>("2026-11-19");
  const [showCustomRange, setShowCustomRange] = useState<boolean>(false);

  // Sync Reminder Banner State
  const [showSyncReminder, setShowSyncReminder] = useState<boolean>(true);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState<boolean>(false);
  const [syncStep, setSyncStep] = useState<"channel" | "meesho_options" | "meesho_login">("channel");
  const [selectedMeeshoSections, setSelectedMeeshoSections] = useState<MeeshoSyncSection[]>([
    "orders",
    "payments",
    "returns",
    "inventory",
  ]);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isAwaitingLogin, setIsAwaitingLogin] = useState<boolean>(false);
  const [activeSyncJobId, setActiveSyncJobId] = useState<string | null>(null);
  const [meeshoUsername, setMeeshoUsername] = useState<string>("");
  const [meeshoPassword, setMeeshoPassword] = useState<string>("");
  const [saveMeeshoCreds, setSaveMeeshoCreds] = useState<boolean>(true);
  const [savedCredsUsername, setSavedCredsUsername] = useState<string | null>(null);
  const [isSubmittingCreds, setIsSubmittingCreds] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [settlementsRefreshToken, setSettlementsRefreshToken] = useState<number>(0);
  const [hideValuations, setHideValuations] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sellora_hide_valuations") === "true";
    } catch {
      return false;
    }
  });
  const toggleHideValuations = () => {
    setHideValuations((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("sellora_hide_valuations", String(next));
      } catch {}
      return next;
    });
  };
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState<boolean>(false);
  const [profiles, setProfiles] = useState<WorkspaceSession[]>(() => {
    try {
      const raw = localStorage.getItem("sellora_profiles");
      const parsed: WorkspaceSession[] = raw ? JSON.parse(raw) : [];
      if (parsed.length > 0) return parsed;
    } catch {
      // ignore
    }
    return [session];
  });
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setIsProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  const gstr1DueInfo = useMemo(() => {
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const dueMonth = todayStart.getDate() > 11 ? todayStart.getMonth() + 1 : todayStart.getMonth();
    const dueDate = new Date(todayStart.getFullYear(), dueMonth, 11);
    const daysRemaining = Math.round(
      (dueDate.getTime() - todayStart.getTime()) / (1000 * 60 * 60 * 24)
    );
    const label = dueDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    const daysLabel =
      daysRemaining === 0
        ? "Due today"
        : `${daysRemaining} ${daysRemaining === 1 ? "day" : "days"} left`;
    return { label, daysRemaining, daysLabel };
  }, []);

  const profileKey = (s: WorkspaceSession) =>
    `${s.mode}:${(s.businessName || "").trim().toLowerCase()}:${(s.email || "").trim().toLowerCase()}`;

  const handleSelectProfile = (profile: WorkspaceSession) => {
    setCurrentSession(profile);
    setIsProfileMenuOpen(false);
    try {
      localStorage.setItem("sellora_session", JSON.stringify(profile));
    } catch {
      // ignore
    }
  };

  const handleSyncData = () => {
    setSyncStep(isAwaitingLogin ? "meesho_login" : "channel");
    setSyncError(null);
    setIsSyncModalOpen(true);
  };

  const toggleMeeshoSection = (section: MeeshoSyncSection) => {
    setSelectedMeeshoSections((prev) =>
      prev.includes(section) ? prev.filter((item) => item !== section) : [...prev, section]
    );
  };

  const fetchSavedMeeshoCreds = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/sync/meesho/credentials`);
      if (!res.ok) return;
      const data = await res.json();
      setSavedCredsUsername(data.has_credentials ? data.username || "Saved" : null);
      if (data.has_credentials && data.username && !meeshoUsername) {
        setMeeshoUsername(data.username);
      }
    } catch {
      // Ignore if API is offline
    }
  };

  const handleClearSavedMeeshoCreds = async () => {
    try {
      await fetch(`${API_BASE}/api/sync/meesho/credentials`, { method: "DELETE" });
      setSavedCredsUsername(null);
    } catch {
      // Ignore
    }
  };

  const handleSelectSyncChannel = (channel: "Meesho" | "Flipkart" | "Amazon") => {
    if (channel === "Meesho") {
      setSyncError(null);
      setSyncStep("meesho_options");
      fetchSavedMeeshoCreds();
      return;
    }
    // TODO: Implement sync data logic later for Flipkart & Amazon
    setIsSyncModalOpen(false);
    setSyncNotice(`${channel} sync logic will be implemented later.`);
  };

  const pollSyncJob = (jobId: string, sections: MeeshoSyncSection[]) => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
    }

    pollTimerRef.current = window.setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE}/api/sync/status/${jobId}`);
        if (!res.ok) return;
        const job = await res.json();

        if (job.status === "awaiting_login") {
          setIsAwaitingLogin(true);
          setSyncNotice(job.current_step || "Meesho login required in browser window.");
          setSyncStep("meesho_login");
          setIsSyncModalOpen(true);
          return;
        }

        if (job.status === "running" || job.status === "queued") {
          setIsAwaitingLogin(false);
          setSyncNotice(job.current_step || "Syncing Meesho in headed browser...");
          return;
        }

        if (pollTimerRef.current !== null) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setIsSyncing(false);
        setIsAwaitingLogin(false);
        setActiveSyncJobId(null);

        if (job.status === "completed") {
          if (sections.length === 0) {
            setSyncNotice("✅ Meesho login verified & session saved.");
            setIsSyncModalOpen(false);
            return;
          }
          const payRes = job.results?.payments;
          if (payRes && Array.isArray(payRes.newly_captured_dates)) {
            const captured = payRes.newly_captured_dates.length;
            const skipped = Array.isArray(payRes.skipped_dates) ? payRes.skipped_dates.length : 0;
            setSyncNotice(
              `✅ Meesho synced (${sections.join(", ")}) — Payments: ${captured} new, ${skipped} cached`
            );
            setSettlementsRefreshToken((t) => t + 1);
          } else {
            setSyncNotice(`✅ Meesho synced (${sections.join(", ")})`);
          }
        } else {
          setSyncNotice(`⚠️ Meesho sync failed: ${job.error || "Unknown error"}`);
        }
      } catch {
        // Keep polling transiently if backend is busy
      }
    }, 1500);
  };

  const handleStartMeeshoSync = async () => {
    if (selectedMeeshoSections.length === 0 || isSyncing) return;

    setSyncError(null);
    setIsSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/api/sync/meesho`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sections: selectedMeeshoSections }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIsSyncing(false);
        setSyncError(data.detail || "Failed to start Meesho sync.");
        return;
      }

      setIsSyncModalOpen(false);
      setSyncNotice(data.current_step || "Launching Meesho headed browser...");
      if (data.job_id) {
        setActiveSyncJobId(data.job_id);
        pollSyncJob(data.job_id, selectedMeeshoSections);
      } else {
        setIsSyncing(false);
      }
    } catch {
      setIsSyncing(false);
      setSyncError("Could not reach API server (http://127.0.0.1:8000). Make sure the backend is running.");
    }
  };

  const handleMeeshoLoginOnly = async () => {
    if (isSyncing) return;
    setSyncError(null);
    setIsSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/api/sync/meesho/login`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIsSyncing(false);
        setSyncError(data.detail || "Failed to open Meesho login browser.");
        return;
      }
      setSyncNotice(data.current_step || "Checking Meesho login status...");
      if (data.job_id) {
        setActiveSyncJobId(data.job_id);
        pollSyncJob(data.job_id, []);
      } else {
        setIsSyncing(false);
      }
    } catch {
      setIsSyncing(false);
      setSyncError("Could not reach API server (http://127.0.0.1:8000). Make sure the backend is running.");
    }
  };

  const handleConfirmMeeshoLogin = async () => {
    if (!activeSyncJobId) return;
    setSyncError(null);
    try {
      const res = await fetch(`${API_BASE}/api/sync/meesho/confirm-login/${activeSyncJobId}`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setSyncError(data.detail || "Could not confirm login.");
      }
    } catch {
      setSyncError("Could not reach API server to confirm login.");
    }
  };

  const handleSubmitMeeshoCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSyncJobId || !meeshoUsername.trim() || !meeshoPassword) return;
    setSyncError(null);
    setIsSubmittingCreds(true);
    try {
      const res = await fetch(`${API_BASE}/api/sync/meesho/submit-login/${activeSyncJobId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: meeshoUsername.trim(),
          password: meeshoPassword,
          save_credentials: saveMeeshoCreds,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncError(data.detail || "Failed to submit credentials.");
        return;
      }
      if (saveMeeshoCreds) {
        setSavedCredsUsername(meeshoUsername.trim());
      }
      setMeeshoPassword("");
    } catch {
      setSyncError("Could not reach API server to submit credentials.");
    } finally {
      setIsSubmittingCreds(false);
    }
  };

  const handleCancelMeeshoSync = async () => {
    if (!activeSyncJobId) {
      setIsSyncModalOpen(false);
      return;
    }
    try {
      await fetch(`${API_BASE}/api/sync/meesho/cancel/${activeSyncJobId}`, { method: "POST" });
    } catch {
      // Ignore network errors on cancel
    }
    setIsAwaitingLogin(false);
    setIsSyncModalOpen(false);
  };

  const toggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("sellora_sidebar_collapsed", String(next));
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  };

  const handleSelectPreset = (preset: DatePreset) => {
    setDatePreset(preset);
    if (preset === "today") {
      setStartDate("2026-11-19");
      setEndDate("2026-11-19");
      setShowCustomRange(false);
    } else if (preset === "7d") {
      setStartDate("2026-11-12");
      setEndDate("2026-11-19");
      setShowCustomRange(false);
    } else if (preset === "this_month") {
      setStartDate("2026-11-01");
      setEndDate("2026-11-19");
      setShowCustomRange(false);
    } else if (preset === "last_month") {
      setStartDate("2026-10-01");
      setEndDate("2026-10-31");
      setShowCustomRange(false);
    } else if (preset === "custom") {
      setShowCustomRange(true);
    }
  };

  // Dynamic calculations based on channel and date preset
  const metrics = useMemo(() => {
    let chMult = 1.0;
    if (selectedChannel === "Amazon") chMult = 0.52;
    else if (selectedChannel === "Flipkart") chMult = 0.33;
    else if (selectedChannel === "Meesho") chMult = 0.15;

    let baseGross = 482450;
    let growth = "+14.2%";

    if (datePreset === "today") {
      baseGross = 18950;
      growth = "+8.5%";
    } else if (datePreset === "7d") {
      baseGross = 124600;
      growth = "+11.3%";
    } else if (datePreset === "this_month") {
      baseGross = 482450;
      growth = "+14.2%";
    } else if (datePreset === "last_month") {
      baseGross = 412800;
      growth = "+9.7%";
    } else if (datePreset === "custom") {
      baseGross = 295400;
      growth = "+12.0%";
    }

    const grossSales = Math.round(baseGross * chMult);
    const marketplaceFees = Math.round(grossSales * 0.235);
    const cogs = Math.round(grossSales * 0.397);
    const netProfit = grossSales - marketplaceFees - cogs;
    const netProfitMargin = grossSales > 0 ? ((netProfit / grossSales) * 100).toFixed(1) : "0";
    const netSettlement = grossSales - marketplaceFees;
    const returnRate = selectedChannel === "Meesho" ? "14.8%" : selectedChannel === "Flipkart" ? "12.4%" : "9.8%";
    const gstLiability = Math.round(grossSales * 0.071);

    return {
      grossSales,
      marketplaceFees,
      cogs,
      netProfit,
      netProfitMargin,
      netSettlement,
      returnRate,
      gstLiability,
      growth
    };
  }, [selectedChannel, datePreset]);

  const overviewOrders = useMemo(() => {
    if (activeNav !== "overview") return [];
    return loadOrdersFromStorage(currentSession.businessName);
  }, [currentSession.businessName, activeNav]);

  const overviewInventory = useMemo(() => {
    if (activeNav !== "overview") return [];
    return loadInventoryFromStorage(currentSession.businessName);
  }, [currentSession.businessName, activeNav]);

  const isOffline = currentSession.mode === "offline";

  return (
    <div className="h-screen w-screen flex flex-col bg-white text-zinc-900 select-none overflow-hidden font-sans">
      {/* ================= 1. NATIVE DESKTOP TITLEBAR / TOOLBAR ================= */}
      <header className="h-10 bg-zinc-50 border-b border-zinc-200/90 px-3 flex items-center justify-between shrink-0 titlebar-drag-region">
        {/* Left Chrome: Window traffic lights, sidebar toggle & workspace selector */}
        <div className="flex items-center space-x-2.5 titlebar-no-drag">
          {/* macOS window controls mock */}
          <div className="flex items-center space-x-1.5 mr-1">
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-300 border border-zinc-400/40 inline-block" />
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-300 border border-zinc-400/40 inline-block" />
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-300 border border-zinc-400/40 inline-block" />
          </div>

          <button
            onClick={toggleSidebar}
            title={isSidebarCollapsed ? "Expand sidebar (⌘B)" : "Collapse sidebar (⌘B)"}
            className="p-1 rounded text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200/60 transition"
          >
            {isSidebarCollapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" />
            )}
          </button>

          <div className="h-3.5 w-px bg-zinc-200" />

          {/* Workspace Profile Dropdown */}
          <div className="relative" ref={profileMenuRef}>
            <button
              type="button"
              onClick={() => setIsProfileMenuOpen((prev) => !prev)}
              className="flex items-center space-x-1.5 text-xs px-1.5 py-1 rounded-md hover:bg-zinc-200/60 transition cursor-pointer"
              title="Switch Store Profile"
            >
              <div className="w-4 h-4 rounded bg-zinc-900 text-white flex items-center justify-center font-bold text-[9px] shrink-0">
                {(currentSession.businessName || "S").charAt(0).toUpperCase()}
              </div>
              <span className="font-semibold text-zinc-800 text-[12px] truncate max-w-[140px]">
                {currentSession.businessName}
              </span>
              {isOffline ? (
                <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Local SQLite
                </span>
              ) : (
                <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                  Cloud Synced
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                  isProfileMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {isProfileMenuOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-60 bg-white border border-zinc-200 rounded-lg shadow-lg z-50 overflow-hidden">
                <div className="px-3 py-1.5 border-b border-zinc-100 bg-zinc-50 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Switch Profile
                </div>
                <div className="max-h-52 overflow-y-auto py-1">
                  {profiles.map((profile) => {
                    const isActiveProfile = profileKey(profile) === profileKey(currentSession);
                    return (
                      <button
                        key={profileKey(profile)}
                        type="button"
                        onClick={() => handleSelectProfile(profile)}
                        className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                          isActiveProfile
                            ? "bg-zinc-100/80 text-zinc-900 font-semibold"
                            : "text-zinc-700 hover:bg-zinc-50"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-5 h-5 rounded bg-zinc-900 text-white flex items-center justify-center font-bold text-[10px] shrink-0">
                            {(profile.businessName || "S").charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate">{profile.businessName}</div>
                            <div className="text-[10px] text-zinc-400 font-mono truncate">
                              {profile.mode === "offline"
                                ? `Local • ${profile.state || "Delhi"}`
                                : profile.email || "Cloud Synced"}
                            </div>
                          </div>
                        </div>
                        {isActiveProfile && (
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="border-t border-zinc-100 p-1.5 bg-zinc-50/70 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      onExitSession();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs font-medium text-zinc-700 hover:bg-zinc-200/60 hover:text-zinc-900 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Add / Switch Profile</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Center: Command Bar / Quick Search */}
        <div className="hidden sm:flex items-center justify-center titlebar-no-drag max-w-sm w-full mx-4">
          <div className="w-full flex items-center bg-white border border-zinc-200/90 rounded-md px-2.5 py-1 text-xs text-zinc-400 shadow-2xs hover:border-zinc-300 cursor-pointer">
            <Search className="w-3.5 h-3.5 mr-2 text-zinc-400" />
            <span className="flex-1 text-[11px] truncate">Search SKUs, Orders, Invoices...</span>
            <kbd className="inline-flex items-center gap-0.5 font-mono text-[9px] bg-zinc-100 text-zinc-500 border border-zinc-200 px-1.5 py-0.2 rounded">
              <Command className="w-2.5 h-2.5" /> K
            </kbd>
          </div>
        </div>

        {/* Right Chrome: Privacy Toggle & Backend Status */}
        <div className="flex items-center space-x-2 titlebar-no-drag text-xs">
          <button
            type="button"
            onClick={toggleHideValuations}
            title={hideValuations ? "Show valuations" : "Hide valuations (Privacy mode)"}
            aria-label={hideValuations ? "Show valuations" : "Hide valuations"}
            className={`flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded border transition cursor-pointer ${
              hideValuations
                ? "bg-zinc-900 text-white border-zinc-900"
                : "bg-white text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 border-zinc-200"
            }`}
          >
            {hideValuations ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">{hideValuations ? "Hidden" : "Privacy"}</span>
          </button>

          <div className="hidden md:flex items-center gap-1.5 text-[11px] text-zinc-500 bg-white border border-zinc-200 px-2 py-0.5 rounded">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>Port 8000 Ready</span>
          </div>
        </div>
      </header>

      {/* ================= SYNC DATA REMINDER BANNER ================= */}
      {showSyncReminder && (
        <div className="bg-amber-50 border-b border-amber-200 px-3 py-1.5 flex items-center justify-between gap-3 shrink-0 text-xs">
          <div className="flex items-center gap-2 text-amber-900 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span className="font-medium truncate">
              Reminder: Sync your marketplace data to keep orders, settlements, and inventory up to date.
            </span>
            {syncNotice && (
              <span className="text-[11px] font-mono text-amber-700 bg-amber-100/80 border border-amber-200 px-1.5 py-0.5 rounded shrink-0">
                {syncNotice}
              </span>
            )}
            {isAwaitingLogin && activeSyncJobId && (
              <button
                onClick={handleConfirmMeeshoLogin}
                className="px-2 py-0.5 rounded text-[11px] font-semibold bg-fuchsia-600 hover:bg-fuchsia-700 text-white transition cursor-pointer shrink-0"
              >
                I&apos;ve Logged In &amp; Save
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={handleSyncData}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 text-white transition cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Sync Data</span>
            </button>
            <button
              onClick={() => setShowSyncReminder(false)}
              title="Dismiss reminder"
              aria-label="Dismiss sync data reminder"
              className="p-0.5 rounded text-amber-700 hover:text-amber-950 hover:bg-amber-200/60 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ================= 2. DESKTOP MAIN WORKBENCH (SPLIT PANE) ================= */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Left Sidebar Navigation */}
        <aside
          className={`${
            isSidebarCollapsed ? "w-14" : "w-52"
          } bg-zinc-50/90 border-r border-zinc-200/90 flex flex-col justify-between shrink-0 transition-all duration-150 ease-in-out select-none`}
        >
          <div className="p-2 space-y-4 overflow-y-auto">
            {/* WORKSPACE NAV */}
            <div>
              {!isSidebarCollapsed && (
                <div className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider px-2 mb-1">
                  Workspace
                </div>
              )}
              <nav className="space-y-0.5">
                {[
                  { id: "overview", label: "Overview", icon: TrendingUp, shortcut: "⌘1" },
                  { id: "inventory", label: "Inventory", icon: Package, shortcut: "⌘2" },
                  { id: "orders", label: "Orders", icon: ShoppingBag, shortcut: "⌘3" },
                  { id: "returns", label: "Returns & RTO", icon: RotateCcw, badge: "4" },
                  { id: "packaging", label: "Packaging", icon: Video, shortcut: "⌘5" },
                  {
                    id: "settings",
                    label: "Settings",
                    icon: Settings,
                    shortcut: "⌘,",
                    badge: updateInfo?.updateAvailable ? "Update" : undefined,
                  }
                ].map((item) => {
                  const Icon = item.icon;
                  const isActive = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveNav(item.id)}
                      title={isSidebarCollapsed ? item.label : undefined}
                      className={`w-full flex items-center rounded-md text-xs font-medium transition ${
                        isSidebarCollapsed
                          ? "justify-center p-2"
                          : "justify-between px-2.5 py-1.5"
                      } ${
                        isActive
                          ? "bg-zinc-900 text-white shadow-2xs font-semibold"
                          : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/60"
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                      </div>
                      {!isSidebarCollapsed && (
                        <div>
                          {item.badge ? (
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                                isActive
                                  ? "bg-white/20 text-white"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {item.badge}
                            </span>
                          ) : (
                            <span
                              className={`text-[10px] font-mono ${
                                isActive ? "text-zinc-400" : "text-zinc-400"
                              }`}
                            >
                              {item.shortcut}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* COMPLIANCE & REPORTS */}
            <div>
              {!isSidebarCollapsed && (
                <div className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider px-2 mb-1">
                  Tax & Audits
                </div>
              )}
              <nav className="space-y-0.5">
                {[
                  { id: "settlements", label: "Settlements", icon: FileSpreadsheet },
                  { id: "gst", label: "GST Portal JSON", icon: Receipt }
                ].map((item) => {
                  const Icon = item.icon;
                  const isActive = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveNav(item.id)}
                      title={isSidebarCollapsed ? item.label : undefined}
                      className={`w-full flex items-center rounded-md text-xs font-medium transition ${
                        isSidebarCollapsed
                          ? "justify-center p-2"
                          : "justify-start gap-2 px-2.5 py-1.5"
                      } ${
                        isActive
                          ? "bg-zinc-900 text-white shadow-2xs font-semibold"
                          : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/60"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* CHANNELS SECTION IN SIDEBAR */}
            {!isSidebarCollapsed && (
              <div>
                <div className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider px-2 mb-1">
                  Channels Filter
                </div>
                <div className="space-y-0.5 px-1">
                  {[
                    "All Channels",
                    ...["Amazon", "Flipkart", "Meesho"].filter((ch) =>
                      (currentSession.channels ?? ["Amazon", "Flipkart", "Meesho"]).includes(ch)
                    ),
                  ].map((ch) => {
                    const isSelected = selectedChannel === ch;
                    return (
                      <button
                        key={ch}
                        onClick={() => setSelectedChannel(ch)}
                        className={`w-full text-left px-2 py-1 rounded text-[11px] font-medium flex items-center justify-between transition ${
                          isSelected
                            ? "bg-zinc-200/80 text-zinc-900 font-semibold"
                            : "text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              ch === "Amazon"
                                ? "bg-amber-500"
                                : ch === "Flipkart"
                                ? "bg-blue-500"
                                : ch === "Meesho"
                                ? "bg-fuchsia-500"
                                : "bg-emerald-500"
                            }`}
                          />
                          <span>{ch}</span>
                        </div>
                        {isSelected && <CheckCircle2 className="w-3 h-3 text-zinc-700" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Sidebar Footer Widget */}
          <div className="p-2 border-t border-zinc-200/80">
            {!isSidebarCollapsed ? (
              <div className="bg-white border border-zinc-200/80 rounded-md p-2 space-y-1 text-xs">
                <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-800">
                  <span className="flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-zinc-400" />
                    GSTR-1 Due
                  </span>
                  <span className="font-mono text-zinc-500">{gstr1DueInfo.label}</span>
                </div>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-zinc-400 truncate">
                    State: {currentSession.state || "Delhi"}
                  </span>
                  <span
                    className={`font-medium shrink-0 ml-1 ${
                      gstr1DueInfo.daysRemaining <= 3 ? "text-amber-600" : "text-emerald-600"
                    }`}
                  >
                    {gstr1DueInfo.daysLabel}
                  </span>
                </div>
              </div>
            ) : (
              <div
                title={`GSTR-1 Due ${gstr1DueInfo.label} (${gstr1DueInfo.daysLabel})`}
                className="w-full flex justify-center py-1 text-zinc-400"
              >
                <Calendar className="w-4 h-4" />
              </div>
            )}
          </div>
        </aside>

        {/* Right Content Viewport (Full Bleed Desktop Pane) */}
        <main className="flex-1 flex flex-col bg-white overflow-hidden min-w-0">
          {/* Top Contextual Tool Bar */}
          <div className="h-10 bg-white border-b border-zinc-200/80 px-4 flex items-center justify-between shrink-0">
            <div className="flex items-center space-x-2 text-xs">
              <span className="text-zinc-400">Workspace</span>
              <span className="text-zinc-300">/</span>
              <span className="font-semibold text-zinc-800 capitalize">
                {activeNav === "gst" ? "GST Portal JSON" : activeNav === "settings" ? "Settings" : activeNav}
              </span>
              <span className="text-zinc-300">•</span>
              <span className="font-mono text-[11px] text-zinc-500">
                Channel: {selectedChannel}
              </span>
            </div>

            {/* Date Filters inside Toolbar */}
            {activeNav === "overview" && (
              <div className="flex items-center space-x-2">
                <div className="flex items-center bg-zinc-100 p-0.5 rounded border border-zinc-200 text-xs">
                  {[
                    { id: "today" as const, label: "Today" },
                    { id: "7d" as const, label: "7D" },
                    { id: "this_month" as const, label: "This Month" },
                    { id: "last_month" as const, label: "Last Month" },
                    { id: "custom" as const, label: "Custom" }
                  ].map((p) => (
                    <button
                      key={p.id}
                      onClick={() => handleSelectPreset(p.id)}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition ${
                        datePreset === p.id
                          ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                          : "text-zinc-500 hover:text-zinc-800"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                {showCustomRange ? (
                  <div className="flex items-center gap-1.5 text-xs font-mono">
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="bg-zinc-50 border border-zinc-200 rounded px-1.5 py-0.5 text-[11px] text-zinc-800 focus:outline-none"
                    />
                    <span className="text-zinc-400">-</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="bg-zinc-50 border border-zinc-200 rounded px-1.5 py-0.5 text-[11px] text-zinc-800 focus:outline-none"
                    />
                  </div>
                ) : (
                  <span className="text-[11px] font-mono text-zinc-400 bg-zinc-50 border border-zinc-200/60 px-2 py-0.5 rounded">
                    {startDate} &rarr; {endDate}
                  </span>
                )}

                <button
                  onClick={handleSyncData}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold bg-zinc-900 hover:bg-zinc-800 text-white shadow-2xs transition cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Sync Data</span>
                </button>
              </div>
            )}
          </div>

          {/* Scrollable View Area */}
          <div className={`flex-1 overflow-y-auto ${activeNav === "settings" ? "p-0" : "p-4 sm:p-5"}`}>
            {activeNav === "inventory" ? (
              <InventoryView session={currentSession} hideValuations={hideValuations} />
            ) : activeNav === "orders" ? (
              <OrdersView session={currentSession} initialTab="orders" />
            ) : activeNav === "returns" ? (
              <OrdersView session={currentSession} initialTab="returns" />
            ) : activeNav === "packaging" ? (
              <PackagingView session={currentSession} />
            ) : activeNav === "gst" ? (
              <GstView session={currentSession} />
            ) : activeNav === "settlements" ? (
              <SettlementsView
                session={currentSession}
                refreshToken={settlementsRefreshToken}
                selectedChannel={selectedChannel}
                onSelectChannel={setSelectedChannel}
                hideValuations={hideValuations}
                onTriggerMeeshoSync={() => {
                  setSelectedMeeshoSections(["payments"]);
                  setSyncStep("meesho_options");
                  setSyncError(null);
                  setIsSyncModalOpen(true);
                }}
              />
            ) : activeNav === "settings" ? (
              <SettingsView
                session={currentSession}
                onExitSession={onExitSession}
                onUpdateSession={(updated) => {
                  const oldKey = profileKey(currentSession);
                  setCurrentSession(updated);
                  if (
                    selectedChannel !== "All Channels" &&
                    !(updated.channels ?? []).includes(selectedChannel)
                  ) {
                    setSelectedChannel("All Channels");
                  }
                  setProfiles((prev) => {
                    const next = prev.map((p) => (profileKey(p) === oldKey ? updated : p));
                    try {
                      localStorage.setItem("sellora_profiles", JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                  try { localStorage.setItem("sellora_session", JSON.stringify(updated)); } catch {}
                }}
              />
            ) : (
              /* ================= OVERVIEW WORKBENCH ================= */
              <div className="space-y-4 max-w-full">
                {!showSyncReminder && syncNotice && (
                  <div className="bg-zinc-50 border border-zinc-200/90 rounded-md px-3 py-1.5 flex items-center justify-between text-xs text-zinc-700">
                    <span className="font-mono text-[11px]">{syncNotice}</span>
                    <button
                      onClick={() => setSyncNotice(null)}
                      aria-label="Dismiss sync notice"
                      className="p-0.5 rounded text-zinc-400 hover:text-zinc-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {/* 1. HERO NET PROFIT DESKTOP PANEL */}
                <div className="bg-white border border-zinc-200/90 rounded-lg p-4 shadow-2xs">
                  <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider font-mono">
                          P&L Realization
                        </span>
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <ArrowUpRight className="w-2.5 h-2.5" />
                          <span>{metrics.growth}</span>
                        </span>
                      </div>

                      <div className="flex items-baseline gap-2.5 mt-1">
                        <div className="text-2xl sm:text-3xl font-bold font-mono tracking-tight text-zinc-900">
                          {hideValuations ? "₹ ••••••" : `₹ ${metrics.netProfit.toLocaleString("en-IN")}`}
                        </div>
                        <div className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded font-mono">
                          {metrics.netProfitMargin}% Net Margin
                        </div>
                      </div>

                      <p className="text-[11px] text-zinc-500 mt-1">
                        In-pocket realized margin after marketplace commissions, courier freight & product cost.
                      </p>
                    </div>

                    {/* Desktop Formula Breakdown Grid */}
                    <div className="w-full lg:w-auto grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-zinc-50 border border-zinc-200/80 rounded-md p-2.5 text-xs font-mono">
                      <div className="border-r border-zinc-200/60 pr-2">
                        <div className="text-[10px] text-zinc-400 uppercase">Gross Sales</div>
                        <div className="font-semibold text-zinc-900 mt-0.5 text-xs">
                          {hideValuations ? "₹ ••••••" : `₹ ${metrics.grossSales.toLocaleString("en-IN")}`}
                        </div>
                        <div className="text-[9px] text-zinc-400 mt-0.5">100% Revenue</div>
                      </div>

                      <div className="border-r border-zinc-200/60 pr-2">
                        <div className="text-[10px] text-rose-500 uppercase">Platform & Shipping</div>
                        <div className="font-semibold text-rose-600 mt-0.5 text-xs">
                          {hideValuations ? "₹ ••••••" : `- ₹ ${metrics.marketplaceFees.toLocaleString("en-IN")}`}
                        </div>
                        <div className="text-[9px] text-zinc-400 mt-0.5">~23.5% Fees</div>
                      </div>

                      <div className="border-r border-zinc-200/60 pr-2">
                        <div className="text-[10px] text-amber-600 uppercase">Product COGS</div>
                        <div className="font-semibold text-amber-700 mt-0.5 text-xs">
                          {hideValuations ? "₹ ••••••" : `- ₹ ${metrics.cogs.toLocaleString("en-IN")}`}
                        </div>
                        <div className="text-[9px] text-zinc-400 mt-0.5">Purchase cost</div>
                      </div>

                      <div>
                        <div className="text-[10px] text-emerald-600 uppercase font-bold">Net Profit</div>
                        <div className="font-bold text-emerald-700 mt-0.5 text-xs">
                          {hideValuations ? "₹ ••••••" : `= ₹ ${metrics.netProfit.toLocaleString("en-IN")}`}
                        </div>
                        <div className="text-[9px] text-emerald-600 mt-0.5">In-Hand</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. DENSE METRICS TILES */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-white border border-zinc-200/90 p-3 rounded-lg shadow-2xs">
                    <div className="text-[11px] text-zinc-400 font-medium">Gross Sales Volume</div>
                    <div className="text-lg font-bold font-mono text-zinc-900 mt-1">
                      {hideValuations ? "₹ ••••••" : `₹ ${metrics.grossSales.toLocaleString("en-IN")}`}
                    </div>
                    <div className="text-[10px] text-emerald-600 font-medium mt-0.5 flex items-center gap-0.5">
                      <ArrowUpRight className="w-2.5 h-2.5" />
                      <span>{metrics.growth} vs prev period</span>
                    </div>
                  </div>

                  <div className="bg-white border border-zinc-200/90 p-3 rounded-lg shadow-2xs">
                    <div className="text-[11px] text-zinc-400 font-medium">Net Settlement Receivable</div>
                    <div className="text-lg font-bold font-mono text-zinc-900 mt-1">
                      {hideValuations ? "₹ ••••••" : `₹ ${metrics.netSettlement.toLocaleString("en-IN")}`}
                    </div>
                    <div className="text-[10px] text-zinc-400 mt-0.5 font-mono">
                      Post platform deduction
                    </div>
                  </div>

                  <div
                    onClick={() => setActiveNav("returns")}
                    className="bg-white border border-zinc-200/90 hover:border-zinc-300 p-3 rounded-lg shadow-2xs cursor-pointer transition"
                  >
                    <div className="text-[11px] text-zinc-400 font-medium">Return & RTO Rate</div>
                    <div className="text-lg font-bold font-mono text-zinc-900 mt-1">
                      {metrics.returnRate}
                    </div>
                    <div className="text-[10px] text-amber-600 font-medium mt-0.5 flex items-center gap-1">
                      <AlertTriangle className="w-2.5 h-2.5" />
                      <span>42 units pending check &rarr;</span>
                    </div>
                  </div>

                  <div className="bg-white border border-zinc-200/90 p-3 rounded-lg shadow-2xs">
                    <div className="text-[11px] text-zinc-400 font-medium">Net GST Output Liability</div>
                    <div className="text-lg font-bold font-mono text-zinc-900 mt-1">
                      {hideValuations ? "₹ ••••••" : `₹ ${metrics.gstLiability.toLocaleString("en-IN")}`}
                    </div>
                    <div className="text-[10px] text-zinc-400 mt-0.5 font-mono">
                      GSTR-1 JSON Ready
                    </div>
                  </div>
                </div>

                {/* 3. ORDERS, RETURNS & CATEGORY ANALYTICS */}
                <OverviewOrdersAnalytics
                  orders={overviewOrders}
                  inventory={overviewInventory}
                  selectedChannel={selectedChannel}
                  startDate={startDate}
                  endDate={endDate}
                  hideValuations={hideValuations}
                  onOpenOrders={() => setActiveNav("orders")}
                  onOpenReturns={() => setActiveNav("returns")}
                />

                {/* 4. DESKTOP ACTION TILES */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  {/* Action 1 */}
                  <div className="bg-white border border-zinc-200/90 p-3.5 rounded-lg shadow-2xs flex flex-col justify-between space-y-2.5">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                        <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-500" />
                        <span>Reconcile Settlements</span>
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1 leading-snug">
                        Ingest Amazon MTR, Flipkart Settlement, or Meesho payment sheet to audit deductions.
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveNav("settlements")}
                      className="w-full py-1.5 px-2.5 text-xs font-medium rounded bg-zinc-900 hover:bg-zinc-800 text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <UploadCloud className="w-3 h-3" />
                      <span>View Meesho Settlements</span>
                    </button>
                  </div>

                  {/* Action 2 */}
                  <div className="bg-white border border-zinc-200/90 p-3.5 rounded-lg shadow-2xs flex flex-col justify-between space-y-2.5">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-500" />
                        <span>Fee & Weight Dispute Audit</span>
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1 leading-snug">
                        Flag wrong courier weight tier charges and missing returned SKU reimbursements.
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveNav("returns")}
                      className="w-full py-1.5 px-2.5 text-xs font-medium rounded bg-white border border-zinc-200 hover:bg-zinc-50 text-zinc-800 flex items-center justify-center gap-1.5 transition"
                    >
                      <span>Inspect Claims & Disputes</span>
                    </button>
                  </div>

                  {/* Action 3 */}
                  <div className="bg-white border border-zinc-200/90 p-3.5 rounded-lg shadow-2xs flex flex-col justify-between space-y-2.5">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                        <Receipt className="w-3.5 h-3.5 text-zinc-500" />
                        <span>GSTR-1 Portal Payload</span>
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1 leading-snug">
                        Format e-commerce B2C sales & credit notes directly into government portal JSON.
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveNav("gst")}
                      className="w-full py-1.5 px-2.5 text-xs font-medium rounded bg-white border border-zinc-200 hover:bg-zinc-50 text-zinc-800 flex items-center justify-center gap-1.5 transition"
                    >
                      <span>Generate GSTR-1 JSON</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* ================= 3. NATIVE DESKTOP STATUS BAR ================= */}
      <footer className="h-6 bg-zinc-50 border-t border-zinc-200/90 px-3 flex items-center justify-between text-[11px] font-mono text-zinc-500 shrink-0 select-none">
        <div className="flex items-center space-x-3">
          <span className="flex items-center gap-1">
            <Database className="w-3 h-3 text-emerald-600" />
            <span>SQLite: ~/.sellora/store.db</span>
          </span>
          <span className="text-zinc-300">|</span>
          <span className="text-zinc-500">FastAPI Port: 8000 (Active)</span>
        </div>

        <div className="flex items-center space-x-3">
          <span>Channel Sync: Active</span>
          <span className="text-zinc-300">|</span>
          <span className="text-zinc-400">Sellora Native v{currentVersion}</span>
        </div>
      </footer>

      {/* ================= 4. SYNC CHANNEL SELECTOR MODAL ================= */}
      {isSyncModalOpen && (
        <div
          onClick={() => setIsSyncModalOpen(false)}
          className="fixed inset-0 z-50 bg-zinc-900/30 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs bg-white border border-zinc-200 rounded-lg shadow-lg overflow-hidden"
          >
            <div className="px-3.5 py-2.5 border-b border-zinc-200/80 flex items-center justify-between bg-zinc-50">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                {syncStep === "meesho_options" && (
                  <button
                    onClick={() => {
                      setSyncStep("channel");
                      setSyncError(null);
                    }}
                    aria-label="Back to channel list"
                    className="p-0.5 mr-0.5 rounded text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200/60 transition cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                )}
                <RefreshCw className="w-3.5 h-3.5 text-zinc-600" />
                <span>
                  {syncStep === "meesho_options"
                    ? "Meesho Sync Options"
                    : syncStep === "meesho_login"
                      ? "Meesho Login Required"
                      : "Sync Marketplace Data"}
                </span>
              </div>
              <button
                onClick={() => setIsSyncModalOpen(false)}
                aria-label="Close sync modal"
                className="p-0.5 rounded text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200/60 transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {syncStep === "channel" ? (
              <div className="p-3 space-y-2">
                <p className="text-[11px] text-zinc-500">
                  Select a marketplace channel to sync:
                </p>
                <div className="space-y-1.5">
                  {(
                    [
                      { name: "Meesho", dotClass: "bg-fuchsia-500" },
                      { name: "Flipkart", dotClass: "bg-blue-500" },
                      { name: "Amazon", dotClass: "bg-amber-500" }
                    ] as const
                  ).map((ch) => (
                    <button
                      key={ch.name}
                      onClick={() => handleSelectSyncChannel(ch.name)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 hover:border-zinc-300 text-xs font-medium text-zinc-800 transition cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${ch.dotClass}`} />
                        <span>{ch.name}</span>
                      </span>
                      <span className="text-[11px] text-zinc-400">Select</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : syncStep === "meesho_login" ? (
              <div className="p-3 space-y-3">
                <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 space-y-1">
                  <p className="font-semibold">You are not logged in to Meesho Supplier Panel.</p>
                  <p className="text-amber-800">
                    Enter your Meesho credentials below to log in &amp; save them, or sign in directly inside the Chrome window.
                  </p>
                </div>

                <form onSubmit={handleSubmitMeeshoCredentials} className="space-y-2">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-700 mb-1">
                      Meesho Email or Phone
                    </label>
                    <input
                      type="text"
                      value={meeshoUsername}
                      onChange={(e) => setMeeshoUsername(e.target.value)}
                      placeholder="seller@example.com or 9876543210"
                      className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-fuchsia-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-700 mb-1">
                      Password
                    </label>
                    <input
                      type="password"
                      value={meeshoPassword}
                      onChange={(e) => setMeeshoPassword(e.target.value)}
                      placeholder="Enter Meesho password"
                      className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-fuchsia-400"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveMeeshoCreds}
                      onChange={(e) => setSaveMeeshoCreds(e.target.checked)}
                      className="accent-fuchsia-600 rounded cursor-pointer"
                    />
                    <span>Save credentials locally for future auto-login</span>
                  </label>
                  <button
                    type="submit"
                    disabled={isSubmittingCreds || !meeshoUsername.trim() || !meeshoPassword}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-fuchsia-600 hover:bg-fuchsia-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold transition cursor-pointer"
                  >
                    {isSubmittingCreds ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Logging in...</span>
                      </>
                    ) : (
                      <span>Login &amp; Save Creds</span>
                    )}
                  </button>
                </form>

                {syncNotice && (
                  <p className="text-[11px] text-zinc-600 bg-zinc-50 border border-zinc-200 rounded px-2 py-1.5">
                    {syncNotice}
                  </p>
                )}

                {syncError && (
                  <p className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 rounded px-2 py-1.5">
                    {syncError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={handleCancelMeeshoSync}
                    className="px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs font-medium text-zinc-600 hover:bg-zinc-50 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmMeeshoLogin}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-fuchsia-200 bg-fuchsia-50 hover:bg-fuchsia-100 text-fuchsia-700 text-[11px] font-semibold transition cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>I&apos;ve Logged In Manually</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] text-zinc-500">
                    Choose what data to scrape in headed browser:
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedMeeshoSections(
                        selectedMeeshoSections.length === MEESHO_SYNC_OPTIONS.length
                          ? []
                          : MEESHO_SYNC_OPTIONS.map((opt) => opt.id)
                      )
                    }
                    className="text-[11px] font-medium text-fuchsia-600 hover:text-fuchsia-700 cursor-pointer"
                  >
                    {selectedMeeshoSections.length === MEESHO_SYNC_OPTIONS.length
                      ? "Clear all"
                      : "Select all"}
                  </button>
                </div>

                <div className="space-y-1.5">
                  {MEESHO_SYNC_OPTIONS.map((opt) => {
                    const checked = selectedMeeshoSections.includes(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-start gap-2.5 px-2.5 py-2 rounded-md border text-xs transition cursor-pointer ${
                          checked
                            ? "border-fuchsia-300 bg-fuchsia-50/50 text-zinc-900"
                            : "border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMeeshoSection(opt.id)}
                          className="mt-0.5 accent-fuchsia-600 rounded cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="font-medium leading-tight">{opt.label}</div>
                          <div className="text-[10px] text-zinc-500 mt-0.5">{opt.description}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {savedCredsUsername && (
                  <div className="flex items-center justify-between text-[11px] bg-emerald-50 border border-emerald-200 text-emerald-800 rounded px-2 py-1">
                    <span className="truncate">Saved creds: {savedCredsUsername}</span>
                    <button
                      type="button"
                      onClick={handleClearSavedMeeshoCreds}
                      className="text-emerald-700 hover:text-emerald-950 font-medium underline ml-2 cursor-pointer shrink-0"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {syncError && (
                  <p className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 rounded px-2 py-1.5">
                    {syncError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={handleMeeshoLoginOnly}
                    className="px-2 py-1.5 rounded-md border border-zinc-200 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 transition cursor-pointer"
                  >
                    Login &amp; Save
                  </button>
                  <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsSyncModalOpen(false)}
                    className="px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs font-medium text-zinc-600 hover:bg-zinc-50 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={selectedMeeshoSections.length === 0 || isSyncing}
                    onClick={handleStartMeeshoSync}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-fuchsia-600 hover:bg-fuchsia-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold transition cursor-pointer"
                  >
                    {isSyncing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Starting...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Sync Now ({selectedMeeshoSections.length})</span>
                      </>
                    )}
                  </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
