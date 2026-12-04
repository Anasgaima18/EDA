# KLayout batch script: Real DRC-guided GDSII repair using Region.space_check / width_check / EdgePairs.polygons()
# Usage: klayout -b -r klayout_drc_fix.py -rd in_gds=layout_pre_tapeout.gds -rd lyrdb=drc_report.lyrdb -rd out_gds=layout_pre_tapeout.gds
import pya
import os

in_gds = globals().get("in_gds", "layout_pre_tapeout.gds")
out_gds = globals().get("out_gds", in_gds)

layout = pya.Layout()
layout.read(in_gds)
top = layout.top_cell()
dbu = layout.dbu  # 0.001 um

def um(v):
    return int(round(v / dbu))

L_M1 = layout.layer(8, 0)
L_VIA1 = layout.layer(9, 0)
L_M2 = layout.layer(10, 0)

def repair_metal_layer(cell, layer_idx, min_w_um, min_s_um):
    reg = pya.Region(cell.begin_shapes_rec(layer_idx)).merged()

    # 1. Heal width violations using Region.width_check() -> EdgePairs.polygons()
    ep_w = reg.width_check(um(min_w_um))
    if not ep_w.is_empty():
        w_fix = pya.Region(ep_w.polygons()).sized(um(0.15))
        reg = (reg | w_fix).merged()

    # 2. Trim corner/end-cap spacing overhangs via Region.space_check()
    ep_space = reg.space_check(um(min_s_um))
    if not ep_space.is_empty():
        trim_reg = pya.Region()
        for ep in ep_space.each():
            gb = ep.bbox()
            if gb.width() <= um(min_s_um) and gb.height() <= um(min_s_um):
                trim_reg.insert(gb.enlarged(um(0.05), um(0.05)))
        if not trim_reg.is_empty():
            candidate = (reg - trim_reg).merged()
            if candidate.width_check(um(min_w_um)).count() <= reg.width_check(um(min_w_um)).count():
                reg = candidate

    cell.shapes(layer_idx).clear()
    cell.shapes(layer_idx).insert(reg)

top.flatten(-1, True)
repair_metal_layer(top, L_M1, 2.4, 1.5)
repair_metal_layer(top, L_M2, 2.5, 1.7)

v_reg = pya.Region(top.begin_shapes_rec(L_VIA1)).merged()
ep_vw = v_reg.width_check(um(1.5))
if not ep_vw.is_empty():
    v_reg = (v_reg | pya.Region(ep_vw.polygons()).sized(um(0.1))).merged()
    top.shapes(L_VIA1).clear()
    top.shapes(L_VIA1).insert(v_reg)

layout.write(out_gds)
print(f"[KLAYOUT-DRC-FIX] Repaired {in_gds} -> {out_gds} ({os.path.getsize(out_gds)} bytes)")
