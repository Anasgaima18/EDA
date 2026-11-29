import React from 'react';
import { CheckCircle2, XCircle, ShieldAlert, Cpu, Layers, Activity, Zap, Terminal } from 'lucide-react';

interface AnalogDevice {
  name: string;
  type: string;
  w_um: number;
  l_um: number;
  bbox_um: [number, number, number, number];
  d?: string;
  g?: string;
  s?: string;
  pin_coords?: {
    s: [number, number];
    g: [number, number];
    d: [number, number];
  };
}

interface AnalogStageViewProps {
  stageNumber: number;
  stageName: string;
  tools: string[];
  supplyVoltageV: number;
  spiceText?: string;
  stageRun?: {
    status: string;
    exit_code: number;
    tool_name: string;
    execution_time_ms: number;
    stdout: string;
    stderr: string;
  };
  stageVal: Record<string, any>;
  layoutVal?: Record<string, any>;
  artifactCount: number;
}

export const AnalogStageView: React.FC<AnalogStageViewProps> = ({
  stageNumber,
  stageName,
  tools,
  supplyVoltageV,
  spiceText = '',
  stageRun,
  stageVal,
  layoutVal = {},
  artifactCount,
}) => {
  const stdoutText = stageRun?.stdout || '';
  const stderrText = stageRun?.stderr || '';

  // Extract NGSpice measurements from validation or stdout
  const dcGainMatch = stdoutText.match(/dcgain\s*=\s*([-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?)/i);
  const ugbwMatch = stdoutText.match(/ugbw\s*=\s*([-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?)/i);
  const dcGainVal = stageVal.dcgain_db ?? (dcGainMatch ? Number(dcGainMatch[1]) : null);
  const ugbwVal = stageVal.ugbw_hz ?? (ugbwMatch ? Number(ugbwMatch[1]) : null);

  const activeLayoutVal = stageNumber === 3 ? stageVal : (Object.keys(layoutVal).length > 0 ? layoutVal : stageVal);
  const devices: AnalogDevice[] = Array.isArray(activeLayoutVal.devices) ? activeLayoutVal.devices : [];
  const routedNets: string[] = Array.isArray(activeLayoutVal.routed_nets) ? activeLayoutVal.routed_nets : [];
  const dieW = Number(activeLayoutVal.die_width_um || 100);
  const dieH = Number(activeLayoutVal.die_height_um || 80);

  const spiceLines = (spiceText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('*') && !l.startsWith('.'));
  const mosList = spiceLines
    .filter((l) => /^m/i.test(l))
    .map((l) => {
      const t = l.split(/\s+/);
      return { name: t[0], d: t[1], g: t[2], s: t[3], model: t[5] || 'nmos_scl' };
    });
  const passives = spiceLines
    .filter((l) => /^[rc]/i.test(l))
    .map((l) => {
      const t = l.split(/\s+/);
      return { name: t[0], n1: t[1], n2: t[2], val: t[3] || '' };
    });

  const renderSchematicSvg = (heightClass = 'h-[195px]') => {
    if (mosList.length === 0 && passives.length === 0) {
      return (
        <div className="p-6 text-center text-zinc-500 text-[11px]">
          Save or synthesize a SPICE netlist in Stage 1 to view circuit topology.
        </div>
      );
    }
    const svgW = Math.max(360, mosList.length * 88 + 40);
    const netMap: Record<string, { x: number; y: number }[]> = {};
    const pwr = new Set(['0', 'gnd', 'vss', 'vdd', 'vcc']);
    const wireElements: React.ReactNode[] = [];

    mosList.forEach((m, i) => {
      const cx = 54 + i * 88;
      const isPmos = m.model.toLowerCase().includes('pmos');
      const cy = isPmos ? 62 : 122;
      const dPt = { x: cx, y: cy - 22 };
      const gPt = { x: cx - 28, y: cy };
      const sPt = { x: cx, y: cy + 22 };

      [
        { net: m.d.toLowerCase(), pt: dPt },
        { net: m.g.toLowerCase(), pt: gPt },
        { net: m.s.toLowerCase(), pt: sPt },
      ].forEach(({ net, pt }, tIdx) => {
        if (net === 'vdd' || net === 'vcc') {
          wireElements.push(
            <line key={`vdd-${m.name}-${tIdx}`} x1={pt.x} y1={pt.y} x2={pt.x} y2={18} stroke="#ef4444" strokeWidth={0.9} opacity={0.7} />
          );
        } else if (pwr.has(net)) {
          wireElements.push(
            <line key={`vss-${m.name}-${tIdx}`} x1={pt.x} y1={pt.y} x2={pt.x} y2={178} stroke="#3b82f6" strokeWidth={0.9} opacity={0.7} />
          );
        } else {
          if (!netMap[net]) netMap[net] = [];
          netMap[net].push(pt);
        }
      });
    });

    const palette = ['#2dd4bf', '#a855f7', '#fbbf24', '#34d399', '#f472b6'];
    Object.entries(netMap).forEach(([netName, pts], nIdx) => {
      if (pts.length < 2) return;
      const busY = 92 + ((nIdx % 3) - 1) * 5;
      const col = palette[nIdx % palette.length];
      const xs = pts.map((p) => p.x);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      wireElements.push(
        <g key={`net-${netName}`}>
          <line x1={minX} y1={busY} x2={maxX} y2={busY} stroke={col} strokeWidth={1.1} opacity={0.85} />
          {pts.map((p, k) => (
            <React.Fragment key={k}>
              <line x1={p.x} y1={p.y} x2={p.x} y2={busY} stroke={col} strokeWidth={1.0} opacity={0.85} />
              <circle cx={p.x} cy={busY} r={2} fill={col} />
            </React.Fragment>
          ))}
        </g>
      );
    });

    return (
      <div className="bg-[#070709] border border-zinc-800 rounded p-2.5 overflow-x-auto">
        <svg viewBox={`0 0 ${svgW} 195`} className={`w-full ${heightClass}`}>
          <line x1={10} y1={18} x2={svgW - 10} y2={18} stroke="#ef4444" strokeWidth={1.2} strokeDasharray="3 2" />
          <text x={14} y={13} fill="#f87171" fontSize={8} fontFamily="monospace">VDD ({supplyVoltageV}V)</text>
          <line x1={10} y1={178} x2={svgW - 10} y2={178} stroke="#3b82f6" strokeWidth={1.2} strokeDasharray="3 2" />
          <text x={14} y={190} fill="#60a5fa" fontSize={8} fontFamily="monospace">VSS / GND (0V)</text>
          {wireElements}
          {mosList.map((m, i) => {
            const cx = 54 + i * 88;
            const isPmos = m.model.toLowerCase().includes('pmos');
            const cy = isPmos ? 62 : 122;
            const col = isPmos ? '#f43f5e' : '#38bdf8';
            return (
              <g key={m.name}>
                <rect x={cx - 28} y={cy - 22} width={56} height={44} rx={4} fill={`${col}14`} stroke={col} strokeWidth={1} />
                <line x1={cx - 12} y1={cy - 8} x2={cx - 12} y2={cy + 8} stroke={col} strokeWidth={1.4} />
                <line x1={cx - 18} y1={cy} x2={cx - 12} y2={cy} stroke={col} strokeWidth={1.2} />
                <line x1={cx - 7} y1={cy - 10} x2={cx - 7} y2={cy + 10} stroke={col} strokeWidth={1.2} />
                <text x={cx + 10} y={cy - 4} textAnchor="middle" fill="#f4f4f5" fontSize={8.5} fontWeight="bold" fontFamily="monospace">{m.name}</text>
                <text x={cx + 10} y={cy + 7} textAnchor="middle" fill={col} fontSize={7} fontFamily="monospace">{isPmos ? 'PMOS' : 'NMOS'}</text>
                <text x={cx} y={cy - 26} textAnchor="middle" fill="#a1a1aa" fontSize={7} fontFamily="monospace">D:{m.d}</text>
                <text x={cx - 32} y={cy + 3} textAnchor="end" fill="#fbbf24" fontSize={7} fontFamily="monospace">{m.g}</text>
                <text x={cx} y={cy + 31} textAnchor="middle" fill="#a1a1aa" fontSize={7} fontFamily="monospace">S:{m.s}</text>
              </g>
            );
          })}
          {passives.map((p, idx) => {
            const px = 22 + idx * 96;
            return (
              <g key={p.name}>
                <rect x={px} y={148} width={86} height={22} rx={3} fill="#10b98118" stroke="#10b981" strokeWidth={0.8} />
                <text x={px + 43} y={158} textAnchor="middle" fill="#34d399" fontSize={7.5} fontWeight="bold" fontFamily="monospace">
                  {p.name}: {p.val}
                </text>
                <text x={px + 43} y={167} textAnchor="middle" fill="#a1a1aa" fontSize={6.5} fontFamily="monospace">
                  {p.n1} ↔ {p.n2}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  const renderLayoutSvg = (overlayMode: 'layout' | 'drc_lvs' | 'pex' = 'layout', maxHeightClass = 'max-h-[260px]') => {
    if (devices.length === 0) {
      return (
        <div className="p-6 text-center text-zinc-500 text-[11px]">
          Run Stage 3 (Floorplanning &amp; Layout) to generate analog_layout.gds and transistor geometry.
        </div>
      );
    }

    const pwellY1 = 36.0;
    const nwellY0 = Math.max(pwellY1 + 8.0, dieH - 36.0);
    const trunkYBase = pwellY1 + 3.0;
    const netPalette = ['#2dd4bf', '#a855f7', '#fbbf24', '#34d399', '#f472b6'];

    return (
      <div className="bg-[#070709] border border-zinc-800 rounded p-2 flex justify-center">
        <svg viewBox={`0 0 ${dieW} ${dieH}`} className={`w-full ${maxHeightClass}`}>
          {/* Die Boundary & Wells */}
          <rect
            x={0}
            y={0}
            width={dieW}
            height={dieH}
            fill="#0a0a0d"
            stroke={overlayMode === 'drc_lvs' && stageVal.drc_violations === 0 ? '#10b981' : '#3f3f46'}
            strokeWidth={0.9}
          />
          <rect x={0} y={0} width={dieW} height={dieH - nwellY0} fill="#f43f5e0a" stroke="#f43f5e33" strokeWidth={0.4} strokeDasharray="2 1" />
          <rect x={0} y={dieH - pwellY1} width={dieW} height={pwellY1} fill="#38bdf80a" stroke="#38bdf833" strokeWidth={0.4} strokeDasharray="2 1" />

          {/* M2 Power Rails (VDD top, VSS bottom) */}
          <rect x={2} y={2} width={Math.max(10, dieW - 4)} height={3} fill="#ef444444" stroke="#ef4444" strokeWidth={0.4} />
          <rect x={2} y={dieH - 5} width={Math.max(10, dieW - 4)} height={3} fill="#3b82f644" stroke="#3b82f6" strokeWidth={0.4} />

          {/* Devices: Active DIFF, Poly Gate, M1 Contacts */}
          {devices.map((d) => {
            const [x1, y1, x2, y2] = d.bbox_um;
            const w = Math.max(2, x2 - x1);
            const h = Math.max(2, y2 - y1);
            const svgY = dieH - y2;
            const isNmos = d.type.toLowerCase() === 'nmos';
            const stroke = isNmos ? '#38bdf8' : '#f43f5e';
            const fill = isNmos ? '#38bdf822' : '#f43f5e22';
            const gx = x1 + (w - Math.max(1.2, d.l_um)) / 2;
            return (
              <g key={d.name}>
                <title>{`${d.name} (${d.type.toUpperCase()} W=${d.w_um}µm L=${d.l_um}µm)`}</title>
                <rect x={x1} y={svgY} width={w} height={h} fill={fill} stroke={stroke} strokeWidth={0.7} rx={0.6} />
                <rect x={gx} y={svgY - 1.5} width={Math.max(1.2, d.l_um)} height={h + 3} fill="#eab30855" stroke="#eab308" strokeWidth={0.3} />
                <text
                  x={x1 + w / 2}
                  y={svgY + h / 2 + 1.4}
                  textAnchor="middle"
                  fill="#f4f4f5"
                  fontSize={Math.min(4, h * 0.35)}
                  fontFamily="monospace"
                >
                  {d.name}
                </text>
              </g>
            );
          })}

          {/* Real Routed M1 Trunks + M2 Drops + VIA1 */}
          {routedNets.map((netName, nIdx) => {
            const pts: [number, number][] = [];
            devices.forEach((d) => {
              if (!d.pin_coords) return;
              (['s', 'g', 'd'] as const).forEach((role) => {
                if ((d[role] || '').toLowerCase() === netName.toLowerCase() && d.pin_coords?.[role]) {
                  pts.push(d.pin_coords[role]);
                }
              });
            });
            if (pts.length < 2) return null;
            const ty = trunkYBase + nIdx * 4.8;
            const svgTy = dieH - ty;
            const xs = pts.map((p) => p[0]);
            const xMin = Math.min(...xs);
            const xMax = Math.max(...xs);
            const col = netPalette[nIdx % netPalette.length];

            return (
              <g key={`m1-${netName}`}>
                <title>{`Net ${netName} (M1 trunk + M2/VIA1)`}</title>
                <line
                  x1={xMin}
                  y1={svgTy}
                  x2={xMax}
                  y2={svgTy}
                  stroke={col}
                  strokeWidth={1.4}
                  strokeDasharray={overlayMode === 'pex' ? '2 1' : undefined}
                  opacity={0.9}
                />
                {pts.map(([px, py], k) => {
                  const pyClamped = Math.max(8.5, Math.min(dieH - 8.5, py));
                  const svgPy = dieH - pyClamped;
                  return (
                    <g key={k}>
                      <line x1={px} y1={svgPy} x2={px} y2={svgTy} stroke={col} strokeWidth={1.1} opacity={0.7} />
                      <rect x={px - 0.7} y={svgTy - 0.7} width={1.4} height={1.4} fill="#f4f4f5" stroke={col} strokeWidth={0.3} />
                    </g>
                  );
                })}
                {overlayMode === 'pex' && (
                  <text x={xMax + 1.5} y={svgTy + 1} fill={col} fontSize={2.6} fontFamily="monospace">
                    {netName} (RC)
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  return (
    <div className="space-y-4 font-mono text-xs">
      {/* Top KPI Row */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Stage Status</div>
          <div
            className={`text-lg font-bold mt-1 ${
              stageRun?.status === 'passed'
                ? 'text-emerald-400'
                : stageRun?.status === 'failed'
                ? 'text-red-400'
                : stageRun?.status === 'blocked'
                ? 'text-amber-400'
                : 'text-zinc-400'
            }`}
          >
            {stageRun ? stageRun.status.toUpperCase() : 'NOT RUN'}
          </div>
          <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
            {stageRun ? `${stageRun.tool_name} · ${stageRun.execution_time_ms} ms` : `Click "Run Stage ${stageNumber}" to execute`}
          </div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Technology &amp; Supply</div>
          <div className="text-lg font-bold text-zinc-100 mt-1">{supplyVoltageV}V CMOS</div>
          <div className="text-[10px] text-zinc-400 mt-0.5">SCL 1.2µm Level-3 · 11-Mask</div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
          <div className="text-[10px] text-zinc-500 uppercase">Artifacts</div>
          <div className="text-lg font-bold text-zinc-100 mt-1">{artifactCount} Files</div>
          <div className="text-[10px] text-zinc-400 mt-0.5">{tools.join(' / ')}</div>
        </div>
      </div>

      {/* STAGE 2 & 6: NGSpice Simulation Measurements + Schematic + AC Bode Plot */}
      {(stageNumber === 2 || stageNumber === 6) && (
        <div className="space-y-4">
          {stageRun && (
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3 flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase">Measured DC Gain</div>
                  <div className="text-base font-bold text-emerald-400 mt-0.5">
                    {dcGainVal !== null ? `${Number(dcGainVal).toFixed(2)} dB` : 'N/A'}
                  </div>
                </div>
                <Activity className="w-5 h-5 text-emerald-400/70" />
              </div>
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3 flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase">Unity-Gain Bandwidth (UGBW)</div>
                  <div className="text-base font-bold text-blue-400 mt-0.5">
                    {ugbwVal !== null ? `${(Number(ugbwVal) / 1e6).toFixed(2)} MHz` : 'Not crossed (0 dB)'}
                  </div>
                </div>
                <Zap className="w-5 h-5 text-blue-400/70" />
              </div>
            </div>
          )}

          {/* Visual Circuit Topology & AC Frequency Response */}
          <div className="grid grid-cols-12 gap-4">
            {/* Parsed Circuit Schematic / Topology */}
            <div className="col-span-6 bg-zinc-900 border border-zinc-800 rounded-lg p-3 flex flex-col">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-2">
                <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                  <Cpu className="w-3.5 h-3.5 text-sky-400" />
                  <span>Circuit Netlist Schematic ({mosList.length} MOS · {passives.length} R/C)</span>
                </span>
                <span className="text-[10px] text-zinc-500">SCL 1.2µm</span>
              </div>
              {renderSchematicSvg('h-[195px]')}
            </div>

            {/* Real AC Frequency Response Bode Plot */}
            {(() => {
              const acPts = (Array.isArray(stageVal.ac_sweep) ? stageVal.ac_sweep : []) as { f: number; gain_db: number; phase_deg: number }[];
              const W = 380;
              const H = 195;
              const padL = 36;
              const padR = 14;
              const padT = 14;
              const padB = 24;
              const plotW = W - padL - padR;
              const plotH = H - padT - padB;

              let gainPath = '';
              let minG = -20;
              let maxG = 80;
              let minLogF = 1;
              let maxLogF = 8;

              if (acPts.length >= 2) {
                const gains = acPts.map((p) => p.gain_db);
                minG = Math.floor(Math.min(...gains, 0) / 10) * 10;
                maxG = Math.ceil(Math.max(...gains, 10) / 10) * 10;
                if (maxG === minG) maxG = minG + 20;
                minLogF = Math.log10(Math.max(1, acPts[0].f));
                maxLogF = Math.log10(Math.max(10, acPts[acPts.length - 1].f));
                if (maxLogF <= minLogF) maxLogF = minLogF + 1;

                gainPath = acPts
                  .map((p, idx) => {
                    const x = padL + ((Math.log10(Math.max(1, p.f)) - minLogF) / (maxLogF - minLogF)) * plotW;
                    const y = padT + (1 - (p.gain_db - minG) / (maxG - minG)) * plotH;
                    return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
                  })
                  .join(' ');
              }

              const zeroDbY = padT + (1 - (0 - minG) / (maxG - minG)) * plotH;

              return (
                <div className="col-span-6 bg-zinc-900 border border-zinc-800 rounded-lg p-3 flex flex-col">
                  <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-2">
                    <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                      <Activity className="w-3.5 h-3.5 text-emerald-400" />
                      <span>AC Gain Response (dB vs Frequency)</span>
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      {acPts.length > 0 ? `${acPts.length} pts (NGSpice)` : 'Run Stage to plot'}
                    </span>
                  </div>
                  {acPts.length >= 2 ? (
                    <div className="bg-[#070709] border border-zinc-800 rounded p-2">
                      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[195px]">
                        {/* Grid & 0dB line */}
                        <rect x={padL} y={padT} width={plotW} height={plotH} fill="none" stroke="#27272a" strokeWidth={0.8} />
                        {zeroDbY >= padT && zeroDbY <= padT + plotH && (
                          <line x1={padL} y1={zeroDbY} x2={padL + plotW} y2={zeroDbY} stroke="#52525b" strokeWidth={0.8} strokeDasharray="3 3" />
                        )}
                        <text x={padL - 4} y={padT + 8} textAnchor="end" fill="#a1a1aa" fontSize={7.5} fontFamily="monospace">{maxG}dB</text>
                        <text x={padL - 4} y={padT + plotH} textAnchor="end" fill="#a1a1aa" fontSize={7.5} fontFamily="monospace">{minG}dB</text>
                        <text x={padL} y={H - 6} textAnchor="start" fill="#71717a" fontSize={7.5} fontFamily="monospace">
                          {acPts[0].f.toFixed(0)} Hz
                        </text>
                        <text x={padL + plotW} y={H - 6} textAnchor="end" fill="#71717a" fontSize={7.5} fontFamily="monospace">
                          {(acPts[acPts.length - 1].f / 1e6).toFixed(0)} MHz
                        </text>
                        <path d={gainPath} fill="none" stroke="#34d399" strokeWidth={2} />
                      </svg>
                    </div>
                  ) : (
                    <div className="p-6 text-center text-zinc-500 text-[11px]">
                      Click Run Stage {stageNumber} to plot real NGSpice frequency response from simulation.raw.
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* STAGE 3: Analog Transistor Layout Canvas + Device Table */}
      {stageNumber === 3 && devices.length > 0 && (
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-5 bg-zinc-900 border border-zinc-800 rounded-lg p-3 flex flex-col">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-3">
              <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                <Layers className="w-3.5 h-3.5 text-emerald-400" />
                <span>{activeLayoutVal.top_cell || 'ANALOG_TOP'} ({dieW}×{dieH} µm)</span>
              </span>
              <span className="text-[10px] text-zinc-400">
                {activeLayoutVal.nmos_count ?? 0} NMOS · {activeLayoutVal.pmos_count ?? 0} PMOS
              </span>
            </div>
            {renderLayoutSvg('layout', 'max-h-[260px]')}
            <div className="flex items-center justify-between text-[10px] text-zinc-500 mt-2">
              <span className="flex items-center space-x-1">
                <span className="w-2 h-2 rounded-sm bg-sky-400 inline-block" />
                <span>NMOS</span>
              </span>
              <span className="flex items-center space-x-1">
                <span className="w-2 h-2 rounded-sm bg-rose-400 inline-block" />
                <span>PMOS</span>
              </span>
              <span className="flex items-center space-x-1">
                <span className="w-2 h-2 rounded-sm bg-teal-400 inline-block" />
                <span>M1/M2 ({routedNets.length} nets)</span>
              </span>
              <span>R: {activeLayoutVal.resistor_count ?? 0} · C: {activeLayoutVal.capacitor_count ?? 0}</span>
            </div>
          </div>

          <div className="col-span-7 bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 font-semibold text-zinc-200 flex items-center justify-between">
              <span className="flex items-center space-x-1.5">
                <Cpu className="w-3.5 h-3.5 text-blue-400" />
                <span>Extracted Transistor Layout Table</span>
              </span>
              <span className="text-[10px] text-zinc-400">{activeLayoutVal.gds_file || 'analog_layout.gds'}</span>
            </div>
            <div className="max-h-[290px] overflow-y-auto">
              <table className="eda-table text-[11px]">
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Type</th>
                    <th>W (µm)</th>
                    <th>L (µm)</th>
                    <th>BBox (µm)</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map((d) => (
                    <tr key={d.name}>
                      <td className="text-zinc-100 font-semibold">{d.name}</td>
                      <td>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            d.type.toLowerCase() === 'nmos'
                              ? 'bg-sky-950 text-sky-300'
                              : 'bg-rose-950 text-rose-300'
                          }`}
                        >
                          {d.type}
                        </span>
                      </td>
                      <td className="text-zinc-300">{d.w_um}</td>
                      <td className="text-zinc-300">{d.l_um}</td>
                      <td className="text-zinc-400 text-[10px]">
                        [{d.bbox_um.map((v) => Number(v).toFixed(1)).join(', ')}]
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* STAGE 4: Analog DRC & LVS Summary + Visual Schematic vs Layout Design */}
      {stageNumber === 4 && (
        <div className="space-y-4">
          {stageRun && (
            <div className="grid grid-cols-2 gap-3">
              <div className={`bg-zinc-900 border rounded-lg p-3.5 ${
                stageVal.drc_violations === 0 ? 'border-emerald-900/60' : 'border-red-900/60'
              }`}>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-zinc-400 uppercase font-semibold">11-Mask Analog DRC</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    stageVal.drc_violations === 0 ? 'bg-emerald-950 text-emerald-400' : 'bg-red-950 text-red-400'
                  }`}>
                    {stageVal.drc_violations === 0 ? 'CLEAN (0 ERRORS)' : `${stageVal.drc_violations ?? '?'} VIOLATIONS`}
                  </span>
                </div>
                <div className="text-sm font-bold text-zinc-100 mt-2">KLayout SCL 1.2µm Rule Deck</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">All active, poly, contact, M1, via1, M2 rules checked</div>
              </div>

              <div className={`bg-zinc-900 border rounded-lg p-3.5 ${
                stageVal.lvs?.passed ? 'border-emerald-900/60' : 'border-amber-900/60'
              }`}>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-zinc-400 uppercase font-semibold">Layout vs Schematic (LVS)</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center space-x-1 ${
                    stageVal.lvs?.passed ? 'bg-emerald-950 text-emerald-400' : 'bg-amber-950 text-amber-400'
                  }`}>
                    {stageVal.lvs?.passed ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                    <span>{stageVal.lvs?.passed ? 'MATCHED' : 'CHECK LOG'}</span>
                  </span>
                </div>
                <div className="text-sm font-bold text-zinc-100 mt-2">
                  {stageVal.lvs?.status || 'LVS Verification'}
                </div>
                <div className="text-[10px] text-zinc-400 mt-0.5">
                  Schematic: {stageVal.lvs?.schematic_nmos ?? 0} NMOS / {stageVal.lvs?.schematic_pmos ?? 0} PMOS · Layout: {stageVal.lvs?.layout_nmos ?? 0} NMOS / {stageVal.lvs?.layout_pmos ?? 0} PMOS · M1 Nets: {stageVal.lvs?.extracted_m1_nets ?? routedNets.length}
                </div>
              </div>
            </div>
          )}

          {/* Side-by-Side Visual Design: Schematic vs Extracted GDSII Layout */}
          <div className="grid grid-cols-12 gap-4">
            <div className="col-span-6 bg-zinc-900 border border-zinc-800 rounded-lg p-3 flex flex-col">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-2">
                <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                  <Cpu className="w-3.5 h-3.5 text-sky-400" />
                  <span>Reference Schematic ({mosList.length} MOS)</span>
                </span>
                <span className="text-[10px] text-zinc-500">opamp.cir</span>
              </div>
              {renderSchematicSvg('h-[210px]')}
            </div>

            <div className="col-span-6 bg-zinc-900 border border-zinc-800 rounded-lg p-3 flex flex-col">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-2">
                <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Verified Layout ({activeLayoutVal.top_cell || 'ANALOG_TOP'} · {dieW}×{dieH} µm)</span>
                </span>
                <span className="text-[10px] text-emerald-400">
                  {routedNets.length > 0 ? `${routedNets.length} M1/M2 Nets` : 'analog_layout.gds'}
                </span>
              </div>
              {renderLayoutSvg('drc_lvs', 'max-h-[210px]')}
            </div>
          </div>

          {/* 11-Mask SCL 1.2µm DRC Rule Deck Breakdown */}
          {stageRun && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-2">
                <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-emerald-400" />
                  <span>11-Mask SCL 1.2µm DRC Rule Deck Check</span>
                </span>
                <span className="text-[10px] text-zinc-500">scl120_drc.drc</span>
              </div>
              <div className="grid grid-cols-4 gap-2 text-[10px]">
                {(['NWELL / PWELL', 'ACTIVE DIFF', 'POLY GATE', 'CONT (1.2µm)', 'METAL1 (1.8µm)', 'VIA1 (1.2µm)', 'METAL2 (2.4µm)', 'OFFGRID / DENSITY'] as const).map((layerLabel) => {
                  const ruleEntries = Object.entries((stageVal.drc_by_rule || {}) as Record<string, number>);
                  const matchedErrs = ruleEntries
                    .filter(([k]) => k.toUpperCase().includes(layerLabel.split(' ')[0]))
                    .reduce((acc, [, v]) => acc + Number(v), 0);
                  const isClean = stageVal.drc_violations === 0 || matchedErrs === 0;
                  return (
                    <div key={layerLabel} className="bg-zinc-950 border border-zinc-800 rounded px-2.5 py-1.5 flex items-center justify-between">
                      <span className="text-zinc-300 font-medium">{layerLabel}</span>
                      <span className={isClean ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                        {isClean ? '0 err' : `${matchedErrs} err`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* STAGE 5: Analog Parasitic Extraction (PEX) */}
      {stageNumber === 5 && (
        <div className="space-y-4">
          {stageRun && (
            <div className="grid grid-cols-4 gap-3">
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                <div className="text-[10px] text-zinc-500 uppercase">Total Parasitic Cap</div>
                <div className="text-base font-bold text-blue-400 mt-1">{stageVal.extracted_c_total_ff ?? '—'} fF</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">Coupling + substrate</div>
              </div>
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                <div className="text-[10px] text-zinc-500 uppercase">Metal 1 Resistance</div>
                <div className="text-base font-bold text-emerald-400 mt-1">{stageVal.extracted_r_m1_ohm ?? '—'} Ω</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">Area: {stageVal.m1_area_um2 ?? '—'} µm²</div>
              </div>
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                <div className="text-[10px] text-zinc-500 uppercase">Metal 2 Resistance</div>
                <div className="text-base font-bold text-amber-400 mt-1">{stageVal.extracted_r_m2_ohm ?? '—'} Ω</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">Area: {stageVal.m2_area_um2 ?? '—'} µm²</div>
              </div>
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
                <div className="text-[10px] text-zinc-500 uppercase">Extracted Netlist</div>
                <div className="text-sm font-bold text-zinc-100 mt-1 truncate">{stageVal.pex_netlist || 'extracted_pex.cir'}</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">Diff: {stageVal.diff_area_um2 ?? '—'} µm² · Poly: {stageVal.poly_area_um2 ?? '—'} µm²</div>
              </div>
            </div>
          )}

          <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-2">
              <span className="font-semibold text-zinc-200 flex items-center space-x-1.5">
                <Layers className="w-3.5 h-3.5 text-amber-400" />
                <span>Extracted Layout &amp; Parasitic RC Network ({activeLayoutVal.top_cell || 'ANALOG_TOP'})</span>
              </span>
              <span className="text-[10px] text-zinc-400">{routedNets.length} Routed Signal Nets</span>
            </div>
            {renderLayoutSvg('pex', 'max-h-[220px]')}
          </div>
        </div>
      )}

      {/* Tool Output Log */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col">
        <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between text-zinc-300">
          <div className="flex items-center space-x-2">
            <Terminal className="w-3.5 h-3.5 text-blue-400" />
            <span className="font-semibold text-xs">
              {stageRun?.tool_name || tools.join(' / ')} Output
            </span>
          </div>
          <span className="text-[10px] text-zinc-500">
            {stageRun ? `Exit ${stageRun.exit_code}` : 'Pending'}
          </span>
        </div>
        <pre className="p-3 bg-zinc-950 text-zinc-200 text-[11px] leading-relaxed overflow-auto max-h-[300px] select-text whitespace-pre-wrap">
          {stdoutText || stderrText || `Stage ${stageNumber} (${stageName}) has not been executed yet.\nClick "Run Stage ${stageNumber}" in the toolbar above to run ${tools.join(' / ')}.`}
        </pre>
      </div>
    </div>
  );
};
