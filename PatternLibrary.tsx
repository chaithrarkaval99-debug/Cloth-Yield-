import React, { useState } from 'react';
import { Plus, Scissors, Layers, X } from 'lucide-react';
import { api } from '../api/client';
import type { PatternDefinition } from '../shared/types';

interface PatternLibraryProps {
  patterns: PatternDefinition[];
  onRefresh: () => Promise<void>;
}

export const PatternLibrary: React.FC<PatternLibraryProps> = ({
  patterns,
  onRefresh,
}) => {
  const [selectedId, setSelectedId] = useState<string>(patterns[0]?.id ?? 'K1');
  const [showEditor, setShowEditor] = useState(false);

  // Structured pattern editor state (no arbitrary scaling)
  const [code, setCode] = useState('K3');
  const [name, setName] = useState('Utility Market Bag');
  const [description, setDescription] = useState(
    'Flat-bottomed medium workshop carryall.'
  );
  const [materialRequirement, setMaterialRequirement] = useState(
    'Heavy cotton canvas (260–340 gsm)'
  );
  const [roleName, setRoleName] = useState('Bag Body Panel');
  const [roleQty, setRoleQty] = useState(2);
  const [cutW, setCutW] = useState(240);
  const [cutH, setCutH] = useState(300);
  const [seamMm, setSeamMm] = useState(10);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = patterns.find((p) => p.id === selectedId) ?? patterns[0];

  const handleCreatePattern = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const created = await api.createPattern({
        code,
        name,
        description,
        materialRequirement,
        sewingInstructions: [
          `Cut ${roleQty} × ${roleName} (${cutW} × ${cutH} mm) aligned with grain.`,
          `Assemble right-sides together using ${seamMm} mm seam allowance.`,
        ],
        roles: [
          {
            roleId: `${code.toLowerCase()}_body`,
            name: roleName,
            shortPrefix: code.charAt(0).toUpperCase(),
            quantityPerKit: roleQty,
            cutWidthMm: cutW,
            cutHeightMm: cutH,
            finishedWidthMm: cutW - seamMm * 2,
            finishedHeightMm: cutH - seamMm * 2,
            seamAllowanceMm: seamMm,
            hemAllowanceMm: 15,
            grainAxis: 'vertical',
            approvedRotations: [0, 180],
            isExternalSupply: false,
          },
        ],
      });
      await onRefresh();
      if (created?.id) setSelectedId(created.id);
      setShowEditor(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C201D] tracking-tight">
            Pattern Library
          </h1>
          <p className="text-sm text-[#555C57]">
            Fixed-dimension bag specifications in millimetres. Pattern scaling is disabled to
            preserve structural seam &amp; hem integrity.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowEditor(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Custom Pattern
        </button>
      </div>

      {/* Pattern selector tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {patterns.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setSelectedId(p.id)}
            className={`px-4 py-2 text-sm font-medium rounded-lg border transition-colors ${
              selected?.id === p.id
                ? 'bg-[#1B4332] text-white border-[#1B4332]'
                : 'bg-white text-[#1C201D] border-[#E2DFD7] hover:bg-[#EFECE6]'
            }`}
          >
            {p.code}: {p.name}
          </button>
        ))}
      </div>

      {selected && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Scaled SVG Preview */}
          <div className="lg:col-span-5 bg-white border border-[#E2DFD7] rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#1C201D]">
                {selected.code} — Component Blueprints
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#555C57]">
                Est. {(selected.estimatedAreaMm2 / 100).toFixed(0)} cm² / kit
              </span>
            </div>

            <div className="bg-[#F7F6F2] border border-[#E2DFD7] rounded-lg p-4">
              <svg viewBox="0 0 460 320" className="w-full h-64">
                {selected.roles
                  .filter((r) => !r.isExternalSupply)
                  .map((role, idx) => {
                    const scale = 0.52;
                    const x = 24 + idx * 190;
                    const y = 30;
                    const w = Math.max(28, role.cutWidthMm * scale);
                    const h = Math.max(40, role.cutHeightMm * scale);
                    const inset = role.seamAllowanceMm * scale;

                    return (
                      <g key={role.roleId}>
                        <rect
                          x={x}
                          y={y}
                          width={w}
                          height={h}
                          fill="#E9F0EC"
                          stroke="#1B4332"
                          strokeWidth={1.6}
                        />
                        <rect
                          x={x + inset}
                          y={y + inset}
                          width={Math.max(8, w - 2 * inset)}
                          height={Math.max(8, h - 2 * inset)}
                          fill="none"
                          stroke="#1B4332"
                          strokeWidth={0.8}
                          strokeDasharray="3,2"
                        />
                        <text
                          x={x + w / 2}
                          y={y - 8}
                          textAnchor="middle"
                          fontSize={11}
                          fontWeight="600"
                          fill="#1C201D"
                        >
                          {role.quantityPerKit}× {role.name}
                        </text>
                        <text
                          x={x + w / 2}
                          y={y + h + 15}
                          textAnchor="middle"
                          fontSize={10}
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#555C57"
                        >
                          {role.cutWidthMm} × {role.cutHeightMm} mm
                        </text>
                      </g>
                    );
                  })}
              </svg>
            </div>

            {selected.variants.length > 0 && (
              <div className="p-4 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#1B4332]">
                  <Layers className="w-4 h-4" />
                  Approved Recovery Variant: {selected.variants[0].name}
                </div>
                <p className="text-xs text-[#555C57] leading-relaxed">
                  Replaces 1 whole {selected.variants[0].assembledWidthMm} ×{' '}
                  {selected.variants[0].assembledHeightMm} mm body panel with{' '}
                  {selected.variants[0].subpanelCount} subpanels (
                  <span className="font-mono">
                    {selected.variants[0].subpanelWidthMm} ×{' '}
                    {selected.variants[0].subpanelHeightMm} mm
                  </span>{' '}
                  each). Joined with{' '}
                  <span className="font-mono">
                    {selected.variants[0].joiningAllowanceMm} mm
                  </span>{' '}
                  allowance per joining edge:
                </p>
                <div className="font-mono text-xs text-[#1C201D] bg-white border border-[#E2DFD7] rounded px-3 py-2 tabular-nums">
                  Assembled Raw Height = {selected.variants[0].subpanelHeightMm} +{' '}
                  {selected.variants[0].subpanelHeightMm} −{' '}
                  {selected.variants[0].joiningAllowanceMm} −{' '}
                  {selected.variants[0].joiningAllowanceMm} ={' '}
                  <strong>{selected.variants[0].assembledHeightMm} mm</strong> (Max{' '}
                  {selected.variants[0].maxJoinsPerKit} join / kit)
                </div>
              </div>
            )}
          </div>

          {/* Component Specifications & Sewing Instructions */}
          <div className="lg:col-span-7 bg-white border border-[#E2DFD7] rounded-lg p-5 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[#1C201D]">
                {selected.code}: {selected.name}
              </h2>
              <p className="text-sm text-[#555C57] mt-1">{selected.description}</p>
              <p className="text-xs text-[#78716C] mt-2">
                Recommended Material: {selected.materialRequirement}
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#555C57] mb-2">
                Required Components &amp; Allowances
              </h3>
              <div className="overflow-x-auto border border-[#E2DFD7] rounded-lg">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#F7F6F2] border-b border-[#E2DFD7] text-left text-[#555C57]">
                      <th className="py-2 px-3 font-medium">Component</th>
                      <th className="py-2 px-3 font-medium text-right">Qty</th>
                      <th className="py-2 px-3 font-medium text-right">Raw Cut (mm)</th>
                      <th className="py-2 px-3 font-medium text-right">Finished (mm)</th>
                      <th className="py-2 px-3 font-medium text-right">Seam / Hem</th>
                      <th className="py-2 px-3 font-medium">Grain &amp; Rotations</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2DFD7]">
                    {selected.roles.map((r) => (
                      <tr key={r.roleId}>
                        <td className="py-2.5 px-3 font-medium text-[#1C201D]">
                          {r.name}
                          {r.isExternalSupply && (
                            <span className="block text-[11px] text-[#1B4332]">
                              External supply (not cut from scrap)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {r.quantityPerKit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {r.isExternalSupply
                            ? 'External'
                            : `${r.cutWidthMm} × ${r.cutHeightMm}`}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {r.isExternalSupply
                            ? r.externalSupplyName
                            : `${r.finishedWidthMm} × ${r.finishedHeightMm}`}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {r.isExternalSupply
                            ? '—'
                            : `${r.seamAllowanceMm} / ${r.hemAllowanceMm} mm`}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#555C57]">
                          {r.grainAxis} · [{r.approvedRotations.join('°, ')}°]
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#555C57] mb-2">
                Workshop Sewing Instructions
              </h3>
              <ol className="space-y-2 text-sm text-[#1C201D]">
                {selected.sewingInstructions.map((step, i) => (
                  <li key={i} className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-[#1B4332] font-semibold mt-0.5">
                      {String(i + 1).padStart(2, '0')}.
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* Structured Pattern Editor Modal */}
      {showEditor && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2DFD7] rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[#1C201D] flex items-center gap-2">
                <Scissors className="w-4 h-4 text-[#1B4332]" />
                Add Structured Pattern Definition
              </h2>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="text-[#555C57] hover:text-[#1C201D]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {error && (
              <div className="p-2.5 rounded border border-[#DC2626] bg-red-50 text-xs text-[#991B1B]">
                {error}
              </div>
            )}

            <form onSubmit={handleCreatePattern} className="space-y-3 text-sm">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#555C57] mb-1">Pattern Code</label>
                  <input
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full px-3 py-1.5 font-mono rounded border border-[#E2DFD7]"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs text-[#555C57] mb-1">Pattern Name</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[#E2DFD7]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#555C57] mb-1">Description</label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-[#E2DFD7]"
                />
              </div>

              <div>
                <label className="block text-xs text-[#555C57] mb-1">
                  Material Requirement
                </label>
                <input
                  value={materialRequirement}
                  onChange={(e) => setMaterialRequirement(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-[#E2DFD7]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#E2DFD7]">
                <div>
                  <label className="block text-xs text-[#555C57] mb-1">
                    Primary Component Name
                  </label>
                  <input
                    required
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[#E2DFD7]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#555C57] mb-1">Qty Per Kit</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={roleQty}
                    onChange={(e) => setRoleQty(Number(e.target.value))}
                    className="w-full px-3 py-1.5 font-mono rounded border border-[#E2DFD7]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#555C57] mb-1">Cut Width (mm)</label>
                  <input
                    type="number"
                    min={40}
                    max={1000}
                    value={cutW}
                    onChange={(e) => setCutW(Number(e.target.value))}
                    className="w-full px-3 py-1.5 font-mono rounded border border-[#E2DFD7]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#555C57] mb-1">Cut Height (mm)</label>
                  <input
                    type="number"
                    min={40}
                    max={1000}
                    value={cutH}
                    onChange={(e) => setCutH(Number(e.target.value))}
                    className="w-full px-3 py-1.5 font-mono rounded border border-[#E2DFD7]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#555C57] mb-1">
                  Seam Allowance (mm)
                </label>
                <input
                  type="number"
                  min={5}
                  max={25}
                  value={seamMm}
                  onChange={(e) => setSeamMm(Number(e.target.value))}
                  className="w-full px-3 py-1.5 font-mono rounded border border-[#E2DFD7]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E2DFD7] text-[#555C57]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326]"
                >
                  {saving ? 'Saving...' : 'Save Pattern Definition'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
