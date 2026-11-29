import React from "react";
import { cn } from "../../lib/utils";

interface ShimmerButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  variant?: "cyan" | "blue" | "default";
}

export function ShimmerButton({ children, className, variant = "cyan", ...props }: ShimmerButtonProps) {
  const variantStyles = {
    cyan: "bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold shadow-md shadow-cyan-500/25",
    blue: "bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-md shadow-blue-600/30",
    default: "bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700"
  };

  return (
    <button
      className={cn(
        "relative overflow-hidden px-4 py-2 rounded-lg text-xs font-semibold",
        "transition-all duration-300 group cursor-pointer active:scale-95 disabled:pointer-events-none disabled:opacity-50",
        variantStyles[variant],
        className
      )}
      {...props}
    >
      <span className="relative z-10 flex items-center space-x-2">{children}</span>
      <div
        className={cn(
          "absolute inset-0 -translate-x-full",
          "bg-gradient-to-r from-transparent via-white/25 to-transparent",
          "group-hover:translate-x-full transition-transform duration-700 pointer-events-none"
        )}
      />
    </button>
  );
}
