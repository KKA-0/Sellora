import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  UploadCloud,
  FileSpreadsheet,
  FileArchive,
  Download,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Copy,
  Check,
  X,
  Receipt,
  FolderOpen,
  ChevronDown,
  Calendar,
  Code2,
  Table2,
  Layers,
  IndianRupee,
} from "lucide-react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { WorkspaceSession } from "../types";

interface GstViewProps {
  session: WorkspaceSession;
}

interface B2csEntry {
  sply_ty: string;
  rt: number;
  typ: string;
  pos: string;
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

interface HsnEntry {
  num: number;
  hsn_sc: string;
  uqc: string;
  qty: number;
  rt: number;
  val: number;
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

interface Gstr1Response {
  gstr1: {
    gstin: string;
    fp: string;
    version: string;
    hash: string;
    b2cs: B2csEntry[];
    hsn: {
      data: HsnEntry[];
    };
  };
  summary: {
    forward_rows: number;
    return_rows: number;
    b2cs_groups: number;
    hsn_groups: number;
    total_taxable_value: number;
    total_igst: number;
    total_cgst: number;
    total_sgst: number;
    warnings: string[];
  };
}

const API_BASE = "http://127.0.0.1:8000";

const MONTHS = [
  { value: "01", label: "January", short: "01" },
  { value: "02", label: "February", short: "02" },
  { value: "03", label: "March", short: "03" },
  { value: "04", label: "April", short: "04" },
  { value: "05", label: "May", short: "05" },
  { value: "06", label: "June", short: "06" },
  { value: "07", label: "July", short: "07" },
  { value: "08", label: "August", short: "08" },
  { value: "09", label: "September", short: "09" },
  { value: "10", label: "October", short: "10" },
  { value: "11", label: "November", short: "11" },
  { value: "12", label: "December", short: "12" },
];

const currentDate = new Date();
const currentYear = String(currentDate.getFullYear());
const currentMonth = String(currentDate.getMonth() + 1).padStart(2, "0");

const BASE_YEARS = ["2024", "2025", "2026", "2027"];
const YEARS = BASE_YEARS.includes(currentYear)
  ? BASE_YEARS
  : [...BASE_YEARS, currentYear].sort();

function formatINR(value: number): string {
  return value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface SelectOption {
  value: string;
  label: string;
  badge?: string;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  icon?: React.ReactNode;
  ariaLabel: string;
  menuHeader?: string;
  columns?: 1 | 2;
}

const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  options,
  icon,
  ariaLabel,
  menuHeader,
  columns = 1,
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const selected = options.find((o) => o.value === value) || options[0];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium border transition cursor-pointer select-none ${
          open
            ? "bg-white border-zinc-400 text-zinc-900 ring-2 ring-zinc-900/5"
            : "bg-zinc-50 border-zinc-200 text-zinc-900 hover:bg-white hover:border-zinc-300"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {icon && <span className="text-zinc-400 shrink-0">{icon}</span>}
          {selected?.badge && (
            <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-zinc-200/70 text-zinc-700 shrink-0">
              {selected.badge}
            </span>
          )}
          <span className="truncate font-mono">{selected?.label}</span>
        </div>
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
          className={`absolute left-0 right-0 mt-1.5 bg-white border border-zinc-200/90 rounded-xl shadow-lg shadow-zinc-900/10 p-1.5 z-30 ${
            columns === 2 ? "min-w-[260px]" : "min-w-[140px]"
          }`}
        >
          {menuHeader && (
            <div className="px-2 pt-1 pb-1.5 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
              {menuHeader}
            </div>
          )}
          <div
            className={
              columns === 2 ? "grid grid-cols-2 gap-0.5" : "space-y-0.5"
            }
          >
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
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition cursor-pointer ${
                    isSelected
                      ? "bg-zinc-900 text-white font-semibold"
                      : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {opt.badge && (
                      <span
                        className={`font-mono text-[10px] px-1 rounded shrink-0 ${
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-zinc-100 text-zinc-500"
                        }`}
                      >
                        {opt.badge}
                      </span>
                    )}
                    <span className="truncate">{opt.label}</span>
                  </div>
                  {isSelected && <Check className="w-3 h-3 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const GstView: React.FC<GstViewProps> = () => {
  const [marketplace, setMarketplace] = useState<
    "Meesho" | "Amazon" | "Flipkart"
  >("Meesho");
  const [year, setYear] = useState<string>(currentYear);
  const [month, setMonth] = useState<string>(currentMonth);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Gstr1Response | null>(null);
  const [resultTab, setResultTab] = useState<"b2cs" | "hsn" | "json">("b2cs");
  const [copied, setCopied] = useState<boolean>(false);
  const [downloadPopup, setDownloadPopup] = useState<{
    filename: string;
    savedPath: string | null;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFilesAdded = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const valid = Array.from(fileList).filter((f) =>
      /\.(xlsx|xls|csv|zip)$/i.test(f.name)
    );
    if (valid.length === 0) {
      setError(
        "Please select .xlsx, .xls, .csv, or .zip Meesho report files."
      );
      return;
    }
    setError(null);
    setResult(null);
    setSelectedFiles(valid);
  };

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
    setResult(null);
  };

  const handleGenerate = async () => {
    if (marketplace !== "Meesho") {
      setError(
        `${marketplace} GSTR-1 generator is coming soon. Please select Meesho.`
      );
      return;
    }
    if (selectedFiles.length === 0) {
      setError("Please select your Meesho Excel or ZIP report file first.");
      return;
    }

    setIsLoading(true);
    setError(null);
    setResult(null);

    try {
      const formData = new FormData();
      selectedFiles.forEach((f) => {
        formData.append("files", f);
      });
      formData.append("fp", `${month}${year}`);

      const response = await fetch(`${API_BASE}/api/gst/meesho/gstr1`, {
        method: "POST",
        body: formData,
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || "Failed to generate GSTR-1 JSON.");
      }

      setResult(data as Gstr1Response);
      setResultTab("b2cs");
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unable to reach the Sellora Python API on port 8000.";
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const formattedJson = useMemo(() => {
    if (!result) return "";
    return JSON.stringify(result.gstr1, null, 2);
  }, [result]);

  const jsonStats = useMemo(() => {
    if (!formattedJson) return { lines: 0, bytes: 0 };
    return {
      lines: formattedJson.split("\n").length,
      bytes: new Blob([formattedJson]).size,
    };
  }, [formattedJson]);

  const b2csTotals = useMemo(() => {
    if (!result) return null;
    return result.gstr1.b2cs.reduce(
      (acc, r) => ({
        txval: acc.txval + r.txval,
        iamt: acc.iamt + r.iamt,
        camt: acc.camt + r.camt,
        samt: acc.samt + r.samt,
      }),
      { txval: 0, iamt: 0, camt: 0, samt: 0 }
    );
  }, [result]);

  const hsnTotals = useMemo(() => {
    if (!result) return null;
    return result.gstr1.hsn.data.reduce(
      (acc, r) => ({
        qty: acc.qty + r.qty,
        val: acc.val + r.val,
        txval: acc.txval + r.txval,
        iamt: acc.iamt + r.iamt,
        camt: acc.camt + r.camt,
        samt: acc.samt + r.samt,
      }),
      { qty: 0, val: 0, txval: 0, iamt: 0, camt: 0, samt: 0 }
    );
  }, [result]);

  const handleDownloadJson = async () => {
    if (!result) return;
    const filename = `GSTR1_${result.gstr1.gstin}_${result.gstr1.fp}.json`;

    try {
      if (isTauri()) {
        const savedPath = await invoke<string>("save_download_file", {
          filename,
          content: formattedJson,
        });
        const actualName = savedPath.split(/[/\\]/).pop() || filename;
        setDownloadPopup({ filename: actualName, savedPath });
        return;
      }

      const blob = new Blob([formattedJson], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setDownloadPopup({ filename, savedPath: null });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to save GSTR-1 JSON file.";
      setError(msg);
    }
  };

  const handleRevealSavedFile = async () => {
    if (!downloadPopup?.savedPath) return;
    try {
      await revealItemInDir(downloadPopup.savedPath);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not open file location.";
      setError(msg);
    }
  };

  const handleCopyJson = async () => {
    if (!formattedJson) return;
    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const totalTax = result
    ? result.summary.total_igst +
      result.summary.total_cgst +
      result.summary.total_sgst
    : 0;

  const selectedMonthLabel =
    MONTHS.find((m) => m.value === month)?.label || month;

  return (
    <div className="space-y-4 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h1 className="text-base font-semibold text-zinc-900 flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-zinc-900 text-white flex items-center justify-center shadow-2xs">
              <Receipt className="w-3.5 h-3.5" />
            </span>
            <span>GSTR-1 Portal JSON Generator</span>
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            Select your filing period and marketplace, upload your report Excel/ZIP, and download the GSTN-ready GSTR-1 JSON.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-600 bg-zinc-50 border border-zinc-200 px-3 py-1.5 rounded-lg self-start sm:self-auto">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <span>Schema GST3.0.4</span>
          <span className="text-zinc-300">•</span>
          <span className="text-zinc-500">B2CS + HSN</span>
        </div>
      </div>

      {/* Configuration & Upload Card */}
      <div className="bg-white border border-zinc-200/90 rounded-xl p-4 sm:p-5 shadow-2xs space-y-5">
        {/* Step 1: Marketplace, Year, Month */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-zinc-900 text-white text-[10px] font-mono font-bold flex items-center justify-center">
              1
            </span>
            <span className="text-xs font-semibold text-zinc-900">
              Filing Period &amp; Marketplace
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* Marketplace */}
            <div>
              <label className="block text-[10px] font-semibold font-mono text-zinc-500 uppercase tracking-wider mb-1.5">
                Marketplace
              </label>
              <div className="grid grid-cols-3 gap-1 bg-zinc-100 p-1 rounded-lg border border-zinc-200/80">
                {(["Meesho", "Amazon", "Flipkart"] as const).map((ch) => {
                  const isSelected = marketplace === ch;
                  const isDisabled = ch !== "Meesho";
                  return (
                    <button
                      key={ch}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => setMarketplace(ch)}
                      title={
                        isDisabled ? `${ch} support coming soon` : `Select ${ch}`
                      }
                      className={`py-1.5 px-2 rounded-md text-xs font-medium transition flex items-center justify-center gap-1 ${
                        isSelected
                          ? "bg-white text-zinc-900 shadow-2xs font-semibold cursor-pointer"
                          : isDisabled
                          ? "text-zinc-400 cursor-not-allowed"
                          : "text-zinc-600 hover:text-zinc-900 cursor-pointer"
                      }`}
                    >
                      {isSelected && (
                        <span className="w-1.5 h-1.5 rounded-full bg-fuchsia-500 shrink-0" />
                      )}
                      <span>{ch}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Year */}
            <div>
              <label className="block text-[10px] font-semibold font-mono text-zinc-500 uppercase tracking-wider mb-1.5">
                Filing Year
              </label>
              <CustomSelect
                value={year}
                onChange={(val) => {
                  setYear(val);
                  setResult(null);
                }}
                ariaLabel="Select filing year"
                menuHeader="Year"
                icon={<Calendar className="w-3.5 h-3.5" />}
                options={YEARS.map((y) => ({ value: y, label: y }))}
              />
            </div>

            {/* Month */}
            <div>
              <label className="block text-[10px] font-semibold font-mono text-zinc-500 uppercase tracking-wider mb-1.5">
                Filing Month
              </label>
              <CustomSelect
                value={month}
                onChange={(val) => {
                  setMonth(val);
                  setResult(null);
                }}
                ariaLabel="Select filing month"
                menuHeader="Return Month"
                columns={2}
                icon={<Calendar className="w-3.5 h-3.5" />}
                options={MONTHS.map((m) => ({
                  value: m.value,
                  label: m.label,
                  badge: m.short,
                }))}
              />
            </div>
          </div>
        </div>

        {/* Step 2: File Dropzone */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-zinc-900 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                2
              </span>
              <span className="text-xs font-semibold text-zinc-900">
                Upload Meesho GST Report
              </span>
            </div>
            <span className="text-[10px] font-mono text-zinc-400">
              .zip • .xlsx • .xls • .csv
            </span>
          </div>

          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFilesAdded(e.dataTransfer.files);
            }}
            className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition ${
              isDragging
                ? "border-blue-500 bg-blue-50/60"
                : selectedFiles.length > 0
                ? "border-emerald-300/80 bg-emerald-50/30 hover:border-emerald-400"
                : "border-zinc-200 hover:border-zinc-400 bg-zinc-50/50 hover:bg-zinc-50"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".xlsx,.xls,.csv,.zip"
              onChange={(e) => handleFilesAdded(e.target.files)}
              className="hidden"
            />
            <div
              className={`w-10 h-10 rounded-xl mx-auto mb-2 flex items-center justify-center ${
                isDragging
                  ? "bg-blue-100 text-blue-600"
                  : selectedFiles.length > 0
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-white border border-zinc-200 text-zinc-500 shadow-2xs"
              }`}
            >
              <UploadCloud className="w-5 h-5" />
            </div>
            <div className="text-xs font-semibold text-zinc-800">
              {selectedFiles.length > 0
                ? `${selectedFiles.length} report file${
                    selectedFiles.length > 1 ? "s" : ""
                  } ready — click to replace`
                : "Drop your Meesho GST report here, or click to browse"}
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              Supports monthly <span className="font-mono text-zinc-500">gst_*.zip</span>,{" "}
              <span className="font-mono text-zinc-500">tcs_sales.xlsx</span> &amp;{" "}
              <span className="font-mono text-zinc-500">tcs_sales_return.xlsx</span>
            </div>
          </div>

          {/* Selected Files List */}
          {selectedFiles.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  Selected Files ({selectedFiles.length})
                </span>
                {selectedFiles.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFiles([]);
                      setResult(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="text-[11px] text-zinc-500 hover:text-rose-600 font-medium cursor-pointer"
                  >
                    Clear all
                  </button>
                )}
              </div>
              {selectedFiles.map((file, idx) => {
                const isZip = /\.zip$/i.test(file.name);
                return (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          isZip
                            ? "bg-amber-50 text-amber-700 border border-amber-200/80"
                            : "bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                        }`}
                      >
                        {isZip ? (
                          <FileArchive className="w-3.5 h-3.5" />
                        ) : (
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-800 truncate">
                          {file.name}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-400">
                          {formatFileSize(file.size)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFile(idx)}
                      className="text-zinc-400 hover:text-rose-600 p-1 rounded-md hover:bg-rose-50 transition cursor-pointer shrink-0"
                      title="Remove file"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Error Banner */}
        {error && (
          <div className="flex items-start gap-2 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-zinc-100">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-500">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-50 border border-zinc-200/80 text-zinc-700">
              <Calendar className="w-3 h-3 text-zinc-400" />
              <span className="font-semibold">
                {selectedMonthLabel} {year}
              </span>
              <span className="text-zinc-400">({month}{year})</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-fuchsia-50 border border-fuchsia-200/70 text-fuchsia-800 font-sans font-semibold">
              {marketplace}
            </span>
          </div>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isLoading || selectedFiles.length === 0}
            className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:bg-zinc-200 disabled:text-zinc-400 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-2 shadow-2xs transition cursor-pointer"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Generating JSON...</span>
              </>
            ) : (
              <>
                <Receipt className="w-3.5 h-3.5" />
                <span>Generate GSTR-1 JSON</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Results & Download Panel */}
      {result && (
        <div className="space-y-4">
          {/* Success Header & Download CTA */}
          <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-start gap-3">
              <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                <CheckCircle2 className="w-4 h-4" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-emerald-950">
                    GSTR-1 JSON Ready
                  </span>
                  <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-800">
                    {result.gstr1.gstin}
                  </span>
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    Period {result.gstr1.fp}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-800 mt-1">
                  Processed <span className="font-mono font-semibold">{result.summary.forward_rows}</span> forward sales &amp;{" "}
                  <span className="font-mono font-semibold">{result.summary.return_rows}</span> return/RTO rows into{" "}
                  <span className="font-mono font-semibold">{result.summary.b2cs_groups}</span> B2CS groups &amp;{" "}
                  <span className="font-mono font-semibold">{result.summary.hsn_groups}</span> HSN entries.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyJson}
                className="px-3 py-1.5 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-50 text-zinc-800 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? "Copied!" : "Copy JSON"}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="px-3.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download JSON</span>
              </button>
            </div>
          </div>

          {/* Warnings from parser (if any) */}
          {result.summary.warnings && result.summary.warnings.length > 0 && (
            <div className="bg-amber-50/90 border border-amber-200 rounded-xl p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {result.summary.warnings.length} Notice
                  {result.summary.warnings.length > 1 ? "s" : ""} from Report
                  Processing
                </span>
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-800 pl-1">
                {result.summary.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-zinc-200/90 p-3.5 rounded-xl shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  Net Taxable
                </span>
                <IndianRupee className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="text-lg font-bold font-mono text-zinc-900 mt-1.5">
                ₹ {formatINR(result.summary.total_taxable_value)}
              </div>
            </div>
            <div className="bg-white border border-zinc-200/90 p-3.5 rounded-xl shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  Total IGST
                </span>
                <span className="w-2 h-2 rounded-full bg-blue-500" />
              </div>
              <div className="text-lg font-bold font-mono text-blue-700 mt-1.5">
                ₹ {formatINR(result.summary.total_igst)}
              </div>
            </div>
            <div className="bg-white border border-zinc-200/90 p-3.5 rounded-xl shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  CGST + SGST
                </span>
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
              </div>
              <div className="text-lg font-bold font-mono text-emerald-700 mt-1.5">
                ₹ {formatINR(result.summary.total_cgst + result.summary.total_sgst)}
              </div>
            </div>
            <div className="bg-white border border-zinc-200/90 p-3.5 rounded-xl shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  Total Tax Liability
                </span>
                <Layers className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="text-lg font-bold font-mono text-zinc-900 mt-1.5">
                ₹ {formatINR(totalTax)}
              </div>
            </div>
          </div>

          {/* Tabbed Preview Card (B2CS / HSN / Raw JSON) */}
          <div className="bg-white border border-zinc-200/90 rounded-xl overflow-hidden shadow-2xs">
            <div className="px-3 py-2 border-b border-zinc-200/80 bg-zinc-50/90 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 bg-zinc-200/60 p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => setResultTab("b2cs")}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                    resultTab === "b2cs"
                      ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" />
                  <span>Table 7 — B2CS</span>
                  <span className="text-[10px] font-mono px-1.5 rounded-full bg-zinc-100 text-zinc-600">
                    {result.gstr1.b2cs.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setResultTab("hsn")}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                    resultTab === "hsn"
                      ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Table 12 — HSN</span>
                  <span className="text-[10px] font-mono px-1.5 rounded-full bg-zinc-100 text-zinc-600">
                    {result.gstr1.hsn.data.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setResultTab("json")}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                    resultTab === "json"
                      ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Raw JSON</span>
                </button>
              </div>

              <span className="text-[10px] font-mono text-zinc-400">
                {jsonStats.lines} lines • {formatFileSize(jsonStats.bytes)}
              </span>
            </div>

            {resultTab === "b2cs" && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50/70 border-b border-zinc-200/80 text-[10px] uppercase tracking-wider text-zinc-500 font-mono">
                    <tr>
                      <th className="py-2.5 px-3">Supply Type</th>
                      <th className="py-2.5 px-3">POS Code</th>
                      <th className="py-2.5 px-3 text-right">Rate</th>
                      <th className="py-2.5 px-3 text-right">Taxable (₹)</th>
                      <th className="py-2.5 px-3 text-right">IGST (₹)</th>
                      <th className="py-2.5 px-3 text-right">CGST (₹)</th>
                      <th className="py-2.5 px-3 text-right">SGST (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 font-mono text-[11px]">
                    {result.gstr1.b2cs.map((row, i) => (
                      <tr key={i} className="hover:bg-zinc-50/80">
                        <td className="py-2 px-3">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              row.sply_ty === "INTER"
                                ? "bg-blue-50 text-blue-700 border border-blue-200/70"
                                : "bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                            }`}
                          >
                            {row.sply_ty}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-zinc-700">{row.pos}</td>
                        <td className="py-2 px-3 text-right text-zinc-600">
                          {row.rt}%
                        </td>
                        <td className="py-2 px-3 text-right font-semibold text-zinc-900">
                          {formatINR(row.txval)}
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-700">
                          {formatINR(row.iamt)}
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-700">
                          {formatINR(row.camt)}
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-700">
                          {formatINR(row.samt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {b2csTotals && (
                    <tfoot className="bg-zinc-50 border-t border-zinc-200 font-mono text-[11px] font-bold text-zinc-900">
                      <tr>
                        <td className="py-2.5 px-3" colSpan={3}>
                          Total ({result.gstr1.b2cs.length} rows)
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatINR(b2csTotals.txval)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatINR(b2csTotals.iamt)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatINR(b2csTotals.camt)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatINR(b2csTotals.samt)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}

            {resultTab === "hsn" && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50/70 border-b border-zinc-200/80 text-[10px] uppercase tracking-wider text-zinc-500 font-mono">
                    <tr>
                      <th className="py-2.5 px-3">HSN</th>
                      <th className="py-2.5 px-3 text-right">Net Qty</th>
                      <th className="py-2.5 px-3 text-right">Rate</th>
                      <th className="py-2.5 px-3 text-right">Total Value (₹)</th>
                      <th className="py-2.5 px-3 text-right">Taxable (₹)</th>
                      <th className="py-2.5 px-3 text-right">IGST (₹)</th>
                      <th className="py-2.5 px-3 text-right">CGST (₹)</th>
                      <th className="py-2.5 px-3 text-right">SGST (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 font-mono text-[11px]">
                    {result.gstr1.hsn.data.map((row) => (
                      <tr key={row.num} className="hover:bg-zinc-50/80">
                        <td className="py-2 px-3 font-semibold text-zinc-900">
                          {row.hsn_sc}
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-700">
                          {row.qty}
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-600">
                          {row.rt}%
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-700">
                          {formatINR(row.val)}
                        </td>
                        <td className="py-2 px-3 text-right font-semibold text-zinc-900">
                          {formatINR(row.txval)}
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-700">
                          {formatINR(row.iamt)}
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-700">
                          {formatINR(row.camt)}
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-700">
                          {formatINR(row.samt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {hsnTotals && (
                    <tfoot className="bg-zinc-50 border-t border-zinc-200 font-mono text-[11px] font-bold text-zinc-900">
                      <tr>
                        <td className="py-2.5 px-3">
                          Total ({result.gstr1.hsn.data.length})
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {hsnTotals.qty}
                        </td>
                        <td className="py-2.5 px-3 text-right">—</td>
                        <td className="py-2.5 px-3 text-right">
                          {formatINR(hsnTotals.val)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatINR(hsnTotals.txval)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatINR(hsnTotals.iamt)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatINR(hsnTotals.camt)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatINR(hsnTotals.samt)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}

            {resultTab === "json" && (
              <div className="bg-zinc-950 text-zinc-100">
                <div className="px-3.5 py-2 border-b border-zinc-800 flex items-center justify-between text-[11px]">
                  <span className="font-mono text-zinc-400">
                    GSTR1_{result.gstr1.gstin}_{result.gstr1.fp}.json
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyJson}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] font-medium transition cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-4 text-[11px] font-mono leading-relaxed overflow-auto max-h-96 select-text">
                  {formattedJson}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Download Success Popup */}
      {downloadPopup && (
        <div
          onClick={() => setDownloadPopup(null)}
          className="fixed inset-0 z-50 bg-zinc-900/35 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white border border-zinc-200 rounded-xl shadow-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-zinc-200/80 flex items-center justify-between bg-zinc-50">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>GSTR-1 JSON Saved Successfully</span>
              </div>
              <button
                type="button"
                onClick={() => setDownloadPopup(null)}
                className="text-zinc-400 hover:text-zinc-700 p-1 rounded-md hover:bg-zinc-200/60 transition cursor-pointer"
                aria-label="Close popup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <p className="text-xs text-zinc-600 leading-relaxed">
                Your GSTN-ready file{" "}
                <span className="font-mono font-semibold text-zinc-900">
                  {downloadPopup.filename}
                </span>{" "}
                has been saved and is ready to upload to the GST portal.
              </p>

              <div className="bg-zinc-50 border border-zinc-200/90 rounded-lg px-3 py-2.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-0.5">
                  Saved Location
                </div>
                <div className="text-[11px] font-mono text-zinc-700 break-all">
                  {downloadPopup.savedPath ??
                    `Downloads/${downloadPopup.filename}`}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDownloadPopup(null)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-50 text-zinc-700 text-xs font-medium transition cursor-pointer"
                >
                  Done
                </button>
                {downloadPopup.savedPath && (
                  <button
                    type="button"
                    onClick={handleRevealSavedFile}
                    className="px-3.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>View in Folder</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
