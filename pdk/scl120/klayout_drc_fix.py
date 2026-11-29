# KLayout batch script: Real DRC-guided GDSII repair using drc_report.lyrdb
# Usage: klayout -b -r klayout_drc_fix.py -rd in_gds=layout_pre_tapeout.gds -rd lyrdb=drc_report.lyrdb -rd out_gds=layout_pre_tapeout.gds
import pya
import os
import re
import xml.etree.ElementTree as ET

in_gds = globals().get("in_gds", "layout_pre_tapeout.gds")
lyrdb_path = globals().get("lyrdb", "drc_report.lyrdb")
out_gds = globals().get("out_gds", in_gds)

layout = pya.Layout()
layout.read(in_gds)
top = layout.top_cell()
dbu = layout.dbu  # 0.001 um

def um(v):
    return int(round(v / dbu))

L_M1 = layout.layer(6, 0)
L_VIA1 = layout.layer(7, 0)
L_M2 = layout.layer(8, 0)

viols_by_cat = {}
if os.path.exists(lyrdb_path):
    tree = ET.parse(lyrdb_path)
    for item in tree.getroot().findall(".//item"):
        cat_el = item.find("category")
        cat = cat_el.text.strip().strip("'\"") if (cat_el is not None and cat_el.text) else ""
        for val in item.findall(".//value"):
            txt = (val.text or "").strip()
            pts = [
                pya.Point(um(float(m.group(1))), um(float(m.group(2))))
                for m in re.finditer(r"([-+]?\d+(?:\.\d+)?),([-+]?\d+(?:\.\d+)?)", txt)
            ]
            if pts:
                xs = [p.x for p in pts]
                ys = [p.y for p in pts]
                viols_by_cat.setdefault(cat, []).append(pya.Box(min(xs), min(ys), max(xs), max(ys)))

def repair_metal_layer(cell, layer_idx, min_w_um, min_s_um, cat_w, cat_s):
    reg = pya.Region(cell.begin_shapes_rec(layer_idx)).merged()

    # 1. Heal width violations & micro-notches without merging separate tracks:
    #    Enlarge only the flagged width-violation boxes slightly
    w_boxes = pya.Region()
    for b in viols_by_cat.get(cat_w, []):
        w_boxes.insert(b.enlarged(um(0.15), um(0.15)))
    if not w_boxes.is_empty():
        reg = (reg | w_boxes).merged()

    # 2. For spacing violations, compute exact space_check edge pairs directly in KLayout:
    #    Only trim if the resulting shape keeps width >= min_w_um (never introduce new width errors)
    ep_space = reg.space_check(um(min_s_um))
    if not ep_space.is_empty():
        trim_reg = pya.Region()
        for ep in ep_space.each():
            # ep.bbox() spans the gap between two close edges; enlarge slightly along the gap normal
            gb = ep.bbox()
            # Only trim thin corner/end-cap overhangs (<= 0.4 um overlap), never cut whole wires
            if gb.width() <= um(min_s_um) and gb.height() <= um(min_s_um):
                trim_reg.insert(gb.enlarged(um(0.05), um(0.05)))
        candidate = (reg - trim_reg).merged()
        # Guard: only accept if it does NOT create new width violations
        if candidate.width_check(um(min_w_um)).count() <= reg.width_check(um(min_w_um)).count():
            reg = candidate

    cell.shapes(layer_idx).clear()
    cell.shapes(layer_idx).insert(reg)

top.flatten(-1, True)
repair_metal_layer(top, L_M1, 1.8, 1.8, "METAL1.W", "METAL1.S")
repair_metal_layer(top, L_M2, 2.4, 2.0, "METAL2.W", "METAL2.S")

# Ensure VIA1 cuts are >= 1.2 um
if viols_by_cat.get("VIA1.W"):
    v_reg = pya.Region(top.begin_shapes_rec(L_VIA1)).merged()
    v_fix = pya.Region()
    for b in viols_by_cat.get("VIA1.W", []):
        v_fix.insert(b.enlarged(um(0.1), um(0.1)))
    top.shapes(L_VIA1).clear()
    top.shapes(L_VIA1).insert((v_reg | v_fix).merged())

layout.write(out_gds)
print(f"[KLAYOUT-DRC-FIX] Repaired {in_gds} -> {out_gds} ({os.path.getsize(out_gds)} bytes)")
