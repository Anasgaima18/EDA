import sys
import os
sys.path.append('.')
from orchestration.adapters import IcarusVerilogAdapter, YosysSynthesisAdapter

work_dir = os.path.abspath('eda_sandbox/test_run')
os.makedirs(work_dir, exist_ok=True)

# 1. Test Icarus Verilog
iv = IcarusVerilogAdapter()
print("Icarus Verilog availability:", iv.check_availability())

v_file = os.path.join(work_dir, "counter4.v")
tb_file = os.path.join(work_dir, "tb_counter4.v")

with open(v_file, "w") as f:
    f.write("""
module counter4 (
    input wire clk,
    input wire rst_n,
    output reg [3:0] q
);
    always @(posedge clk or negedge rst_n) begin
        if (!rst_n)
            q <= 4'b0000;
        else
            q <= q + 1'b1;
    end
endmodule
""")

with open(tb_file, "w") as f:
    f.write("""
`timescale 1ns/1ps
module tb_counter4;
    reg clk;
    reg rst_n;
    wire [3:0] q;

    counter4 uut (.clk(clk), .rst_n(rst_n), .q(q));

    always #5 clk = ~clk;

    initial begin
        $dumpfile("tb_counter4.vcd");
        $dumpvars(0, tb_counter4);
        clk = 0;
        rst_n = 0;
        #12 rst_n = 1;
        #100;
        if (q != 4'b0000) begin
            $display("TEST PASSED: q = %b", q);
            $finish;
        end else begin
            $display("TEST FAILED");
            $finish;
        end
    end
endmodule
""")

res_sim = iv.run_simulation(work_dir, [v_file, tb_file], "tb_counter4")
print("Sim Result:", res_sim.status, "Exit:", res_sim.exit_code)
print("Sim Validation:", res_sim.validation)
print("Sim Artifacts:", [a["name"] for a in res_sim.artifacts_generated])

# 2. Test Yosys Synthesis against SCL 1.2um Liberty
ys = YosysSynthesisAdapter()
print("Yosys availability:", ys.check_availability())
res_synth = ys.run_synthesis(work_dir, [v_file], "counter4")
print("Synth Result:", res_synth.status, "Exit:", res_synth.exit_code)
print("Synth Validation:", res_synth.validation)
print("Synth Artifacts:", [a["name"] for a in res_synth.artifacts_generated])
