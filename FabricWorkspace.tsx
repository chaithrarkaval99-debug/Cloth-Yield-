import React, { useRef, useState } from 'react';
import {
  Upload,
  Crosshair,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Plus,
} from 'lucide-react';
import { api } from '../api/client';
import { rectifyAndSegmentFabricImage } from '../utils/imageProcessing';
import { FabricCanvas, type CanvasMode } from './FabricCanvas';
import type {
  CalibrationPoint,
  FabricScrap,
  Polygon,
  SessionDetailResponse,
} from '../shared/types';

const SAMPLE_PHOTOS = [
  {
    label: 'Cotton Canvas Offcut (800×470 mm)',
    url: '/src/assets/images/sample_cotton_offcut_1797584458122.jpg',
    material: 'Undyed Cotton Canvas',
    w: 800,
    h: 470,
  },
  {
    label: 'Indigo Denim Scrap w/ Stain (650×480 mm)',
    url: '/src/assets/images/sample_denim_scrap_1797584459487.jpg',
    material: 'Indigo Heavy Denim',
    w: 650,
    h: 480,
  },
  {
    label: 'L-Shaped Olive Linen Remnant (720×540 mm)',
    url: '/src/assets/images/sample_linen_remnant_1797584458314.jpg',
    material: 'Sage Olive Linen',
    w: 720,
    h: 540,
  },
];

interface FabricWorkspaceProps {
  sessionDetail: SessionDetailResponse | null;
  onRefresh: () => Promise<void>;
  onGoToOptimiser: () => void;
}

export const FabricWorkspace: React.FC<FabricWorkspaceProps> = ({
  sessionDetail,
  onRefresh,
  onGoToOptimiser,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rawImgRef = useRef<HTMLImageElement | null>(null);

  const [selectedScrapId, setSelectedScrapId] = useState<string | null>(
    sessionDetail?.scraps[0]?.id ?? null
  );

  // New upload / calibration form state
  const [showCalibrator, setShowCalibrator] = useState(
    (sessionDetail?.scraps.length ?? 0) === 0
  );
  const [scrapCode, setScrapCode] = useState(
    `S${String((sessionDetail?.scraps.length ?? 0) + 1).padStart(2, '0')}`
  );
  const [materialType, setMaterialType] = useState('Undyed Cotton Canvas');
  const [grainDeg, setGrainDeg] = useState(0);
  const [rawImageUrl, setRawImageUrl] = useState<string>(SAMPLE_PHOTOS[0].url);
  const [calPoints, setCalPoints] = useState<CalibrationPoint[]>([]);
  const [targetWidthMm, setTargetWidthMm] = useState(800);
  const [targetHeightMm, setTargetHeightMm] = useState(470);
  const [independentMeasuredMm, setIndependentMeasuredMm] = useState(800);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Canvas annotation state
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('view');
  const [pendingDefectLabel, setPendingDefectLabel] = useState('Stain / Hole');

  if (!sessionDetail) {
    return (
      <div className="bg-white border border-[#E2DFD7] rounded-lg p-8 text-center">
        <p className="text-sm text-[#555C57]">
          Select or create a cutting session first to upload and annotate fabric scraps.
        </p>
      </div>
    );
  }

  const activeScrap: FabricScrap | undefined =
    sessionDetail.scraps.find((s) => s.id === selectedScrapId) ??
    sessionDetail.scraps[0];

  const errorPct =
    targetWidthMm > 0
      ? Math.abs(((independentMeasuredMm - targetWidthMm) / targetWidthMm) * 100)
      : 0;
  const calConfidence =
    errorPct <= 0.5 ? 'High' : errorPct <= 1.0 ? 'Moderate' : 'Low';

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.uploadImage(file);
      setRawImageUrl(res.imageUrl);
      setCalPoints([]);
      setShowCalibrator(true);
      setStatusMsg(`Uploaded ${file.name}. Select 4 calibration corner points (TL, TR, BR, BL).`);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleClickRawImage = (e: React.MouseEvent<HTMLImageElement>) => {
    const img = rawImgRef.current;
    if (!img || calPoints.length >= 4) return;
    const rect = img.getBoundingClientRect();
    const scaleX = img.naturalWidth / rect.width;
    const scaleY = img.naturalHeight / rect.height;
    const px = Math.round((e.clientX - rect.left) * scaleX);
    const py = Math.round((e.clientY - rect.top) * scaleY);
    setCalPoints((prev) => [...prev, { px, py }]);
  };

  const autoSelectCorners = () => {
    const img = rawImgRef.current;
    if (!img) return;
    const w = img.naturalWidth || 1000;
    const h = img.naturalHeight || 750;
    setCalPoints([
      { px: Math.round(w * 0.08), py: Math.round(h * 0.08) },
      { px: Math.round(w * 0.92), py: Math.round(h * 0.08) },
      { px: Math.round(w * 0.92), py: Math.round(h * 0.92) },
      { px: Math.round(w * 0.08), py: Math.round(h * 0.92) },
    ]);
  };

  const handleRectifyAndExtract = async () => {
    if (calPoints.length !== 4) {
      setErrorMsg('Select exactly 4 calibration corner points (Top-Left, Top-Right, Bottom-Right, Bottom-Left).');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const result = await rectifyAndSegmentFabricImage({
        imageUrl: rawImageUrl,
        points: calPoints,
        targetWidthMm,
        targetHeightMm,
      });
      const savedImg = await api.saveRectifiedImage(result.rectifiedDataUrl);
      const savedScrap = await api.saveScrap(sessionDetail.session.id, {
        scrapCode: scrapCode.trim() || 'S01',
        materialType,
        grainDirectionDeg: grainDeg,
        rawImageUrl,
        rectifiedImageUrl: savedImg.imageUrl,
        widthMm: targetWidthMm,
        heightMm: targetHeightMm,
        calibration: {
          points: calPoints,
          targetWidthMm,
          targetHeightMm,
          independentMeasuredMm,
          independentActualMm: targetWidthMm,
          errorPct: Number(errorPct.toFixed(2)),
          confidence: calConfidence,
        },
        outerBoundary: result.estimatedBoundaryMm,
        operatorConfirmed: false, // Never trust auto-segmentation automatically!
      });
      await onRefresh();
      setSelectedScrapId(savedScrap.id);
      setShowCalibrator(false);
      setScrapCode(
        `S${String(sessionDetail.scraps.length + 2).padStart(2, '0')}`
      );
      setStatusMsg(
        `Rectified & segmented ${savedScrap.scrapCode}. Inspect the green boundary, annotate defects, and click "Confirm Geometry" before planning.`
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateOuterBoundary = async (poly: Polygon) => {
    if (!activeScrap) return;
    await api.saveScrap(sessionDetail.session.id, {
      scrapId: activeScrap.id,
      scrapCode: activeScrap.scrapCode,
      materialType: activeScrap.materialType,
      grainDirectionDeg: activeScrap.grainDirectionDeg,
      rawImageUrl: activeScrap.rawImageUrl,
      rectifiedImageUrl: activeScrap.rectifiedImageUrl,
      widthMm: activeScrap.widthMm,
      heightMm: activeScrap.heightMm,
      calibration: activeScrap.calibration,
      outerBoundary: poly,
      operatorConfirmed: false,
    });
    await onRefresh();
  };

  const handleConfirmGeometry = async () => {
    if (!activeScrap) return;
    setBusy(true);
    try {
      await api.saveScrap(sessionDetail.session.id, {
        scrapId: activeScrap.id,
        scrapCode: activeScrap.scrapCode,
        materialType: activeScrap.materialType,
        grainDirectionDeg: activeScrap.grainDirectionDeg,
        rawImageUrl: activeScrap.rawImageUrl,
        rectifiedImageUrl: activeScrap.rectifiedImageUrl,
        widthMm: activeScrap.widthMm,
        heightMm: activeScrap.heightMm,
        calibration: activeScrap.calibration,
        outerBoundary: activeScrap.outerBoundary,
        operatorConfirmed: true,
      });
      await onRefresh();
      setStatusMsg(`Scrap ${activeScrap.scrapCode} geometry confirmed and locked for cutting optimisation.`);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddDefect = async (poly: Polygon) => {
    if (!activeScrap) return;
    setBusy(true);
    try {
      await api.addDefect(sessionDetail.session.id, activeScrap.id, {
        label: pendingDefectLabel || 'Defect',
        description: 'Operator-annotated defect exclusion zone',
        polygon: poly,
        source: 'initial',
      });
      await onRefresh();
      setStatusMsg('Added defect exclusion polygon.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDefect = async (defectId: string) => {
    await api.deleteDefect(sessionDetail.session.id, defectId);
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C201D] tracking-tight">
            Fabric Capture &amp; Annotation Workspace
          </h1>
          <p className="text-sm text-[#555C57]">
            Session: {sessionDetail.session.name} · Upload scrap photos, calibrate 4-point
            homography in millimetres, and verify boundaries &amp; defects.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCalibrator((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-white border border-[#E2DFD7] text-[#1C201D] hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            {showCalibrator ? 'Hide Calibration Panel' : 'Add Fabric Scrap'}
          </button>
          <button
            type="button"
            onClick={onGoToOptimiser}
            disabled={!sessionDetail.scraps.some((s) => s.operatorConfirmed)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            Proceed to Optimiser
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg border border-[#1B4332]/30 bg-[#E9F0EC] text-sm text-[#1B4332]">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-lg border border-[#DC2626] bg-red-50 text-sm text-[#991B1B]">
          {errorMsg}
        </div>
      )}

      {/* Upload & 4-Point Calibration Panel */}
      {showCalibrator && (
        <div className="bg-white border border-[#E2DFD7] rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
            <div>
              <h2 className="text-base font-semibold text-[#1C201D]">
                1. Upload &amp; Perspective Calibration
              </h2>
              <p className="text-xs text-[#555C57]">
                Upload a JPG/PNG photograph or select a sample workshop scrap, then click 4 corner
                reference points (TL → TR → BR → BL) and enter physical dimensions in mm.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload JPG / PNG
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#555C57]">Sample workshop photographs:</span>
            {SAMPLE_PHOTOS.map((sp) => (
              <button
                key={sp.url}
                type="button"
                onClick={() => {
                  setRawImageUrl(sp.url);
                  setMaterialType(sp.material);
                  setTargetWidthMm(sp.w);
                  setTargetHeightMm(sp.h);
                  setIndependentMeasuredMm(sp.w);
                  setCalPoints([]);
                }}
                className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                  rawImageUrl === sp.url
                    ? 'bg-[#E9F0EC] border-[#1B4332] text-[#1B4332] font-medium'
                    : 'bg-[#F7F6F2] border-[#E2DFD7] text-[#555C57] hover:text-[#1C201D]'
                }`}
              >
                {sp.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Image + 4-point selector */}
            <div className="lg:col-span-7 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#555C57]">
                <span>
                  Click 4 corners on photo ({calPoints.length}/4 selected)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={autoSelectCorners}
                    className="text-xs font-medium text-[#1B4332] hover:underline"
                  >
                    Auto-place Table Frame Corners
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalPoints([])}
                    className="text-xs text-[#555C57] hover:text-[#1C201D]"
                  >
                    Reset Points
                  </button>
                </div>
              </div>
              <div className="relative border border-[#E2DFD7] rounded-lg overflow-hidden bg-[#1C201D]">
                <img
                  ref={rawImgRef}
                  src={rawImageUrl}
                  alt="Raw fabric scrap for calibration"
                  referrerPolicy="no-referrer"
                  onClick={handleClickRawImage}
                  className="w-full max-h-[380px] object-contain cursor-crosshair block mx-auto"
                />
                {calPoints.length > 0 && rawImgRef.current && (
                  <svg
                    viewBox={`0 0 ${rawImgRef.current.naturalWidth || 1000} ${
                      rawImgRef.current.naturalHeight || 750
                    }`}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  >
                    {calPoints.length >= 2 && (
                      <polygon
                        points={calPoints.map((p) => `${p.px},${p.py}`).join(' ')}
                        fill="rgba(22, 163, 74, 0.14)"
                        stroke="#16A34A"
                        strokeWidth={4}
                      />
                    )}
                    {calPoints.map((p, idx) => (
                      <g key={idx}>
                        <circle
                          cx={p.px}
                          cy={p.py}
                          r={14}
                          fill="#1B4332"
                          stroke="#FFFFFF"
                          strokeWidth={3}
                        />
                        <text
                          x={p.px}
                          y={p.py + 5}
                          textAnchor="middle"
                          fontSize={16}
                          fontWeight="bold"
                          fill="#FFFFFF"
                        >
                          {idx + 1}
                        </text>
                      </g>
                    ))}
                  </svg>
                )}
              </div>
            </div>

            {/* Calibration Parameters */}
            <div className="lg:col-span-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#555C57] mb-1">
                    Scrap ID
                  </label>
                  <input
                    type="text"
                    value={scrapCode}
                    onChange={(e) => setScrapCode(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm font-mono rounded border border-[#E2DFD7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555C57] mb-1">
                    Grain Direction
                  </label>
                  <select
                    value={grainDeg}
                    onChange={(e) => setGrainDeg(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-sm font-mono rounded border border-[#E2DFD7]"
                  >
                    <option value={0}>0° (Vertical Warp)</option>
                    <option value={90}>90° (Horizontal Weft)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#555C57] mb-1">
                  Material Type
                </label>
                <input
                  type="text"
                  value={materialType}
                  onChange={(e) => setMaterialType(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm rounded border border-[#E2DFD7]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#555C57] mb-1">
                    Calibrated Width (mm)
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={3000}
                    value={targetWidthMm}
                    onChange={(e) => setTargetWidthMm(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded border border-[#E2DFD7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555C57] mb-1">
                    Calibrated Height (mm)
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={3000}
                    value={targetHeightMm}
                    onChange={(e) => setTargetHeightMm(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded border border-[#E2DFD7]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#555C57] mb-1">
                  Independent Check Measurement (mm)
                </label>
                <input
                  type="number"
                  min={50}
                  max={3000}
                  value={independentMeasuredMm}
                  onChange={(e) => setIndependentMeasuredMm(Number(e.target.value))}
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded border border-[#E2DFD7]"
                />
                <div className="mt-2 p-2.5 rounded border border-[#E2DFD7] bg-[#F7F6F2] text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#555C57]">Calibration Error:</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        errorPct > 1.0 ? 'text-[#DC2626]' : 'text-[#1B4332]'
                      }`}
                    >
                      {errorPct.toFixed(2)}% ({calConfidence} confidence)
                    </span>
                  </div>
                  {errorPct > 1.0 && (
                    <div className="text-[#DC2626] flex items-start gap-1.5 pt-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Warning: Measurement error exceeds 1% threshold. Re-verify reference points
                        or ruler span.
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={busy || calPoints.length !== 4}
                onClick={handleRectifyAndExtract}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] disabled:opacity-40"
              >
                <Crosshair className="w-4 h-4" />
                {busy
                  ? 'Rectifying & Extracting Mask...'
                  : 'Rectify Perspective & Extract Fabric Mask'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Existing Scraps Tabs + Interactive Annotation Canvas */}
      {sessionDetail.scraps.length > 0 && activeScrap && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#EFECE6] rounded-lg">
              {sessionDetail.scraps.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedScrapId(s.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeScrap.id === s.id
                      ? 'bg-white text-[#1C201D] shadow-sm'
                      : 'text-[#555C57] hover:text-[#1C201D]'
                  }`}
                >
                  {s.scrapCode} · {s.materialType} ({Math.round(s.widthMm)}×
                  {Math.round(s.heightMm)} mm)
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              {canvasMode === 'draw_defect' && (
                <input
                  type="text"
                  value={pendingDefectLabel}
                  onChange={(e) => setPendingDefectLabel(e.target.value)}
                  placeholder="Defect label (e.g. Hole, Stain)"
                  className="px-2.5 py-1.5 text-xs rounded border border-[#E2DFD7] bg-white"
                />
              )}
              {activeScrap.operatorConfirmed ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4332]">
                  <CheckCircle2 className="w-4 h-4" />
                  Geometry Confirmed by Operator
                </span>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmGeometry}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326]"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Confirm Geometry for Planning
                </button>
              )}
            </div>
          </div>

          <FabricCanvas
            scrap={activeScrap}
            mode={canvasMode}
            onModeChange={setCanvasMode}
            onUpdateOuterBoundary={handleUpdateOuterBoundary}
            onAddDefectPolygon={handleAddDefect}
            onDeleteDefect={handleDeleteDefect}
            allowEditing={true}
          />

          {/* Scrap Geometry Summary Row */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4 bg-white border border-[#E2DFD7] rounded-lg p-4 text-xs">
            <div>
              <span className="text-[#555C57] block">Calibrated Size</span>
              <span className="font-mono tabular-nums font-semibold text-[#1C201D] text-sm">
                {Math.round(activeScrap.widthMm)} × {Math.round(activeScrap.heightMm)} mm
              </span>
            </div>
            <div>
              <span className="text-[#555C57] block">Calibration Confidence</span>
              <span className="font-mono tabular-nums font-semibold text-[#1C201D] text-sm">
                {activeScrap.calibration?.confidence ?? 'Verified'} (
                {activeScrap.calibration?.errorPct ?? 0}% err)
              </span>
            </div>
            <div>
              <span className="text-[#555C57] block">Connected Components</span>
              <span className="font-mono tabular-nums font-semibold text-[#1C201D] text-sm">
                {activeScrap.residualComponents?.length ?? 0} safe region(s)
              </span>
            </div>
            <div>
              <span className="text-[#555C57] block">Defect Zones</span>
              <span className="font-mono tabular-nums font-semibold text-[#DC2626] text-sm">
                {activeScrap.defects.length} exclusion(s)
              </span>
            </div>
            <div>
              <span className="text-[#555C57] block">Confirmed Cuts Removed</span>
              <span className="font-mono tabular-nums font-semibold text-[#2563EB] text-sm">
                {activeScrap.confirmedCuts.length} panel(s)
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
