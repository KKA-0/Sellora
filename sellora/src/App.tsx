import { useCallback, useEffect, useRef, useState } from "react";
import { AuthGateway } from "./components/AuthGateway";
import { BackendLoadingScreen } from "./components/BackendLoadingScreen";
import { Dashboard } from "./components/Dashboard";
import { UpdateBanner } from "./components/UpdateBanner";
import { WorkspaceSession } from "./types";
import { API_BASE } from "./utils/ordersStorage";
import { UpdaterProvider } from "./utils/updater";
import "./App.css";

type BackendStatus = "checking" | "ready" | "unavailable";

const HEALTH_TIMEOUT_MS = 2500;
const RETRY_INTERVAL_MS = 1500;
const READY_POLL_INTERVAL_MS = 10000;
const MAX_CONSECUTIVE_FAILURES_WHEN_READY = 2;

function App() {
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [healthAttempt, setHealthAttempt] = useState<number>(0);
  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(true);
  const [healthError, setHealthError] = useState<string | null>(null);
  const consecutiveFailuresRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);

  const [session, setSession] = useState<WorkspaceSession | null>(() => {
    try {
      const saved = localStorage.getItem("sellora_session");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const checkBackendHealth = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsCheckingHealth(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);

    try {
      const res = await fetch(`${API_BASE}/health`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from /health`);
      }

      const data = (await res.json()) as { status?: string };
      if (data?.status !== "healthy") {
        throw new Error("Backend reported unhealthy status");
      }

      consecutiveFailuresRef.current = 0;
      setHealthError(null);
      setHealthAttempt(0);
      setBackendStatus("ready");
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === "AbortError"
          ? "Connection timed out waiting for port 8000"
          : err instanceof Error
            ? err.message
            : "Could not reach backend API";

      consecutiveFailuresRef.current += 1;
      setHealthError(message);
      setHealthAttempt((prev) => prev + 1);

      setBackendStatus((prev) => {
        if (
          prev === "ready" &&
          consecutiveFailuresRef.current < MAX_CONSECUTIVE_FAILURES_WHEN_READY
        ) {
          return prev;
        }
        return "unavailable";
      });
    } finally {
      window.clearTimeout(timeoutId);
      inFlightRef.current = false;
      setIsCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    void checkBackendHealth();

    const intervalMs =
      backendStatus === "ready" ? READY_POLL_INTERVAL_MS : RETRY_INTERVAL_MS;
    const intervalId = window.setInterval(() => {
      void checkBackendHealth();
    }, intervalMs);

    const handleFocus = () => {
      if (backendStatus !== "ready") {
        void checkBackendHealth();
      }
    };
    window.addEventListener("focus", handleFocus);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [backendStatus, checkBackendHealth]);

  const handleStartSession = (newSession: WorkspaceSession) => {
    setSession(newSession);
    try {
      localStorage.setItem("sellora_session", JSON.stringify(newSession));
      const rawProfiles = localStorage.getItem("sellora_profiles");
      const existing: WorkspaceSession[] = rawProfiles ? JSON.parse(rawProfiles) : [];
      const keyOf = (s: WorkspaceSession) =>
        `${s.mode}:${(s.businessName || "").trim().toLowerCase()}:${(s.email || "").trim().toLowerCase()}`;
      const filtered = existing.filter((p) => keyOf(p) !== keyOf(newSession));
      localStorage.setItem("sellora_profiles", JSON.stringify([newSession, ...filtered]));
    } catch (e) {
      console.error("Failed to save session:", e);
    }
  };

  const handleExitSession = () => {
    setSession(null);
    try {
      localStorage.removeItem("sellora_session");
    } catch (e) {
      console.error("Failed to remove session:", e);
    }
  };

  const renderContent = () => {
    if (backendStatus !== "ready") {
      return (
        <BackendLoadingScreen
          attempt={healthAttempt}
          isChecking={isCheckingHealth}
          lastError={healthError}
          onRetry={() => {
            void checkBackendHealth();
          }}
        />
      );
    }

    if (!session) {
      return <AuthGateway onStartSession={handleStartSession} />;
    }

    return <Dashboard session={session} onExitSession={handleExitSession} />;
  };

  return (
    <UpdaterProvider>
      {renderContent()}
      <UpdateBanner />
    </UpdaterProvider>
  );
}

export default App;
