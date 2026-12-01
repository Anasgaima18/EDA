import React, { useEffect, useRef, useState } from "react";
import { Brain, CheckCircle2, ChevronDown, ChevronRight, Loader2, Maximize2, Minimize2, XCircle } from "lucide-react";

export interface ThinkingStep {
  id: string;
  status: "running" | "done" | "failed";
  title: string;
}

interface ReasoningTraceProps {
  isStreaming: boolean;
  steps: ThinkingStep[];
  thinkingText: string;
  elapsedSec?: number;
  activeLabel?: string;
  doneLabel?: string;
}

/**
 * Shadcn AI Elements / assistant-ui style collapsible Reasoning & Step Trace.
 * Streams live steps + model thinking while active, and auto-collapses once complete.
 */
export const ReasoningTrace: React.FC<ReasoningTraceProps> = ({
  isStreaming,
  steps,
  thinkingText,
  elapsedSec = 0,
  activeLabel = "Thinking & Synthesizing...",
  doneLabel,
}) => {
  const [open, setOpen] = useState<boolean>(true);
  const [expandedLog, setExpandedLog] = useState<boolean>(false);
  const preRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (isStreaming && preRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight;
    }
  }, [thinkingText, isStreaming, open]);

  useEffect(() => {
    const hasFailed = steps.some((s) => s.status === "failed");
    if (isStreaming || hasFailed) {
      setOpen(true);
    } else if (steps.length > 0) {
      const t = setTimeout(() => setOpen(false), 600);
      return () => clearTimeout(t);
    }
  }, [isStreaming, steps]);

  if (!isStreaming && steps.length === 0 && !thinkingText) {
    return null;
  }

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/90 font-mono text-[11px] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-zinc-900/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center space-x-2">
          {isStreaming ? (
            <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin" />
          ) : (
            <Brain className="w-3.5 h-3.5 text-purple-400" />
          )}
          <span className={isStreaming ? "text-blue-300 font-semibold animate-pulse" : "text-zinc-300 font-semibold"}>
            {isStreaming
              ? activeLabel
              : doneLabel || `Thought for ${elapsedSec.toFixed(1)}s · ${steps.length} steps`}
          </span>
        </div>
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />
        )}
      </button>

      {open && (
        <div className="px-3 pb-2.5 pt-1 border-t border-zinc-800/80 space-y-2">
          {steps.length > 0 && (
            <div className="space-y-1.5">
              {steps.map((s) => (
                <div key={s.id} className="flex items-start space-x-2 text-[11px]">
                  {s.status === "running" && (
                    <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin mt-0.5 flex-shrink-0" />
                  )}
                  {s.status === "done" && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 flex-shrink-0" />
                  )}
                  {s.status === "failed" && (
                    <XCircle className="w-3.5 h-3.5 text-red-400 mt-0.5 flex-shrink-0" />
                  )}
                  <span
                    className={
                      s.status === "running"
                        ? "text-zinc-100 font-medium"
                        : s.status === "done"
                        ? "text-zinc-400"
                        : "text-red-300"
                    }
                  >
                    {s.title}
                  </span>
                </div>
              ))}
            </div>
          )}

          {thinkingText && (
            <div className="relative">
              <div className="flex justify-end mb-1">
                <button
                  type="button"
                  onClick={() => setExpandedLog((e) => !e)}
                  className="inline-flex items-center space-x-1 text-[10px] text-zinc-400 hover:text-zinc-200 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 cursor-pointer"
                >
                  {expandedLog ? <Minimize2 className="w-2.5 h-2.5" /> : <Maximize2 className="w-2.5 h-2.5" />}
                  <span>{expandedLog ? "Compact" : "Full Log"}</span>
                </button>
              </div>
              <pre
                ref={preRef}
                className={`p-2 rounded bg-zinc-900/70 border border-zinc-800/70 text-[10px] text-zinc-400 whitespace-pre-wrap overflow-y-auto leading-relaxed ${
                  expandedLog ? "max-h-none" : "max-h-80"
                }`}
              >
                {thinkingText.trim()}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
