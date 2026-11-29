import * as React from "react";
import { cn } from "../../lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "secondary" | "outline" | "success" | "warning" | "cyan" | "purple" | "destructive";
}

function Badge({ className, variant = "default", ...props }: BadgeProps) {
  const baseStyles = "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2";
  
  const variants = {
    default: "bg-blue-900/60 text-blue-300 border border-blue-700/50",
    secondary: "bg-slate-800 text-slate-300 border border-slate-700",
    outline: "text-slate-300 border border-slate-700",
    success: "bg-emerald-950/80 text-emerald-400 border border-emerald-800/60",
    warning: "bg-amber-950/80 text-amber-400 border border-amber-800/60",
    cyan: "bg-cyan-950/80 text-cyan-300 border border-cyan-700/50 shadow-sm shadow-cyan-950",
    purple: "bg-purple-950/80 text-purple-300 border border-purple-700/50",
    destructive: "bg-red-950/80 text-red-400 border border-red-800/60"
  };

  return (
    <div className={cn(baseStyles, variants[variant], className)} {...props} />
  );
}

export { Badge };
