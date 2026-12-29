import React, { useMemo, useState } from "react";
import {
  HardDrive,
  Cloud,
  ShieldCheck,
  Check,
  Store,
  Layers,
  ArrowRight,
  Database,
  Lock,
  Mail,
  Building2,
  FolderOpen,
  Plus,
  Search,
  Trash2,
  Eye,
  EyeOff,
  AlertCircle,
  Hash,
  X
} from "lucide-react";
import { WorkspaceSession } from "../types";
import { useAppUpdater } from "../utils/updater";

interface AuthGatewayProps {
  onStartSession: (session: WorkspaceSession) => void;
}

type GatewayTab = "workspaces" | "offline" | "cloud";

const PROFILES_STORAGE_KEY = "sellora_profiles";

const GST_STATES = [
  { name: "Andhra Pradesh", code: "37" },
  { name: "Assam", code: "18" },
  { name: "Bihar", code: "10" },
  { name: "Chhattisgarh", code: "22" },
  { name: "Delhi", code: "07" },
  { name: "Goa", code: "30" },
  { name: "Gujarat", code: "24" },
  { name: "Haryana", code: "06" },
  { name: "Himachal Pradesh", code: "02" },
  { name: "Jharkhand", code: "20" },
  { name: "Karnataka", code: "29" },
  { name: "Kerala", code: "32" },
  { name: "Madhya Pradesh", code: "23" },
  { name: "Maharashtra", code: "27" },
  { name: "Odisha", code: "21" },
  { name: "Punjab", code: "03" },
  { name: "Rajasthan", code: "08" },
  { name: "Tamil Nadu", code: "33" },
  { name: "Telangana", code: "36" },
  { name: "Uttar Pradesh", code: "09" },
  { name: "Uttarakhand", code: "05" },
  { name: "West Bengal", code: "19" }
];

const ALL_CHANNELS = ["Amazon", "Flipkart", "Meesho"] as const;

const CHANNEL_BADGE_STYLES: Record<string, string> = {
  Amazon: "bg-amber-50 text-amber-700 border-amber-200/80",
  Flipkart: "bg-blue-50 text-blue-700 border-blue-200/80",
  Meesho: "bg-pink-50 text-pink-700 border-pink-200/80"
};

function profileKey(s: WorkspaceSession): string {
  return `${s.mode}:${(s.businessName || "").trim().toLowerCase()}:${(s.email || "").trim().toLowerCase()}`;
}

function loadSavedWorkspaces(): WorkspaceSession[] {
  try {
    const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const valid: WorkspaceSession[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        "businessName" in item &&
        typeof item.businessName === "string" &&
        item.businessName.trim().length > 0 &&
        "mode" in item &&
        (item.mode === "offline" || item.mode === "cloud")
      ) {
        const ws: WorkspaceSession = {
          mode: item.mode,
          businessName: item.businessName.trim(),
          email: "email" in item && typeof item.email === "string" ? item.email : undefined,
          gstin: "gstin" in item && typeof item.gstin === "string" ? item.gstin : undefined,
          state: "state" in item && typeof item.state === "string" ? item.state : undefined,
          channels:
            "channels" in item && Array.isArray(item.channels)
              ? item.channels.filter((c: unknown): c is string => typeof c === "string")
              : [...ALL_CHANNELS]
        };
        const key = profileKey(ws);
        if (!seen.has(key)) {
          seen.add(key);
          valid.push(ws);
        }
      }
    }
    return valid;
  } catch {
    return [];
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "W";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export const AuthGateway: React.FC<AuthGatewayProps> = ({ onStartSession }) => {
  const { currentVersion } = useAppUpdater();

  const [workspaces, setWorkspaces] = useState<WorkspaceSession[]>(() => loadSavedWorkspaces());
  const [activeTab, setActiveTab] = useState<GatewayTab>(() =>
    loadSavedWorkspaces().length > 0 ? "workspaces" : "offline"
  );
  const [cloudSubTab, setCloudSubTab] = useState<"signin" | "signup">("signin");

  // Workspace list controls
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Offline form
  const [offlineStoreName, setOfflineStoreName] = useState("");
  const [offlineGstin, setOfflineGstin] = useState("");
  const [selectedChannels, setSelectedChannels] = useState<string[]>([...ALL_CHANNELS]);
  const [selectedState, setSelectedState] = useState("Delhi");

  // Cloud form
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [gstin, setGstin] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const filteredWorkspaces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter((ws) => {
      const haystack = [
        ws.businessName,
        ws.email || "",
        ws.state || "",
        ws.gstin || "",
        ws.mode,
        ...ws.channels
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [workspaces, searchQuery]);

  const duplicateLocalWorkspace = useMemo(() => {
    const trimmed = offlineStoreName.trim().toLowerCase();
    if (!trimmed) return null;
    return (
      workspaces.find(
        (ws) => ws.mode === "offline" && ws.businessName.trim().toLowerCase() === trimmed
      ) || null
    );
  }, [offlineStoreName, workspaces]);

  const switchTab = (tab: GatewayTab) => {
    setActiveTab(tab);
    setErrorMsg("");
    setConfirmDeleteKey(null);
  };

  const toggleChannel = (channel: string) => {
    setSelectedChannels((prev) =>
      prev.includes(channel) ? prev.filter((c) => c !== channel) : [...prev, channel]
    );
  };

  const handleOpenWorkspace = (ws: WorkspaceSession) => {
    setErrorMsg("");
    onStartSession(ws);
  };

  const handleDeleteWorkspace = (key: string) => {
    setWorkspaces((prev) => {
      const next = prev.filter((ws) => profileKey(ws) !== key);
      try {
        localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    setConfirmDeleteKey(null);
  };

  const handleStartOffline = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = offlineStoreName.trim();
    if (!trimmedName) {
      setErrorMsg("Please enter a workspace name.");
      return;
    }
    const cleanGstin = offlineGstin.trim().toUpperCase();
    if (cleanGstin && cleanGstin.length !== 15) {
      setErrorMsg("GSTIN must be 15 characters long (or leave it blank).");
      return;
    }
    if (selectedChannels.length === 0) {
      setErrorMsg("Select at least one sales channel to continue.");
      return;
    }
    setErrorMsg("");
    onStartSession({
      mode: "offline",
      businessName: trimmedName,
      state: selectedState,
      gstin: cleanGstin || undefined,
      channels: selectedChannels
    });
  };

  const handleCloudSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg("Please enter your email and password.");
      return;
    }
    if (cloudSubTab === "signup") {
      if (!businessName.trim()) {
        setErrorMsg("Please enter your firm or business name.");
        return;
      }
      const cleanGstin = gstin.trim().toUpperCase();
      if (cleanGstin && cleanGstin.length !== 15) {
        setErrorMsg("GSTIN must be 15 characters long (or leave it blank).");
        return;
      }
    }
    setErrorMsg("");
    onStartSession({
      mode: "cloud",
      email: trimmedEmail,
      businessName: businessName.trim() || trimmedEmail.split("@")[0],
      gstin: gstin.trim().toUpperCase() || undefined,
      channels: [...ALL_CHANNELS]
    });
  };

  return (
    <div className="relative h-screen w-screen bg-gradient-to-b from-zinc-50 via-zinc-50 to-zinc-100 text-zinc-900 flex flex-col justify-center items-center p-4 sm:p-6 select-none overflow-hidden font-sans">
      {/* Subtle ambient glow matching BackendLoadingScreen */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[560px] h-[320px] rounded-full bg-zinc-200/45 blur-3xl" />
      </div>

      {/* Main Setup Card */}
      <div className="relative w-full max-w-[860px] max-h-[calc(100vh-2.5rem)] bg-white border border-zinc-200/90 rounded-2xl shadow-xl shadow-zinc-900/[0.06] flex flex-col sm:flex-row overflow-hidden">
        {/* Left Navigation Rail */}
        <aside className="w-full sm:w-[250px] shrink-0 bg-zinc-50/90 border-b sm:border-b-0 sm:border-r border-zinc-200/80 p-5 flex flex-col justify-between gap-5">
          <div className="space-y-6">
            {/* Brand Header */}
            <div className="flex items-center gap-3 px-1">
              <div className="w-9 h-9 rounded-xl bg-zinc-900 text-white shadow-sm shadow-zinc-900/20 flex items-center justify-center shrink-0">
                <span className="text-sm font-bold tracking-tight">S</span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold tracking-tight text-zinc-900">
                    Sellora
                  </span>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-200/70 text-zinc-600">
                    v{currentVersion}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 truncate">Seller Operations Hub</p>
              </div>
            </div>

            {/* Navigation Items */}
            <nav className="space-y-1">
              <div className="text-[10px] font-semibold tracking-wider uppercase text-zinc-400 px-2.5 pb-1">
                Workspace
              </div>

              <button
                type="button"
                onClick={() => switchTab("workspaces")}
                className={`w-full text-left px-3 py-2.5 rounded-xl text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                  activeTab === "workspaces"
                    ? "bg-white text-zinc-900 border border-zinc-200/90 shadow-xs font-semibold"
                    : "text-zinc-600 border border-transparent hover:text-zinc-900 hover:bg-zinc-200/50 font-medium"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <FolderOpen
                    className={`w-4 h-4 shrink-0 ${
                      activeTab === "workspaces" ? "text-zinc-900" : "text-zinc-400"
                    }`}
                  />
                  <span className="truncate">Workspaces</span>
                </span>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums ${
                    activeTab === "workspaces"
                      ? "bg-zinc-900 text-white"
                      : "bg-zinc-200/80 text-zinc-600"
                  }`}
                >
                  {workspaces.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => switchTab("offline")}
                className={`w-full text-left px-3 py-2.5 rounded-xl text-xs flex items-center gap-2.5 transition cursor-pointer ${
                  activeTab === "offline"
                    ? "bg-white text-zinc-900 border border-zinc-200/90 shadow-xs font-semibold"
                    : "text-zinc-600 border border-transparent hover:text-zinc-900 hover:bg-zinc-200/50 font-medium"
                }`}
              >
                <HardDrive
                  className={`w-4 h-4 shrink-0 ${
                    activeTab === "offline" ? "text-emerald-600" : "text-zinc-400"
                  }`}
                />
                <div className="min-w-0">
                  <div className="truncate">New Local</div>
                  <div className="text-[10px] text-zinc-400 font-normal truncate">
                    Private SQLite DB
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => switchTab("cloud")}
                className={`w-full text-left px-3 py-2.5 rounded-xl text-xs flex items-center gap-2.5 transition cursor-pointer ${
                  activeTab === "cloud"
                    ? "bg-white text-zinc-900 border border-zinc-200/90 shadow-xs font-semibold"
                    : "text-zinc-600 border border-transparent hover:text-zinc-900 hover:bg-zinc-200/50 font-medium"
                }`}
              >
                <Cloud
                  className={`w-4 h-4 shrink-0 ${
                    activeTab === "cloud" ? "text-blue-600" : "text-zinc-400"
                  }`}
                />
                <div className="min-w-0">
                  <div className="truncate">Cloud Account</div>
                  <div className="text-[10px] text-zinc-400 font-normal truncate">
                    Sign in or sign up
                  </div>
                </div>
              </button>
            </nav>
          </div>

          {/* System Status Card */}
          <div className="hidden sm:block p-3 bg-white border border-zinc-200/80 rounded-xl space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-800">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Local-First Engine</span>
            </div>
            <p className="text-[10px] text-zinc-400 leading-relaxed">
              Your workspaces are saved locally on this device for instant launch and GST compliance exports.
            </p>
          </div>
        </aside>

        {/* Right Main Content Pane */}
        <main className="flex-1 min-w-0 flex flex-col min-h-[480px] max-h-[calc(100vh-2.5rem)]">
          <div className="flex-1 overflow-y-auto p-6 sm:p-7 flex flex-col">
            {errorMsg && (
              <div className="mb-4 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2 shrink-0">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* ================= AVAILABLE WORKSPACES ================= */}
            {activeTab === "workspaces" && (
              <div className="flex-1 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-zinc-900 tracking-tight">
                      Available Workspaces
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {workspaces.length > 0
                        ? "Select a workspace to launch right where you left off."
                        : "Create a local workspace or connect a cloud account to get started."}
                    </p>
                  </div>
                  {workspaces.length > 0 && (
                    <button
                      type="button"
                      onClick={() => switchTab("offline")}
                      className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New</span>
                    </button>
                  )}
                </div>

                {/* Search bar when more than 3 workspaces exist */}
                {workspaces.length > 3 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter by name, state, GSTIN, or channel..."
                      className="w-full bg-zinc-50 border border-zinc-200 rounded-lg pl-8 pr-8 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900 transition"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {workspaces.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4 border border-dashed border-zinc-200 rounded-xl bg-zinc-50/60">
                    <div className="w-11 h-11 rounded-xl bg-white border border-zinc-200 shadow-2xs flex items-center justify-center mb-3">
                      <Store className="w-5 h-5 text-zinc-400" />
                    </div>
                    <h3 className="text-sm font-semibold text-zinc-800">
                      No saved workspaces yet
                    </h3>
                    <p className="text-xs text-zinc-500 mt-1 max-w-[280px]">
                      Set up your first retail store locally or sign in to your cloud account.
                    </p>
                    <div className="mt-5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => switchTab("offline")}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 transition cursor-pointer"
                      >
                        <HardDrive className="w-3.5 h-3.5" />
                        <span>Create Local Workspace</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => switchTab("cloud")}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 transition cursor-pointer"
                      >
                        <Cloud className="w-3.5 h-3.5 text-blue-600" />
                        <span>Sign In</span>
                      </button>
                    </div>
                  </div>
                ) : filteredWorkspaces.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-10 border border-dashed border-zinc-200 rounded-xl">
                    <Search className="w-5 h-5 text-zinc-300 mb-2" />
                    <p className="text-xs font-medium text-zinc-600">
                      No workspaces match &ldquo;{searchQuery}&rdquo;
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="mt-2 text-xs text-zinc-900 underline underline-offset-2 cursor-pointer"
                    >
                      Clear filter
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredWorkspaces.map((ws) => {
                      const key = profileKey(ws);
                      const isConfirmingDelete = confirmDeleteKey === key;
                      const isCloud = ws.mode === "cloud";
                      const metaParts = [
                        isCloud ? ws.email : ws.state,
                        ws.gstin ? ws.gstin.toUpperCase() : null
                      ].filter(Boolean);

                      return (
                        <div
                          key={key}
                          className="group relative flex items-center gap-3.5 p-3.5 rounded-xl border border-zinc-200/90 bg-white hover:border-zinc-300 hover:bg-zinc-50/70 hover:shadow-xs transition"
                        >
                          {/* Clickable launch area */}
                          <button
                            type="button"
                            onClick={() => handleOpenWorkspace(ws)}
                            className="flex-1 min-w-0 flex items-center gap-3.5 text-left cursor-pointer"
                          >
                            {/* Avatar Monogram */}
                            <div
                              className={`relative w-10 h-10 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 ${
                                isCloud
                                  ? "bg-blue-50 text-blue-700 border border-blue-200/80"
                                  : "bg-zinc-900 text-white"
                              }`}
                            >
                              {getInitials(ws.businessName)}
                              <span
                                className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white flex items-center justify-center ${
                                  isCloud ? "bg-blue-600" : "bg-emerald-600"
                                }`}
                                title={isCloud ? "Cloud Workspace" : "Local Workspace"}
                              >
                                {isCloud ? (
                                  <Cloud className="w-2.5 h-2.5 text-white" />
                                ) : (
                                  <HardDrive className="w-2.5 h-2.5 text-white" />
                                )}
                              </span>
                            </div>

                            {/* Details */}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-zinc-900 truncate">
                                  {ws.businessName}
                                </span>
                                <span
                                  className={`shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-md border ${
                                    isCloud
                                      ? "bg-blue-50 text-blue-700 border-blue-200/70"
                                      : "bg-emerald-50 text-emerald-700 border-emerald-200/70"
                                  }`}
                                >
                                  {isCloud ? "Cloud" : "Local"}
                                </span>
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-500">
                                {metaParts.length > 0 && (
                                  <span className="truncate font-mono text-[10.5px]">
                                    {metaParts.join(" • ")}
                                  </span>
                                )}
                                {ws.channels.length > 0 && (
                                  <div className="flex items-center gap-1">
                                    {ws.channels.map((ch) => (
                                      <span
                                        key={ch}
                                        className={`text-[9.5px] font-medium px-1.5 py-px rounded border ${
                                          CHANNEL_BADGE_STYLES[ch] ||
                                          "bg-zinc-100 text-zinc-600 border-zinc-200"
                                        }`}
                                      >
                                        {ch}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </button>

                          {/* Right Actions */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isConfirmingDelete ? (
                              <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-1.5 py-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteWorkspace(key)}
                                  className="text-[10.5px] font-semibold text-rose-700 hover:text-rose-800 px-1.5 cursor-pointer"
                                >
                                  Remove
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="text-[10.5px] font-medium text-zinc-500 hover:text-zinc-800 px-1 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(key)}
                                  title="Remove from list"
                                  className="p-1.5 rounded-lg text-zinc-300 hover:text-rose-600 hover:bg-rose-50 opacity-0 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenWorkspace(ws)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-600 bg-zinc-100/80 group-hover:bg-zinc-900 group-hover:text-white transition cursor-pointer"
                                >
                                  <span>Open</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ================= NEW LOCAL WORKSPACE ================= */}
            {activeTab === "offline" && (
              <form onSubmit={handleStartOffline} className="flex-1 flex flex-col justify-center gap-5">
                <div>
                  <h2 className="text-base font-semibold text-zinc-900 tracking-tight">
                    Create Local Workspace
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Configure a private SQLite workspace stored directly on this computer.
                  </p>
                </div>

                <div className="space-y-3.5">
                  {/* Store Name */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                      <Store className="w-3.5 h-3.5 text-zinc-400" />
                      Store / Enterprise Name
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={offlineStoreName}
                      onChange={(e) => {
                        setOfflineStoreName(e.target.value);
                        if (errorMsg) setErrorMsg("");
                      }}
                      placeholder="e.g. Apex Traders"
                      className="w-full bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/5 transition"
                    />
                    {duplicateLocalWorkspace && (
                      <p className="text-[11px] text-amber-700 flex items-center justify-between gap-2 pt-0.5">
                        <span>A local workspace with this name already exists.</span>
                        <button
                          type="button"
                          onClick={() => handleOpenWorkspace(duplicateLocalWorkspace)}
                          className="font-semibold underline underline-offset-2 hover:text-amber-900 shrink-0 cursor-pointer"
                        >
                          Open it instead
                        </button>
                      </p>
                    )}
                  </div>

                  {/* State & Optional GSTIN */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-zinc-400" />
                        Home State (GST)
                      </label>
                      <select
                        value={selectedState}
                        onChange={(e) => setSelectedState(e.target.value)}
                        className="w-full bg-zinc-50 border border-zinc-200 rounded-lg px-2.5 py-2 text-xs text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/5 transition"
                      >
                        {GST_STATES.map((st) => (
                          <option key={st.code} value={st.name}>
                            {st.name} ({st.code})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                        <Hash className="w-3.5 h-3.5 text-zinc-400" />
                        GSTIN <span className="text-zinc-400 font-normal">(Optional)</span>
                      </label>
                      <input
                        type="text"
                        maxLength={15}
                        value={offlineGstin}
                        onChange={(e) => {
                          setOfflineGstin(e.target.value.toUpperCase());
                          if (errorMsg) setErrorMsg("");
                        }}
                        placeholder="07AAAAA0000A1Z5"
                        className="w-full bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2 text-xs font-mono text-zinc-900 uppercase placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/5 transition"
                      />
                    </div>
                  </div>

                  {/* Active Channels */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-zinc-400" />
                      Sales Channels
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {ALL_CHANNELS.map((ch) => {
                        const isSelected = selectedChannels.includes(ch);
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => toggleChannel(ch)}
                            className={`py-2 px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
                              isSelected
                                ? "bg-zinc-900 border-zinc-900 text-white shadow-2xs"
                                : "bg-zinc-50 border-zinc-200 text-zinc-600 hover:border-zinc-300 hover:bg-white"
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                            <span>{ch}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    className="w-full py-2.5 px-4 rounded-lg font-medium text-xs bg-zinc-900 hover:bg-zinc-800 text-white flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.99] cursor-pointer"
                  >
                    <span>Create & Open Workspace</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* ================= CLOUD ACCOUNT LOGIN / SIGNUP ================= */}
            {activeTab === "cloud" && (
              <form onSubmit={handleCloudSubmit} className="flex-1 flex flex-col justify-center gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-zinc-900 tracking-tight">
                      {cloudSubTab === "signin" ? "Sign In to Cloud" : "Create Cloud Account"}
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {cloudSubTab === "signin"
                        ? "Access your synced Sellora cloud workspace."
                        : "Set up a cloud workspace for multi-device access."}
                    </p>
                  </div>
                </div>

                {/* Segmented Toggle */}
                <div className="grid grid-cols-2 p-1 bg-zinc-100 border border-zinc-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setCloudSubTab("signin");
                      setErrorMsg("");
                    }}
                    className={`py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                      cloudSubTab === "signin"
                        ? "bg-white text-zinc-900 shadow-2xs"
                        : "text-zinc-500 hover:text-zinc-800"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCloudSubTab("signup");
                      setErrorMsg("");
                    }}
                    className={`py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                      cloudSubTab === "signup"
                        ? "bg-white text-zinc-900 shadow-2xs"
                        : "text-zinc-500 hover:text-zinc-800"
                    }`}
                  >
                    Sign Up
                  </button>
                </div>

                <div className="space-y-3">
                  {cloudSubTab === "signup" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                          <Store className="w-3.5 h-3.5 text-zinc-400" />
                          Firm / Business Name
                        </label>
                        <input
                          type="text"
                          required
                          value={businessName}
                          onChange={(e) => setBusinessName(e.target.value)}
                          placeholder="e.g. Agarwal Retail"
                          className="w-full bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/5 transition"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                          <Hash className="w-3.5 h-3.5 text-zinc-400" />
                          GSTIN <span className="text-zinc-400 font-normal">(Optional)</span>
                        </label>
                        <input
                          type="text"
                          maxLength={15}
                          value={gstin}
                          onChange={(e) => setGstin(e.target.value.toUpperCase())}
                          placeholder="07AAAAA0000A1Z5"
                          className="w-full bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2 text-xs font-mono text-zinc-900 uppercase placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/5 transition"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-zinc-400" />
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="seller@business.in"
                      className="w-full bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/5 transition"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-zinc-400" />
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full bg-zinc-50 border border-zinc-200 rounded-lg pl-3 pr-9 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/5 transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    className="w-full py-2.5 px-4 rounded-lg font-medium text-xs bg-zinc-900 hover:bg-zinc-800 text-white flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.99] cursor-pointer"
                  >
                    <span>{cloudSubTab === "signin" ? "Sign In & Connect" : "Create Cloud Account"}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Footer Bar */}
          <div className="px-6 sm:px-7 py-3 bg-zinc-50/60 border-t border-zinc-100 flex items-center justify-between text-[11px] text-zinc-400 shrink-0">
            <span className="flex items-center gap-1.5">
              <Database className="w-3 h-3" />
              <span>Engine: SQLite 3 • Local-First</span>
            </span>
            <span>
              {activeTab === "workspaces"
                ? workspaces.length > 0
                  ? `${workspaces.length} saved workspace${workspaces.length === 1 ? "" : "s"}`
                  : "Ready to set up"
                : "Press Enter ↵ to launch"}
            </span>
          </div>
        </main>
      </div>
    </div>
  );
};
