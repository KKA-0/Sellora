import React, { useState, useRef } from "react";
import {
  UploadCloud,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  X,
  Receipt,
  FolderOpen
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
  { value: "01", label: "01 - January" },
  { value: "02", label: "02 - February" },
  { value: "03", label: "03 - March" },
  { value: "04", label: "04 - April" },
  { value: "05", label: "05 - May" },
  { value: "06", label: "06 - June" },
  { value: "07", label: "07 - July" },
  { value: "08", label: "08 - August" },
  { value: "09", label: "09 - September" },
  { value: "10", label: "10 - October" },
  { value: "11", label: "11 - November" },
  { value: "12", label: "12 - December" }
];

const YEARS = ["2024", "2025", "2026", "2027"];

export const GstView: React.FC<GstViewProps> = ({ session }) => {
  const [marketplace, setMarketplace] = useState<"Meesho" | "Amazon" | "Flipkart">("Meesho");
  const [year, setYear] = useState<string>("2026");
  const [month, setMonth] = useState<string>("10");
  const [gstin, setGstin] = useState<string>(session.gstin || "");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Gstr1Response | null>(null);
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
      setError("Please select .xlsx, .xls, .csv, or .zip Meesho report files.");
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
      setError(`${marketplace} GSTR-1 generator is coming soon. Please select Meesho.`);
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
      if (gstin.trim()) {
        formData.append("gstin", gstin.trim().toUpperCase());
      }

      const response = await fetch(`${API_BASE}/api/gst/meesho/gstr1`, {
        method: "POST",
        body: formData
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || "Failed to generate GSTR-1 JSON.");
      }

      setResult(data as Gstr1Response);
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

  const handleDownloadJson = async () => {
    if (!result) return;
    const filename = `GSTR1_${result.gstr1.gstin}_${result.gstr1.fp}.json`;
    const payload = JSON.stringify(result.gstr1, null, 2);

    try {
      if (isTauri()) {
        const savedPath = await invoke<string>("save_download_file", {
          filename,
          content: payload
        });
        const actualName = savedPath.split(/[/\\]/).pop() || filename;
        setDownloadPopup({ filename: actualName, savedPath });
        return;
      }

      const blob = new Blob([payload], { type: "application/json" });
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
    if (!result) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(result.gstr1, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const totalTax = result
    ? result.summary.total_igst + result.summary.total_cgst + result.summary.total_sgst
    : 0;

  return (
    <div className="space-y-4 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-zinc-900 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-zinc-500" />
            <span>GSTR-1 Portal JSON Generator</span>
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Select your filing period and marketplace, upload your report Excel/ZIP, and download the GSTN-ready GSTR-1 JSON.
          </p>
        </div>
        <div className="text-[11px] font-mono text-zinc-500 bg-zinc-50 border border-zinc-200 px-2.5 py-1 rounded">
          Schema: GST3.0.4 (B2CS + HSN)
        </div>
      </div>

      {/* Configuration & Upload Card */}
      <div className="bg-white border border-zinc-200/90 rounded-lg p-4 shadow-2xs space-y-4">
        {/* Step 1: Marketplace, Year, Month, Optional GSTIN */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Marketplace */}
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 uppercase tracking-wider mb-1">
              Marketplace
            </label>
            <div className="grid grid-cols-3 gap-1 bg-zinc-100 p-0.5 rounded-md border border-zinc-200">
              {(["Meesho", "Amazon", "Flipkart"] as const).map((ch) => {
                const isSelected = marketplace === ch;
                const isDisabled = ch !== "Meesho";
                return (
                  <button
                    key={ch}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => setMarketplace(ch)}
                    title={isDisabled ? `${ch} support coming soon` : `Select ${ch}`}
                    className={`py-1.5 px-2 rounded text-xs font-medium transition ${
                      isSelected
                        ? "bg-white text-zinc-900 shadow-2xs font-semibold"
                        : isDisabled
                        ? "text-zinc-400 cursor-not-allowed"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    {ch}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Year */}
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 uppercase tracking-wider mb-1">
              Year
            </label>
            <select
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                setResult(null);
              }}
              className="w-full bg-white border border-zinc-200 rounded-md px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-zinc-400"
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          {/* Month */}
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 uppercase tracking-wider mb-1">
              Month
            </label>
            <select
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setResult(null);
              }}
              className="w-full bg-white border border-zinc-200 rounded-md px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-zinc-400"
            >
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          {/* Optional GSTIN */}
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 uppercase tracking-wider mb-1">
              GSTIN <span className="text-zinc-400 font-normal lowercase">(auto if blank)</span>
            </label>
            <input
              type="text"
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              placeholder="e.g. 23EGMPA6366M1Z1"
              maxLength={15}
              className="w-full bg-white border border-zinc-200 rounded-md px-2.5 py-1.5 text-xs font-mono text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
            />
          </div>
        </div>

        {/* Step 2: File Dropzone */}
        <div>
          <label className="block text-[11px] font-semibold text-zinc-600 uppercase tracking-wider mb-1.5">
            Meesho GST Report File (.zip, .xlsx, .xls, .csv)
          </label>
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
            className={`border border-dashed rounded-lg p-5 text-center cursor-pointer transition ${
              isDragging
                ? "border-zinc-900 bg-zinc-50"
                : "border-zinc-300 hover:border-zinc-400 bg-zinc-50/50"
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
            <UploadCloud className="w-6 h-6 text-zinc-400 mx-auto mb-1.5" />
            <div className="text-xs font-medium text-zinc-800">
              Click to upload or drag & drop your Meesho report
            </div>
            <div className="text-[11px] text-zinc-400 mt-0.5">
              Supports Meesho monthly <span className="font-mono">gst_*.zip</span>,{" "}
              <span className="font-mono">tcs_sales.xlsx</span> +{" "}
              <span className="font-mono">tcs_sales_return.xlsx</span>
            </div>
          </div>

          {/* Selected Files List */}
          {selectedFiles.length > 0 && (
            <div className="mt-2.5 space-y-1.5">
              {selectedFiles.map((file, idx) => (
                <div
                  key={`${file.name}-${idx}`}
                  className="flex items-center justify-between bg-zinc-50 border border-zinc-200 rounded-md px-3 py-1.5 text-xs"
                >
                  <div className="flex items-center gap-2 truncate">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="font-medium text-zinc-800 truncate">{file.name}</span>
                    <span className="text-[11px] font-mono text-zinc-400">
                      ({(file.size / 1024).toFixed(1)} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    className="text-zinc-400 hover:text-zinc-700 p-0.5"
                    title="Remove file"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Error Banner */}
        {error && (
          <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 rounded-md p-2.5 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-[11px] font-mono text-zinc-500">
            Filing Period: <span className="font-semibold text-zinc-800">{month}{year}</span> • Channel:{" "}
            <span className="font-semibold text-zinc-800">{marketplace}</span>
          </div>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isLoading || selectedFiles.length === 0}
            className="px-4 py-1.5 rounded-md bg-zinc-900 hover:bg-zinc-800 disabled:bg-zinc-300 disabled:cursor-not-allowed text-white text-xs font-medium flex items-center gap-1.5 transition"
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
        <div className="space-y-3">
          {/* Success Header & Download CTA */}
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-emerald-950">
                  GSTR-1 JSON Ready for {result.gstr1.gstin} (Period {result.gstr1.fp})
                </div>
                <div className="text-[11px] text-emerald-800 mt-0.5">
                  Processed {result.summary.forward_rows} forward sales and {result.summary.return_rows} return/RTO rows into{" "}
                  {result.summary.b2cs_groups} B2CS groups & {result.summary.hsn_groups} HSN entries.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyJson}
                className="px-3 py-1.5 rounded-md bg-white border border-zinc-200 hover:bg-zinc-50 text-zinc-800 text-xs font-medium flex items-center gap-1.5 transition"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? "Copied" : "Copy JSON"}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="px-3.5 py-1.5 rounded-md bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download GSTR-1 JSON</span>
              </button>
            </div>
          </div>

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-zinc-200/90 p-3 rounded-lg">
              <div className="text-[11px] text-zinc-400 font-medium">Net Taxable Value</div>
              <div className="text-base font-bold font-mono text-zinc-900 mt-0.5">
                ₹ {result.summary.total_taxable_value.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-white border border-zinc-200/90 p-3 rounded-lg">
              <div className="text-[11px] text-zinc-400 font-medium">Total IGST</div>
              <div className="text-base font-bold font-mono text-zinc-900 mt-0.5">
                ₹ {result.summary.total_igst.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-white border border-zinc-200/90 p-3 rounded-lg">
              <div className="text-[11px] text-zinc-400 font-medium">CGST + SGST</div>
              <div className="text-base font-bold font-mono text-zinc-900 mt-0.5">
                ₹ {(result.summary.total_cgst + result.summary.total_sgst).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-white border border-zinc-200/90 p-3 rounded-lg">
              <div className="text-[11px] text-zinc-400 font-medium">Total Tax Liability</div>
              <div className="text-base font-bold font-mono text-zinc-900 mt-0.5">
                ₹ {totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          {/* B2CS Breakdown Table */}
          <div className="bg-white border border-zinc-200/90 rounded-lg overflow-hidden">
            <div className="px-3.5 py-2 border-b border-zinc-200/80 bg-zinc-50 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-800">Table 7 — B2CS Summary</span>
              <span className="text-[11px] font-mono text-zinc-500">{result.gstr1.b2cs.length} rows</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50/70 border-b border-zinc-200/80 text-[11px] text-zinc-500 font-mono">
                  <tr>
                    <th className="py-2 px-3">Supply Type</th>
                    <th className="py-2 px-3">POS Code</th>
                    <th className="py-2 px-3 text-right">Rate (%)</th>
                    <th className="py-2 px-3 text-right">Taxable (₹)</th>
                    <th className="py-2 px-3 text-right">IGST (₹)</th>
                    <th className="py-2 px-3 text-right">CGST (₹)</th>
                    <th className="py-2 px-3 text-right">SGST (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 font-mono text-[11px]">
                  {result.gstr1.b2cs.map((row, i) => (
                    <tr key={i} className="hover:bg-zinc-50/70">
                      <td className="py-2 px-3 font-semibold text-zinc-800">{row.sply_ty}</td>
                      <td className="py-2 px-3 text-zinc-700">{row.pos}</td>
                      <td className="py-2 px-3 text-right text-zinc-700">{row.rt}%</td>
                      <td className="py-2 px-3 text-right text-zinc-900">{row.txval.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right text-zinc-700">{row.iamt.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right text-zinc-700">{row.camt.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right text-zinc-700">{row.samt.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* HSN Summary Table */}
          <div className="bg-white border border-zinc-200/90 rounded-lg overflow-hidden">
            <div className="px-3.5 py-2 border-b border-zinc-200/80 bg-zinc-50 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-800">Table 12 — HSN Summary</span>
              <span className="text-[11px] font-mono text-zinc-500">{result.gstr1.hsn.data.length} HSN codes</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50/70 border-b border-zinc-200/80 text-[11px] text-zinc-500 font-mono">
                  <tr>
                    <th className="py-2 px-3">HSN</th>
                    <th className="py-2 px-3 text-right">Net Qty</th>
                    <th className="py-2 px-3 text-right">Rate (%)</th>
                    <th className="py-2 px-3 text-right">Total Value (₹)</th>
                    <th className="py-2 px-3 text-right">Taxable (₹)</th>
                    <th className="py-2 px-3 text-right">IGST (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 font-mono text-[11px]">
                  {result.gstr1.hsn.data.map((row) => (
                    <tr key={row.num} className="hover:bg-zinc-50/70">
                      <td className="py-2 px-3 font-semibold text-zinc-800">{row.hsn_sc}</td>
                      <td className="py-2 px-3 text-right text-zinc-700">{row.qty}</td>
                      <td className="py-2 px-3 text-right text-zinc-700">{row.rt}%</td>
                      <td className="py-2 px-3 text-right text-zinc-700">{row.val.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right text-zinc-900">{row.txval.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right text-zinc-700">{row.iamt.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Download Success Popup */}
      {downloadPopup && (
        <div
          onClick={() => setDownloadPopup(null)}
          className="fixed inset-0 z-50 bg-zinc-900/30 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white border border-zinc-200 rounded-lg shadow-lg overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-zinc-200/80 flex items-center justify-between bg-zinc-50">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>GSTR-1 JSON Saved Successfully</span>
              </div>
              <button
                type="button"
                onClick={() => setDownloadPopup(null)}
                className="text-zinc-400 hover:text-zinc-600 p-0.5 rounded"
                aria-label="Close popup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <p className="text-xs text-zinc-600">
                Your GSTN-ready file <span className="font-semibold text-zinc-900">{downloadPopup.filename}</span> has been saved.
              </p>

              <div className="bg-zinc-50 border border-zinc-200/90 rounded-md px-3 py-2">
                <div className="text-[10px] font-medium uppercase tracking-wide text-zinc-400 mb-0.5">
                  Saved Location
                </div>
                <div className="text-[11px] font-mono text-zinc-700 break-all">
                  {downloadPopup.savedPath ?? `Downloads/${downloadPopup.filename}`}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDownloadPopup(null)}
                  className="px-3 py-1.5 rounded-md bg-white border border-zinc-200 hover:bg-zinc-50 text-zinc-700 text-xs font-medium transition"
                >
                  Done
                </button>
                {downloadPopup.savedPath && (
                  <button
                    type="button"
                    onClick={handleRevealSavedFile}
                    className="px-3.5 py-1.5 rounded-md bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium flex items-center gap-1.5 transition"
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
