import React, { useRef, useState } from 'react';
import {
  Grid3X3,
  Ruler,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Eye,
  Pencil,
  AlertTriangle,
  Eraser,
  Move,
  Check,
  X,
} from 'lucide-react';
import type {
  CandidatePlacement,
  FabricScrap,
  Point2D,
  Polygon,
} from '../shared/types';

export type CanvasMode =
  | 'view'
  | 'edit_vertices'
  | 'draw_boundary'
  | 'draw_defect'
  | 'erase_defect';

interface FabricCanvasProps {
  scrap: FabricScrap;
  placements?: CandidatePlacement[];
  invalidatedPlacementIds?: string[];
  mode?: CanvasMode;
  onModeChange?: (mode: CanvasMode) => void;
  onUpdateOuterBoundary?: (poly: Polygon) => void;
  onAddDefectPolygon?: (poly: Polygon) => void;
  onDeleteDefect?: (defectId: string) => void;
  allowEditing?: boolean;
  heightClass?: string;
}

export const FabricCanvas: React.FC<FabricCanvasProps> = ({
  scrap,
  placements = [],
  invalidatedPlacementIds = [],
  mode = 'view',
  onModeChange,
  onUpdateOuterBoundary,
  onAddDefectPolygon,
  onDeleteDefect,
  allowEditing = false,
  heightClass = 'h-[480px]',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const [showGrid, setShowGrid] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showPhoto, setShowPhoto] = useState(true);

  const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
  const [historyStack, setHistoryStack] = useState<Polygon[]>([]);
  const [redoStack, setRedoStack] = useState<Polygon[]>([]);
  const [draggingVertexIdx, setDraggingVertexIdx] = useState<number | null>(null);
  const [panningStart, setPanningStart] = useState<{
    clientX: number;
    clientY: number;
    origPan: Point2D;
  } | null>(null);

  const pad = 40;
  const vbW = Math.max(200, scrap.widthMm + pad * 2);
  const vbH = Math.max(200, scrap.heightMm + pad * 2);

  const screenToMm = (clientX: number, clientY: number): Point2D => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const scaleX = vbW / rect.width;
    const scaleY = vbH / rect.height;
    const scale = Math.max(scaleX, scaleY);
    const renderedW = vbW / scale;
    const renderedH = vbH / scale;
    const offsetX = (rect.width - renderedW) / 2;
    const offsetY = (rect.height - renderedH) / 2;

    const rawX = (clientX - rect.left - offsetX) * scale - pad;
    const rawY = (clientY - rect.top - offsetY) * scale - pad;

    const cx = scrap.widthMm / 2;
    const cy = scrap.heightMm / 2;
    const mmX = (rawX - cx - pan.x) / zoom + cx;
    const mmY = (rawY - cy - pan.y) / zoom + cy;
    return {
      x: Math.round(Math.max(0, Math.min(scrap.widthMm, mmX))),
      y: Math.round(Math.max(0, Math.min(scrap.heightMm, mmY))),
    };
  };

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;

    if (mode === 'draw_boundary' || mode === 'draw_defect') {
      const pt = screenToMm(e.clientX, e.clientY);
      setDraftPoints((prev) => [...prev, pt]);
      return;
    }

    if (mode === 'view' || mode === 'edit_vertices' || mode === 'erase_defect') {
      if (draggingVertexIdx === null) {
        setPanningStart({
          clientX: e.clientX,
          clientY: e.clientY,
          origPan: { ...pan },
        });
      }
    }
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (draggingVertexIdx !== null && mode === 'edit_vertices' && onUpdateOuterBoundary) {
      const pt = screenToMm(e.clientX, e.clientY);
      const next = scrap.outerBoundary.map((v, idx) =>
        idx === draggingVertexIdx ? pt : v
      );
      onUpdateOuterBoundary(next);
      return;
    }

    if (panningStart) {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const scale = Math.max(vbW / rect.width, vbH / rect.height);
      const dx = (e.clientX - panningStart.clientX) * scale;
      const dy = (e.clientY - panningStart.clientY) * scale;
      setPan({ x: panningStart.origPan.x + dx, y: panningStart.origPan.y + dy });
    }
  };

  const handleSvgMouseUp = () => {
    setDraggingVertexIdx(null);
    setPanningStart(null);
  };

  const commitDraft = () => {
    if (draftPoints.length < 3) return;
    if (mode === 'draw_boundary' && onUpdateOuterBoundary) {
      setHistoryStack((h) => [...h, scrap.outerBoundary]);
      setRedoStack([]);
      onUpdateOuterBoundary(draftPoints);
    } else if (mode === 'draw_defect' && onAddDefectPolygon) {
      onAddDefectPolygon(draftPoints);
    }
    setDraftPoints([]);
    onModeChange?.('view');
  };

  const handleUndo = () => {
    if (draftPoints.length > 0) {
      setDraftPoints((prev) => prev.slice(0, -1));
      return;
    }
    if (historyStack.length > 0 && onUpdateOuterBoundary) {
      const prev = historyStack[historyStack.length - 1];
      setRedoStack((r) => [...r, scrap.outerBoundary]);
      setHistoryStack((h) => h.slice(0, -1));
      onUpdateOuterBoundary(prev);
    }
  };

  const handleRedo = () => {
    if (redoStack.length > 0 && onUpdateOuterBoundary) {
      const next = redoStack[redoStack.length - 1];
      setHistoryStack((h) => [...h, scrap.outerBoundary]);
      setRedoStack((r) => r.slice(0, -1));
      onUpdateOuterBoundary(next);
    }
  };

  const cx = scrap.widthMm / 2;
  const cy = scrap.heightMm / 2;
  const transformStr = `translate(${pad + cx + pan.x}, ${pad + cy + pan.y}) scale(${zoom}) translate(${-cx}, ${-cy})`;

  return (
    <div className="border border-[#E2DFD7] bg-white rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#E2DFD7] bg-[#F7F6F2]">
        <div className="flex flex-wrap items-center gap-1">
          {allowEditing && onModeChange && (
            <>
              <button
                type="button"
                onClick={() => {
                  setDraftPoints([]);
                  onModeChange('view');
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'view'
                    ? 'bg-[#1B4332] text-white'
                    : 'bg-white text-[#1C201D] border border-[#E2DFD7] hover:bg-[#EFECE6]'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
                Pan / Inspect
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftPoints([]);
                  onModeChange('edit_vertices');
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'edit_vertices'
                    ? 'bg-[#1B4332] text-white'
                    : 'bg-white text-[#1C201D] border border-[#E2DFD7] hover:bg-[#EFECE6]'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit Vertices
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftPoints([]);
                  onModeChange('draw_boundary');
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'draw_boundary'
                    ? 'bg-[#1B4332] text-white'
                    : 'bg-white text-[#1C201D] border border-[#E2DFD7] hover:bg-[#EFECE6]'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                Draw Boundary
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftPoints([]);
                  onModeChange('draw_defect');
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'draw_defect'
                    ? 'bg-[#DC2626] text-white'
                    : 'bg-white text-[#DC2626] border border-[#E2DFD7] hover:bg-red-50'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Draw Defect
              </button>
              {onDeleteDefect && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftPoints([]);
                    onModeChange('erase_defect');
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'erase_defect'
                      ? 'bg-[#1C201D] text-white'
                      : 'bg-white text-[#1C201D] border border-[#E2DFD7] hover:bg-[#EFECE6]'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Erase Defect
                </button>
              )}
            </>
          )}

          {(mode === 'draw_boundary' || mode === 'draw_defect') && (
            <div className="flex items-center gap-1 ml-2 pl-2 border-l border-[#E2DFD7]">
              <span className="text-xs text-[#555C57] font-mono tabular-nums">
                {draftPoints.length} pts
              </span>
              <button
                type="button"
                disabled={draftPoints.length < 3}
                onClick={commitDraft}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-[#1B4332] text-white disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                Close Polygon
              </button>
              <button
                type="button"
                onClick={() => setDraftPoints([])}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded bg-white border border-[#E2DFD7] text-[#555C57] hover:text-[#1C201D]"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          {allowEditing && (
            <>
              <button
                type="button"
                onClick={handleUndo}
                disabled={draftPoints.length === 0 && historyStack.length === 0}
                title="Undo"
                className="p-1.5 rounded border border-[#E2DFD7] bg-white text-[#1C201D] hover:bg-[#EFECE6] disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo"
                className="p-1.5 rounded border border-[#E2DFD7] bg-white text-[#1C201D] hover:bg-[#EFECE6] disabled:opacity-40"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            title="Toggle metric grid"
            className={`p-1.5 rounded border text-xs ${
              showGrid
                ? 'border-[#1B4332] bg-[#E9F0EC] text-[#1B4332]'
                : 'border-[#E2DFD7] bg-white text-[#555C57]'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowDimensions((d) => !d)}
            title="Toggle dimensions"
            className={`p-1.5 rounded border text-xs ${
              showDimensions
                ? 'border-[#1B4332] bg-[#E9F0EC] text-[#1B4332]'
                : 'border-[#E2DFD7] bg-white text-[#555C57]'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowPhoto((p) => !p)}
            title="Toggle rectified image underlay"
            className={`p-1.5 rounded border text-xs ${
              showPhoto
                ? 'border-[#1B4332] bg-[#E9F0EC] text-[#1B4332]'
                : 'border-[#E2DFD7] bg-white text-[#555C57]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
            title="Zoom in"
            className="p-1.5 rounded border border-[#E2DFD7] bg-white text-[#1C201D] hover:bg-[#EFECE6]"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            title="Zoom out"
            className="p-1.5 rounded border border-[#E2DFD7] bg-white text-[#1C201D] hover:bg-[#EFECE6]"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            title="Reset view"
            className="p-1.5 rounded border border-[#E2DFD7] bg-white text-[#1C201D] hover:bg-[#EFECE6]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Metric SVG Canvas */}
      <div className={`relative w-full ${heightClass} bg-[#E8E6DF] select-none`}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${vbW} ${vbH}`}
          className={`w-full h-full ${
            mode === 'draw_boundary' || mode === 'draw_defect'
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
          }`}
          onMouseDown={handleSvgMouseDown}
          onMouseMove={handleSvgMouseMove}
          onMouseUp={handleSvgMouseUp}
          onMouseLeave={handleSvgMouseUp}
        >
          <defs>
            <pattern id="grid50" width="50" height="50" patternUnits="userSpaceOnUse">
              <path
                d="M 50 0 L 0 0 0 50"
                fill="none"
                stroke="#9CA3AF"
                strokeOpacity="0.32"
                strokeWidth="0.6"
              />
            </pattern>
          </defs>

          <g transform={transformStr}>
            {/* Background table surface (Grey) */}
            <rect
              x={0}
              y={0}
              width={scrap.widthMm}
              height={scrap.heightMm}
              fill="#D4D2CA"
              stroke="#78716C"
              strokeWidth={1.2}
            />

            {/* Rectified fabric photograph underlay */}
            {showPhoto && scrap.rectifiedImageUrl && (
              <image
                href={scrap.rectifiedImageUrl}
                x={0}
                y={0}
                width={scrap.widthMm}
                height={scrap.heightMm}
                preserveAspectRatio="none"
                opacity={0.45}
              />
            )}

            {/* Metric 50mm grid */}
            {showGrid && (
              <rect
                x={0}
                y={0}
                width={scrap.widthMm}
                height={scrap.heightMm}
                fill="url(#grid50)"
                pointerEvents="none"
              />
            )}

            {/* Outer Fabric Boundary (Green) */}
            {scrap.outerBoundary.length >= 3 && (
              <polygon
                points={scrap.outerBoundary.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="rgba(22, 163, 74, 0.14)"
                stroke="#1B4332"
                strokeWidth={2}
              />
            )}

            {/* Safe Residual Components (Green highlight) */}
            {(scrap.residualComponents ?? []).map((comp) => (
              <polygon
                key={`comp_${comp.componentIndex}`}
                points={comp.polygon.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="rgba(22, 163, 74, 0.16)"
                stroke="#16A34A"
                strokeWidth={1}
                strokeDasharray="4,3"
                pointerEvents="none"
              />
            ))}

            {/* Defect / Damaged Regions (Red) */}
            {scrap.defects.map((def) => (
              <g
                key={def.id}
                onClick={(e) => {
                  if (mode === 'erase_defect' && def.source === 'initial' && onDeleteDefect) {
                    e.stopPropagation();
                    onDeleteDefect(def.id);
                  }
                }}
                className={
                  mode === 'erase_defect' && def.source === 'initial' ? 'cursor-pointer' : ''
                }
              >
                <polygon
                  points={def.polygon.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="rgba(220, 38, 38, 0.28)"
                  stroke="#DC2626"
                  strokeWidth={1.8}
                />
                {showDimensions && def.polygon.length > 0 && (
                  <text
                    x={
                      def.polygon.reduce((a, p) => a + p.x, 0) / def.polygon.length
                    }
                    y={
                      def.polygon.reduce((a, p) => a + p.y, 0) / def.polygon.length
                    }
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={600}
                    fill="#991B1B"
                    pointerEvents="none"
                  >
                    {def.label}
                  </text>
                )}
              </g>
            ))}

            {/* Confirmed Existing Cut Regions (Blue - permanently removed) */}
            {scrap.confirmedCuts.map((cut) => (
              <g key={cut.id} pointerEvents="none">
                <rect
                  x={cut.xMm}
                  y={cut.yMm}
                  width={cut.widthMm}
                  height={cut.heightMm}
                  fill="rgba(37, 99, 235, 0.22)"
                  stroke="#2563EB"
                  strokeWidth={2}
                  strokeDasharray="5,3"
                />
                <text
                  x={cut.xMm + cut.widthMm / 2}
                  y={cut.yMm + cut.heightMm / 2 - 4}
                  textAnchor="middle"
                  fontSize={13}
                  fontWeight={700}
                  fill="#1E40AF"
                >
                  {cut.panelCode} (CUT)
                </text>
                {showDimensions && (
                  <text
                    x={cut.xMm + cut.widthMm / 2}
                    y={cut.yMm + cut.heightMm / 2 + 12}
                    textAnchor="middle"
                    fontSize={10}
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#1E3A8A"
                  >
                    {cut.widthMm}×{cut.heightMm} mm
                  </text>
                )}
              </g>
            ))}

            {/* Proposed Cutting Positions (Orange) */}
            {placements
              .filter((pl) => pl.scrapId === scrap.id)
              .map((pl) => {
                const isInvalidated = invalidatedPlacementIds.includes(pl.id);
                const strokeColor = isInvalidated ? '#DC2626' : '#D97706';
                const fillColor = isInvalidated
                  ? 'rgba(220, 38, 38, 0.16)'
                  : 'rgba(217, 119, 6, 0.22)';
                const midX = pl.xMm + pl.widthMm / 2;
                const midY = pl.yMm + pl.heightMm / 2;

                return (
                  <g key={pl.id} pointerEvents="none">
                    <rect
                      x={pl.xMm}
                      y={pl.yMm}
                      width={pl.widthMm}
                      height={pl.heightMm}
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth={2.2}
                      strokeDasharray={isInvalidated ? '6,3' : undefined}
                    />
                    {/* Grain arrow */}
                    <line
                      x1={midX}
                      y1={midY + 18}
                      x2={midX}
                      y2={midY - 22}
                      stroke="#1C201D"
                      strokeWidth={1.3}
                    />
                    <polygon
                      points={`${midX},${midY - 25} ${midX - 4},${midY - 17} ${midX + 4},${midY - 17}`}
                      fill="#1C201D"
                    />
                    <text
                      x={midX}
                      y={midY - 32}
                      textAnchor="middle"
                      fontSize={13}
                      fontWeight={700}
                      fill={isInvalidated ? '#991B1B' : '#92400E'}
                    >
                      {pl.panelCode}
                      {isInvalidated ? ' [INVALID]' : ''}
                    </text>
                    {showDimensions && (
                      <text
                        x={midX}
                        y={midY + 33}
                        textAnchor="middle"
                        fontSize={10}
                        fontFamily="IBM Plex Mono, monospace"
                        fill="#1C201D"
                      >
                        {pl.widthMm}×{pl.heightMm} mm · {pl.rotationDeg}°
                      </text>
                    )}
                  </g>
                );
              })}

            {/* Editable vertices */}
            {mode === 'edit_vertices' &&
              scrap.outerBoundary.map((pt, idx) => (
                <circle
                  key={`vtx_${idx}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={7 / zoom}
                  fill="#1B4332"
                  stroke="#FFFFFF"
                  strokeWidth={2 / zoom}
                  className="cursor-move"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setHistoryStack((h) => [...h, scrap.outerBoundary]);
                    setDraggingVertexIdx(idx);
                  }}
                />
              ))}

            {/* Draft polygon preview */}
            {draftPoints.length > 0 && (
              <g pointerEvents="none">
                <polyline
                  points={draftPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={mode === 'draw_defect' ? '#DC2626' : '#1B4332'}
                  strokeWidth={2}
                  strokeDasharray="4,3"
                />
                {draftPoints.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r={5 / zoom}
                    fill={mode === 'draw_defect' ? '#DC2626' : '#1B4332'}
                  />
                ))}
              </g>
            )}

            {/* Outer Dimensions & Grain indicator */}
            {showDimensions && (
              <g pointerEvents="none">
                <text
                  x={scrap.widthMm / 2}
                  y={-12}
                  textAnchor="middle"
                  fontSize={12}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#1C201D"
                >
                  {Math.round(scrap.widthMm)} mm (Grain: {scrap.grainDirectionDeg}°)
                </text>
                <text
                  x={-14}
                  y={scrap.heightMm / 2}
                  textAnchor="middle"
                  fontSize={12}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#1C201D"
                  transform={`rotate(-90, -14, ${scrap.heightMm / 2})`}
                >
                  {Math.round(scrap.heightMm)} mm
                </text>
              </g>
            )}
          </g>
        </svg>
      </div>

      {/* Color Legend Footer */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-3 py-2 border-t border-[#E2DFD7] bg-[#F7F6F2] text-xs text-[#555C57]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#16A34A]/30 border border-[#1B4332]" />
            Usable Fabric
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#DC2626]/30 border border-[#DC2626]" />
            Damaged / Excluded
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#D4D2CA] border border-[#78716C]" />
            Background
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#2563EB]/25 border border-[#2563EB]" />
            Confirmed Cuts
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#D97706]/25 border border-[#D97706]" />
            Proposed Placements
          </span>
        </div>
        <span className="font-mono tabular-nums">
          Zoom {(zoom * 100).toFixed(0)}% · Residual{' '}
          {((scrap.residualAreaMm2 ?? 0) / 100).toFixed(1)} cm²
        </span>
      </div>
    </div>
  );
};
