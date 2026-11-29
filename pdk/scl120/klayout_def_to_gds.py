# KLayout batch script (executed via: klayout -b -r klayout_def_to_gds.py -rd def=layout.def -rd out=cpu_top.gds)
import pya
import os

def_file = globals().get("def_path", "layout.def")
out_gds = globals().get("out_gds", "cpu_top.gds")
add_seal_ring = globals().get("seal_ring", "0") == "1"

layout = pya.Layout()
opts = pya.LoadLayoutOptions()
lef_opts = opts.lefdef_config
lef_opts.read_lef_with_def = False
lef_opts.lef_files = ["scl120_tech.lef", "scl120_stdcells.lef"]
lef_opts.dbu = 0.001

# Layer mapping matching SCL 1.2um 11-mask deck (scl120_drc.lydrc)
lmap = pya.LayerMap()
lmap.map("METAL1 : 6/0")
lmap.map("VIA1 : 7/0")
lmap.map("METAL2 : 8/0")
lmap.map("POLY : 4/0")
lmap.map("CONT : 5/0")
lef_opts.layer_map = lmap
lef_opts.produce_cell_outlines = True
lef_opts.cell_outline_layer = "3/0"  # DIFF/cell outline

layout.read(def_file, opts)
top_cell = layout.top_cell()

if add_seal_ring and top_cell is not None:
    bbox = top_cell.bbox()
    pad_layer = layout.layer(10, 0)
    passiv_layer = layout.layer(9, 0)
    esd_layer = layout.layer(11, 0)
    m2_layer = layout.layer(8, 0)
    # Add outer seal ring (10um wide) around die
    margin = 5000  # 5um in dbu
    ring_w = 10000
    x0, y0, x1, y1 = bbox.left - margin, bbox.bottom - margin, bbox.right + margin, bbox.top + margin
    outer = pya.Region(pya.Box(x0 - ring_w, y0 - ring_w, x1 + ring_w, y1 + ring_w))
    inner = pya.Region(pya.Box(x0, y0, x1, y1))
    top_cell.shapes(m2_layer).insert(outer - inner)
    top_cell.shapes(passiv_layer).insert(outer - inner)

layout.write(out_gds)
print(f"[KLAYOUT] Streamed binary GDSII: {out_gds} ({os.path.getsize(out_gds)} bytes), TopCell={top_cell.name if top_cell else 'NONE'}")
