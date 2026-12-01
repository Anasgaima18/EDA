import React, { useEffect, useRef } from "react";
import { CornerDownLeft, ArrowRight } from "lucide-react";
import { cn } from "../../lib/utils";

interface WatermelonChatInputProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: () => void;
  loading?: boolean;
}

export function WatermelonChatInput({
  value,
  onChange,
  onSubmit,
  loading = false,
}: WatermelonChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    }
  };

  return (
    <div className="flex flex-col p-3 bg-zinc-950 border-t border-zinc-800">
      <div
        className={cn(
          "relative flex items-end gap-2 rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2 transition-colors",
          "focus-within:border-blue-600 focus-within:ring-1 focus-within:ring-blue-600"
        )}
      >
        <span className="text-zinc-500 font-mono text-xs font-bold select-none pb-1">&gt;</span>

        <textarea
          ref={textareaRef}
          id="hardware-prompt-input"
          name="hardware_prompt"
          aria-label="Hardware architecture synthesis prompt"
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Describe any digital or analog hardware to synthesize from scratch (Shift+Enter for new line)..."
          className="flex-1 min-w-0 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 outline-none border-none font-mono resize-none max-h-40 overflow-y-auto leading-relaxed py-0.5"
        />

        <div className="flex items-center space-x-2 flex-shrink-0 pb-0.5">
          <div className="hidden sm:flex items-center space-x-1 px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-[10px] text-zinc-400 font-mono">
            <span>Enter</span>
            <CornerDownLeft className="w-2.5 h-2.5" />
          </div>

          <button
            type="button"
            onClick={onSubmit}
            disabled={!value.trim() || loading}
            className={cn(
              "px-3 py-1 rounded text-xs font-semibold flex items-center space-x-1 transition-colors cursor-pointer",
              value.trim() && !loading
                ? "bg-blue-600 hover:bg-blue-500 text-white"
                : "bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-60"
            )}
          >
            <span>{loading ? "Thinking..." : "Synthesize"}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
