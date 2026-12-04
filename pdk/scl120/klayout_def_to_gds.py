# KLayout batch script for official SCL 1.2um C1D DEF -> GDSII stream-out
# Executed via: klayout -b -r klayout_def_to_gds.py -rd def_path=layout.def -rd out_gds=cpu_top.gds
import pya
import os

def_file = globals().get("def_path", "layout.def")
out_gds = globals().get("out_gds", "cpu_top.gds")
add_seal_ring = globals().get("seal_ring", "0") == "1"

layout = pya.Layout()
if os.path.exists("core_c1d.gds"):
    # Load official foundry standard-cell GDSII macros first so DEF instances link to real silicon polygons
    layout.read("core_c1d.gds")

opts = pya.LoadLayoutOptions()
lef_opts = opts.lefdef_config
lef_opts.read_lef_with_def = False
lef_opts.lef_files = ["tech_c1d.lef", "core_c1d.lef"] if os.path.exists("tech_c1d.lef") else ["scl120_tech.lef", "scl120_stdcells.lef"]
lef_opts.dbu = 0.001

# Layer mapping matching official SCL C1D 11-mask DRC deck (c1d_drc.drc)
lmap = pya.LayerMap()
lmap.map("diffusion : 2/0")
lmap.map("poly : 4/0")
lmap.map("contact : 7/0")
lmap.map("metal1 : 8/0")
lmap.map("via1 : 9/0")
lmap.map("metal2 : 10/0")
lmap.map("METAL1 : 8/0")
lmap.map("VIA1 : 9/0")
lmap.map("METAL2 : 10/0")
lef_opts.layer_map = lmap
lef_opts.produce_cell_outlines = False if os.path.exists("core_c1d.gds") else True
lef_opts.cell_outline_layer = "2/0"

layout.read(def_file, opts)

# Resolve the actual DEF top cell (core_c1d.gds adds unused stdcell macros as extra top cells)
design_name = None
with open(def_file, "r", encoding="utf-8", errors="ignore") as df:
    for ln in df:
        s = ln.strip()
        if s.startswith("DESIGN "):
            design_name = s.split()[1].rstrip(";")
            break

top_cell = layout.cell(design_name) if design_name else None
if top_cell is None:
    tops = layout.top_cells()
    top_cell = tops[-1] if tops else None

if add_seal_ring and top_cell is not None:
    bbox = top_cell.bbox()
    m2_layer = layout.layer(10, 0)
    pad_layer = layout.layer(11, 0)
    margin = 5000  # 5um in dbu
    ring_w = 10000
    x0, y0, x1, y1 = bbox.left - margin, bbox.bottom - margin, bbox.right + margin, bbox.top + margin
    outer = pya.Region(pya.Box(x0 - ring_w, y0 - ring_w, x1 + ring_w, y1 + ring_w))
    inner = pya.Region(pya.Box(x0, y0, x1, y1))
    top_cell.shapes(m2_layer).insert(outer - inner)
    top_cell.shapes(pad_layer).insert(outer - inner)

if top_cell is not None:
    top_cell.write(out_gds)
else:
    layout.write(out_gds)
print(f"[KLAYOUT] Streamed binary GDSII: {out_gds} ({os.path.getsize(out_gds)} bytes), TopCell={top_cell.name if top_cell else 'NONE'}")
