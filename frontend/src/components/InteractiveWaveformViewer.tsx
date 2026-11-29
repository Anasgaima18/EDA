import React, { useMemo, useState } from 'react';
import { Activity, Clock, ZoomIn, ZoomOut, RotateCcw, Search } from 'lucide-react';

interface WaveformViewerProps {
  vcdContent: string;
  loading?: boolean;
}

interface SignalTransition {
  time: number;
  val: string;
}

interface ParsedSignal {
  name: string;
  scope: string;
  id: string;
  width: number;
  transitions: SignalTransition[];
}

const getValueAtTime = (transitions: SignalTransition[], t: number): string => {
  if (!transitions.length) return '0';
  let lo = 0;
  let hi = transitions.length - 1;
  let ans = transitions[0].val;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (transitions[mid].time <= t) {
      ans = transitions[mid].val;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
};

const formatSignalValue = (val: string, width: number): string => {
  if (width === 1) return val;
  const lower = val.toLowerCase();
  if (lower.includes('x')) return 'X';
  if (lower.includes('z')) return 'Z';
  const parsed = parseInt(val, 2);
  if (isNaN(parsed)) return val;
  const hexDigits = Math.max(1, Math.ceil(width / 4));
  return `0x${parsed.toString(16).toUpperCase().padStart(hexDigits, '0')}`;
};

export const InteractiveWaveformViewer: React.FC<WaveformViewerProps> = ({ vcdContent, loading = false }) => {
  const [zoomFactor, setZoomFactor] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [cursorTime, setCursorTime] = useState<number | null>(null);

  // Parse VCD file: $timescale, $scope/$upscope, $var, #timestamps, scalar & vector transitions
  const { signals, maxTime, timescalePs } = useMemo(() => {
    if (!vcdContent) return { signals: [], maxTime: 100, timescalePs: 1000 };

    const lines = vcdContent.split(/\r?\n/);
    const sigById: Record<string, ParsedSignal> = {};
    const orderedSignals: ParsedSignal[] = [];
    const scopeStack: string[] = [];
    let currentTime = 0;
    let maxT = 0;
    let tsPs = 1000; // default 1ns = 1000ps
    let readingTimescale = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      if (line.startsWith('$timescale') || readingTimescale) {
        const tsMatch = line.match(/(\d+)\s*(fs|ps|ns|us|ms|s)\b/i);
        if (tsMatch) {
          const num = parseInt(tsMatch[1], 10) || 1;
          const unit = tsMatch[2].toLowerCase();
          const mult: Record<string, number> = {
            fs: 0.001,
            ps: 1,
            ns: 1000,
            us: 1_000_000,
            ms: 1_000_000_000,
            s: 1_000_000_000_000,
          };
          tsPs = num * (mult[unit] || 1000);
          readingTimescale = false;
        } else if (!line.includes('$end')) {
          readingTimescale = true;
        } else {
          readingTimescale = false;
        }
        continue;
      }

      if (line.startsWith('$scope')) {
        const parts = line.split(/\s+/);
        if (parts.length >= 3) scopeStack.push(parts[2]);
      } else if (line.startsWith('$upscope')) {
        scopeStack.pop();
      } else if (line.startsWith('$var')) {
        const parts = line.split(/\s+/);
        if (parts.length >= 5) {
          const width = parseInt(parts[2], 10) || 1;
          const id = parts[3];
          const name = parts[4];
          const scope = scopeStack.join('.');
          if (!sigById[id]) {
            const sig: ParsedSignal = { name, scope, id, width, transitions: [] };
            sigById[id] = sig;
            orderedSignals.push(sig);
          }
        }
      } else if (line.startsWith('#')) {
        currentTime = parseInt(line.substring(1), 10) || 0;
        if (currentTime > maxT) maxT = currentTime;
      } else if (line.startsWith('b') || line.startsWith('B')) {
        const parts = line.split(/\s+/);
        const val = parts[0].substring(1);
        const id = parts[1];
        if (sigById[id]) {
          const transitions = sigById[id].transitions;
          if (transitions.length > 0 && transitions[transitions.length - 1].time === currentTime) {
            transitions[transitions.length - 1].val = val;
          } else {
            transitions.push({ time: currentTime, val });
          }
        }
      } else if (line.length >= 2 && (line[0] === '0' || line[0] === '1' || line[0] === 'x' || line[0] === 'X' || line[0] === 'z' || line[0] === 'Z')) {
        const val = line[0].toLowerCase();
        const id = line.substring(1);
        if (sigById[id]) {
          const transitions = sigById[id].transitions;
          if (transitions.length > 0 && transitions[transitions.length - 1].time === currentTime) {
            transitions[transitions.length - 1].val = val;
          } else {
            transitions.push({ time: currentTime, val });
          }
        }
      }
    }

    orderedSignals.forEach((sig) => {
      if (sig.transitions.length === 0) {
        sig.transitions.push({ time: 0, val: '0' });
      } else if (sig.transitions[0].time > 0) {
        sig.transitions.unshift({ time: 0, val: sig.transitions[0].val });
      }
    });

    return { signals: orderedSignals, maxTime: Math.max(maxT, 1), timescalePs: tsPs };
  }, [vcdContent]);

  const filteredSignals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return signals;
    return signals.filter(
      (s) => s.name.toLowerCase().includes(q) || s.scope.toLowerCase().includes(q)
    );
  }, [signals, searchQuery]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-500 font-mono text-xs">
        <Activity className="w-5 h-5 mb-2 text-blue-400 animate-spin" />
        <span>Fetching simulation waveform trace from server...</span>
      </div>
    );
  }

  if (!vcdContent) {
    return (
      <div className="flex flex-col items-center justify-center p-12 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-500 font-mono text-xs">
        <Activity className="w-5 h-5 mb-2 text-zinc-400" />
        <span>No VCD trace data available. Run Stage 2 (Simulation) or 'Run All 7 Stages' to generate waveform.</span>
      </div>
    );
  }

  if (!signals.length) {
    return (
      <div className="flex flex-col items-center justify-center p-12 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-500 font-mono text-xs">
        <Activity className="w-5 h-5 mb-2 text-zinc-400" />
        <span>No VCD signals parsed. Run Stage 2 (Simulation) to generate waveform trace.</span>
      </div>
    );
  }

  const baseWidthPx = 800;
  const canvasWidth = Math.round(baseWidthPx * zoomFactor);
  const timeToX = (t: number) => Math.min(canvasWidth, Math.max(0, (t / maxTime) * canvasWidth));

  const formatTime = (t: number) => {
    const ps = t * timescalePs;
    if (ps >= 1_000_000_000) return `${(ps / 1_000_000_000).toFixed(2)}ms`;
    if (ps >= 1_000_000) return `${(ps / 1_000_000).toFixed(2)}µs`;
    if (ps >= 1_000) return `${(ps / 1_000).toFixed(1)}ns`;
    return `${Math.round(ps)}ps`;
  };

  const numTicks = Math.min(20, Math.max(10, Math.round(10 * zoomFactor)));
  const ticks = Array.from({ length: numTicks + 1 }, (_, i) => {
    const frac = i / numTicks;
    const timeVal = Math.round(frac * maxTime);
    const xPos = frac * canvasWidth;
    return { timeVal, xPos };
  });

  const activeTime = cursorTime ?? maxTime;
  const cursorX = cursorTime !== null ? timeToX(cursorTime) : null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(canvasWidth, e.clientX - rect.left));
    setCursorTime(Math.round((x / canvasWidth) * maxTime));
  };

  return (
    <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-4 font-mono text-xs space-y-3">
      {/* Header, Signal Filter & Zoom Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800">
        <div className="flex items-center space-x-2 text-zinc-300">
          <Clock className="w-4 h-4 text-emerald-400" />
          <span className="font-semibold text-zinc-200">Logic Simulation Trace (Real VCD)</span>
          <span className="text-[11px] text-zinc-400 pl-2">
            Duration: <strong className="text-zinc-200">{formatTime(maxTime)}</strong> | Signals:{' '}
            <strong className="text-zinc-200">{signals.length}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded px-2 py-1">
            <Search className="w-3 h-3 text-zinc-500 mr-1.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter signals..."
              className="bg-transparent text-[11px] text-zinc-200 placeholder-zinc-500 focus:outline-none w-32"
            />
          </div>

          <div className="text-[11px] px-2 py-1 rounded bg-zinc-900 border border-zinc-800 text-cyan-300">
            Cursor: <strong>{formatTime(activeTime)}</strong>
          </div>

          <div className="flex items-center space-x-1 border-l border-zinc-800 pl-2">
            <button
              onClick={() => setZoomFactor((prev) => Math.min(prev * 1.5, 20))}
              className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <span className="text-[10px] text-zinc-400 px-1 min-w-[38px] text-center">
              {Math.round(zoomFactor * 100)}%
            </span>
            <button
              onClick={() => setZoomFactor((prev) => Math.max(prev / 1.5, 0.75))}
              className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setZoomFactor(1);
                setCursorTime(null);
              }}
              className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800 cursor-pointer"
              title="Reset Zoom & Cursor"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Waveform Table */}
      <div className="overflow-x-auto border border-zinc-900 rounded bg-[#0b0b0e]">
        <div style={{ minWidth: `${canvasWidth + 260}px` }}>
          {/* Time Marker Header */}
          <div className="flex items-center h-7 border-b border-zinc-800 bg-zinc-950/90 sticky top-0 z-10">
            <div className="w-40 flex-shrink-0 text-zinc-500 font-semibold px-3 uppercase text-[10px] border-r border-zinc-800">
              Signal
            </div>
            <div className="w-24 flex-shrink-0 text-cyan-400 font-semibold px-2 uppercase text-[10px] border-r border-zinc-800 text-right">
              Value
            </div>
            <div className="flex-1 relative h-full">
              {ticks.map((tk, idx) => (
                <div
                  key={idx}
                  style={{ left: `${tk.xPos}px` }}
                  className="absolute top-1 transform -translate-x-1/2 flex flex-col items-center select-none"
                >
                  <span className="text-[9px] text-zinc-500 font-mono">{formatTime(tk.timeVal)}</span>
                  <div className="w-px h-1.5 bg-zinc-800 mt-0.5" />
                </div>
              ))}
            </div>
          </div>

          {/* Signal Rows */}
          {filteredSignals.map((sig) => {
            const rawVal = getValueAtTime(sig.transitions, activeTime);
            const dispVal = formatSignalValue(rawVal, sig.width);

            return (
              <div
                key={sig.id}
                className="flex items-center h-8 border-b border-zinc-900/80 hover:bg-zinc-900/60 transition-colors"
              >
                {/* Signal Label Column */}
                <div
                  className="w-40 flex-shrink-0 px-3 font-semibold text-zinc-300 text-[11px] truncate border-r border-zinc-800 flex items-center justify-between"
                  title={sig.scope ? `${sig.scope}.${sig.name}` : sig.name}
                >
                  <span className="truncate">{sig.name}</span>
                  <span className="text-[9px] text-zinc-600 font-normal ml-1">
                    {sig.width > 1 ? `[${sig.width - 1}:0]` : '1b'}
                  </span>
                </div>

                {/* Live Cursor Value Column */}
                <div className="w-24 flex-shrink-0 px-2 text-right text-[10px] font-mono border-r border-zinc-800 truncate">
                  <span
                    className={
                      dispVal === 'X'
                        ? 'text-red-400'
                        : dispVal === 'Z'
                        ? 'text-amber-400'
                        : dispVal === '1'
                        ? 'text-emerald-400'
                        : sig.width > 1
                        ? 'text-sky-300'
                        : 'text-zinc-400'
                    }
                  >
                    {dispVal}
                  </span>
                </div>

                {/* Waveform Canvas */}
                <div className="flex-1 relative h-6 px-1">
                  <svg
                    width={canvasWidth}
                    height={24}
                    className="overflow-hidden cursor-crosshair block"
                    onMouseMove={handleMouseMove}
                  >
                    {sig.width === 1 ? (
                      sig.transitions.map((tr, idx) => {
                        const nextTr = sig.transitions[idx + 1];
                        const x1 = timeToX(tr.time);
                        const x2 = nextTr ? timeToX(nextTr.time) : canvasWidth;
                        const yFor = (v: string) => (v === '1' ? 4 : v === 'x' || v === 'z' ? 11 : 18);
                        const y = yFor(tr.val);
                        const stroke =
                          tr.val === '1'
                            ? '#10b981'
                            : tr.val === 'x'
                            ? '#ef4444'
                            : tr.val === 'z'
                            ? '#f59e0b'
                            : '#52525b';

                        return (
                          <g key={idx}>
                            <line x1={x1} y1={y} x2={x2} y2={y} stroke={stroke} strokeWidth="1.5" />
                            {nextTr && (
                              <line x1={x2} y1={y} x2={x2} y2={yFor(nextTr.val)} stroke="#71717a" strokeWidth="1.2" />
                            )}
                          </g>
                        );
                      })
                    ) : (
                      sig.transitions.map((tr, idx) => {
                        const nextTr = sig.transitions[idx + 1];
                        const x1 = timeToX(tr.time);
                        const x2 = nextTr ? timeToX(nextTr.time) : canvasWidth;
                        const span = Math.max(1, x2 - x1);
                        const lower = tr.val.toLowerCase();
                        const isX = lower.includes('x');
                        const isZ = lower.includes('z');
                        const stroke = isX ? '#ef4444' : isZ ? '#f59e0b' : '#3b82f6';
                        const fill = isX ? '#ef444422' : isZ ? '#f59e0b22' : '#18181b';
                        const hexVal = formatSignalValue(tr.val, sig.width);

                        if (span < 2.5) {
                          return (
                            <line
                              key={idx}
                              x1={x1}
                              y1={4}
                              x2={x1}
                              y2={18}
                              stroke={stroke}
                              strokeWidth="1.4"
                            />
                          );
                        }

                        return (
                          <g key={idx}>
                            <polygon
                              points={`${x1},4 ${Math.max(x1 + 1, x2 - 2)},4 ${x2},11 ${Math.max(x1 + 1, x2 - 2)},18 ${x1},18 ${Math.min(x2 - 1, x1 + 2)},11`}
                              fill={fill}
                              stroke={stroke}
                              strokeWidth="1.2"
                            />
                            {span > 34 && (
                              <text
                                x={x1 + 5}
                                y="14"
                                fill={isX ? '#fca5a5' : isZ ? '#fcd34d' : '#93c5fd'}
                                fontSize="9"
                                fontFamily="monospace"
                              >
                                {hexVal}
                              </text>
                            )}
                          </g>
                        );
                      })
                    )}

                    {/* Vertical Time Cursor */}
                    {cursorX !== null && (
                      <line
                        x1={cursorX}
                        y1={0}
                        x2={cursorX}
                        y2={24}
                        stroke="#22d3ee"
                        strokeWidth="1"
                        opacity={0.75}
                      />
                    )}
                  </svg>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
