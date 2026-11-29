import React, { useState } from 'react';
import { Clock, CheckCircle2, XCircle, Zap, FileText } from 'lucide-react';

interface McmmCornerData {
  corner?: string;
  voltage_v?: number;
  temperature_c?: number;
  path_delay_mode?: string;
  worst_slack_ns?: number;
  status?: string;
}

interface TimingCycleViewerProps {
  clockPeriodNs?: number;
  mcmmCorners?: Record<string, McmmCornerData>;
  timingReport?: string;
}

export const InteractiveTimingCycleViewer: React.FC<TimingCycleViewerProps> = ({
  clockPeriodNs = 50.0,
  mcmmCorners,
  timingReport = '',
}) => {
  const cornerKeys = mcmmCorners ? Object.keys(mcmmCorners) : [];
  const [activeKey, setActiveKey] = useState<string>(
    cornerKeys.includes('typical') ? 'typical' : cornerKeys[0] || 'slow_wcs'
  );

  if (!mcmmCorners || cornerKeys.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-12 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-400 font-mono text-xs">
        <Clock className="w-6 h-6 mb-2 text-zinc-500" />
        <span>No OpenSTA timing report generated yet. Run Stage 6 (Static Timing Analysis) to compute real WCS / TYP / BCF slacks.</span>
      </div>
    );
  }

  const currentKey = mcmmCorners[activeKey] ? activeKey : cornerKeys[0];
  const current = mcmmCorners[currentKey] || {};
  const slackNs = Number(current.worst_slack_ns ?? 0);
  const arrivalNs = Math.max(0, +(clockPeriodNs - slackNs).toFixed(2));
  const met = current.status === 'MET';

  return (
    <div className="space-y-4 font-mono text-xs">
      {/* Corner Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {cornerKeys.map((cKey) => {
            const c = mcmmCorners[cKey];
            const isSelected = currentKey === cKey;
            const dotColor = cKey.includes('slow') ? '#ef4444' : cKey.includes('fast') ? '#38bdf8' : '#10b981';
            return (
              <button
                key={cKey}
                type="button"
                onClick={() => setActiveKey(cKey)}
                className={`px-3 py-1.5 rounded border transition-colors flex items-center space-x-1.5 cursor-pointer text-xs ${
                  isSelected
                    ? 'bg-zinc-800 text-white border-zinc-600 font-semibold'
                    : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: dotColor }} />
                <span>{c.corner || cKey}</span>
              </button>
            );
          })}
        </div>
        <span className="text-[10px] text-zinc-500">Engine: Real OpenSTA (OpenROAD)</span>
      </div>

      {/* Signoff KPI Cards */}
      <div className="grid grid-cols-4 gap-3">
        <div className="bg-zinc-900 border border-zinc-800 rounded p-3 space-y-1">
          <div className="text-[10px] uppercase text-zinc-500 font-bold">Corner PVT</div>
          <div className="text-zinc-100 font-bold flex items-center space-x-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>{current.voltage_v ?? '—'}V / {current.temperature_c ?? '—'}°C</span>
          </div>
          <div className="text-[10px] text-zinc-500">Mode: {current.path_delay_mode || 'max'}</div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded p-3 space-y-1">
          <div className="text-[10px] uppercase text-zinc-500 font-bold">Target Frequency</div>
          <div className="text-zinc-100 font-bold">{(1000 / Math.max(1, clockPeriodNs)).toFixed(1)} MHz</div>
          <div className="text-[10px] text-zinc-500">Period: {clockPeriodNs.toFixed(2)} ns</div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded p-3 space-y-1">
          <div className="text-[10px] uppercase text-zinc-500 font-bold">Est. Data Arrival</div>
          <div className="text-zinc-100 font-bold">{arrivalNs.toFixed(2)} ns</div>
          <div className="text-[10px] text-zinc-500">Required: {clockPeriodNs.toFixed(2)} ns</div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded p-3 space-y-1">
          <div className="text-[10px] uppercase text-zinc-500 font-bold">OpenSTA Worst Slack</div>
          <div className={`font-bold flex items-center space-x-1 ${met ? 'text-emerald-400' : 'text-red-400'}`}>
            {met ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
            <span>{slackNs >= 0 ? `+${slackNs.toFixed(2)} ns` : `${slackNs.toFixed(2)} ns`}</span>
          </div>
          <div className={`text-[10px] font-semibold uppercase ${met ? 'text-emerald-500' : 'text-red-400'}`}>
            {current.status || 'UNKNOWN'}
          </div>
        </div>
      </div>

      {/* Visual Timing Budget Bar */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 space-y-2">
        <div className="flex justify-between text-xs text-zinc-400">
          <span>Arrival: <strong className="text-zinc-200">{arrivalNs.toFixed(2)} ns</strong></span>
          <span>Period: <strong className="text-zinc-200">{clockPeriodNs.toFixed(2)} ns</strong></span>
          <span>
            Slack:{' '}
            <strong className={met ? 'text-emerald-400' : 'text-red-400'}>
              {slackNs >= 0 ? `+${slackNs.toFixed(2)} ns` : `${slackNs.toFixed(2)} ns`}
            </strong>
          </span>
        </div>
        <div className="w-full bg-zinc-950 h-3 rounded overflow-hidden border border-zinc-800 flex">
          <div
            className="bg-blue-600 h-full transition-all"
            style={{ width: `${Math.min(100, Math.max(0, (arrivalNs / clockPeriodNs) * 100))}%` }}
            title="Data Path Arrival"
          />
          {slackNs > 0 && (
            <div
              className="bg-emerald-500/80 h-full transition-all"
              style={{ width: `${Math.min(100, (slackNs / clockPeriodNs) * 100)}%` }}
              title="Positive Timing Slack"
            />
          )}
        </div>
      </div>

      {/* Real OpenSTA Raw Report */}
      {timingReport && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between text-zinc-300">
            <span className="flex items-center space-x-2 font-semibold text-xs">
              <FileText className="w-3.5 h-3.5 text-blue-400" />
              <span>timing_report_mcmm.rpt (OpenSTA Critical Path Checks)</span>
            </span>
            <span className="text-[10px] text-zinc-500">WCS · TYP · BCF</span>
          </div>
          <pre className="p-3 bg-zinc-950 text-zinc-300 text-[11px] leading-relaxed overflow-auto max-h-[320px] select-text">
            {timingReport}
          </pre>
        </div>
      )}
    </div>
  );
};
