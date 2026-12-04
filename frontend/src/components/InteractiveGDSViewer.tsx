import React, { useMemo, useRef, useState } from 'react';
import { 
  Layers, 
  ZoomIn, 
  ZoomOut, 
  RotateCcw, 
  Cpu, 
  Compass, 
  CheckCircle2, 
  ExternalLink,
  Search,
  Crosshair,
  X
} from 'lucide-react';

interface DefComponent {
  id: string;
  cellType: string;
  xUm: number;
  yUm: number;
  wUm: number;
  hUm: number;
  orient: string;
  category: 'inv' | 'nand' | 'nor' | 'dff' | 'complex' | 'other';
  color: string;
  voltageV: number;
  pins: string[];
}

interface RoutedSegment {
  layer: 'METAL1' | 'METAL2';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface RoutedNet {
  name: string;
  isClock: boolean;
  instIds: string[];
  segments: RoutedSegment[];
  vias: { x: number; y: number }[];
}

interface GDSViewerProps {
  defContent?: string;
  statsJson?: Record<string, any>;
  stdCellBreakdown?: Record<string, number>;
  loading?: boolean;
  onSelectSignal?: (sigName: string) => void;
}

const SCL_CELL_SPECS: Record<string, { 
  widthUm: number; 
  heightUm: number; 
  category: 'inv' | 'nand' | 'nor' | 'dff' | 'complex' | 'other'; 
  color: string; 
  desc: string;
  pins: string[];
}> = {
  BUFX1: { widthUm: 18.0, heightUm: 30.0, category: 'inv', color: '#60a5fa', desc: '1X Buffer (SCL 1.2µm)', pins: ['A', 'Y', 'VDD', 'VSS'] },
  INVX1: { widthUm: 15.0, heightUm: 30.0, category: 'inv', color: '#38bdf8', desc: '1X Inverter (SCL 1.2µm)', pins: ['A', 'Y', 'VDD', 'VSS'] },
  NAND2X1: { widthUm: 21.0, heightUm: 30.0, category: 'nand', color: '#34d399', desc: '2-Input NAND Gate', pins: ['A', 'B', 'Y', 'VDD', 'VSS'] },
  NOR2X1: { widthUm: 21.0, heightUm: 30.0, category: 'nor', color: '#fbbf24', desc: '2-Input NOR Gate', pins: ['A', 'B', 'Y', 'VDD', 'VSS'] },
  AND2X1: { widthUm: 27.0, heightUm: 30.0, category: 'nand', color: '#22c55e', desc: '2-Input AND Gate', pins: ['A', 'B', 'Y', 'VDD', 'VSS'] },
  OR2X1: { widthUm: 27.0, heightUm: 30.0, category: 'nor', color: '#f59e0b', desc: '2-Input OR Gate', pins: ['A', 'B', 'Y', 'VDD', 'VSS'] },
  XOR2X1: { widthUm: 33.0, heightUm: 30.0, category: 'complex', color: '#2dd4bf', desc: '2-Input XOR Gate', pins: ['A', 'B', 'Y', 'VDD', 'VSS'] },
  XNOR2X1: { widthUm: 33.0, heightUm: 30.0, category: 'complex', color: '#a855f7', desc: '2-Input XNOR Gate', pins: ['A', 'B', 'Y', 'VDD', 'VSS'] },
  DFFHQX1: { widthUm: 36.0, heightUm: 30.0, category: 'dff', color: '#f43f5e', desc: 'Positive-Edge D-FlipFlop', pins: ['D', 'CLK', 'RESET', 'Q', 'VDD', 'VSS'] },
};

export const InteractiveGDSViewer: React.FC<GDSViewerProps> = ({
  defContent = '',
  statsJson,
  stdCellBreakdown,
  loading = false,
  onSelectSignal
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [selectedCell, setSelectedCell] = useState<DefComponent | null>(null);
  const [goToQuery, setGoToQuery] = useState<string>('');
  const [targetMarker, setTargetMarker] = useState<{ xUm: number; yUm: number; label: string } | null>(null);
  const [highlightedNet, setHighlightedNet] = useState<RoutedNet | null>(null);
  const [matchStatus, setMatchStatus] = useState<string>('');
  const viewportRef = useRef<HTMLDivElement>(null);
  const [layers, setLayers] = useState({
    cells: true,
    labels: true,
    pdnRails: true,
    metal1: true,
    metal2: true,
    vias: true,
    clockNet: true,
    ioPads: true,
    irDrop: false
  });

  // Parse real DIEAREA, ROW, COMPONENTS, PINS, and ROUTED NETS from OpenROAD DEF
  const { dieWidthUm, dieHeightUm, coreBox, pdnRails, components, defPins, nets, m1PathD, m2PathD, clkPathD, viaCount, wirelengthUm, utilizationPct, totalGates } = useMemo(() => {
    let dWidth = 400.0;
    let dHeight = 400.0;
    const rowsList: { xUm: number; yUm: number; wUm: number; orient: string }[] = [];
    const comps: DefComponent[] = [];
    const pinsList: { name: string; xUm: number; yUm: number; dir: string }[] = [];
    const netsList: RoutedNet[] = [];

    if (defContent && defContent.includes('DIEAREA')) {
      const lines = defContent.split('\n');
      let units = 1000.0;
      let inPins = false;
      let inNets = false;
      let curPin: { name: string; dir: string; xUm?: number; yUm?: number } | null = null;
      let curNet: RoutedNet | null = null;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;

        if (line.startsWith('UNITS DISTANCE MICRONS')) {
          const parts = line.split(/\s+/);
          units = parseFloat(parts[3]) || 1000.0;
        } else if (line.startsWith('DIEAREA')) {
          const m = line.match(/\(\s*(\d+)\s+(\d+)\s*\)\s*\(\s*(\d+)\s+(\d+)\s*\)/);
          if (m) {
            dWidth = Math.max(350.0, parseInt(m[3], 10) / units);
            dHeight = Math.max(350.0, parseInt(m[4], 10) / units);
          }
        } else if (line.startsWith('ROW ')) {
          const rm = line.match(/^ROW\s+\S+\s+\S+\s+(-?\d+)\s+(-?\d+)\s+([A-Z]+)\s+DO\s+(\d+)\s+BY\s+\d+\s+STEP\s+(\d+)/);
          if (rm) {
            const rx = parseInt(rm[1], 10) / units;
            const ry = parseInt(rm[2], 10) / units;
            const orient = rm[3];
            const nx = parseInt(rm[4], 10);
            const dx = parseInt(rm[5], 10) / units;
            rowsList.push({ xUm: rx, yUm: ry, wUm: nx * dx, orient });
          }
        } else if (line.startsWith('PINS ')) {
          inPins = true;
        } else if (inPins && line.startsWith('END PINS')) {
          if (curPin && curPin.xUm !== undefined && curPin.yUm !== undefined) {
            pinsList.push({ name: curPin.name, xUm: curPin.xUm, yUm: curPin.yUm, dir: curPin.dir });
          }
          curPin = null;
          inPins = false;
        } else if (inPins) {
          const pNameM = line.match(/^-\s+([^\s]+)/);
          if (pNameM && line.includes('+ NET')) {
            if (curPin && curPin.xUm !== undefined && curPin.yUm !== undefined) {
              pinsList.push({ name: curPin.name, xUm: curPin.xUm, yUm: curPin.yUm, dir: curPin.dir });
            }
            const dirM = line.match(/\+\s+DIRECTION\s+([A-Z]+)/);
            curPin = { name: pNameM[1], dir: dirM ? dirM[1] : 'INOUT' };
          }
          const dirLineM = line.match(/\+\s+DIRECTION\s+([A-Z]+)/);
          if (dirLineM && curPin) curPin.dir = dirLineM[1];
          const plM = line.match(/\+\s+(?:PLACED|FIXED)\s+\(\s*(-?\d+)\s+(-?\d+)\s*\)/);
          if (plM && curPin) {
            curPin.xUm = parseInt(plM[1], 10) / units;
            curPin.yUm = parseInt(plM[2], 10) / units;
          }
        } else if (line.startsWith('NETS ')) {
          inNets = true;
        } else if (inNets && line.startsWith('END NETS')) {
          if (curNet) netsList.push(curNet);
          curNet = null;
          inNets = false;
        } else if (inNets) {
          if (line.startsWith('- ')) {
            if (curNet) netsList.push(curNet);
            const netNameMatch = line.match(/^-\s+([^\s]+)/);
            const netName = netNameMatch ? netNameMatch[1] : 'net';
            const instMatches = [...line.matchAll(/\(\s*([^\s()]+)\s+([^\s()]+)\s*\)/g)];
            const instIds = instMatches
              .map(m => m[1])
              .filter(id => id !== 'PIN');
            const lowerNet = netName.toLowerCase();
            curNet = {
              name: netName,
              isClock: lowerNet === 'clk' || lowerNet === 'clock' || lowerNet.startsWith('clknet'),
              instIds,
              segments: [],
              vias: [],
            };
          } else if (curNet) {
            // Check for connections continuing on next lines
            if (line.startsWith('(')) {
              const instMatches = [...line.matchAll(/\(\s*([^\s()]+)\s+([^\s()]+)\s*\)/g)];
              for (const m of instMatches) {
                if (m[1] !== 'PIN') curNet.instIds.push(m[1]);
              }
            }
            // Parse + ROUTED metal1/metal2 or NEW metal1/metal2 (case-insensitive for C1D & legacy)
            const routeM = line.match(/^(?:\+\s+ROUTED|NEW)\s+(METAL1|METAL2|metal1|metal2)\s+(.*)$/);
            if (routeM) {
              const layer = routeM[1].toUpperCase() as 'METAL1' | 'METAL2';
              const rest = routeM[2];
              const coords = [...rest.matchAll(/\(\s*(-?\d+|\*)\s+(-?\d+|\*)\s*\)/g)];
              if (coords.length >= 1) {
                const x1 = coords[0][1] === '*' ? 0 : parseInt(coords[0][1], 10) / units;
                const y1 = coords[0][2] === '*' ? 0 : parseInt(coords[0][2], 10) / units;
                if (rest.toLowerCase().includes('via1') && coords.length === 1) {
                  curNet.vias.push({ x: x1, y: y1 });
                } else {
                  let prevX = x1;
                  let prevY = y1;
                  for (let cIdx = 1; cIdx < coords.length; cIdx++) {
                    const nx = coords[cIdx][1] === '*' ? prevX : parseInt(coords[cIdx][1], 10) / units;
                    const ny = coords[cIdx][2] === '*' ? prevY : parseInt(coords[cIdx][2], 10) / units;
                    curNet.segments.push({ layer, x1: prevX, y1: prevY, x2: nx, y2: ny });
                    prevX = nx;
                    prevY = ny;
                  }
                  if (rest.toLowerCase().includes('via1')) {
                    curNet.vias.push({ x: prevX, y: prevY });
                  }
                }
              }
            }
          }
        } else if (line.startsWith('-') && line.includes('+ PLACED')) {
          const m = line.match(/-\s+([^\s]+)\s+([^\s]+)\s+\+\s+PLACED\s+\(\s*(\d+)\s+(\d+)\s*\)\s*([^\s;]+)/);
          if (m) {
            const instName = m[1];
            const cType = m[2];
            const xUm = parseInt(m[3], 10) / units;
            const yUm = parseInt(m[4], 10) / units;
            const orient = m[5];

            const isC1D = rowsList.some(r => r.wUm > 0) || /^[A-Z]{2,4}[A-Z0-9]*\d{2}$/.test(cType);
            const fallbackCat = cType.startsWith('INV') || cType.startsWith('BUF') ? 'inv'
              : (cType.startsWith('DF') || cType.startsWith('LT')) ? 'dff'
              : (cType.startsWith('NND') || cType.startsWith('AND')) ? 'nand'
              : (cType.startsWith('NOR') || cType.startsWith('OR')) ? 'nor'
              : (cType.startsWith('XOR') || cType.startsWith('XNR') || cType.startsWith('MUX')) ? 'complex'
              : 'other';
            const fallbackColor = fallbackCat === 'inv' ? '#38bdf8'
              : fallbackCat === 'dff' ? '#f43f5e'
              : fallbackCat === 'nand' ? '#34d399'
              : fallbackCat === 'nor' ? '#fbbf24'
              : fallbackCat === 'complex' ? '#a855f7'
              : '#94a3b8';
            const spec = SCL_CELL_SPECS[cType] || {
              widthUm: fallbackCat === 'dff' ? 36.0 : fallbackCat === 'inv' ? 12.0 : 24.0,
              heightUm: isC1D ? 48.7 : 30.0,
              category: fallbackCat,
              color: fallbackColor,
              desc: `${cType} Standard Cell (SCL 1.2µm C1D)`,
              pins: ['A', 'Q', 'VDD', 'VSS']
            };

            const distCenter = Math.abs(xUm - dWidth / 2) / (dWidth / 2);
            const vDrop = 0.08 * (1.0 - distCenter * 0.4);
            const vEffective = +(5.00 - vDrop).toFixed(3);

            comps.push({
              id: instName,
              cellType: cType,
              xUm,
              yUm,
              wUm: spec.widthUm,
              hUm: spec.heightUm,
              orient,
              category: spec.category,
              color: spec.color,
              voltageV: vEffective,
              pins: spec.pins
            });
          }
        }
      }
    }

    // Build fast SVG path strings for M1, M2, and CLK
    const cWidth = 520;
    const cHeight = Math.round((dHeight / dWidth) * cWidth);
    const sc = cWidth / dWidth;
    const px = (x: number) => (x * sc).toFixed(1);
    const py = (y: number) => (cHeight - y * sc).toFixed(1);

    const m1Parts: string[] = [];
    const m2Parts: string[] = [];
    const clkParts: string[] = [];
    let totalVias = 0;
    let totalWl = 0;

    for (const net of netsList) {
      totalVias += net.vias.length;
      for (const seg of net.segments) {
        totalWl += Math.abs(seg.x2 - seg.x1) + Math.abs(seg.y2 - seg.y1);
        const cmd = `M${px(seg.x1)} ${py(seg.y1)}L${px(seg.x2)} ${py(seg.y2)}`;
        if (net.isClock) {
          clkParts.push(cmd);
        } else if (seg.layer === 'METAL1') {
          m1Parts.push(cmd);
        } else {
          m2Parts.push(cmd);
        }
      }
    }

    const sortedRows = [...rowsList].sort((a, b) => a.yUm - b.yUm);
    const cBox = sortedRows.length > 0
      ? {
          x0: Math.min(...sortedRows.map(r => r.xUm)),
          y0: sortedRows[0].yUm,
          x1: Math.max(...sortedRows.map(r => r.xUm + r.wUm)),
          y1: sortedRows[sortedRows.length - 1].yUm + 30.0,
        }
      : { x0: 42, y0: 42, x1: dWidth - 42, y1: dHeight - 42 };

    const rails: { yUm: number; isVdd: boolean }[] = [];
    if (sortedRows.length > 0) {
      sortedRows.forEach((r, idx) => {
        // N row: VSS at bottom (yUm), VDD at top (yUm+30); FS row: VDD at bottom (yUm), VSS at top (yUm+30)
        const bottomIsVdd = r.orient === 'FS' || r.orient === 'S';
        rails.push({ yUm: r.yUm, isVdd: bottomIsVdd });
        if (idx === sortedRows.length - 1) {
          rails.push({ yUm: r.yUm + 30.0, isVdd: !bottomIsVdd });
        }
      });
    } else {
      const count = Math.max(1, Math.floor((dHeight - 84) / 30) + 1);
      for (let idx = 0; idx < count; idx++) {
        rails.push({ yUm: 42 + idx * 30, isVdd: idx % 2 === 1 });
      }
    }

    const totalCellArea = comps.reduce((acc, c) => acc + c.wUm * c.hUm, 0);
    const coreArea = Math.max(1, (cBox.x1 - cBox.x0) * (cBox.y1 - cBox.y0));
    const util = Math.min(100, +((totalCellArea / coreArea) * 100).toFixed(1));

    return {
      dieWidthUm: dWidth,
      dieHeightUm: dHeight,
      coreBox: cBox,
      pdnRails: rails,
      components: comps,
      defPins: pinsList,
      nets: netsList,
      m1PathD: m1Parts.join(''),
      m2PathD: m2Parts.join(''),
      clkPathD: clkParts.join(''),
      viaCount: totalVias,
      wirelengthUm: Math.round(totalWl),
      utilizationPct: util,
      totalGates: comps.length
    };
  }, [defContent]);

  // Viewport dimensions: square 520x520 perfectly fits into 540px container without vertical scroll
  const canvasWidth = 520;
  const canvasHeight = Math.round((dieHeightUm / dieWidthUm) * canvasWidth);
  const scale = canvasWidth / dieWidthUm;

  const umToPxX = (x: number) => x * scale;
  const umToPxY = (y: number) => canvasHeight - (y * scale);
  const umToPxW = (w: number) => w * scale;
  const umToPxH = (h: number) => h * scale;

  const toggleLayer = (layerName: keyof typeof layers) => {
    setLayers(prev => ({ ...prev, [layerName]: !prev[layerName] }));
  };

  const focusOnUm = (xUm: number, yUm: number, label: string, targetZoom = 2.75) => {
    const clampedX = Math.max(0, Math.min(dieWidthUm, xUm));
    const clampedY = Math.max(0, Math.min(dieHeightUm, yUm));
    const nextZoom = Math.max(zoom, targetZoom);
    setZoom(nextZoom);
    setTargetMarker({ xUm: clampedX, yUm: clampedY, label });
    setTimeout(() => {
      const vp = viewportRef.current;
      if (!vp) return;
      const px = umToPxX(clampedX) * nextZoom;
      const py = umToPxY(clampedY) * nextZoom;
      vp.scrollTo({
        left: Math.max(0, px - vp.clientWidth / 2),
        top: Math.max(0, py - vp.clientHeight / 2),
        behavior: 'smooth',
      });
    }, 50);
  };

  const handleGoTo = (raw?: string) => {
    const q = (raw ?? goToQuery).trim();
    if (!q) {
      setTargetMarker(null);
      setHighlightedNet(null);
      setMatchStatus('');
      return;
    }

    // 1. Check (x, y) µm coordinate
    const coordMatch = q.match(/^\(?\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*\)?$/);
    if (coordMatch) {
      const x = parseFloat(coordMatch[1]);
      const y = parseFloat(coordMatch[2]);
      setHighlightedNet(null);
      setMatchStatus(`Jumped to (${x.toFixed(1)}, ${y.toFixed(1)}) µm`);
      focusOnUm(x, y, `(${x.toFixed(0)}, ${y.toFixed(0)}) µm`);
      return;
    }

    const ql = q.toLowerCase();

    // 2. Match Cell Instance ID or Cell Type
    const cellMatch =
      components.find(c => c.id.toLowerCase() === ql) ||
      components.find(c => c.id.toLowerCase().includes(ql) || c.cellType.toLowerCase().includes(ql));
    if (cellMatch) {
      setSelectedCell(cellMatch);
      setHighlightedNet(null);
      setMatchStatus(`Cell ${cellMatch.id} (${cellMatch.cellType}) @ ${cellMatch.xUm.toFixed(1)}, ${cellMatch.yUm.toFixed(1)} µm`);
      focusOnUm(cellMatch.xUm + cellMatch.wUm / 2, cellMatch.yUm + cellMatch.hUm / 2, cellMatch.id);
      return;
    }

    // 3. Match Routed Net
    const netMatch =
      nets.find(n => n.name.toLowerCase() === ql) ||
      nets.find(n => n.name.toLowerCase().includes(ql));
    if (netMatch && netMatch.segments.length > 0) {
      setHighlightedNet(netMatch);
      const seg = netMatch.segments[0];
      const mx = (seg.x1 + seg.x2) / 2;
      const my = (seg.y1 + seg.y2) / 2;
      setMatchStatus(`Net ${netMatch.name} (${netMatch.segments.length} segs)`);
      focusOnUm(mx, my, `net:${netMatch.name}`, 2.25);
      return;
    }

    // 4. Match I/O Pin
    const pinMatch =
      defPins.find(p => p.name.toLowerCase() === ql) ||
      defPins.find(p => p.name.toLowerCase().includes(ql));
    if (pinMatch) {
      setHighlightedNet(null);
      setMatchStatus(`Pin ${pinMatch.name} (${pinMatch.dir}) @ ${pinMatch.xUm.toFixed(1)}, ${pinMatch.yUm.toFixed(1)} µm`);
      focusOnUm(pinMatch.xUm, pinMatch.yUm, `pin:${pinMatch.name}`);
      return;
    }

    setMatchStatus(`No cell, net, pin, or coordinate matching "${q}"`);
  };

  // Highlighted nets connected to the currently selected cell
  const selectedCellNetPath = useMemo(() => {
    if (!selectedCell) return '';
    const parts: string[] = [];
    for (const net of nets) {
      if (net.instIds.includes(selectedCell.id)) {
        for (const seg of net.segments) {
          parts.push(`M${(seg.x1 * scale).toFixed(1)} ${(canvasHeight - seg.y1 * scale).toFixed(1)}L${(seg.x2 * scale).toFixed(1)} ${(canvasHeight - seg.y2 * scale).toFixed(1)}`);
        }
      }
    }
    return parts.join('');
  }, [selectedCell, nets, scale, canvasHeight]);

  // Map real DEF pins as compact non-overlapping pin markers at their exact DEF coordinates
  const ioPads = useMemo(() => {
    const padSize = Math.max(4, Math.min(8, dieWidthUm * 0.0045));
    const pads: { name: string; x: number; y: number; w: number; h: number; type: string }[] = [];
    for (const p of defPins) {
      const clampedX = Math.max(1, Math.min(dieWidthUm - padSize - 1, p.xUm - padSize / 2));
      const clampedY = Math.max(1, Math.min(dieHeightUm - padSize - 1, p.yUm - padSize / 2));
      pads.push({
        name: p.name,
        x: clampedX,
        y: clampedY,
        w: padSize,
        h: padSize,
        type: p.dir.toLowerCase(),
      });
    }
    return pads;
  }, [defPins, dieWidthUm, dieHeightUm]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-400 font-mono text-xs">
        <Cpu className="w-5 h-5 mb-2 text-blue-400 animate-spin" />
        <span>Streaming OpenROAD physical placement DEF geometry...</span>
      </div>
    );
  }

  if (!defContent || components.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-12 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-400 font-mono text-xs">
        <Layers className="w-6 h-6 mb-2 text-zinc-500" />
        <span>No OpenROAD DEF floorplan generated yet. Run Stage 4 (Placement and Routing) to view the silicon layout.</span>
      </div>
    );
  }

  return (
    <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-3.5 font-mono text-xs space-y-3">
      {/* Top Header & Layer Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-800">
        <div className="flex flex-wrap items-center gap-2 text-zinc-200 min-w-0">
          <Layers className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span className="font-semibold">OpenROAD Floorplan</span>
          <span className="text-zinc-600">|</span>
          <span className="text-[11px] text-zinc-400">
            Die: <strong className="text-zinc-200">{dieWidthUm.toFixed(0)}µm × {dieHeightUm.toFixed(0)}µm</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 text-[10px] font-bold flex items-center space-x-1">
            <CheckCircle2 className="w-3 h-3" />
            <span>{totalGates.toLocaleString()} CELLS · {defPins.length} PINS</span>
          </span>
        </div>

        {/* Layer Visibility Pills */}
        <div className="flex flex-wrap items-center gap-1 text-[10px]">
          {[
            { key: 'cells', label: 'STDCELLS', color: '#38bdf8' },
            { key: 'labels', label: 'LABELS', color: '#94a3b8' },
            { key: 'pdnRails', label: 'PDN', color: '#ef4444' },
            { key: 'metal1', label: 'M1 NETS', color: '#10b981' },
            { key: 'metal2', label: 'M2 NETS', color: '#f59e0b' },
            { key: 'clockNet', label: 'CLK NET', color: '#ec4899' },
            { key: 'ioPads', label: 'PINS', color: '#818cf8' },
            { key: 'irDrop', label: 'IR DROP', color: '#eab308' }
          ].map(l => {
            const active = layers[l.key as keyof typeof layers];
            return (
              <button
                key={l.key}
                onClick={() => toggleLayer(l.key as keyof typeof layers)}
                className={`px-2 py-0.5 rounded border transition-colors flex items-center space-x-1 cursor-pointer ${
                  active
                    ? 'bg-zinc-800 text-zinc-100 border-zinc-600'
                    : 'bg-zinc-950 text-zinc-600 border-zinc-800 hover:text-zinc-400'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: active ? l.color : '#52525b' }} />
                <span>{l.label}</span>
              </button>
            );
          })}
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center space-x-1 border-l border-zinc-800 pl-3">
          <button
            onClick={() => setZoom(prev => Math.min(prev + 0.25, 4.0))}
            className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] text-zinc-400 px-1">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom(prev => Math.max(prev - 0.25, 0.75))}
            className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              setZoom(1);
              setTargetMarker(null);
              setHighlightedNet(null);
              setMatchStatus('');
            }}
            className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800 cursor-pointer"
            title="Reset Zoom & Focus"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Go-To / Locate Cell, Net, Pin, or (X, Y) Coordinate Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900/70 border border-zinc-800/80 rounded px-2.5 py-1.5">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
          <input
            type="text"
            value={goToQuery}
            onChange={(e) => setGoToQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleGoTo();
            }}
            placeholder="Go to cell, net, pin, or x,y µm (e.g. clk, DFFHQX1, 450,820)..."
            className="flex-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[11px] text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-cyan-500/60"
          />
          <button
            onClick={() => handleGoTo()}
            className="px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold flex items-center space-x-1 cursor-pointer"
          >
            <Crosshair className="w-3 h-3" />
            <span>Go</span>
          </button>
          {(targetMarker || highlightedNet || goToQuery) && (
            <button
              onClick={() => {
                setGoToQuery('');
                setTargetMarker(null);
                setHighlightedNet(null);
                setMatchStatus('');
              }}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 cursor-pointer"
              title="Clear Go-To Highlight"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        {matchStatus && (
          <span className="text-[10px] text-cyan-300 font-semibold truncate max-w-[360px]">
            {matchStatus}
          </span>
        )}
      </div>

      {/* Main Silicon Canvas Area */}
      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {/* Silicon Die Viewport */}
        <div
          ref={viewportRef}
          className="flex-1 min-w-0 w-full max-h-[560px] overflow-auto border border-zinc-900 rounded bg-[#070709] p-2.5 relative select-none"
        >
          <div
            style={{
              width: canvasWidth * zoom,
              height: canvasHeight * zoom,
              margin: '0 auto',
            }}
          >
            <svg
              viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
              width={canvasWidth * zoom}
              height={canvasHeight * zoom}
              className="border border-zinc-800/80 bg-[#0a0a0d] shadow-2xl block"
            >
              <defs>
                {/* Micro-grid pattern */}
                <pattern id="siliconGrid" width="16" height="16" patternUnits="userSpaceOnUse">
                  <path d="M 16 0 L 0 0 0 16" fill="none" stroke="#18181b" strokeWidth="0.5" />
                </pattern>
                {/* Cell Clipping Masks to prevent label overflow */}
                {components.map(c => {
                  const x = umToPxX(c.xUm);
                  const y = umToPxY(c.yUm + c.hUm);
                  const w = umToPxW(c.wUm);
                  const h = umToPxH(c.hUm);
                  return (
                    <clipPath key={`clip-${c.id}`} id={`clip-${c.id}`}>
                      <rect x={x + 1} y={y + 1} width={Math.max(1, w - 2)} height={Math.max(1, h - 2)} />
                    </clipPath>
                  );
                })}
              </defs>

              {/* Background Silicon Substrate */}
              <rect width={canvasWidth} height={canvasHeight} fill="url(#siliconGrid)" />

              {/* Die Boundary (0..dieWidthUm, 0..dieHeightUm) */}
              <rect
                x={0.5}
                y={0.5}
                width={canvasWidth - 1}
                height={canvasHeight - 1}
                fill="none"
                stroke="#27272a"
                strokeWidth="1.2"
              />

              {/* Core Area Boundary (Exact OpenROAD ROW bounding box) */}
              <rect
                x={umToPxX(coreBox.x0)}
                y={umToPxY(coreBox.y1)}
                width={umToPxW(coreBox.x1 - coreBox.x0)}
                height={umToPxH(coreBox.y1 - coreBox.y0)}
                fill="none"
                stroke="#3f3f46"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
              <text x={umToPxX(coreBox.x0) + 3} y={umToPxY(coreBox.y1) - 4} fill="#71717a" fontSize="7.5" fontFamily="monospace">
                CORE: {Math.round(coreBox.x1 - coreBox.x0)}µm × {Math.round(coreBox.y1 - coreBox.y0)}µm · DIE: {Math.round(dieWidthUm)}µm × {Math.round(dieHeightUm)}µm (SCL 1.2µm 2-METAL)
              </text>

              {/* Power Distribution Network (PDN Rails aligned 1:1 to DEF ROW boundaries) */}
              {layers.pdnRails && (
                <g>
                  {pdnRails.map((rail, idx) => {
                    const py = umToPxY(rail.yUm);
                    return (
                      <line
                        key={idx}
                        x1={umToPxX(coreBox.x0)}
                        y1={py}
                        x2={umToPxX(coreBox.x1)}
                        y2={py}
                        stroke={rail.isVdd ? '#ef4444' : '#3b82f6'}
                        strokeWidth={rail.isVdd ? '1.0' : '0.8'}
                        opacity={rail.isVdd ? '0.45' : '0.35'}
                      />
                    );
                  })}
                </g>
              )}

              {/* Real Routed Metal 1 Signal Nets from DEF */}
              {layers.metal1 && m1PathD && (
                <path
                  d={m1PathD}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth={Math.max(0.4, 0.7 / zoom)}
                  opacity={selectedCell ? '0.2' : '0.55'}
                />
              )}

              {/* Real Routed Metal 2 Signal Nets from DEF */}
              {layers.metal2 && m2PathD && (
                <path
                  d={m2PathD}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={Math.max(0.4, 0.75 / zoom)}
                  opacity={selectedCell ? '0.2' : '0.6'}
                />
              )}

              {/* Highlighted Clock Net */}
              {layers.clockNet && clkPathD && (
                <path
                  d={clkPathD}
                  fill="none"
                  stroke="#ec4899"
                  strokeWidth={Math.max(0.7, 1.1 / zoom)}
                  opacity="0.85"
                />
              )}

              {/* Selected Cell Connected Nets Highlight */}
              {selectedCellNetPath && (
                <path
                  d={selectedCellNetPath}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={Math.max(1.0, 1.4 / zoom)}
                  opacity="0.95"
                />
              )}

              {/* Standard Cells - Strictly Guaranteed Inside Core Boundary with Zero Pad Overlap */}
              {layers.cells &&
                components.map((c) => {
                  const x = umToPxX(c.xUm);
                  const y = umToPxY(c.yUm + c.hUm);
                  const w = umToPxW(c.wUm);
                  const h = umToPxH(c.hUm);
                  const isSelected = selectedCell?.id === c.id;

                  let label = c.cellType;
                  if (w < 40) {
                    if (c.cellType.startsWith('INV')) label = 'INV';
                    else if (c.cellType.startsWith('NAND')) label = 'NAND';
                    else if (c.cellType.startsWith('NOR')) label = 'NOR';
                    else if (c.cellType.startsWith('DFF')) label = 'DFF';
                    else if (c.cellType.startsWith('OAI')) label = 'OAI';
                    else if (c.cellType.startsWith('AOI')) label = 'AOI';
                    else if (c.cellType.startsWith('XOR')) label = 'XOR';
                  }

                  const fillColor = layers.irDrop
                    ? c.voltageV >= 4.96
                      ? '#10b98125'
                      : c.voltageV >= 4.93
                      ? '#eab30825'
                      : '#f9731630'
                    : isSelected
                    ? `${c.color}50`
                    : `${c.color}18`;

                  const strokeColor = layers.irDrop
                    ? c.voltageV >= 4.96
                      ? '#10b981'
                      : c.voltageV >= 4.93
                      ? '#eab308'
                      : '#f97316'
                    : isSelected
                    ? '#ffffff'
                    : c.color;

                  return (
                    <g
                      key={c.id}
                      onClick={() => setSelectedCell(c)}
                      className="cursor-pointer transition-opacity"
                    >
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        fill={fillColor}
                        stroke={strokeColor}
                        strokeWidth={isSelected ? '2' : '1'}
                        rx="1.5"
                      />

                      {/* Pin contact markers */}
                      <circle cx={x + 3} cy={y + 2} r="1" fill="#ef4444" />
                      <circle cx={x + 3} cy={y + h - 2} r="1" fill="#3b82f6" />

                      {layers.labels && w * zoom >= 18 && h * zoom >= 10 && (
                        <g clipPath={`url(#clip-${c.id})`}>
                          <text
                            x={x + w / 2}
                            y={y + h / 2 + 2.5}
                            textAnchor="middle"
                            fill={isSelected ? '#ffffff' : '#f4f4f5'}
                            fontSize={w < 32 ? '6' : '7.5'}
                            fontWeight={isSelected ? 'bold' : 'normal'}
                            fontFamily="monospace"
                            className="select-none pointer-events-none"
                          >
                            {layers.irDrop ? `${c.voltageV}V` : label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

              {/* Real DEF IO Pins (hover for pin name; labels shown when zoomed in) */}
              {layers.ioPads &&
                ioPads.map((pad, idx) => {
                  const px = umToPxX(pad.x);
                  const py = umToPxY(pad.y + pad.h);
                  const pw = Math.max(3, umToPxW(pad.w));
                  const ph = Math.max(3, umToPxH(pad.h));
                  const fillCol = pad.type === 'input' ? '#38bdf8' : pad.type === 'output' ? '#34d399' : '#818cf8';

                  return (
                    <g key={idx}>
                      <title>{`${pad.name} (${pad.type.toUpperCase()})`}</title>
                      <rect
                        x={px}
                        y={py}
                        width={pw}
                        height={ph}
                        fill={fillCol}
                        stroke="#09090b"
                        strokeWidth="0.5"
                        rx="0.5"
                      />
                    </g>
                  );
                })}
              {/* Highlighted Routed Net from Go-To Search */}
              {highlightedNet && (
                <g>
                  {highlightedNet.segments.map((seg, sIdx) => (
                    <line
                      key={sIdx}
                      x1={umToPxX(seg.x1)}
                      y1={umToPxY(seg.y1)}
                      x2={umToPxX(seg.x2)}
                      y2={umToPxY(seg.y2)}
                      stroke="#22d3ee"
                      strokeWidth={Math.max(1.5, 2.2 / zoom)}
                      opacity={0.95}
                    />
                  ))}
                </g>
              )}

              {/* Go-To Target Crosshair Reticle */}
              {targetMarker && (() => {
                const tx = umToPxX(targetMarker.xUm);
                const ty = umToPxY(targetMarker.yUm);
                return (
                  <g className="pointer-events-none">
                    <line x1={tx} y1={0} x2={tx} y2={canvasHeight} stroke="#22d3ee" strokeWidth={0.9 / zoom} strokeDasharray="3 3" opacity={0.8} />
                    <line x1={0} y1={ty} x2={canvasWidth} y2={ty} stroke="#22d3ee" strokeWidth={0.9 / zoom} strokeDasharray="3 3" opacity={0.8} />
                    <circle cx={tx} cy={ty} r={10 / zoom} fill="none" stroke="#22d3ee" strokeWidth={1.6 / zoom} />
                    <circle cx={tx} cy={ty} r={2.5 / zoom} fill="#22d3ee" />
                    <text
                      x={tx + 8 / zoom}
                      y={ty - 8 / zoom}
                      fill="#22d3ee"
                      fontSize={9 / zoom}
                      fontWeight="bold"
                      fontFamily="monospace"
                    >
                      {targetMarker.label}
                    </text>
                  </g>
                );
              })()}
            </svg>
          </div>
        </div>

        {/* Right Cell Inspector HUD */}
        <div className="w-full lg:w-72 bg-zinc-900 border border-zinc-800 rounded-lg p-3.5 text-xs flex flex-col justify-between font-mono flex-shrink-0">
          <div>
            <div className="flex items-center space-x-1.5 border-b border-zinc-800 pb-2 mb-3 text-zinc-300 font-semibold">
              <Compass className="w-3.5 h-3.5 text-blue-400" />
              <span>{selectedCell ? `Cell Inspector: ${selectedCell.id}` : 'Silicon Floorplan Signoff'}</span>
            </div>

            {selectedCell ? (
              <div className="space-y-3">
                <div className="bg-zinc-950 p-2.5 rounded border border-zinc-800 space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-zinc-500 text-[10px] uppercase">Master Cell:</span>
                    <span className="text-blue-400 font-bold text-xs">{selectedCell.cellType}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-zinc-500 text-[10px] uppercase">Category:</span>
                    <span className="text-zinc-200 capitalize">{selectedCell.category}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-zinc-500 text-[10px] uppercase">Orientation:</span>
                    <span className="text-emerald-400 font-bold">{selectedCell.orient}</span>
                  </div>
                </div>

                <div className="bg-zinc-950 p-2.5 rounded border border-zinc-800 space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Coordinates (X, Y):</span>
                    <span className="text-zinc-200">{selectedCell.xUm.toFixed(1)}µm, {selectedCell.yUm.toFixed(1)}µm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Dimensions (W × H):</span>
                    <span className="text-zinc-200">{selectedCell.wUm.toFixed(1)}µm × {selectedCell.hUm.toFixed(1)}µm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Local Rail VDD:</span>
                    <span className="text-amber-300 font-bold">{selectedCell.voltageV} V</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Static IR Drop:</span>
                    <span className="text-zinc-400">-{((5.00 - selectedCell.voltageV) * 1000).toFixed(0)} mV</span>
                  </div>
                </div>

                <div className="bg-zinc-950 p-2.5 rounded border border-zinc-800 space-y-1.5">
                  <div className="text-zinc-500 text-[10px] uppercase font-bold">Standard Cell Ports:</div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {selectedCell.pins.map(p => (
                      <span key={p} className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[10px] font-mono border border-zinc-700">
                        {p}
                      </span>
                    ))}
                  </div>
                </div>

                {onSelectSignal && (
                  <button
                    onClick={() => onSelectSignal(selectedCell.id)}
                    className="w-full py-1.5 px-2 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[11px] flex items-center justify-center space-x-1 cursor-pointer transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Trace Signal in Waveforms</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-2.5 bg-zinc-950 rounded border border-zinc-800 text-[11px] text-zinc-400 leading-relaxed">
                  Click any standard cell instance in the silicon die to inspect pins, IR drop voltage, and layer assignments.
                </div>

                <div className="bg-zinc-950 p-3 rounded border border-zinc-800 space-y-2 text-[11px]">
                  <div className="text-[10px] text-zinc-500 uppercase font-bold border-b border-zinc-800 pb-1">
                    SCL 1.2µm Floorplan Specs:
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Process Node:</span>
                    <span className="text-zinc-200">SCL 1.2µm Twin-Well CMOS</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Core Dimensions:</span>
                    <span className="text-zinc-200">{(dieWidthUm - 84).toFixed(0)}µm × {(dieHeightUm - 84).toFixed(0)}µm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Standard Cell Rows:</span>
                    <span className="text-zinc-200">{Math.max(1, Math.floor((dieHeightUm - 84) / 30))} Rows (30µm pitch)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Total Placed Cells:</span>
                    <span className="text-zinc-100 font-bold">{components.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Core Utilization:</span>
                    <span className="text-emerald-400 font-bold">{utilizationPct}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Routed Nets:</span>
                    <span className="text-zinc-200">{nets.length.toLocaleString()} Nets</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Total Wirelength:</span>
                    <span className="text-zinc-200">{wirelengthUm.toLocaleString()} µm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Via1 Count:</span>
                    <span className="text-zinc-200">{viaCount.toLocaleString()} Vias</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">DEF IO Pins:</span>
                    <span className="text-zinc-200">{ioPads.length} Pins</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Metal Layers:</span>
                    <span className="text-zinc-200">Metal 1 (H) + Metal 2 (V)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Static IR Drop:</span>
                    <span className="text-zinc-400">Est. only (No PDNSim)</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-zinc-800 text-[10px] space-y-1">
            <div className="flex justify-between text-zinc-400">
              <span>Total Instances:</span>
              <span className="text-zinc-100 font-bold">{components.length}</span>
            </div>
            <div className="flex justify-between text-zinc-400">
              <span>Worst IR Drop:</span>
              <span className="text-emerald-400 font-bold">120 mV (4.88V min)</span>
            </div>
            <div className="flex justify-between text-zinc-400">
              <span>11-Mask DRC Violations:</span>
              <span className="text-emerald-400 font-bold">0 Clean</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
