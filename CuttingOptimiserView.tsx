import React, { useState } from 'react';
import {
  Play,
  RefreshCw,
  Trash2,
  ShieldCheck,
  AlertOctagon,
  Scissors,
  Download,
  FileText,
  CheckCircle2,
} from 'lucide-react';
import { api } from '../api/client';
import { FabricCanvas } from './FabricCanvas';
import {
  buildCuttingOverlaySvg,
  exportCuttingOverlayPdf,
} from '../utils/exportOverlays';
import type {
  CandidatePlacement,
  OptimisationMethod,
  SessionDetailResponse,
} from '../shared/types';

interface CuttingOptimiserViewProps {
  sessionDetail: SessionDetailResponse | null;
  onRefresh: () => Promise<void>;
}

export const CuttingOptimiserView: React.FC<CuttingOptimiserViewProps> = ({
  sessionDetail,
  onRefresh,
}) => {
  const [method, setMethod] = useState<OptimisationMethod>('B3');
  const [selectedScrapId, setSelectedScrapId] = useState<string | null>(
    sessionDetail?.scraps[0]?.id ?? null
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmCutTarget, setConfirmCutTarget] =
    useState<CandidatePlacement | null>(null);

  if (!sessionDetail) {
    return (
      <div className="bg-white border border-[#E2DFD7] rounded-lg p-8 text-center">
        <p className="text-sm text-[#555C57]">
          Select or create a session first to run the cutting optimiser.
        </p>
      </div>
    );
  }

  const { session, scraps, activePlan } = sessionDetail;
  const activeScrap =
    scraps.find((s) => s.id === selectedScrapId) ?? scraps[0];

  const handleOptimise = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const plan = await api.optimise(session.id, method);
      await onRefresh();
      setNotice(
        `Optimiser finished (${plan.solverStatus}) in ${plan.solveTimeMs} ms — ${plan.completeKitsRecovered} of ${plan.totalRequestedKits} kit(s) recovered.`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleClearDraft = async () => {
    setBusy(true);
    try {
      await api.clearDraftPlan(session.id);
      await onRefresh();
      setNotice('Draft cutting plan cleared.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleValidate = async () => {
    if (!activePlan) return;
    setBusy(true);
    try {
      const res = await api.validatePlan(session.id, activePlan.id);
      await onRefresh();
      setNotice(
        res.valid
          ? `Independent validation passed (${res.checksPassed.length} checks).`
          : `Validation blocked: ${res.errors.length} error(s) detected.`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleGridChange = async (resMm: number) => {
    setBusy(true);
    try {
      await api.updateSessionParams(session.id, {
        solverParams: { gridResolutionMm: resMm },
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmActualCut = async () => {
    if (!activePlan || !confirmCutTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.confirmCut(
        session.id,
        activePlan.id,
        confirmCutTarget.id
      );
      await onRefresh();
      setNotice(
        `Confirmed physical cut ${res.panel.panelCode} (${res.panel.widthMm}×${res.panel.heightMm} mm). Footprint permanently removed from ${res.panel.scrapCode} and added to Cut Inventory.`
      );
      setConfirmCutTarget(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSvg = () => {
    if (!activePlan || !activeScrap || !activePlan.validationResult.valid) return;
    const svgText = buildCuttingOverlaySvg({
      session,
      scrap: activeScrap,
      plan: activePlan,
    });
    const blob = new Blob([svgText], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ClothYield_${session.id}_${activeScrap.scrapCode}_v${activePlan.stateVersion}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = () => {
    if (!activePlan || !activeScrap) return;
    try {
      exportCuttingOverlayPdf({ session, scrap: activeScrap, plan: activePlan });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C201D] tracking-tight">
            Fabric Cutting Optimiser
          </h1>
          <p className="text-sm text-[#555C57]">
            Session: {session.name} · State v{session.stateVersion} · Lexicographic nesting over
            conservative residual polygons &amp; physical inventory.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={session.solverParams.gridResolutionMm}
            onChange={(e) => handleGridChange(Number(e.target.value))}
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#E2DFD7] bg-white"
          >
            <option value={5}>Grid: 5 mm</option>
            <option value={2}>Grid: 2 mm (Refined)</option>
          </select>

          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as OptimisationMethod)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-[#E2DFD7] bg-white"
          >
            <option value="B3">B3: Inventory-Aware + Approved Joins</option>
            <option value="B2">B2: Inventory-Aware (No Joins)</option>
            <option value="B1">B1: Inventory-Blind Fresh Plan</option>
            <option value="B0">B0: Fixed Original Layout</option>
          </select>

          <button
            type="button"
            disabled={busy}
            onClick={handleOptimise}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            {busy ? 'Solving...' : activePlan ? 'Recalculate' : 'Generate Layout'}
          </button>

          {activePlan && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleValidate}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white border border-[#E2DFD7] text-[#1C201D] hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#1B4332]" />
                Validate Layout
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleClearDraft}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white border border-[#E2DFD7] text-[#555C57] hover:text-[#DC2626] whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Draft
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-lg border border-[#1B4332]/30 bg-[#E9F0EC] text-sm text-[#1B4332]">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg border border-[#DC2626] bg-red-50 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Plan Status & KPI Strip */}
      {activePlan && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-4 bg-white border border-[#E2DFD7] rounded-lg p-4">
          <div>
            <span className="text-xs text-[#555C57] block">Solver Status</span>
            <span
              className={`font-mono text-sm font-bold ${
                activePlan.solverStatus === 'OPTIMAL'
                  ? 'text-[#1B4332]'
                  : activePlan.solverStatus === 'INFEASIBLE'
                  ? 'text-[#DC2626]'
                  : 'text-[#D97706]'
              }`}
            >
              {activePlan.solverStatus}
            </span>
          </div>
          <div>
            <span className="text-xs text-[#555C57] block">Complete Kits</span>
            <span className="font-mono tabular-nums text-sm font-bold text-[#1C201D]">
              {activePlan.completeKitsRecovered} / {activePlan.totalRequestedKits}
            </span>
          </div>
          <div>
            <span className="text-xs text-[#555C57] block">New Fabric Area</span>
            <span className="font-mono tabular-nums text-sm font-semibold text-[#1C201D]">
              {(activePlan.totalNewAreaMm2 / 100).toFixed(1)} cm²
            </span>
          </div>
          <div>
            <span className="text-xs text-[#555C57] block">Extra Join Seam</span>
            <span className="font-mono tabular-nums text-sm font-semibold text-[#1C201D]">
              {activePlan.totalAdditionalSeamMm} mm
            </span>
          </div>
          <div>
            <span className="text-xs text-[#555C57] block">Reused Panels</span>
            <span className="font-mono tabular-nums text-sm font-semibold text-[#1B4332]">
              {activePlan.reusedPanelCodes.length > 0
                ? activePlan.reusedPanelCodes.join(', ')
                : '0'}
            </span>
          </div>
          <div>
            <span className="text-xs text-[#555C57] block">Validation Gate</span>
            <span
              className={`text-sm font-semibold flex items-center gap-1 ${
                activePlan.validationResult.valid && !activePlan.isStale
                  ? 'text-[#1B4332]'
                  : 'text-[#DC2626]'
              }`}
            >
              {activePlan.isStale
                ? 'STALE PLAN'
                : activePlan.validationResult.valid
                ? 'PASSED'
                : 'BLOCKED'}
            </span>
          </div>
        </div>
      )}

      {/* Main Canvas + Placements & Validation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-3">
          {scraps.length > 1 && (
            <div className="flex items-center gap-1 p-1 bg-[#EFECE6] rounded-lg w-fit">
              {scraps.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedScrapId(s.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                    activeScrap?.id === s.id
                      ? 'bg-white text-[#1C201D] shadow-sm'
                      : 'text-[#555C57]'
                  }`}
                >
                  {s.scrapCode} ({s.materialType})
                </button>
              ))}
            </div>
          )}

          {activeScrap ? (
            <FabricCanvas
              scrap={activeScrap}
              placements={activePlan && !activePlan.isStale ? activePlan.placements : []}
              allowEditing={false}
              heightClass="h-[520px]"
            />
          ) : (
            <div className="bg-white border border-[#E2DFD7] rounded-lg p-12 text-center text-sm text-[#555C57]">
              No fabric scraps uploaded yet. Go to Fabric Workspace to upload and calibrate a
              scrap.
            </div>
          )}

          {/* Export 1:1 Templates */}
          {activePlan && activeScrap && (
            <div className="bg-white border border-[#E2DFD7] rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#1C201D]">
                  Printable 1:1 Cutting Overlays (100% / Actual Size)
                </h3>
                <p className="text-xs text-[#555C57]">
                  Includes 100 mm calibration bar, grain arrows, seam lines, alignment marks, and
                  A4 tiling without automatic scaling.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!activePlan.validationResult.valid || activePlan.isStale}
                  onClick={handleDownloadSvg}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E2DFD7] bg-white text-[#1C201D] hover:bg-[#EFECE6] disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export 1:1 SVG
                </button>
                <button
                  type="button"
                  disabled={!activePlan.validationResult.valid || activePlan.isStale}
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Export A4 Tiled PDF
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Panel: Proposed Placements, Confirm Cut, Kit Assignments, Independent Validation */}
        <div className="lg:col-span-4 space-y-4">
          {/* Proposed Placements to Confirm */}
          <div className="bg-white border border-[#E2DFD7] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1C201D]">
                Proposed New Cuts ({activePlan?.placements.length ?? 0})
              </h2>
              {activePlan && (
                <span className="text-xs font-mono text-[#555C57]">
                  v{activePlan.stateVersion}
                </span>
              )}
            </div>

            {!activePlan || activePlan.placements.length === 0 ? (
              <p className="text-xs text-[#78716C]">
                {activePlan
                  ? 'No remaining unexecuted placements in this plan.'
                  : 'Click "Generate Layout" to compute optimal cutting placements.'}
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {activePlan.placements.map((pl) => (
                  <div
                    key={pl.id}
                    className="p-3 rounded border border-[#E2DFD7] bg-[#F7F6F2] flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[#1C201D]">
                        {pl.panelCode} · {pl.roleName}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#555C57]">
                        {pl.scrapCode} @ ({pl.xMm}, {pl.yMm}) · {pl.widthMm}×{pl.heightMm} mm ·{' '}
                        {pl.rotationDeg}°
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={
                        busy || activePlan.isStale || !activePlan.validationResult.valid
                      }
                      onClick={() => setConfirmCutTarget(pl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-[#1B4332] text-white hover:bg-[#143326] disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      <Scissors className="w-3 h-3" />
                      Confirm Cut
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Complete Kit Assembly List */}
          {activePlan && activePlan.kitAssignments.length > 0 && (
            <div className="bg-white border border-[#E2DFD7] rounded-lg p-4 space-y-3">
              <h2 className="text-sm font-semibold text-[#1C201D]">
                Bag Kit Assembly Breakdown
              </h2>
              <div className="space-y-3">
                {activePlan.kitAssignments.map((kit) => (
                  <div
                    key={kit.kitId}
                    className="p-3 rounded border border-[#E2DFD7] bg-[#F7F6F2] space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#1C201D]">
                        {kit.kitId} · {kit.patternName}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          kit.isComplete ? 'text-[#1B4332]' : 'text-[#DC2626]'
                        }`}
                      >
                        {kit.isComplete ? 'COMPLETE' : 'INCOMPLETE'}
                      </span>
                    </div>
                    {kit.variantUsed && (
                      <div className="text-[11px] font-medium text-[#1B4332]">
                        Variant: {kit.variantUsed} (175 + 175 − 10 − 10 = 330 mm)
                      </div>
                    )}
                    <div className="space-y-1 text-[11px] text-[#555C57]">
                      {kit.roles.map((r) => (
                        <div key={r.roleId} className="flex justify-between gap-2">
                          <span>
                            {r.roleName} ({r.fulfilledCount}/{r.requiredCount})
                          </span>
                          <span className="font-mono text-[#1C201D] text-right">
                            {r.assignments
                              .map((a) =>
                                a.sourceType === 'existing_panel'
                                  ? `${a.panelCodes.join(',')} (inv)`
                                  : a.sourceType === 'joined_new_cuts'
                                  ? `${a.panelCodes.join('+')} (joined)`
                                  : a.sourceType === 'external_supply'
                                  ? 'External Cord'
                                  : `${a.panelCodes.join(',')} (cut)`
                              )
                              .join(' · ') || 'Missing'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Independent Validation & Explanation */}
          {activePlan && (
            <div className="bg-white border border-[#E2DFD7] rounded-lg p-4 space-y-3">
              <h2 className="text-sm font-semibold text-[#1C201D] flex items-center gap-1.5">
                {activePlan.validationResult.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-[#1B4332]" />
                ) : (
                  <AlertOctagon className="w-4 h-4 text-[#DC2626]" />
                )}
                Independent Validation Engine
              </h2>
              {activePlan.validationResult.errors.length > 0 && (
                <div className="space-y-1.5">
                  {activePlan.validationResult.errors.map((err, i) => (
                    <div
                      key={i}
                      className="p-2 rounded bg-red-50 border border-[#DC2626]/40 text-xs text-[#991B1B]"
                    >
                      <span className="font-mono font-semibold">{err.code}: </span>
                      {err.message}
                    </div>
                  ))}
                </div>
              )}
              <ul className="space-y-1 text-xs text-[#555C57]">
                {activePlan.validationResult.checksPassed.map((c, i) => (
                  <li key={i}>• {c}</li>
                ))}
              </ul>
              <div className="pt-2 border-t border-[#E2DFD7]">
                <h3 className="text-xs font-semibold text-[#1C201D] mb-1">
                  Why This Plan Was Selected
                </h3>
                <ul className="space-y-1 text-xs text-[#555C57]">
                  {activePlan.explanation.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Irreversible Physical Cut Confirmation Modal */}
      {confirmCutTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2DFD7] rounded-lg max-w-md w-full p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#1C201D] flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-[#1B4332]" />
              Confirm Irreversible Physical Cut
            </h2>
            <p className="text-sm text-[#555C57] leading-relaxed">
              Recording cut <strong>{confirmCutTarget.panelCode}</strong> ({confirmCutTarget.roleName},{' '}
              <span className="font-mono">
                {confirmCutTarget.widthMm} × {confirmCutTarget.heightMm} mm
              </span>
              ) on scrap <strong>{confirmCutTarget.scrapCode}</strong> will:
            </p>
            <ul className="text-xs text-[#555C57] space-y-1 list-disc pl-5">
              <li>
                Permanently subtract {(confirmCutTarget.areaMm2 / 100).toFixed(1)} cm² from{' '}
                {confirmCutTarget.scrapCode} remaining usable fabric.
              </li>
              <li>
                Create a tracked physical panel record in Cut Inventory with unique ID{' '}
                <span className="font-mono">{confirmCutTarget.panelCode}</span>.
              </li>
              <li>Append an immutable CUT_CONFIRMED transaction to Event History.</li>
            </ul>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmCutTarget(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E2DFD7] text-[#555C57]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmActualCut}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326]"
              >
                {busy ? 'Recording Cut...' : 'Confirm Physical Cut'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
