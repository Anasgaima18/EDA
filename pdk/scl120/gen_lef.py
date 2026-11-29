import os

def pin_rect(cx, cy):
    return f"{cx-1.2:.1f} {cy-1.2:.1f} {cx+1.2:.1f} {cy+1.2:.1f}"

def macro(name, width, pins):
    s = f"""MACRO {name}
  CLASS CORE ;
  ORIGIN 0 0 ;
  FOREIGN {name} 0 0 ;
  SIZE {width:.1f} BY 30.0 ;
  SYMMETRY X Y ;
  SITE scl_core ;
"""
    for pname, pdir, puse, cx, cy in pins:
        s += f"""  PIN {pname}
    DIRECTION {pdir} ;
    USE {puse} ;
    PORT
      LAYER METAL1 ;
        RECT {pin_rect(cx, cy)} ;
    END
  END {pname}
"""
    s += f"""  PIN VDD
    DIRECTION INOUT ;
    USE POWER ;
    SHAPE ABUTMENT ;
    PORT
      LAYER METAL1 ;
        RECT 0.0 27.6 {width:.1f} 30.0 ;
    END
  END VDD
  PIN VSS
    DIRECTION INOUT ;
    USE GROUND ;
    SHAPE ABUTMENT ;
    PORT
      LAYER METAL1 ;
        RECT 0.0 0.0 {width:.1f} 2.4 ;
    END
  END VSS
END {name}

"""
    return s

out = 'VERSION 5.8 ;\nBUSBITCHARS "[]" ;\nDIVIDERCHAR "/" ;\n\n'
out += macro("BUFX1", 18.0, [("A", "INPUT", "SIGNAL", 2.4, 6.3), ("Y", "OUTPUT", "SIGNAL", 12.0, 14.7)])
out += macro("INVX1", 15.0, [("A", "INPUT", "SIGNAL", 2.4, 6.3), ("Y", "OUTPUT", "SIGNAL", 12.0, 14.7)])
out += macro("NAND2X1", 21.0, [("A", "INPUT", "SIGNAL", 2.4, 6.3), ("B", "INPUT", "SIGNAL", 7.2, 10.5), ("Y", "OUTPUT", "SIGNAL", 16.8, 14.7)])
out += macro("NOR2X1", 21.0, [("A", "INPUT", "SIGNAL", 2.4, 6.3), ("B", "INPUT", "SIGNAL", 7.2, 10.5), ("Y", "OUTPUT", "SIGNAL", 16.8, 14.7)])
out += macro("AND2X1", 27.0, [("A", "INPUT", "SIGNAL", 2.4, 6.3), ("B", "INPUT", "SIGNAL", 7.2, 10.5), ("Y", "OUTPUT", "SIGNAL", 21.6, 14.7)])
out += macro("OR2X1", 27.0, [("A", "INPUT", "SIGNAL", 2.4, 6.3), ("B", "INPUT", "SIGNAL", 7.2, 10.5), ("Y", "OUTPUT", "SIGNAL", 21.6, 14.7)])
out += macro("XOR2X1", 33.0, [("A", "INPUT", "SIGNAL", 2.4, 6.3), ("B", "INPUT", "SIGNAL", 7.2, 10.5), ("Y", "OUTPUT", "SIGNAL", 26.4, 14.7)])
out += macro("XNOR2X1", 33.0, [("A", "INPUT", "SIGNAL", 2.4, 6.3), ("B", "INPUT", "SIGNAL", 7.2, 10.5), ("Y", "OUTPUT", "SIGNAL", 26.4, 14.7)])
out += macro("DFFHQX1", 36.0, [("D", "INPUT", "SIGNAL", 2.4, 6.3), ("CLK", "INPUT", "CLOCK", 7.2, 10.5), ("RESET", "INPUT", "SIGNAL", 12.0, 14.7), ("Q", "OUTPUT", "SIGNAL", 31.2, 18.9)])
out += "END LIBRARY\n"

out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "scl120_stdcells.lef")
open(out_path, "w").write(out)
print("Updated scl120_stdcells.lef with on-track pin access geometry.")
