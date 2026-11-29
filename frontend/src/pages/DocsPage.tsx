import React, { useEffect, useState } from 'react';
import { Navbar } from '../components/Navbar';

interface DocsPageProps {
  onNavigate: (path: string) => void;
}

interface HealthData {
  status: string;
  eda_tools?: Record<string, { available?: boolean; path?: string; image?: string }>;
}

const GDS_LAYERS = [
  { layer: '1/0', name: 'NWELL', rule: 'Min width 3.5µm, NWELL-PWELL spacing >= 4.0µm' },
  { layer: '2/0', name: 'PWELL', rule: 'Min width 3.5µm' },
  { layer: '3/0', name: 'DIFF', rule: 'Min width 1.2µm, min spacing 1.8µm' },
  { layer: '4/0', name: 'POLY', rule: 'Min gate length 1.2µm, min spacing 1.2µm' },
  { layer: '5/0', name: 'CONT', rule: 'Min width 1.2µm, min spacing 1.2µm' },
  { layer: '6/0', name: 'METAL1', rule: 'Min width 1.8µm, spacing 1.8µm, 0.08 Ω/sq' },
  { layer: '7/0', name: 'VIA1', rule: 'Min width 1.2µm, min spacing 1.2µm' },
  { layer: '8/0', name: 'METAL2', rule: 'Min width 2.4µm, spacing 2.0µm, 0.05 Ω/sq' },
  { layer: '9/0', name: 'PASSIV', rule: 'Passivation and seal ring frame' },
  { layer: '10/0', name: 'PAD', rule: 'Bond pad opening' },
  { layer: '11/0', name: 'ESD', rule: 'ESD protection implant' },
];

export const DocsPage: React.FC<DocsPageProps> = ({ onNavigate }) => {
  const [health, setHealth] = useState<HealthData | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => setHealth(null));
  }, []);

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5]">
      <Navbar currentPath="/docs" onNavigate={onNavigate} />

      <main className="max-w-6xl mx-auto px-6 py-10 space-y-10">
        <div>
          <h1 className="text-2xl font-medium tracking-tight text-[#f4f4f5]">PDK &amp; Toolchain Reference</h1>
          <p className="text-sm text-[#a1a1aa] mt-1">
            Live host and Docker EDA tool status plus SCL 1.2µm 11-mask physical design rules.
          </p>
        </div>

        {/* Live Tool Inventory */}
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-[#f4f4f5]">Live toolchain status</h2>
          <div className="grid sm:grid-cols-3 gap-4">
            {health?.eda_tools ? (
              Object.entries(health.eda_tools).map(([key, info]) => {
                const ok = Boolean(info?.available);
                return (
                  <div key={key} className="p-4 rounded-lg border border-white/[0.08] bg-[#111114] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-medium text-[#f4f4f5]">{key}</span>
                      <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#a1a1aa]">
                        <span className={`w-1.5 h-1.5 rounded-full ${ok ? 'bg-[#34d399]' : 'bg-[#f87171]'}`} />
                        {ok ? 'Ready' : 'Offline'}
                      </span>
                    </div>
                    <div className="font-mono text-xs text-[#71717a] truncate">
                      {info?.path || info?.image || 'Configured'}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="sm:col-span-3 p-4 rounded-lg border border-white/[0.08] bg-[#111114] text-xs text-[#71717a]">
                Checking tool inventory from /api/health...
              </div>
            )}
          </div>
        </section>

        {/* 11-Mask GDSII Layer Table */}
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-[#f4f4f5]">
            SCL 1.2µm 11-Mask GDSII &amp; DRC Deck (<code className="font-mono text-xs text-[#a1a1aa]">scl120_drc.drc</code>)
          </h2>
          <div className="rounded-lg border border-white/[0.08] bg-[#111114] overflow-hidden">
            <table className="eda-table">
              <thead>
                <tr>
                  <th>Layer / Datatype</th>
                  <th>Mask</th>
                  <th>DRC rule</th>
                </tr>
              </thead>
              <tbody>
                {GDS_LAYERS.map((row) => (
                  <tr key={row.layer}>
                    <td className="font-mono text-[#22d3ee]">{row.layer}</td>
                    <td className="font-mono font-medium text-[#f4f4f5]">{row.name}</td>
                    <td className="text-[#a1a1aa]">{row.rule}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Signoff Corners & Device Models */}
        <section className="grid md:grid-cols-2 gap-4">
          <div className="p-5 rounded-lg border border-white/[0.08] bg-[#111114] space-y-2">
            <h3 className="text-sm font-medium text-[#f4f4f5]">Digital NLDM Liberty corners (OpenSTA)</h3>
            <ul className="text-xs text-[#a1a1aa] space-y-1.5 font-mono">
              <li>WCS: 4.5V, 125°C (Worst-Case Slow setup signoff)</li>
              <li>TYP: 5.0V, 25°C  (Nominal typical corner)</li>
              <li>BCF: 5.5V, -40°C (Best-Case Fast hold signoff)</li>
            </ul>
          </div>
          <div className="p-5 rounded-lg border border-white/[0.08] bg-[#111114] space-y-2">
            <h3 className="text-sm font-medium text-[#f4f4f5]">Analog Level-3 BSIM models (NGSpice-42)</h3>
            <ul className="text-xs text-[#a1a1aa] space-y-1.5 font-mono">
              <li>nmos_scl: VTO=0.75V, U0=650, TOX=25nm, Lmin=1.2µm</li>
              <li>pmos_scl: VTO=-0.80V, U0=220, TOX=25nm, Lmin=1.2µm</li>
              <li>PEX: KLayout M1/M2/Poly RC extraction → extracted_pex.cir</li>
            </ul>
          </div>
        </section>
      </main>
    </div>
  );
};
