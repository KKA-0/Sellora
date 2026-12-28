import React, { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  Store,
  Layers,
  Receipt,
  Bell,
  Palette,
  Database,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Save,
  Check,
  ChevronRight,
  Info,
  Moon,
  Sun,
  Monitor,
  Download,
  ExternalLink,
  Loader2,
  CheckCircle2,
  Sparkles,
  Power,
  Video,
  FolderOpen,
  RotateCcw,
} from "lucide-react";
import { WorkspaceSession } from "../types";
import { API_BASE } from "../utils/ordersStorage";
import { formatBytes, useAppUpdater } from "../utils/updater";

interface SettingsViewProps {
  session: WorkspaceSession;
  onExitSession: () => void;
  onUpdateSession?: (updated: WorkspaceSession) => void;
}

type SettingsSection =
  | "workspace"
  | "channels"
  | "tax"
  | "notifications"
  | "appearance"
  | "packaging"
  | "updates"
  | "data";

const SECTIONS: { id: SettingsSection; label: string; icon: React.ElementType; desc: string }[] = [
  { id: "workspace",     label: "Workspace",     icon: Store,       desc: "Store name, GSTIN, state"         },
  { id: "channels",      label: "Channels",      icon: Layers,      desc: "Active marketplaces"               },
  { id: "tax",           label: "Tax & GST",     icon: Receipt,     desc: "GSTIN, filing period defaults"     },
  { id: "notifications", label: "Notifications", icon: Bell,        desc: "Reminders & alerts"                },
  { id: "appearance",    label: "Appearance",    icon: Palette,     desc: "Theme, density, font"              },
  { id: "packaging",     label: "Packaging",     icon: Video,       desc: "Video save folder"                 },
  { id: "updates",       label: "Updates",       icon: Download,    desc: "Check & install releases"          },
  { id: "data",          label: "Data & Storage",icon: Database,    desc: "Backup, reset, export"             },
];

const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
  "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh",
  "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra",
  "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha",
  "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana",
  "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
];

const FILING_PERIODS = [
  "Monthly", "Quarterly (QRMP)"
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  session,
  onExitSession,
  onUpdateSession,
}) => {
  const {
    isDesktopApp,
    status: updateStatus,
    currentVersion,
    updateInfo,
    progress: updateProgress,
    installResult,
    error: updateError,
    lastCheckedAt,
    autoCheckEnabled,
    setAutoCheckEnabled,
    checkForUpdates,
    downloadAndInstall,
    openReleasePage,
    quitApp,
  } = useAppUpdater();

  const [activeSection, setActiveSection] = useState<SettingsSection>("workspace");
  const [saved, setSaved] = useState(false);

  // ── Workspace fields ──────────────────────────────────────────────
  const [storeName,    setStoreName]    = useState(session.businessName || "");
  const [state,        setState]        = useState(session.state || "Delhi");
  const [gstin,        setGstin]        = useState(session.gstin || "");

  // ── Channels ─────────────────────────────────────────────────────
  const [channels, setChannels] = useState<string[]>(session.channels || ["Amazon", "Flipkart", "Meesho"]);
  const toggleChannel = (ch: string) =>
    setChannels((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]
    );

  // ── Tax / GST ────────────────────────────────────────────────────
  const [defaultGstRate,   setDefaultGstRate]   = useState("5");
  const [filingPeriod,     setFilingPeriod]      = useState("Monthly");
  const [gstr1DueReminder, setGstr1DueReminder] = useState(true);
  const [gstr3bDueReminder,setGstr3bDueReminder]= useState(true);

  // ── Notifications ────────────────────────────────────────────────
  const [lowStockAlert,  setLowStockAlert]  = useState(true);
  const [lowStockThresh, setLowStockThresh] = useState("10");
  const [syncReminder,   setSyncReminder]   = useState(true);
  const [returnAlert,    setReturnAlert]    = useState(true);

  // ── Appearance ───────────────────────────────────────────────────
  const [theme,         setTheme]         = useState<"light" | "dark" | "system">("light");
  const [compactMode,   setCompactMode]   = useState(false);
  const [sidebarLabels, setSidebarLabels] = useState(true);

  // ── Packaging Videos Folder ─────────────────────────────────────
  const [packagingDir, setPackagingDir] = useState<string>("");
  const [packagingDefaultDir, setPackagingDefaultDir] = useState<string>("");
  const [packagingIsCustom, setPackagingIsCustom] = useState<boolean>(false);
  const [packagingLoading, setPackagingLoading] = useState<boolean>(false);
  const [packagingSaving, setPackagingSaving] = useState<boolean>(false);
  const [packagingMessage, setPackagingMessage] = useState<string | null>(null);
  const [packagingError, setPackagingError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setPackagingLoading(true);
    fetch(`${API_BASE}/api/packaging/settings`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: { videos_dir?: string; default_dir?: string; is_custom?: boolean }) => {
        if (!active) return;
        setPackagingDir(data.videos_dir || "");
        setPackagingDefaultDir(data.default_dir || "");
        setPackagingIsCustom(Boolean(data.is_custom));
      })
      .catch(() => {
        // ignore initial fetch errors
      })
      .finally(() => {
        if (active) setPackagingLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const savePackagingFolder = async (nextDir: string | null) => {
    setPackagingSaving(true);
    setPackagingError(null);
    setPackagingMessage(null);
    try {
      const res = await fetch(`${API_BASE}/api/packaging/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videos_dir: nextDir }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail || "Failed to update packaging folder");
      }
      setPackagingDir(data.videos_dir || "");
      setPackagingDefaultDir(data.default_dir || "");
      setPackagingIsCustom(Boolean(data.is_custom));
      setPackagingMessage(
        data.is_custom
          ? "Packaging video folder updated."
          : "Reset to default packaging folder."
      );
    } catch (err) {
      setPackagingError(
        err instanceof Error ? err.message : "Could not save packaging folder"
      );
    } finally {
      setPackagingSaving(false);
    }
  };

  const handleBrowsePackagingFolder = async () => {
    if (!isTauri()) return;
    try {
      const picked = await invoke<string | null>("pick_packaging_folder");
      if (picked) {
        setPackagingDir(picked);
        await savePackagingFolder(picked);
      }
    } catch (err) {
      setPackagingError(
        err instanceof Error ? err.message : "Could not open folder picker"
      );
    }
  };

  // ── Save handler ─────────────────────────────────────────────────
  const handleSave = () => {
    const updated: WorkspaceSession = {
      ...session,
      businessName: storeName.trim() || session.businessName,
      state,
      gstin: gstin.toUpperCase(),
      channels,
    };
    try {
      localStorage.setItem("sellora_session", JSON.stringify(updated));
    } catch {}
    onUpdateSession?.(updated);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  // ── Clear local data ─────────────────────────────────────────────
  const handleClearInventory = () => {
    if (!window.confirm("Clear all inventory data stored locally? This cannot be undone.")) return;
    const storageKey = `sellora_inventory_${session.businessName || "default"}`;
    try { localStorage.removeItem(storageKey); } catch {}
    alert("Inventory data cleared. Reload to see changes.");
  };

  const handleResetAll = () => {
    if (!window.confirm("Reset entire workspace? This will sign you out and clear all local data.")) return;
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith("sellora_"))
        .forEach((k) => localStorage.removeItem(k));
    } catch {}
    onExitSession();
  };

  // ─────────────────────────────────────────────────────────────────
  const renderSection = () => {
    switch (activeSection) {
      /* ── WORKSPACE ─────────────────────────────────────────────── */
      case "workspace":
        return (
          <div className="space-y-5">
            <SectionHeader icon={Store} title="Workspace" desc="Your store identity used across all views and exports." />

            <Field label="Store / Enterprise Name" required>
              <input
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className={INPUT}
                placeholder="e.g. Apex Traders"
              />
            </Field>

            <Field label="Home State (GST Jurisdiction)">
              <select value={state} onChange={(e) => setState(e.target.value)} className={INPUT}>
                {INDIAN_STATES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>

            <Field label="GSTIN" hint="15-character GST Identification Number">
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                maxLength={15}
                className={`${INPUT} uppercase font-mono tracking-wider`}
                placeholder="07AAAAA0000A1Z5"
              />
              {gstin && gstin.length !== 15 && (
                <p className="text-[11px] text-amber-600 mt-0.5">GSTIN must be exactly 15 characters.</p>
              )}
              {gstin && gstin.length === 15 && (
                <p className="text-[11px] text-emerald-600 mt-0.5 flex items-center gap-1">
                  <Check className="w-3 h-3" /> Valid length
                </p>
              )}
            </Field>

            <Field label="Workspace Mode">
              <div className={`${INPUT} bg-zinc-50 text-zinc-500 cursor-not-allowed`}>
                {session.mode === "offline" ? "Local SQLite (Offline)" : "Cloud Synced"}
              </div>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Mode is set at workspace creation and cannot be changed here.
              </p>
            </Field>
          </div>
        );

      /* ── CHANNELS ──────────────────────────────────────────────── */
      case "channels":
        return (
          <div className="space-y-5">
            <SectionHeader icon={Layers} title="Sales Channels" desc="Enable the marketplaces you sell on. Affects filters, sync, and reports." />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { name: "Amazon",   dot: "bg-amber-500",   desc: "Amazon.in Seller Central" },
                { name: "Flipkart", dot: "bg-blue-500",    desc: "Flipkart Seller Hub"      },
                { name: "Meesho",   dot: "bg-fuchsia-500", desc: "Meesho Supplier Panel"    },
              ].map((ch) => {
                const active = channels.includes(ch.name);
                return (
                  <button
                    key={ch.name}
                    type="button"
                    onClick={() => toggleChannel(ch.name)}
                    className={`flex flex-col items-start p-3 rounded-lg border text-left transition ${
                      active
                        ? "bg-zinc-900 border-zinc-900 text-white"
                        : "bg-zinc-50 border-zinc-200 text-zinc-600 hover:border-zinc-300"
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`w-2 h-2 rounded-full ${ch.dot}`} />
                      <span className="font-semibold text-xs">{ch.name}</span>
                      {active && <Check className="w-3 h-3 ml-auto text-white" />}
                    </div>
                    <span className={`text-[11px] ${active ? "text-zinc-300" : "text-zinc-400"}`}>{ch.desc}</span>
                  </button>
                );
              })}
            </div>

            <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-3 text-[11px] text-zinc-500 flex gap-2">
              <Info className="w-3.5 h-3.5 text-zinc-400 shrink-0 mt-0.5" />
              <span>Disabling a channel hides it from channel filters. It does not delete any existing orders or inventory.</span>
            </div>
          </div>
        );

      /* ── TAX & GST ─────────────────────────────────────────────── */
      case "tax":
        return (
          <div className="space-y-5">
            <SectionHeader icon={Receipt} title="Tax & GST Settings" desc="Defaults used when generating GSTR-1 and calculating GST liability." />

            <Field label="Default GST Rate" hint="Applied to new inventory items without a rate">
              <select value={defaultGstRate} onChange={(e) => setDefaultGstRate(e.target.value)} className={INPUT}>
                {["0", "0.25", "3", "5", "12", "18", "28"].map((r) => (
                  <option key={r} value={r}>{r}%</option>
                ))}
              </select>
            </Field>

            <Field label="GST Filing Period">
              <div className="flex gap-2">
                {FILING_PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setFilingPeriod(p)}
                    className={`flex-1 py-1.5 rounded border text-xs font-medium transition ${
                      filingPeriod === p
                        ? "bg-zinc-900 border-zinc-900 text-white"
                        : "bg-zinc-50 border-zinc-200 text-zinc-600 hover:border-zinc-300"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </Field>

            <div className="space-y-2">
              <label className="text-[11px] font-medium text-zinc-700 uppercase tracking-wider">Filing Reminders</label>
              <Toggle
                label="GSTR-1 due date reminder (11th of month)"
                value={gstr1DueReminder}
                onChange={setGstr1DueReminder}
              />
              <Toggle
                label="GSTR-3B due date reminder (20th of month)"
                value={gstr3bDueReminder}
                onChange={setGstr3bDueReminder}
              />
            </div>
          </div>
        );

      /* ── NOTIFICATIONS ─────────────────────────────────────────── */
      case "notifications":
        return (
          <div className="space-y-5">
            <SectionHeader icon={Bell} title="Notifications & Alerts" desc="Control in-app banners and reminders." />

            <div className="space-y-2">
              <Toggle
                label="Low stock alert in inventory view"
                value={lowStockAlert}
                onChange={setLowStockAlert}
              />
              {lowStockAlert && (
                <Field label="Low stock threshold (units)">
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={lowStockThresh}
                    onChange={(e) => setLowStockThresh(e.target.value)}
                    className={`${INPUT} w-28 font-mono`}
                  />
                </Field>
              )}
              <Toggle
                label="Marketplace sync reminder banner"
                value={syncReminder}
                onChange={setSyncReminder}
              />
              <Toggle
                label="Pending returns & RTO alerts"
                value={returnAlert}
                onChange={setReturnAlert}
              />
            </div>
          </div>
        );

      /* ── APPEARANCE ────────────────────────────────────────────── */
      case "appearance":
        return (
          <div className="space-y-5">
            <SectionHeader icon={Palette} title="Appearance" desc="Customize how the application looks." />

            <Field label="Theme">
              <div className="flex gap-2">
                {([
                  { id: "light",  label: "Light",  Icon: Sun     },
                  { id: "dark",   label: "Dark",   Icon: Moon    },
                  { id: "system", label: "System", Icon: Monitor },
                ] as const).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTheme(id)}
                    className={`flex-1 flex flex-col items-center gap-1 py-2.5 rounded-lg border text-xs font-medium transition ${
                      theme === id
                        ? "bg-zinc-900 border-zinc-900 text-white"
                        : "bg-zinc-50 border-zinc-200 text-zinc-600 hover:border-zinc-300"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              {theme !== "light" && (
                <p className="text-[11px] text-zinc-400 mt-1 flex gap-1 items-center">
                  <Info className="w-3 h-3" /> Dark mode is coming soon — currently preview only.
                </p>
              )}
            </Field>

            <div className="space-y-2">
              <Toggle
                label="Compact table density (tighter row spacing)"
                value={compactMode}
                onChange={setCompactMode}
              />
              <Toggle
                label="Show labels in sidebar (uncheck for icon-only)"
                value={sidebarLabels}
                onChange={setSidebarLabels}
              />
            </div>
          </div>
        );

      /* ── DATA & STORAGE ────────────────────────────────────────── */
      case "data":
        return (
          <div className="space-y-5">
            <SectionHeader icon={Database} title="Data & Storage" desc="Manage local data, exports, and workspace reset." />

            {/* Storage info */}
            <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-3 space-y-2 text-xs font-mono">
              <div className="flex justify-between text-zinc-600">
                <span>Storage engine</span>
                <span className="font-semibold text-zinc-900">localStorage</span>
              </div>
              <div className="flex justify-between text-zinc-600">
                <span>Workspace key</span>
                <span className="font-semibold text-zinc-900 truncate max-w-[180px]">
                  sellora_{session.businessName || "default"}
                </span>
              </div>
              <div className="flex justify-between text-zinc-600">
                <span>Mode</span>
                <span className="font-semibold text-zinc-900">
                  {session.mode === "offline" ? "Local SQLite" : "Cloud"}
                </span>
              </div>
            </div>

            {/* Export */}
            <div className="space-y-2">
              <label className="text-[11px] font-medium text-zinc-700 uppercase tracking-wider">Export</label>
              <button
                type="button"
                onClick={() => {
                  const storageKey = `sellora_inventory_${session.businessName || "default"}`;
                  const data = localStorage.getItem(storageKey);
                  if (!data) { alert("No inventory data to export."); return; }
                  const blob = new Blob([data], { type: "application/json" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `sellora_inventory_${new Date().toISOString().slice(0,10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-zinc-200 rounded bg-white hover:bg-zinc-50 text-zinc-700 transition"
              >
                <Database className="w-3.5 h-3.5" />
                Export Inventory as JSON
              </button>
            </div>

            {/* Backup / Sync */}
            <div className="space-y-2">
              <label className="text-[11px] font-medium text-zinc-700 uppercase tracking-wider">Sync</label>
              <button
                type="button"
                className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-zinc-200 rounded bg-white hover:bg-zinc-50 text-zinc-700 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Force Reload from API
              </button>
            </div>

            {/* Danger zone */}
            <div className="border border-rose-200 rounded-lg p-4 space-y-3 bg-rose-50/40">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5" />
                Danger Zone
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-zinc-800">Clear inventory data</p>
                  <p className="text-[11px] text-zinc-500">Removes all locally stored SKUs. API data unaffected.</p>
                </div>
                <button
                  type="button"
                  onClick={handleClearInventory}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 border border-rose-300 bg-white hover:bg-rose-50 rounded transition"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              </div>

              <div className="border-t border-rose-200/60 pt-3 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-zinc-800">Reset workspace</p>
                  <p className="text-[11px] text-zinc-500">Signs you out and clears all local Sellora data.</p>
                </div>
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded transition"
                >
                  <Trash2 className="w-3 h-3" />
                  Reset All
                </button>
              </div>
            </div>
          </div>
        );

      /* ── UPDATES ───────────────────────────────────────────────── */
      case "updates":
        return (
          <div className="space-y-5">
            <SectionHeader
              icon={Download}
              title="Software Updates"
              desc="Check GitHub Releases for new Sellora versions and install updates."
            />

            <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-zinc-900">
                  Sellora Desktop v{currentVersion}
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  {lastCheckedAt
                    ? `Last checked ${new Date(lastCheckedAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`
                    : "Updates are fetched from github.com/KKA-0/Sellora/releases"}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void openReleasePage()}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Releases
                </button>
                <button
                  type="button"
                  disabled={updateStatus === "checking" || updateStatus === "downloading"}
                  onClick={() => void checkForUpdates({ silent: false })}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-medium transition"
                >
                  {updateStatus === "checking" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  {updateStatus === "checking" ? "Checking..." : "Check for Updates"}
                </button>
              </div>
            </div>

            <Toggle
              label="Automatically check for updates when Sellora opens"
              value={autoCheckEnabled}
              onChange={setAutoCheckEnabled}
            />

            {!isDesktopApp && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Automatic in-app download and installation is available in the Sellora desktop app. You can still browse releases on GitHub.
                </span>
              </div>
            )}

            {updateStatus === "up_to_date" && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  You&apos;re up to date! Sellora <span className="font-semibold">v{currentVersion}</span> is the latest release.
                </span>
              </div>
            )}

            {updateInfo?.updateAvailable &&
              (updateStatus === "available" ||
                updateStatus === "downloading" ||
                updateStatus === "installed") && (
                <div className="rounded-lg border border-zinc-200 bg-white p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-zinc-900">
                          {updateInfo.releaseName} (v{updateInfo.latestVersion})
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {updateInfo.assetName
                            ? `${updateInfo.assetName}${
                                updateInfo.assetSize
                                  ? ` · ${formatBytes(updateInfo.assetSize)}`
                                  : ""
                              }`
                            : "Release installer available on GitHub"}
                        </div>
                      </div>
                    </div>

                    {updateStatus === "available" && (
                      <button
                        type="button"
                        onClick={() => void downloadAndInstall()}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium transition shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {updateInfo.downloadUrl ? "Download & Install" : "Open Release"}
                      </button>
                    )}
                  </div>

                  {updateInfo.releaseNotes && (
                    <pre className="max-h-40 overflow-y-auto rounded bg-zinc-50 border border-zinc-200 p-3 text-[11px] text-zinc-700 whitespace-pre-wrap font-sans">
                      {updateInfo.releaseNotes}
                    </pre>
                  )}

                  {updateStatus === "downloading" && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-xs text-zinc-700">
                        <span className="flex items-center gap-1.5 font-medium">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Downloading installer...
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {updateProgress?.total
                            ? `${updateProgress.percentage}% (${formatBytes(
                                updateProgress.downloaded
                              )} / ${formatBytes(updateProgress.total)})`
                            : formatBytes(updateProgress?.downloaded)}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-zinc-100 overflow-hidden">
                        <div
                          className="h-full bg-zinc-900 transition-all duration-150"
                          style={{
                            width: `${updateProgress?.total ? updateProgress.percentage : 100}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {updateStatus === "installed" && installResult && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 space-y-2">
                      <div className="flex items-start gap-2 text-xs text-emerald-800">
                        {installResult.action === "macos_auto_installing" ? (
                          <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-medium">{installResult.message}</div>
                          <div className="text-[11px] text-emerald-700/80 font-mono mt-0.5 break-all">
                            {installResult.filePath}
                          </div>
                        </div>
                      </div>
                      {installResult.action === "installer_launched" && (
                        <button
                          type="button"
                          onClick={() => void quitApp()}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium transition"
                        >
                          <Power className="w-3.5 h-3.5" />
                          Quit Sellora to Finish Installing
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

            {updateStatus === "error" && updateError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 flex items-center justify-between gap-3">
                <span>{updateError}</span>
                <button
                  type="button"
                  onClick={() => void openReleasePage()}
                  className="px-2.5 py-1 rounded border border-rose-300 bg-white hover:bg-rose-50 text-[11px] font-medium text-rose-700 shrink-0 transition"
                >
                  Open GitHub
                </button>
              </div>
            )}
          </div>
        );

      /* ── PACKAGING ─────────────────────────────────────────────── */
      case "packaging":
        return (
          <div className="space-y-5">
            <SectionHeader
              icon={Video}
              title="Packaging Videos"
              desc="Choose where packaging and return videos are saved. Each order gets its own subfolder named by Order ID."
            />

            <Field
              label="Videos Save Folder"
              hint={packagingIsCustom ? "Custom folder" : "Default folder"}
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={packagingDir}
                  onChange={(e) => setPackagingDir(e.target.value)}
                  disabled={packagingLoading || packagingSaving}
                  placeholder={packagingDefaultDir || "~/.sellora/data/packaging_videos"}
                  className={`${INPUT} font-mono`}
                />
                {isTauri() && (
                  <button
                    type="button"
                    disabled={packagingLoading || packagingSaving}
                    onClick={() => void handleBrowsePackagingFolder()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-50 text-xs font-medium text-zinc-700 shrink-0 transition"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Choose Folder
                  </button>
                )}
              </div>
            </Field>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={packagingLoading || packagingSaving || !packagingDir.trim()}
                onClick={() => void savePackagingFolder(packagingDir)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-medium transition"
              >
                {packagingSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Save Folder
              </button>

              {packagingIsCustom && (
                <button
                  type="button"
                  disabled={packagingLoading || packagingSaving}
                  onClick={() => void savePackagingFolder(null)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-50 text-xs font-medium text-zinc-700 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset to Default
                </button>
              )}
            </div>

            {packagingMessage && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{packagingMessage}</span>
              </div>
            )}

            {packagingError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                {packagingError}
              </div>
            )}

            <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5 text-[11px] text-zinc-600 space-y-1.5">
              <div className="font-medium text-zinc-800 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-zinc-500" />
                Folder structure
              </div>
              <p>
                Every recorded or uploaded video is automatically placed inside a subfolder named after its Order ID:
              </p>
              <div className="font-mono text-[10px] text-zinc-700 bg-white border border-zinc-200 rounded px-2.5 py-1.5 break-all">
                {(packagingDir || packagingDefaultDir || "~/.sellora/data/packaging_videos").replace(/\/+$/, "")}/&lt;ORDER_ID&gt;/video.mp4
              </div>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="flex gap-0 h-full min-h-0">
      {/* ── Left nav rail ───────────────────────────────────────── */}
      <aside className="w-44 shrink-0 border-r border-zinc-200/80 pr-0 space-y-0.5 py-1">
        {SECTIONS.map(({ id, label, icon: Icon, desc }) => {
          const active = activeSection === id;
          return (
            <button
              key={id}
              onClick={() => setActiveSection(id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-left text-xs font-medium transition group ${
                active
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate">{label}</span>
                  {id === "updates" && updateInfo?.updateAvailable && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  )}
                </div>
                {!active && (
                  <div className="text-[10px] text-zinc-400 font-normal truncate group-hover:text-zinc-500">
                    {desc}
                  </div>
                )}
              </div>
              {active && <ChevronRight className="w-3 h-3 ml-auto shrink-0 text-zinc-400" />}
            </button>
          );
        })}
      </aside>

      {/* ── Right content panel ─────────────────────────────────── */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {renderSection()}
        </div>

        {/* Footer save bar — not shown for Data, Updates, or Packaging section */}
        {activeSection !== "data" && activeSection !== "updates" && activeSection !== "packaging" && (
          <div className="border-t border-zinc-200/80 px-6 py-2.5 flex items-center justify-between bg-zinc-50/60 shrink-0">
            <span className="text-[11px] text-zinc-400 font-mono">
              {saved ? "✓ Saved to local storage" : "Unsaved changes will persist this session"}
            </span>
            <button
              type="button"
              onClick={handleSave}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded text-xs font-medium transition ${
                saved
                  ? "bg-emerald-600 text-white"
                  : "bg-zinc-900 hover:bg-zinc-800 text-white"
              }`}
            >
              {saved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              {saved ? "Saved!" : "Save Changes"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/* ── Helpers ──────────────────────────────────────────────────────── */

const INPUT = "w-full bg-zinc-50 border border-zinc-200 rounded px-2.5 py-1.5 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900 focus:bg-white transition";

const SectionHeader: React.FC<{ icon: React.ElementType; title: string; desc: string }> = ({
  icon: Icon, title, desc,
}) => (
  <div className="flex items-start gap-3 pb-3 border-b border-zinc-100">
    <div className="w-7 h-7 rounded-md bg-zinc-900 text-white flex items-center justify-center shrink-0">
      <Icon className="w-4 h-4" />
    </div>
    <div>
      <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
      <p className="text-[11px] text-zinc-500 mt-0.5">{desc}</p>
    </div>
  </div>
);

const Field: React.FC<{
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}> = ({ label, hint, required, children }) => (
  <div className="space-y-1.5">
    <label className="text-[11px] font-medium text-zinc-700 flex items-center gap-1">
      {label}
      {required && <span className="text-rose-500">*</span>}
      {hint && <span className="text-zinc-400 font-normal ml-1">— {hint}</span>}
    </label>
    {children}
  </div>
);

const Toggle: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void }> = ({
  label, value, onChange,
}) => (
  <button
    type="button"
    onClick={() => onChange(!value)}
    className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-left text-xs text-zinc-700 transition"
  >
    <span>{label}</span>
    <div
      className={`relative w-8 h-4 rounded-full transition-colors ${
        value ? "bg-zinc-900" : "bg-zinc-200"
      }`}
    >
      <span
        className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${
          value ? "left-4" : "left-0.5"
        }`}
      />
    </div>
  </button>
);
