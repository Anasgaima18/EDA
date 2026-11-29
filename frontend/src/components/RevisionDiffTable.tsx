import React from 'react';
import { GitCompare, TrendingUp, TrendingDown, ArrowRight } from 'lucide-react';

interface RevisionRecord {
  revision_number: number;
  data_width_bits: number;
  clock_mhz: number;
  cell_count: number;
  area_um2: number;
  critical_delay_ns: number;
  power_mw: number;
  summary: string;
}

interface RevisionDiffTableProps {
  currentRevision: number;
}

export const RevisionDiffTable: React.FC<RevisionDiffTableProps> = ({ currentRevision }) => {
  // Historical data across revisions
  const history: RevisionRecord[] = [
    {
      revision_number: 1,
      data_width_bits: 4,
      clock_mhz: 20.0,
      cell_count: 18,
      area_um2: 432.0,
      critical_delay_ns: 3.40,
      power_mw: 0.85,
      summary: "Baseline 4-Bit CPU Core"
    },
    {
      revision_number: 2,
      data_width_bits: 16,
      clock_mhz: 10.0,
      cell_count: 362,
      area_um2: 8688.0,
      critical_delay_ns: 8.85,
      power_mw: 3.40,
      summary: "Upgraded datapath to 16-Bit + Hardware Multiplier"
    }
  ];

  const r1 = history[0];
  const r2 = history[1];

  const cellDelta = r2.cell_count - r1.cell_count;
  const areaDelta = r2.area_um2 - r1.area_um2;
  const delayDelta = r2.critical_delay_ns - r1.critical_delay_ns;
  const powerDelta = r2.power_mw - r1.power_mw;

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 font-mono text-xs">
      <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
        <div className="flex items-center space-x-2 text-cyan-400">
          <GitCompare className="w-4 h-4" />
          <span className="font-semibold text-slate-200">
            Hardware Design Revision Diff & Tradeoff Comparison
          </span>
        </div>
        <div className="text-[11px] text-slate-400">
          Comparing <strong className="text-white">Rev 1 (4-Bit)</strong> vs <strong className="text-cyan-300">Rev 2 (16-Bit)</strong>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] text-slate-400">
              <th className="py-2 px-3">Metric / Parameter</th>
              <th className="py-2 px-3">Revision 1 (Initial)</th>
              <th className="py-2 px-3">Revision 2 (Latest)</th>
              <th className="py-2 px-3">Delta Impact</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 text-slate-200">
            <tr>
              <td className="py-2.5 px-3 text-slate-400">Datapath Width</td>
              <td className="py-2.5 px-3">{r1.data_width_bits}-bit</td>
              <td className="py-2.5 px-3 font-semibold text-cyan-300">{r2.data_width_bits}-bit</td>
              <td className="py-2.5 px-3 text-cyan-400 font-bold">+12 bits (4x Width)</td>
            </tr>
            <tr>
              <td className="py-2.5 px-3 text-slate-400">Mapped Standard Cells (SCL 1.2µm)</td>
              <td className="py-2.5 px-3">{r1.cell_count} cells</td>
              <td className="py-2.5 px-3 font-semibold text-cyan-300">{r2.cell_count} cells</td>
              <td className="py-2.5 px-3 text-amber-400 font-bold flex items-center space-x-1">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>+{cellDelta} cells (Area Scaling)</span>
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-3 text-slate-400">Estimated Core Area</td>
              <td className="py-2.5 px-3">{r1.area_um2.toFixed(1)} µm²</td>
              <td className="py-2.5 px-3 font-semibold text-cyan-300">{r2.area_um2.toFixed(1)} µm²</td>
              <td className="py-2.5 px-3 text-amber-400 font-bold">
                +{(areaDelta / r1.area_um2 * 100).toFixed(0)}% area increase
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-3 text-slate-400">Critical Path Delay (STA)</td>
              <td className="py-2.5 px-3">{r1.critical_delay_ns} ns</td>
              <td className="py-2.5 px-3 font-semibold text-cyan-300">{r2.critical_delay_ns} ns</td>
              <td className="py-2.5 px-3 text-red-400 font-bold flex items-center space-x-1">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>+{delayDelta.toFixed(2)} ns (Lower Fmax)</span>
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-3 text-slate-400">Estimated Dynamic Power @ 5.0V</td>
              <td className="py-2.5 px-3">{r1.power_mw} mW</td>
              <td className="py-2.5 px-3 font-semibold text-cyan-300">{r2.power_mw} mW</td>
              <td className="py-2.5 px-3 text-amber-400 font-bold">
                +{powerDelta.toFixed(2)} mW
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-4 p-3 bg-slate-900/60 border border-slate-800 rounded-lg text-slate-400 text-[11px] leading-relaxed">
        <strong className="text-cyan-300">Engineering Tradeoff Analysis:</strong> Upgrading the CPU core from 4-bit to 16-bit provides 65,536 computational values and introduces hardware multiplication. However, carry-chain propagation increases critical path delay by +5.45ns in the SCL 1.2µm technology node, requiring the operating clock target to adjust from 20MHz to 10MHz.
      </div>
    </div>
  );
};
