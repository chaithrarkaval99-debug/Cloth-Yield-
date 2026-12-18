import React, { useState } from 'react';
import {
  AlertTriangle,
  Play,
  Scissors,
  Sparkles,
  CheckCircle2,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { api } from '../api/client';
import { FabricCanvas, type CanvasMode } from './FabricCanvas';
import type {
  CuttingPlan,
  Polygon,
  SessionDetailResponse,
} from '../shared/types';

interface DamageRecoveryViewProps {
  sessionDetail: SessionDetailResponse | null;
  onRefresh: () => Promise<void>;
  onLaunchDemo: () => Promise<void>;
  onGoToOptimiser: () => void;
}

export const DamageRecoveryView: React.FC<DamageRecoveryViewProps> = ({
  sessionDetail,
  onRefresh,
  onLaunchDemo,
  onGoToOptimiser,
}) => {
  const [selectedScrapId, setSelectedScrapId] = useState<string | null>(
    sessionDetail?.scraps[0]?.id ?? null
  );
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('draw_defect');
  const [damageDescription, setDamageDescription] = useState(
    'Hidden stain / torn band discovered mid-cutting'
  );
  const [beforePlan, setBeforePlan] = useState<CuttingPlan | null>(null);
  const [lastInvalidatedIds, setLastInvalidatedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compareRatio, setCompareRatio] = useState(50);

  if (!sessionDetail) {
    return (
      <div className="bg-white border border-[#E2DFD7] rounded-lg p-8 space-y-4 max-w-2xl mx-auto">
        <h2 className="text-lg font-semibold text-[#1C201D]">
          Damage Simulator &amp; Inventory-Aware Recovery
        </h2>
        <p className="text-sm text-[#555C57]">
          No active session selected. Load the Worked Recovery Demonstration to test hidden damage
          recovery step-by-step, or create your own cutting session first.
        </p>
        <button
          type="button"
          onClick={onLaunchDemo}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326]"
        >
          <Play className="w-4 h-4" />
          Load Worked Recovery Demonstration
        </button>
      </div>
    );
  }

  const { session, scraps, panels, activePlan, plans, damageEvents } = sessionDetail;
  const activeScrap =
    scraps.find((s) => s.id === selectedScrapId) ?? scraps[0];

  const handleConfirmHiddenDamage = async (poly: Polygon) => {
    if (!activeScrap) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const priorValidPlan = activePlan && !activePlan.isStale ? activePlan : null;
      if (priorValidPlan) setBeforePlan(priorValidPlan);

      const res = await api.addDefect(session.id, activeScrap.id, {
        label: 'Hidden Damage',
        description: damageDescription,
        polygon: poly,
        source: 'hidden_damage',
      });

      setLastInvalidatedIds(res.damageEvent?.invalidatedPlacementIds ?? []);
      await onRefresh();
      setCanvasMode('view');
      setNotice(
        `Hidden damage recorded on ${activeScrap.scrapCode} (State v${res.damageEvent?.previousStateVersion} → v${res.damageEvent?.newStateVersion}). ${res.damageEvent?.invalidatedPlacementIds.length ?? 0} unexecuted placement(s) invalidated. Existing cut inventory preserved.`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerRecovery = async () => {
    setBusy(true);
    setError(null);
    try {
      const plan = await api.optimise(session.id, 'B3');
      await onRefresh();
      setNotice(
        `Recovery engine (B3) completed (${plan.solverStatus}): ${plan.completeKitsRecovered} complete kit(s) recovered, reusing ${plan.reusedPanelCodes.length} inventory panel(s) (${plan.reusedPanelCodes.join(', ') || 'none'}) + ${plan.placements.length} new placement(s).`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Interactive Worked Demonstration controls when session.isDemo is true
  const demoStep1Done = panels.length >= 3; // B01, H01, H02 confirmed
  const demoStep2Done = damageEvents.length > 0; // Hidden damage band introduced
  const demoStep3Done =
    demoStep2Done &&
    activePlan !== null &&
    !activePlan.isStale &&
    activePlan.completeKitsRecovered >= 1 &&
    activePlan.placements.some((p) => p.isSubpanel);

  const handleDemoConfirmFirstThree = async () => {
    if (!activePlan) return;
    setBusy(true);
    setError(null);
    try {
      const targets = activePlan.placements.filter((p) =>
        ['B01', 'H01', 'H02'].includes(p.panelCode)
      );
      for (const pl of targets) {
        await api.confirmCut(session.id, activePlan.id, pl.id);
      }
      await onRefresh();
      setNotice(
        'Confirmed cuts B01 (280×330 mm), H01 (80×400 mm), and H02 (80×400 mm). They are now permanently removed from S01 and stored in Physical Cut Inventory.'
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDemoIntroduceDamageBand = async () => {
    if (!activeScrap) return;
    // Exact band splitting right-side 300x464 zone into Upper (300x195 mm) and Lower (300x195 mm)
    await handleConfirmHiddenDamage([
      { x: 482, y: 205 },
      { x: 797, y: 205 },
      { x: 797, y: 265 },
      { x: 482, y: 265 },
    ]);
  };

  const previousLayoutForCompare =
    beforePlan ?? plans.find((p) => p.isStale) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C201D] tracking-tight">
            Hidden Damage Simulator &amp; Recovery Engine
          </h1>
          <p className="text-sm text-[#555C57]">
            Session: {session.name} · State v{session.stateVersion} · Introduce mid-production
            damage and trigger inventory-aware replanning.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!session.isDemo && (
            <button
              type="button"
              onClick={onLaunchDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E2DFD7] bg-white text-[#1C201D] hover:bg-[#EFECE6]"
            >
              <Play className="w-3.5 h-3.5 text-[#1B4332]" />
              Launch Worked Recovery Demo
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={handleTriggerRecovery}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] disabled:opacity-40"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Trigger Recovery Calculation (B3)
          </button>
        </div>
      </div>

      {/* Worked Recovery Demonstration Guided Stepper */}
      {session.isDemo && (
        <div className="bg-white border border-[#E2DFD7] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DFD7] pb-3">
            <div>
              <span className="text-xs font-semibold text-[#1B4332]">
                Demonstration Scenario (Not an Experimental Result)
              </span>
              <h2 className="text-base font-semibold text-[#1C201D]">
                Worked Recovery Example — Joined Tote Kit Recovery
              </h2>
            </div>
            <button
              type="button"
              onClick={onGoToOptimiser}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4332] hover:underline"
            >
              Open in Optimiser &amp; Export
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded border border-[#E2DFD7] bg-[#F7F6F2] space-y-2">
              <div className="font-semibold text-[#1C201D] flex items-center justify-between">
                <span>Step 1: Confirm B01, H01, H02</span>
                {demoStep1Done && <CheckCircle2 className="w-4 h-4 text-[#1B4332]" />}
              </div>
              <p className="text-[#555C57]">
                Confirm the first three cuts (1 whole body + 2 handles) into Physical Cut
                Inventory.
              </p>
              <button
                type="button"
                disabled={busy || demoStep1Done}
                onClick={handleDemoConfirmFirstThree}
                className="w-full py-1.5 px-3 rounded bg-[#1B4332] text-white font-medium disabled:opacity-40 inline-flex items-center justify-center gap-1"
              >
                <Scissors className="w-3.5 h-3.5" />
                {demoStep1Done ? '3 Cuts Confirmed' : 'Confirm First 3 Cuts'}
              </button>
            </div>

            <div className="p-3 rounded border border-[#E2DFD7] bg-[#F7F6F2] space-y-2">
              <div className="font-semibold text-[#1C201D] flex items-center justify-between">
                <span>Step 2: Hidden Damage Band</span>
                {demoStep2Done && <CheckCircle2 className="w-4 h-4 text-[#1B4332]" />}
              </div>
              <p className="text-[#555C57]">
                Introduce a damaged band across the remaining fabric, splitting it into two 300×195
                mm components and invalidating B02.
              </p>
              <button
                type="button"
                disabled={busy || !demoStep1Done || demoStep2Done}
                onClick={handleDemoIntroduceDamageBand}
                className="w-full py-1.5 px-3 rounded bg-[#DC2626] text-white font-medium disabled:opacity-40 inline-flex items-center justify-center gap-1"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {demoStep2Done ? 'Damage Introduced' : 'Introduce Damage Band'}
              </button>
            </div>

            <div className="p-3 rounded border border-[#E2DFD7] bg-[#F7F6F2] space-y-2">
              <div className="font-semibold text-[#1C201D] flex items-center justify-between">
                <span>Step 3: Trigger B3 Recovery</span>
                {demoStep3Done && <CheckCircle2 className="w-4 h-4 text-[#1B4332]" />}
              </div>
              <p className="text-[#555C57]">
                Reuse B01, H01, H02 and cut two 280×175 mm subpanels (P01, P02) across the split
                regions.
              </p>
              <button
                type="button"
                disabled={busy || !demoStep2Done || demoStep3Done}
                onClick={handleTriggerRecovery}
                className="w-full py-1.5 px-3 rounded bg-[#1B4332] text-white font-medium disabled:opacity-40 inline-flex items-center justify-center gap-1"
              >
                <Layers className="w-3.5 h-3.5" />
                {demoStep3Done ? 'Kit Recovered' : 'Run B3 Recovery'}
              </button>
            </div>

            <div className="p-3 rounded border border-[#E2DFD7] bg-[#F7F6F2] space-y-1.5">
              <div className="font-semibold text-[#1C201D]">Step 4: Assembly Result</div>
              <p className="text-[#555C57]">
                Joined height:{' '}
                <span className="font-mono text-[#1C201D]">175 + 175 − 10 − 10 = 330 mm</span>
              </p>
              <p className="font-mono text-[11px] text-[#1B4332]">
                {demoStep3Done
                  ? 'Reused: B01, H01, H02 | New: P01, P02 → 1 Complete Tote Kit'
                  : 'Waiting for recovery run...'}
              </p>
            </div>
          </div>
        </div>
      )}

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

      {/* Custom Damage Input Controls */}
      <div className="bg-white border border-[#E2DFD7] rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <label className="text-xs font-medium text-[#555C57]">Target Scrap:</label>
          <select
            value={activeScrap?.id ?? ''}
            onChange={(e) => setSelectedScrapId(e.target.value)}
            className="px-3 py-1.5 text-xs font-mono rounded border border-[#E2DFD7] bg-white"
          >
            {scraps.map((s) => (
              <option key={s.id} value={s.id}>
                {s.scrapCode} ({s.materialType})
              </option>
            ))}
          </select>

          <label className="text-xs font-medium text-[#555C57]">Damage Description:</label>
          <input
            type="text"
            value={damageDescription}
            onChange={(e) => setDamageDescription(e.target.value)}
            className="flex-1 min-w-[240px] px-3 py-1.5 text-xs rounded border border-[#E2DFD7]"
            placeholder="e.g. Hidden oil stain, small tear, damaged edge..."
          />
        </div>
        <span className="text-xs text-[#555C57]">
          Use <strong>Draw Defect</strong> on the canvas below and click{' '}
          <strong>Close Polygon</strong> to record a hidden damage event.
        </span>
      </div>

      {/* Before / After Comparison Split View */}
      {activeScrap && (
        <div className="space-y-3">
          {previousLayoutForCompare && activePlan && !activePlan.isStale && (
            <div className="bg-white border border-[#E2DFD7] rounded-lg p-3 flex flex-wrap items-center justify-between gap-4">
              <span className="text-xs font-semibold text-[#1C201D]">
                Before-and-After Comparison Split ({compareRatio}% Previous / {100 - compareRatio}%
                Recovered)
              </span>
              <input
                type="range"
                min={10}
                max={90}
                value={compareRatio}
                onChange={(e) => setCompareRatio(Number(e.target.value))}
                className="w-64 accent-[#1B4332]"
              />
            </div>
          )}

          {previousLayoutForCompare && activePlan && !activePlan.isStale ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <div className="text-xs font-semibold text-[#555C57] mb-1.5">
                  Before Recovery (Previous Plan v{previousLayoutForCompare.stateVersion} ·{' '}
                  {lastInvalidatedIds.length} Invalidated)
                </div>
                <FabricCanvas
                  scrap={activeScrap}
                  placements={previousLayoutForCompare.placements}
                  invalidatedPlacementIds={lastInvalidatedIds}
                  allowEditing={false}
                  heightClass="h-[420px]"
                />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#1B4332] mb-1.5">
                  After Recovery ({activePlan.method} v{activePlan.stateVersion} ·{' '}
                  {activePlan.completeKitsRecovered} Kit(s) Recovered)
                </div>
                <FabricCanvas
                  scrap={activeScrap}
                  placements={activePlan.placements}
                  mode={canvasMode}
                  onModeChange={setCanvasMode}
                  onAddDefectPolygon={handleConfirmHiddenDamage}
                  allowEditing={true}
                  heightClass="h-[420px]"
                />
              </div>
            </div>
          ) : (
            <FabricCanvas
              scrap={activeScrap}
              placements={activePlan ? activePlan.placements : []}
              invalidatedPlacementIds={
                activePlan?.isStale ? activePlan.placements.map((p) => p.id) : lastInvalidatedIds
              }
              mode={canvasMode}
              onModeChange={setCanvasMode}
              onAddDefectPolygon={handleConfirmHiddenDamage}
              allowEditing={true}
              heightClass="h-[460px]"
            />
          )}
        </div>
      )}

      {/* Preserved Physical Inventory + Damage Events Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2DFD7] rounded-lg p-4">
          <h3 className="text-sm font-semibold text-[#1C201D] mb-2">
            Preserved Physical Cut Inventory ({panels.length})
          </h3>
          {panels.length === 0 ? (
            <p className="text-xs text-[#78716C]">No physical panels cut yet.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {panels.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between py-1.5 border-b border-[#E2DFD7] last:border-0"
                >
                  <span className="font-mono font-semibold text-[#1C201D]">
                    {p.panelCode} · {p.roleName}
                  </span>
                  <span className="font-mono text-[#555C57]">
                    {p.widthMm}×{p.heightMm} mm · {p.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E2DFD7] rounded-lg p-4">
          <h3 className="text-sm font-semibold text-[#1C201D] mb-2">
            Recorded Damage Events ({damageEvents.length})
          </h3>
          {damageEvents.length === 0 ? (
            <p className="text-xs text-[#78716C]">No hidden damage events simulated yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {damageEvents.map((d) => (
                <div
                  key={d.id}
                  className="py-1.5 border-b border-[#E2DFD7] last:border-0"
                >
                  <div className="font-medium text-[#DC2626]">
                    {d.scrapCode}: {d.description}
                  </div>
                  <div className="font-mono text-[#555C57] tabular-nums">
                    Damaged {(d.damagedAreaMm2 / 100).toFixed(1)} cm² · State v
                    {d.previousStateVersion} → v{d.newStateVersion} ·{' '}
                    {d.invalidatedPlacementIds.length} placement(s) invalidated
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
