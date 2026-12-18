import React, { useState } from 'react';
import { ArrowRight, Play } from 'lucide-react';
import type {
  PatternDefinition,
  SessionOrderItem,
  SolverParameters,
} from '../shared/types';
import { DEFAULT_SOLVER_PARAMS } from '../shared/types';

interface NewSessionViewProps {
  patterns: PatternDefinition[];
  onCreate: (payload: {
    name: string;
    operatorName: string;
    orders: SessionOrderItem[];
    drawstringCordCount: number;
    solverParams: SolverParameters;
  }) => Promise<void>;
  onLaunchDemo: () => Promise<void>;
}

export const NewSessionView: React.FC<NewSessionViewProps> = ({
  patterns,
  onCreate,
  onLaunchDemo,
}) => {
  const [name, setName] = useState('Workshop Batch — Tote & Pouch Recovery');
  const [operatorName, setOperatorName] = useState('Workshop Lead');
  const [quantities, setQuantities] = useState<Record<string, number>>({
    K1: 1,
    K2: 0,
  });
  const [drawstringCordCount, setDrawstringCordCount] = useState(2);
  const [gridResolutionMm, setGridResolutionMm] = useState(5);
  const [boundaryUncertaintyMm, setBoundaryUncertaintyMm] = useState(3);
  const [defectExclusionMarginMm, setDefectExclusionMarginMm] = useState(5);
  const [intercutClearanceMm, setIntercutClearanceMm] = useState(2);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const orders: SessionOrderItem[] = Object.entries(quantities)
      .filter(([, q]) => q > 0)
      .map(([patternId, quantity]) => ({ patternId, quantity }));

    if (orders.length === 0) {
      setError('Select at least 1 bag kit quantity.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        name,
        operatorName,
        orders,
        drawstringCordCount,
        solverParams: {
          ...DEFAULT_SOLVER_PARAMS,
          gridResolutionMm,
          boundaryUncertaintyMm,
          defectExclusionMarginMm,
          intercutClearanceMm,
        },
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C201D] tracking-tight">
            Create Cutting Session
          </h1>
          <p className="text-sm text-[#555C57]">
            Step 1 of 12: Define bag production order, external supplies, and geometric safety
            margins.
          </p>
        </div>
        <button
          type="button"
          onClick={onLaunchDemo}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-white border border-[#E2DFD7] text-[#1C201D] hover:bg-[#EFECE6]"
        >
          <Play className="w-4 h-4 text-[#1B4332]" />
          Load Worked Recovery Demo
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-[#DC2626] bg-red-50 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-[#E2DFD7] rounded-lg p-6 space-y-6"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#555C57] mb-1.5">
              Session Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2DFD7] bg-white focus:outline-none focus:border-[#1B4332]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#555C57] mb-1.5">
              Operator Name
            </label>
            <input
              type="text"
              required
              value={operatorName}
              onChange={(e) => setOperatorName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2DFD7] bg-white focus:outline-none focus:border-[#1B4332]"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-[#E2DFD7]">
          <h2 className="text-sm font-semibold text-[#1C201D] mb-3">
            Target Bag Production Order
          </h2>
          <div className="space-y-3">
            {patterns.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-4 p-3 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2]"
              >
                <div>
                  <div className="text-sm font-semibold text-[#1C201D]">
                    {p.code} — {p.name}
                  </div>
                  <div className="text-xs text-[#555C57]">
                    Est. {(p.estimatedAreaMm2 / 100).toFixed(0)} cm² fabric per kit ·{' '}
                    {p.roles.filter((r) => !r.isExternalSupply).length} fabric role(s)
                    {p.variants.length > 0 ? ' · Joined recovery variant supported' : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs text-[#555C57]">Quantity:</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={quantities[p.id] ?? 0}
                    onChange={(e) =>
                      setQuantities((prev) => ({
                        ...prev,
                        [p.id]: Math.max(0, Number(e.target.value)),
                      }))
                    }
                    className="w-20 px-2.5 py-1.5 text-sm font-mono tabular-nums rounded border border-[#E2DFD7] bg-white text-right"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-4 border-t border-[#E2DFD7] grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#555C57] mb-1.5">
              External Drawstring Cords Available (for K2 Pouches)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={drawstringCordCount}
              onChange={(e) => setDrawstringCordCount(Math.max(0, Number(e.target.value)))}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-[#E2DFD7] bg-white"
            />
            <p className="text-xs text-[#78716C] mt-1">
              Recorded as an external supply, never cut from scrap fabric.
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#555C57] mb-1.5">
              Optimiser Grid Resolution (mm)
            </label>
            <select
              value={gridResolutionMm}
              onChange={(e) => setGridResolutionMm(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#E2DFD7] bg-white"
            >
              <option value={5}>5 mm (Standard Precision)</option>
              <option value={2}>2 mm (Refined High Precision)</option>
            </select>
          </div>
        </div>

        <div className="pt-4 border-t border-[#E2DFD7]">
          <h2 className="text-sm font-semibold text-[#1C201D] mb-3">
            Safety Clearances &amp; Tolerances (mm)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#555C57] mb-1">
                Boundary Uncertainty (mm)
              </label>
              <input
                type="number"
                min={0}
                max={20}
                value={boundaryUncertaintyMm}
                onChange={(e) => setBoundaryUncertaintyMm(Number(e.target.value))}
                className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded border border-[#E2DFD7]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#555C57] mb-1">
                Defect Exclusion Margin (mm)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={defectExclusionMarginMm}
                onChange={(e) => setDefectExclusionMarginMm(Number(e.target.value))}
                className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded border border-[#E2DFD7]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#555C57] mb-1">
                Intercut Clearance (mm)
              </label>
              <input
                type="number"
                min={0}
                max={15}
                value={intercutClearanceMm}
                onChange={(e) => setIntercutClearanceMm(Number(e.target.value))}
                className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded border border-[#E2DFD7]"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] disabled:opacity-50"
          >
            {submitting ? 'Creating Session...' : 'Create Session & Open Fabric Workspace'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
