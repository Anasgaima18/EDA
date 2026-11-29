import React from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';

interface ApprovalBannerProps {
  proposedChanges: {
    title: string;
    description: string;
    impact: string;
  };
  onApprove: () => void;
  onReject: () => void;
}

export const HumanInTheLoopApprovalBanner: React.FC<ApprovalBannerProps> = ({
  proposedChanges,
  onApprove,
  onReject
}) => {
  return (
    <div className="bg-amber-950/40 border border-amber-600/60 rounded-xl p-4 font-mono text-xs text-amber-200 flex items-start justify-between shadow-lg mb-4">
      <div className="flex items-start space-x-3">
        <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
        <div>
          <div className="font-bold text-amber-300 text-sm">
            Architectural Modification Approval Required: {proposedChanges.title}
          </div>
          <p className="text-slate-300 text-xs mt-1">
            {proposedChanges.description}
          </p>
          <div className="mt-2 text-[11px] text-amber-400">
            <strong>Impact on Hardware:</strong> {proposedChanges.impact}
          </div>
        </div>
      </div>

      <div className="flex items-center space-x-2 ml-4 flex-shrink-0">
        <button
          onClick={onReject}
          className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 flex items-center space-x-1 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
          <span>Reject</span>
        </button>
        <button
          onClick={onApprove}
          className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center space-x-1 transition-colors shadow-sm"
        >
          <Check className="w-3.5 h-3.5" />
          <span>Approve & Re-Synthesize</span>
        </button>
      </div>
    </div>
  );
};
