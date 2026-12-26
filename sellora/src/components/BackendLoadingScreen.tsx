import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";

interface BackendLoadingScreenProps {
  attempt: number;
  isChecking: boolean;
  lastError: string | null;
  onRetry: () => void;
}

const LAUNCH_STEPS = [
  { threshold: 0, label: "Starting Sellora..." },
  { threshold: 25, label: "Initializing local workspace..." },
  { threshold: 55, label: "Loading your business tools..." },
  { threshold: 80, label: "Almost ready..." },
];

export const BackendLoadingScreen: React.FC<BackendLoadingScreenProps> = ({
  attempt,
  isChecking,
  onRetry,
}) => {
  const [progress, setProgress] = useState<number>(8);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 94) return prev;
        // Smoothly ease toward 94% so the bar always feels alive
        const remaining = 94 - prev;
        const step = Math.max(0.4, remaining * 0.08);
        return Math.min(94, Number((prev + step).toFixed(1)));
      });
    }, 180);

    return () => window.clearInterval(timer);
  }, []);

  const stageLabel = useMemo(() => {
    if (attempt >= 8) {
      return "Still preparing your workspace...";
    }
    let current = LAUNCH_STEPS[0].label;
    for (const step of LAUNCH_STEPS) {
      if (progress >= step.threshold) {
        current = step.label;
      }
    }
    return current;
  }, [attempt, progress]);

  const roundedProgress = Math.round(progress);
  const showSlowLaunchAction = attempt >= 8;

  return (
    <div className="relative h-screen w-screen bg-gradient-to-b from-zinc-50 via-white to-zinc-100 text-zinc-900 flex flex-col justify-center items-center p-6 select-none overflow-hidden font-sans">
      {/* Subtle ambient background glow */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="w-[420px] h-[420px] rounded-full bg-zinc-200/40 blur-3xl animate-pulse" />
      </div>

      <div className="relative w-full max-w-[380px] flex flex-col items-center text-center">
        {/* Animated Brand Mark */}
        <div className="relative mb-6 flex items-center justify-center">
          <div
            className="absolute w-20 h-20 rounded-2xl bg-zinc-900/5 animate-ping"
            style={{ animationDuration: "2.4s" }}
          />
          <div className="absolute w-18 h-18 rounded-2xl border border-zinc-200/80 animate-pulse" />
          <div className="animate-sellora-float relative w-16 h-16 rounded-2xl bg-zinc-900 text-white shadow-xl shadow-zinc-900/15 flex items-center justify-center">
            <span className="text-2xl font-bold tracking-tight">S</span>
            <Sparkles className="w-3.5 h-3.5 text-emerald-400 absolute -top-1 -right-1 drop-shadow" />
          </div>
        </div>

        {/* Title & Subtitle */}
        <h1 className="text-lg font-semibold text-zinc-900 tracking-tight">
          Launching Sellora
        </h1>
        <p className="mt-1.5 text-xs text-zinc-500 h-4 transition-opacity duration-300">
          {stageLabel}
        </p>

        {/* Progress Bar */}
        <div className="w-full mt-6 space-y-2">
          <div className="relative w-full h-2 rounded-full bg-zinc-200/80 overflow-hidden shadow-inner">
            <div
              className="relative h-full rounded-full bg-zinc-900 transition-all duration-300 ease-out overflow-hidden"
              style={{ width: `${progress}%` }}
            >
              <div className="animate-sellora-shimmer absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/30 to-transparent" />
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-zinc-400 font-mono">
            <span>Preparing workspace</span>
            <span>{roundedProgress}%</span>
          </div>
        </div>

        {/* Quiet fallback action only if launch takes noticeably longer */}
        {showSlowLaunchAction && (
          <div className="mt-6 flex flex-col items-center gap-2">
            <span className="text-[11px] text-zinc-400">
              Taking a little longer than usual
            </span>
            <button
              type="button"
              onClick={onRetry}
              disabled={isChecking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 disabled:opacity-50 transition-colors cursor-pointer shadow-2xs"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isChecking ? "animate-spin" : ""}`}
              />
              <span>Retry</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
