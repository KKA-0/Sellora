import React from "react";
import { Loader2, RefreshCw, Server } from "lucide-react";
import { API_BASE } from "../utils/ordersStorage";

interface BackendLoadingScreenProps {
  attempt: number;
  isChecking: boolean;
  lastError: string | null;
  onRetry: () => void;
}

export const BackendLoadingScreen: React.FC<BackendLoadingScreenProps> = ({
  attempt,
  isChecking,
  lastError,
  onRetry,
}) => {
  const isInitialCheck = attempt <= 2;

  return (
    <div className="h-screen w-screen bg-zinc-100/90 text-zinc-900 flex flex-col justify-center items-center p-6 select-none overflow-hidden font-sans">
      <div className="w-full max-w-[460px] bg-white border border-zinc-200/90 rounded-xl shadow-xl shadow-zinc-900/5 flex flex-col overflow-hidden">
        {/* Title Bar */}
        <div className="h-9 bg-zinc-50 border-b border-zinc-200 px-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
            <Server className="w-3.5 h-3.5 text-zinc-500" />
            <span>Sellora</span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-500">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
            <span>Port 8000</span>
          </div>
        </div>

        {/* Main Content */}
        <div className="p-6 flex flex-col items-center text-center">
          <div className="w-12 h-12 rounded-xl bg-zinc-100 border border-zinc-200/80 flex items-center justify-center mb-4">
            <Loader2 className="w-6 h-6 text-zinc-700 animate-spin" />
          </div>

          <h1 className="text-base font-semibold text-zinc-900 tracking-tight">
            {isInitialCheck
              ? "Starting Backend API..."
              : "Backend API Is Not Ready Yet"}
          </h1>
          <p className="mt-1.5 text-xs text-zinc-500 leading-relaxed max-w-[340px]">
            Waiting for the local Sellora API server to finish starting up before
            loading your workspace.
          </p>

          {/* Connection Details */}
          <div className="w-full mt-5 bg-zinc-50 border border-zinc-200/80 rounded-lg p-3 text-left font-mono text-[11px] space-y-1.5">
            <div className="flex items-center justify-between text-zinc-600">
              <span>Endpoint</span>
              <span className="text-zinc-800">{API_BASE}/health</span>
            </div>
            <div className="flex items-center justify-between text-zinc-600">
              <span>Status</span>
              <span className="text-amber-700">
                {isChecking
                  ? "Checking health..."
                  : "Waiting for response..."}
              </span>
            </div>
            {attempt > 0 && (
              <div className="flex items-center justify-between text-zinc-500">
                <span>Attempts</span>
                <span>#{attempt}</span>
              </div>
            )}
            {lastError && !isInitialCheck && (
              <div className="pt-1.5 border-t border-zinc-200/80 text-[10px] text-zinc-500 truncate">
                {lastError}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="w-full mt-5 flex items-center justify-between">
            <span className="text-[11px] text-zinc-400">
              Retrying automatically every 1.5s
            </span>
            <button
              type="button"
              onClick={onRetry}
              disabled={isChecking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isChecking ? "animate-spin" : ""}`}
              />
              <span>Retry Now</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
