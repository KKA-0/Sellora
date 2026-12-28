import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";

export interface UpdateCheckResult {
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  publishedAt?: string | null;
  assetName?: string | null;
  assetSize?: number | null;
  downloadUrl?: string | null;
  platform: string;
}

export interface UpdateDownloadProgress {
  downloaded: number;
  total: number | null;
  percentage: number;
}

export interface InstallResult {
  launched: boolean;
  filePath: string;
  action: string;
  message: string;
}

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up_to_date"
  | "available"
  | "downloading"
  | "installed"
  | "error";

interface UpdaterContextValue {
  isDesktopApp: boolean;
  status: UpdateStatus;
  currentVersion: string;
  updateInfo: UpdateCheckResult | null;
  progress: UpdateDownloadProgress | null;
  installResult: InstallResult | null;
  error: string | null;
  lastCheckedAt: string | null;
  autoCheckEnabled: boolean;
  setAutoCheckEnabled: (enabled: boolean) => void;
  bannerDismissed: boolean;
  dismissBanner: () => void;
  skipVersion: (version: string) => void;
  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  downloadAndInstall: () => Promise<void>;
  openReleasePage: (url?: string) => Promise<void>;
  quitApp: () => Promise<void>;
}

const AUTO_CHECK_KEY = "sellora_auto_check_updates";
const SKIPPED_VERSION_KEY = "sellora_skipped_update_version";
const RELEASES_URL = "https://github.com/KKA-0/Sellora/releases";

const UpdaterContext = createContext<UpdaterContextValue | null>(null);

export const formatBytes = (bytes?: number | null): string => {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
};

export const UpdaterProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const isDesktopApp = isTauri();

  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [currentVersion, setCurrentVersion] = useState<string>("0.1.4");
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [installResult, setInstallResult] = useState<InstallResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(false);

  const [autoCheckEnabled, setAutoCheckEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(AUTO_CHECK_KEY);
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });

  const hasAutoCheckedRef = useRef<boolean>(false);

  const setAutoCheckEnabled = useCallback((enabled: boolean) => {
    setAutoCheckEnabledState(enabled);
    try {
      localStorage.setItem(AUTO_CHECK_KEY, String(enabled));
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!isDesktopApp) return;

    invoke<string>("get_app_version")
      .then((ver) => {
        if (ver) setCurrentVersion(ver);
      })
      .catch(() => {
        // fallback to default
      });

    let unlisten: (() => void) | undefined;
    listen<UpdateDownloadProgress>("update-download-progress", (event) => {
      setProgress(event.payload);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // ignore listener failure
      });

    return () => {
      if (unlisten) unlisten();
    };
  }, [isDesktopApp]);

  const checkForUpdates = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;

      if (!isDesktopApp) {
        if (!silent) {
          setError("In-app updates are available in the Sellora desktop app.");
          setStatus("error");
        }
        return;
      }

      setStatus("checking");
      setError(null);

      try {
        const result = await invoke<UpdateCheckResult>("check_for_update");
        setCurrentVersion(result.currentVersion);
        setUpdateInfo(result);
        setLastCheckedAt(new Date().toISOString());

        if (result.updateAvailable) {
          let skippedVersion: string | null = null;
          try {
            skippedVersion = localStorage.getItem(SKIPPED_VERSION_KEY);
          } catch {
            // ignore
          }

          if (silent && skippedVersion === result.latestVersion) {
            setBannerDismissed(true);
          } else {
            setBannerDismissed(false);
          }
          setStatus("available");
        } else {
          setStatus("up_to_date");
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err
              : "Failed to check for updates";
        if (silent) {
          setStatus("idle");
        } else {
          setError(message);
          setStatus("error");
        }
      }
    },
    [isDesktopApp]
  );

  useEffect(() => {
    if (!isDesktopApp || !autoCheckEnabled || hasAutoCheckedRef.current) return;
    hasAutoCheckedRef.current = true;

    const timer = window.setTimeout(() => {
      void checkForUpdates({ silent: true });
    }, 2500);

    return () => window.clearTimeout(timer);
  }, [isDesktopApp, autoCheckEnabled, checkForUpdates]);

  const openReleasePage = useCallback(
    async (url?: string) => {
      const target = url || updateInfo?.releaseUrl || RELEASES_URL;
      if (isDesktopApp) {
        try {
          await openUrl(target);
          return;
        } catch {
          // fallback below
        }
      }
      window.open(target, "_blank", "noopener,noreferrer");
    },
    [isDesktopApp, updateInfo?.releaseUrl]
  );

  const downloadAndInstall = useCallback(async () => {
    if (!isDesktopApp || !updateInfo) return;

    if (!updateInfo.downloadUrl || !updateInfo.assetName) {
      await openReleasePage(updateInfo.releaseUrl);
      return;
    }

    setStatus("downloading");
    setError(null);
    setProgress({
      downloaded: 0,
      total: updateInfo.assetSize ?? null,
      percentage: 0,
    });

    try {
      const result = await invoke<InstallResult>("download_and_install_update", {
        downloadUrl: updateInfo.downloadUrl,
        assetName: updateInfo.assetName,
      });
      setInstallResult(result);
      setStatus("installed");

      if (result.action === "macos_auto_installing") {
        window.setTimeout(() => {
          void invoke("exit_app");
        }, 600);
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Update download failed";
      setError(message);
      setStatus("error");
    }
  }, [isDesktopApp, updateInfo, openReleasePage]);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
  }, []);

  const skipVersion = useCallback((version: string) => {
    try {
      localStorage.setItem(SKIPPED_VERSION_KEY, version);
    } catch {
      // ignore
    }
    setBannerDismissed(true);
  }, []);

  const quitApp = useCallback(async () => {
    if (!isDesktopApp) return;
    await invoke("exit_app");
  }, [isDesktopApp]);

  return (
    <UpdaterContext.Provider
      value={{
        isDesktopApp,
        status,
        currentVersion,
        updateInfo,
        progress,
        installResult,
        error,
        lastCheckedAt,
        autoCheckEnabled,
        setAutoCheckEnabled,
        bannerDismissed,
        dismissBanner,
        skipVersion,
        checkForUpdates,
        downloadAndInstall,
        openReleasePage,
        quitApp,
      }}
    >
      {children}
    </UpdaterContext.Provider>
  );
};

export const useAppUpdater = (): UpdaterContextValue => {
  const ctx = useContext(UpdaterContext);
  if (!ctx) {
    throw new Error("useAppUpdater must be used inside UpdaterProvider");
  }
  return ctx;
};
