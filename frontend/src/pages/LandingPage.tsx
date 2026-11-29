import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import * as Tabs from '@radix-ui/react-tabs';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

const DIGITAL_PIPELINE = [
  { stage: 1, name: 'RTL Coding', tool: 'OpenRouter + SCL Linter', artifact: 'design.v, tb_design.v', detail: 'Synthesizes IEEE 1364-2001 Verilog and a self-checking testbench, pre-checked with iverilog before saving.' },
  { stage: 2, name: 'Simulation', tool: 'Icarus Verilog 10.2', artifact: 'sim.vcd', detail: 'Compiles DUT and testbench, verifies zero assertion failures, and dumps the waveform trace.' },
  { stage: 3, name: 'Design Synthesis', tool: 'Yosys 0.68 + SAT LEC', artifact: 'synth.v, _stats.json', detail: 'Maps behavioral RTL to scl120_stdcells.lib and proves formal logic equivalence.' },
  { stage: 4, name: 'Placement and Routing', tool: 'OpenROAD + TritonRoute', artifact: 'layout.def', detail: 'Initializes floorplan, places cell rows, builds the clock tree, and routes Metal1/Metal2.' },
  { stage: 5, name: 'DRC, LVS and PEX', tool: 'KLayout 0.28.16', artifact: 'drc_report.lyrdb', detail: 'Runs the 11-mask SCL 1.2µm DRC deck and verifies netlist-to-DEF instance LVS.' },
  { stage: 6, name: 'Static Timing Analysis', tool: 'OpenSTA MCMM', artifact: 'sta_wcs/typ/bcf.rpt', detail: 'Signs off Worst-Case Slow (4.5V, 125°C), Typical (5.0V, 25°C), and Best-Case Fast (5.5V, -40°C).' },
  { stage: 7, name: 'PG Release / Tapeout', tool: 'KLayout GDSII', artifact: '<top>.gds, manifest.json', detail: 'Streams final binary GDSII with a 10µm seal ring and SHA-256 tapeout manifest.' },
];

const ANALOG_PIPELINE = [
  { stage: 1, name: 'Specs and SPICE', tool: 'OpenRouter + NGSpice check', artifact: 'analog_spec.json, opamp.cir', detail: 'Generates an SCL 1.2µm SPICE netlist (nmos_scl / pmos_scl, 5.0V) verified against NGSpice-42.' },
  { stage: 2, name: 'Front-End Simulation', tool: 'NGSpice-42', artifact: 'simulation.raw, .log', detail: 'Runs AC, DC, and transient simulations using BSIM/Level-3 device models.' },
  { stage: 3, name: 'Block Floorplan & Layout', tool: 'KLayout Analog Flow', artifact: 'analog_layout.gds', detail: 'Places PMOS in NWELL and NMOS in PWELL with DIFF, POLY, CONT, M1, VIA1, and M2 rails.' },
  { stage: 4, name: 'Physical Verification', tool: 'KLayout DRC & LVS', artifact: 'drc_report.lyrdb, lvs.json', detail: 'Executes the 11-mask DRC deck and verifies layout gate counts against the SPICE netlist.' },
  { stage: 5, name: 'Parasitic Extraction', tool: 'KLayout RC PEX', artifact: 'extracted_pex.cir', detail: 'Extracts Metal1, Metal2, and Poly RC parasitics from polygon geometry.' },
  { stage: 6, name: 'Post-Layout Simulation', tool: 'NGSpice-42', artifact: 'simulation.raw', detail: 'Re-simulates extracted_pex.cir to verify gain and bandwidth with layout parasitics.' },
  { stage: 7, name: 'PG Release / Tapeout', tool: 'KLayout GDSII', artifact: 'analog_tapeout.gds', detail: 'Adds the 10µm seal ring and passivation frame and computes the final SHA-256 manifest.' },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [flowTab, setFlowTab] = useState<'digital' | 'analog'>('digital');
  const [selectedStage, setSelectedStage] = useState<number>(1);

  const stages = flowTab === 'digital' ? DIGITAL_PIPELINE : ANALOG_PIPELINE;
  const activeStage = stages.find((s) => s.stage === selectedStage) || stages[0];

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5]">
      <Navbar currentPath="/" onNavigate={onNavigate} />

      <main className="max-w-6xl mx-auto px-6">
        <section className="pt-16 pb-20 grid lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-5 space-y-6 pt-2">
            <p className="text-xs font-mono text-[#71717a]">
              SCL 1.2µm Twin-Well CMOS · 5.0V · 2-Metal · 11-Mask
            </p>

            <h1 className="text-4xl sm:text-[42px] font-medium tracking-tight leading-[1.12] text-[#f4f4f5]">
              Verilog and SPICE to GDSII, verified on real open-source EDA.
            </h1>

            <p className="text-base text-[#a1a1aa] leading-relaxed">
              Describe a digital block or analog circuit. The compiler synthesizes RTL or SPICE via OpenRouter, checks it with Icarus Verilog or NGSpice-42, and runs all seven physical signoff stages through Yosys, OpenROAD, KLayout, and OpenSTA.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={() => onNavigate(user ? '/workspace' : '/auth')}
                className="px-4 py-2.5 rounded-md bg-[#f4f4f5] hover:bg-white text-[#09090b] text-sm font-medium flex items-center gap-2 transition-colors"
              >
                <span>{user ? 'Open Studio' : 'Get started'}</span>
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </button>
              <button
                onClick={() => onNavigate('/docs')}
                className="px-4 py-2.5 rounded-md border border-white/[0.12] hover:border-white/[0.24] text-sm font-medium text-[#f4f4f5] hover:bg-[#111114] transition-colors"
              >
                PDK &amp; Docs
              </button>
            </div>
          </div>

          {/* Product Moment: Accessible Radix Tabs 7-Stage Signoff Inspector */}
          <div className="lg:col-span-7">
            <Tabs.Root
              value={flowTab}
              onValueChange={(val) => {
                setFlowTab(val as 'digital' | 'analog');
                setSelectedStage(1);
              }}
              className="rounded-lg border border-white/[0.08] bg-[#111114] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-4">
                <span className="text-xs font-medium text-[#f4f4f5]">
                  Signoff pipeline
                </span>
                <Tabs.List aria-label="Workflow flow" className="flex rounded-md bg-[#09090b] p-0.5 border border-white/[0.08]">
                  <Tabs.Trigger
                    value="digital"
                    className="px-3 py-1 rounded text-xs font-medium transition-colors text-[#71717a] hover:text-[#a1a1aa] data-[state=active]:bg-[#18181b] data-[state=active]:text-[#f4f4f5]"
                  >
                    Digital
                  </Tabs.Trigger>
                  <Tabs.Trigger
                    value="analog"
                    className="px-3 py-1 rounded text-xs font-medium transition-colors text-[#71717a] hover:text-[#a1a1aa] data-[state=active]:bg-[#18181b] data-[state=active]:text-[#f4f4f5]"
                  >
                    Analog
                  </Tabs.Trigger>
                </Tabs.List>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {stages.map((s) => {
                  const isActive = s.stage === selectedStage;
                  return (
                    <button
                      key={s.stage}
                      onClick={() => setSelectedStage(s.stage)}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-4 transition-colors ${
                        isActive ? 'bg-[#18181b]' : 'hover:bg-[#141418]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            isActive ? 'text-[#22d3ee]' : 'text-[#71717a]'
                          }`}
                        >
                          0{s.stage}
                        </span>
                        <span className={`text-sm font-medium truncate ${isActive ? 'text-[#f4f4f5]' : 'text-[#a1a1aa]'}`}>
                          {s.name}
                        </span>
                      </div>
                      <span className="font-mono text-xs text-[#71717a] shrink-0 hidden sm:inline">
                        {s.tool}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="px-4 py-4 border-t border-white/[0.08] bg-[#09090b] space-y-1.5">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs font-medium text-[#f4f4f5]">
                    Stage 0{activeStage.stage} · {activeStage.name}
                  </span>
                  <span className="font-mono text-xs text-[#22d3ee]">
                    {activeStage.artifact}
                  </span>
                </div>
                <p className="text-xs text-[#a1a1aa] leading-relaxed">
                  {activeStage.detail}
                </p>
              </div>
            </Tabs.Root>
          </div>
        </section>

        <section className="py-14 border-t border-white/[0.08] grid md:grid-cols-2 gap-12">
          <div className="space-y-3">
            <h2 className="text-lg font-medium text-[#f4f4f5]">
              Foundry collateral
            </h2>
            <p className="text-sm text-[#a1a1aa] leading-relaxed">
              Every run executes against the SCL 1.2µm PDK directory in the repository, including three NLDM Liberty timing corners, 2-metal LEF cell abstracts, an 11-mask KLayout DRC deck, and Level-3 BSIM SPICE device models.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-y-5 gap-x-8 text-sm">
            <div>
              <div className="text-xs text-[#71717a]">Minimum gate length</div>
              <div className="font-mono text-[#f4f4f5] mt-1">1.2 µm</div>
            </div>
            <div>
              <div className="text-xs text-[#71717a]">Nominal supply</div>
              <div className="font-mono text-[#f4f4f5] mt-1">5.0 V</div>
            </div>
            <div>
              <div className="text-xs text-[#71717a]">Metal stack</div>
              <div className="font-mono text-[#f4f4f5] mt-1">M1 0.08 Ω/sq · M2 0.05 Ω/sq</div>
            </div>
            <div>
              <div className="text-xs text-[#71717a]">Timing signoff corners</div>
              <div className="font-mono text-[#f4f4f5] mt-1">WCS · TYP · BCF</div>
            </div>
          </div>
        </section>

        <footer className="py-8 border-t border-white/[0.08] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#71717a]">
          <span>NorthNode EDA · PostgreSQL + Open-Source Toolchain</span>
          <div className="flex items-center gap-5">
            <button onClick={() => onNavigate('/dashboard')} className="hover:text-[#f4f4f5] transition-colors">
              Projects
            </button>
            <button onClick={() => onNavigate('/docs')} className="hover:text-[#f4f4f5] transition-colors">
              PDK &amp; Docs
            </button>
            <button onClick={() => onNavigate('/auth')} className="hover:text-[#f4f4f5] transition-colors">
              Sign in
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
};
