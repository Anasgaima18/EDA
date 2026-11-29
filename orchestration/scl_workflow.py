import os
import json
from typing import Dict, Any, List, Optional
from pydantic import BaseModel

class SCLStage(BaseModel):
    stage_number: int
    name: str
    tools: List[str]
    description: str
    input_artifacts: List[str]
    output_artifacts: List[str]
    tool_status: str # "operational", "pending_container", "blocked"

# Strict 7-Stage Sequences as established in OS_PDK_Brochure2052026.pdf
SCL_ANALOG_STAGES: List[SCLStage] = [
    SCLStage(
        stage_number=1,
        name="Specs & Functional Description",
        tools=["Structured Architecture Specification"],
        description="Formalization of analog circuit parameters, power budget, bandwidth, supply voltage, and technology limits.",
        input_artifacts=["Analog Prompt / SPICE Editor"],
        output_artifacts=["analog_spec.json", "opamp.cir"],
        tool_status="operational"
    ),
    SCLStage(
        stage_number=2,
        name="Front-End Design & Simulation",
        tools=["Xschem", "NGSpice"],
        description="Operating point analysis, AC small signal, and transient simulation using SCL 1.2um Level-3 models.",
        input_artifacts=["opamp.cir", "scl120_models.sp"],
        output_artifacts=["simulation.raw", "simulation.log"],
        tool_status="pending_container"
    ),
    SCLStage(
        stage_number=3,
        name="Floor planning and Layout of Blocks",
        tools=["KLayout"],
        description="Placement of differential pairs, current mirrors, and passive components following SCL 1.2um rules.",
        input_artifacts=["opamp.cir"],
        output_artifacts=["analog_layout.gds", "analog_floorplan.json"],
        tool_status="pending_container"
    ),
    SCLStage(
        stage_number=4,
        name="Physical Verification (DRC, LVS)",
        tools=["KLayout"],
        description="Geometric Design Rule Checking (DRC) and Device Extraction LVS comparison against SCL 1.2um 11-mask deck.",
        input_artifacts=["analog_layout.gds", "opamp.cir", "scl120_drc.drc"],
        output_artifacts=["drc_report.lyrdb", "lvs_report.json"],
        tool_status="pending_container"
    ),
    SCLStage(
        stage_number=5,
        name="Parasitic Extraction (PEX)",
        tools=["KLayout", "Magic"],
        description="Extraction of layout parasitic resistances and capacitances (R/C) for post-layout modeling.",
        input_artifacts=["analog_layout.gds", "opamp.cir"],
        output_artifacts=["extracted_pex.cir", "pex_report.json"],
        tool_status="pending_container"
    ),
    SCLStage(
        stage_number=6,
        name="Top Level Post-Layout Simulations",
        tools=["NGSpice"],
        description="Resimulation of analog circuit including extracted parasitics to evaluate gain degradation and bandwidth.",
        input_artifacts=["extracted_pex.cir", "scl120_models.sp"],
        output_artifacts=["simulation.raw", "simulation.log"],
        tool_status="pending_container"
    ),
    SCLStage(
        stage_number=7,
        name="PG Release / Tapeout",
        tools=["KLayout"],
        description="Final seal-ring addition, GDSII stream-out, and delivery manifest generation.",
        input_artifacts=["analog_layout.gds"],
        output_artifacts=["analog_tapeout.gds", "tapeout_manifest.json"],
        tool_status="pending_container"
    ),
]

SCL_DIGITAL_STAGES: List[SCLStage] = [
    SCLStage(
        stage_number=1,
        name="RTL Coding",
        tools=["Structured RTL Synthesizer & Linter"],
        description="Register Transfer Level code generation in Verilog conforming to IEEE 1364-2001 with verified module contracts.",
        input_artifacts=["Hardware Prompt / RTL Editor"],
        output_artifacts=["<top>.v", "tb_<top>.v"],
        tool_status="operational"
    ),
    SCLStage(
        stage_number=2,
        name="Simulation",
        tools=["Icarus Verilog"],
        description="Functional verification and waveform trace extraction using native Icarus Verilog simulation engine.",
        input_artifacts=["<top>.v", "tb_<top>.v"],
        output_artifacts=["sim.vcd", "<tb>.vvp"],
        tool_status="operational"
    ),
    SCLStage(
        stage_number=3,
        name="Design Synthesis",
        tools=["Yosys"],
        description="Logic synthesis, technology mapping, and formal equivalence check targeting SCL 1.2um Standard Cells.",
        input_artifacts=["<top>.v", "scl120_stdcells.lib", "scl120_stdcells.genlib"],
        output_artifacts=["<top>_synth_scl120.v", "<top>_stats.json", "<top>_lec_proof.rpt"],
        tool_status="operational"
    ),
    SCLStage(
        stage_number=4,
        name="Placement and Routing",
        tools=["OpenROAD"],
        description="Global floorplanning, standard cell placement, and 2-metal detailed routing.",
        input_artifacts=["<top>_synth_scl120.v", "scl120_tech.lef", "scl120_stdcells.lef", "scl120_stdcells.lib"],
        output_artifacts=["layout.def", "<top>_routed.v", "placement_routing.rpt"],
        tool_status="pending_container"
    ),
    SCLStage(
        stage_number=5,
        name="DRC, LVS and PEX",
        tools=["KLayout"],
        description="Physical verification of routed geometry against SCL 1.2um 11-mask DRC deck and netlist LVS.",
        input_artifacts=["layout.def", "<top>_synth_scl120.v", "scl120_drc.drc", "scl120_tech.lef", "scl120_stdcells.lef"],
        output_artifacts=["layout_pre_tapeout.gds", "drc_report.lyrdb", "drc_lvs_report.rpt"],
        tool_status="pending_container"
    ),
    SCLStage(
        stage_number=6,
        name="Static Timing Analysis (STA)",
        tools=["OpenSTA"],
        description="Multi-corner static timing signoff across SCL 1.2um WCS, TYP, and BCF process corners.",
        input_artifacts=["<top>_synth_scl120.v", "scl120_stdcells.lib", "scl120_stdcells_wcs.lib", "scl120_stdcells_bcf.lib"],
        output_artifacts=["timing_report_mcmm.rpt", "mcmm_timing_summary.json"],
        tool_status="pending_container"
    ),
    SCLStage(
        stage_number=7,
        name="PG Release / Tapeout",
        tools=["KLayout"],
        description="Final GDSII stream-out with seal ring and cryptographic delivery manifest generation.",
        input_artifacts=["layout.def", "scl120_tech.lef", "scl120_stdcells.lef"],
        output_artifacts=["<top>.gds", "tapeout_manifest.json"],
        tool_status="pending_container"
    ),
]
