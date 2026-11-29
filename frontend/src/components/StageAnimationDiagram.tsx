import React from 'react';
import { ArrowRight, CheckCircle2, XCircle, ShieldAlert, Clock } from 'lucide-react';

interface StageAnimationDiagramProps {
  stages: {
    stage_number: number;
    name: string;
    tools: string[];
  }[];
  currentStage: number;
  selectedStage: number;
  runs: {
    stage_number: number;
    status: string;
  }[];
  onSelectStage: (stageNum: number) => void;
}

export const StageAnimationDiagram: React.FC<StageAnimationDiagramProps> = ({
  stages,
  currentStage,
  selectedStage,
  runs,
  onSelectStage
}) => {
  return (
    <div className="w-full bg-slate-900/60 border border-slate-800 rounded-xl p-4 overflow-x-auto">
      <div className="flex items-center space-x-2 min-w-max pb-1">
        {stages.map((stg, idx) => {
          const run = runs.find(r => r.stage_number === stg.stage_number);
          const isPassed = run?.status === 'passed';
          const isFailed = run?.status === 'failed';
          const isBlocked = run?.status === 'blocked';
          const isSelected = stg.stage_number === selectedStage;
          const isCurrent = stg.stage_number === currentStage;

          return (
            <React.Fragment key={stg.stage_number}>
              <button
                onClick={() => onSelectStage(stg.stage_number)}
                className={`relative px-3.5 py-2.5 rounded-lg border text-left transition-all flex flex-col justify-between w-40 h-20 ${
                  isSelected
                    ? 'bg-cyan-950/60 border-cyan-400 ring-1 ring-cyan-400 shadow-md shadow-cyan-950'
                    : isCurrent
                    ? 'bg-slate-850 border-cyan-700/80'
                    : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="font-mono text-[10px] text-slate-400 font-semibold">
                    STAGE {stg.stage_number}
                  </span>
                  <div>
                    {isPassed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : isFailed ? (
                      <XCircle className="w-3.5 h-3.5 text-red-400" />
                    ) : isBlocked ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                    ) : (
                      <div className="w-3 h-3 rounded-full border border-slate-600" />
                    )}
                  </div>
                </div>

                <div className="truncate text-xs font-semibold text-slate-200 mt-1">
                  {stg.name}
                </div>

                <div className="truncate text-[10px] text-cyan-400/80 font-mono">
                  {stg.tools[0]}
                </div>

                {isCurrent && (
                  <span className="absolute -bottom-1 left-1/2 transform -translate-x-1/2 w-8 h-1 bg-cyan-400 rounded-full animate-pulse" />
                )}
              </button>

              {idx < stages.length - 1 && (
                <div className="flex items-center text-slate-700">
                  <ArrowRight className="w-4 h-4" />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
