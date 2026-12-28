import React, { useState } from "react";
import {
  Download,
  ExternalLink,
  Loader2,
  Sparkles,
  X,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Power,
} from "lucide-react";
import { formatBytes, useAppUpdater } from "../utils/updater";

export const UpdateBanner: React.FC = () => {
  const {
    status,
    updateInfo,
    progress,
    installResult,
    error,
    bannerDismissed,
    dismissBanner,
    skipVersion,
    downloadAndInstall,
    openReleasePage,
    quitApp,
  } = useAppUpdater();

  const [showNotes, setShowNotes] = useState(false);

  const shouldShow =
    !bannerDismissed &&
    updateInfo?.updateAvailable &&
    (status === "available" ||
      status === "downloading" ||
      status === "installed" ||
      status === "error");

  if (!shouldShow || !updateInfo) return null;

  const pct = progress?.percentage ?? 0;

  return (
    <div className="fixed bottom-4 right-4 z-50 w-[380px] max-w-[calc(100vw-2rem)] rounded-xl border border-zinc-200 bg-white shadow-xl overflow-hidden">
      <div className="px-4 py-3 bg-zinc-900 text-white flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold truncate">
              Update Available · v{updateInfo.latestVersion}
            </div>
            <div className="text-[11px] text-zinc-400 truncate">
              Current version: v{updateInfo.currentVersion}
            </div>
          </div>
        </div>
        {status !== "downloading" && (
          <button
            type="button"
            onClick={dismissBanner}
            title="Remind me later"
            className="text-zinc-400 hover:text-white p-1 rounded transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="p-4 space-y-3">
        {status === "available" && (
          <>
            <div className="text-xs text-zinc-600 leading-relaxed">
              A new release of Sellora (<span className="font-medium text-zinc-900">{updateInfo.releaseName}</span>) is ready on GitHub.
              {updateInfo.assetSize ? (
                <span className="text-zinc-400 ml-1">
                  ({formatBytes(updateInfo.assetSize)})
                </span>
              ) : null}
            </div>

            {updateInfo.releaseNotes && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowNotes((v) => !v)}
                  className="flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 transition"
                >
                  {showNotes ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  {showNotes ? "Hide release notes" : "View release notes"}
                </button>
                {showNotes && (
                  <pre className="mt-2 max-h-32 overflow-y-auto rounded-lg bg-zinc-50 border border-zinc-200 p-2.5 text-[11px] text-zinc-700 whitespace-pre-wrap font-sans">
                    {updateInfo.releaseNotes}
                  </pre>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void downloadAndInstall()}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium transition"
              >
                <Download className="w-3.5 h-3.5" />
                {updateInfo.downloadUrl ? "Download & Install" : "Open Release"}
              </button>
              <button
                type="button"
                onClick={() => skipVersion(updateInfo.latestVersion)}
                className="px-2.5 py-2 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-[11px] font-medium text-zinc-600 transition"
              >
                Skip
              </button>
            </div>
          </>
        )}

        {status === "downloading" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-zinc-800">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-700" />
                Downloading update...
              </span>
              <span className="font-mono text-[11px] text-zinc-500">
                {progress?.total
                  ? `${pct}% (${formatBytes(progress.downloaded)} / ${formatBytes(progress.total)})`
                  : formatBytes(progress?.downloaded)}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-zinc-100 overflow-hidden">
              <div
                className="h-full bg-zinc-900 transition-all duration-150"
                style={{ width: `${progress?.total ? pct : 100}%` }}
              />
            </div>
          </div>
        )}

        {status === "installed" && installResult && (
          <div className="space-y-2.5">
            <div className="flex items-start gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
              {installResult.action === "macos_auto_installing" ? (
                <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <div className="font-medium">
                  {installResult.action === "macos_auto_installing"
                    ? "Applying update..."
                    : "Update ready"}
                </div>
                <div className="text-[11px] text-emerald-700/90 leading-relaxed">
                  {installResult.message}
                </div>
              </div>
            </div>
            {installResult.action !== "macos_auto_installing" && (
              <div className="flex items-center gap-2">
                {installResult.action === "installer_launched" && (
                  <button
                    type="button"
                    onClick={() => void quitApp()}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium transition"
                  >
                    <Power className="w-3.5 h-3.5" />
                    Quit Sellora to Install
                  </button>
                )}
                <button
                  type="button"
                  onClick={dismissBanner}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-xs font-medium text-zinc-700 transition"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}

        {status === "error" && error && (
          <div className="space-y-2.5">
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
              {error}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void downloadAndInstall()}
                className="flex-1 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium transition"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => void openReleasePage()}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-xs font-medium text-zinc-700 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                GitHub
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
