import os

def make_lib(name, cond_name, proc, temp, volt, derate):
    def tbl(base, scale):
        vals = []
        for s in [0.1, 0.3, 0.8]:
            row = [f"{(base * derate + s * 0.25 + c * scale * derate):.3f}" for c in [0.02, 0.08, 0.20]]
            vals.append('"' + ', '.join(row) + '"')
        return ", ".join(vals)

    lib = f'''library ({name}) {{
  delay_model : table_lookup;
  revision : "1.0";
  date : "2026-05-20";
  comment : "SCL 1.2um CMOS Standard Cell Library ({cond_name}: {volt}V {temp}C)";
  time_unit : "1ns";
  voltage_unit : "1V";
  current_unit : "1mA";
  pulling_resistance_unit : "1kohm";
  leakage_power_unit : "1nW";
  capacitive_load_unit (1, pf);

  nom_process : {proc};
  nom_temperature : {temp};
  nom_voltage : {volt};

  operating_conditions ({cond_name}) {{
    process : {proc};
    temperature : {temp};
    voltage : {volt};
  }}
  default_operating_conditions : {cond_name};

  slew_lower_threshold_pct_fall : 30.00 ;
  slew_lower_threshold_pct_rise : 30.00 ;
  slew_upper_threshold_pct_fall : 70.00 ;
  slew_upper_threshold_pct_rise : 70.00 ;
  slew_derate_from_library      : 1.00 ;
  input_threshold_pct_fall      : 50.00 ;
  input_threshold_pct_rise      : 50.00 ;
  output_threshold_pct_fall     : 50.00 ;
  output_threshold_pct_rise     : 50.00 ;
  default_fanout_load           : 1.00 ;
  default_max_transition        : 2.50 ;
  default_cell_leakage_power    : 0.00 ;

  lu_table_template (delay_template_3x3) {{
    variable_1 : input_net_transition;
    variable_2 : total_output_net_capacitance;
    index_1 ("0.1, 0.3, 0.8");
    index_2 ("0.02, 0.08, 0.20");
  }}

  lu_table_template (constraint_template_3x3) {{
    variable_1 : related_pin_transition;
    variable_2 : constrained_pin_transition;
    index_1 ("0.1, 0.3, 0.8");
    index_2 ("0.1, 0.3, 0.8");
  }}
'''
    def comb_cell(cname, area, pins, func, base_r, base_f, res):
        s = f'''  cell ({cname}) {{
    area : {area};
'''
        for p, cap in pins:
            s += f'''    pin ({p}) {{ direction : input; capacitance : {cap}; }}
'''
        s += f'''    pin (Y) {{
      direction : output;
      function : "{func}";
      max_capacitance : 0.50;
'''
        for p, _ in pins:
            s += f'''      timing () {{
        related_pin : "{p}";
        cell_rise (delay_template_3x3) {{ values ( {tbl(base_r, res)} ); }}
        cell_fall (delay_template_3x3) {{ values ( {tbl(base_f, res)} ); }}
        rise_transition (delay_template_3x3) {{ values ( {tbl(0.12, res*0.8)} ); }}
        fall_transition (delay_template_3x3) {{ values ( {tbl(0.10, res*0.8)} ); }}
      }}
'''
        s += '''    }
  }
'''
        return s

    lib += comb_cell("BUFX1", 540.0, [("A", 0.045)], "A", 0.18, 0.17, 1.2)
    lib += comb_cell("INVX1", 450.0, [("A", 0.045)], "!A", 0.15, 0.14, 1.2)
    lib += comb_cell("NAND2X1", 660.0, [("A", 0.050), ("B", 0.050)], "!(A & B)", 0.22, 0.20, 1.4)
    lib += comb_cell("NOR2X1", 660.0, [("A", 0.055), ("B", 0.055)], "!(A | B)", 0.25, 0.23, 1.6)
    lib += comb_cell("AND2X1", 840.0, [("A", 0.050), ("B", 0.050)], "(A & B)", 0.28, 0.26, 1.4)
    lib += comb_cell("OR2X1", 840.0, [("A", 0.055), ("B", 0.055)], "(A | B)", 0.30, 0.28, 1.6)
    lib += comb_cell("XOR2X1", 960.0, [("A", 0.065), ("B", 0.065)], "(A ^ B)", 0.42, 0.40, 1.8)
    lib += comb_cell("XNOR2X1", 960.0, [("A", 0.065), ("B", 0.065)], "!(A ^ B)", 0.42, 0.40, 1.8)

    lib += f'''  cell (DFFHQX1) {{
    area : 1080.0;
    ff (IQ, IQN) {{
      next_state : "D";
      clocked_on : "CLK";
      clear : "RESET";
    }}
    pin (D) {{
      direction : input;
      capacitance : 0.045;
      timing () {{
        timing_type : setup_rising;
        related_pin : "CLK";
        rise_constraint (constraint_template_3x3) {{ values ( {tbl(0.35, 0.5)} ); }}
        fall_constraint (constraint_template_3x3) {{ values ( {tbl(0.35, 0.5)} ); }}
      }}
      timing () {{
        timing_type : hold_rising;
        related_pin : "CLK";
        rise_constraint (constraint_template_3x3) {{ values ( {tbl(0.15, 0.2)} ); }}
        fall_constraint (constraint_template_3x3) {{ values ( {tbl(0.15, 0.2)} ); }}
      }}
    }}
    pin (CLK) {{ direction : input; clock : true; capacitance : 0.080; }}
    pin (RESET) {{ direction : input; capacitance : 0.060; }}
    pin (Q) {{
      direction : output;
      function : "IQ";
      max_capacitance : 0.50;
      timing () {{
        timing_type : rising_edge;
        related_pin : "CLK";
        cell_rise (delay_template_3x3) {{ values ( {tbl(0.38, 1.4)} ); }}
        cell_fall (delay_template_3x3) {{ values ( {tbl(0.36, 1.4)} ); }}
        rise_transition (delay_template_3x3) {{ values ( {tbl(0.14, 1.0)} ); }}
        fall_transition (delay_template_3x3) {{ values ( {tbl(0.12, 1.0)} ); }}
      }}
      timing () {{
        timing_type : clear;
        related_pin : "RESET";
        cell_fall (delay_template_3x3) {{ values ( {tbl(0.30, 1.2)} ); }}
        fall_transition (delay_template_3x3) {{ values ( {tbl(0.12, 1.0)} ); }}
      }}
    }}
  }}
}}
'''
    return lib

out_dir = os.path.dirname(os.path.abspath(__file__))
open(os.path.join(out_dir, "scl120_stdcells.lib"), "w").write(make_lib("scl120_stdcells", "TYPICAL", 1.0, 25.0, 5.0, 1.00))
open(os.path.join(out_dir, "scl120_stdcells_wcs.lib"), "w").write(make_lib("scl120_stdcells_wcs", "WCS", 1.22, 125.0, 4.5, 1.22))
open(os.path.join(out_dir, "scl120_stdcells_bcf.lib"), "w").write(make_lib("scl120_stdcells_bcf", "BCF", 0.80, -40.0, 5.5, 0.80))
print("Generated NLDM Liberty files successfully.")
