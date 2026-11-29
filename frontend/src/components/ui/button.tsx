import * as React from "react";
import { cn } from "../../lib/utils";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "secondary" | "outline" | "ghost" | "cyan" | "glow" | "destructive";
  size?: "default" | "sm" | "lg" | "icon";
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "default", ...props }, ref) => {
    const baseStyles = "inline-flex items-center justify-center whitespace-nowrap rounded-lg text-xs font-semibold ring-offset-background transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer active:scale-95";
    
    const variants = {
      default: "bg-blue-600 text-white hover:bg-blue-500 shadow-sm shadow-blue-900/30",
      cyan: "bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold shadow-md shadow-cyan-500/25",
      glow: "bg-gradient-to-r from-blue-600 via-cyan-500 to-teal-400 text-slate-950 font-bold shadow-lg shadow-cyan-500/20 hover:brightness-110",
      secondary: "bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700/80",
      outline: "border border-slate-700 bg-transparent text-slate-300 hover:bg-slate-800 hover:text-white",
      ghost: "hover:bg-slate-800/80 text-slate-300 hover:text-white",
      destructive: "bg-red-500/20 text-red-400 border border-red-500/30 hover:bg-red-500/30"
    };

    const sizes = {
      default: "h-9 px-4 py-2",
      sm: "h-7 rounded-md px-2.5 text-[11px]",
      lg: "h-11 rounded-lg px-6 text-sm",
      icon: "h-8 w-8 p-0"
    };

    return (
      <button
        className={cn(baseStyles, variants[variant], sizes[size], className)}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button };
