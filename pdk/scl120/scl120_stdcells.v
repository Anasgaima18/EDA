// SCL 1.2um CMOS Standard Cell Behavioral & Gate-Level Simulation / LEC Models

module BUFX1 (input A, output Y);
  assign Y = A;
endmodule

module INVX1 (input A, output Y);
  assign Y = ~A;
endmodule

module NAND2X1 (input A, input B, output Y);
  assign Y = ~(A & B);
endmodule

module NOR2X1 (input A, input B, output Y);
  assign Y = ~(A | B);
endmodule

module AND2X1 (input A, input B, output Y);
  assign Y = (A & B);
endmodule

module OR2X1 (input A, input B, output Y);
  assign Y = (A | B);
endmodule

module XOR2X1 (input A, input B, output Y);
  assign Y = (A ^ B);
endmodule

module XNOR2X1 (input A, input B, output Y);
  assign Y = ~(A ^ B);
endmodule

module DFFHQX1 (input D, input CLK, input RESET, output reg Q);
  always @(posedge CLK or posedge RESET) begin
    if (RESET)
      Q <= 1'b0;
    else
      Q <= D;
  end
endmodule
