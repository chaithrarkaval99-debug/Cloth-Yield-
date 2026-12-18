import React, { useEffect, useState } from 'react';
import { Search, Lock, AlertTriangle, Link2, Unlink } from 'lucide-react';
import { api } from '../api/client';
import type { PhysicalPanel, SessionDetailResponse } from '../shared/types';

interface CutInventoryViewProps {
  sessionDetail: SessionDetailResponse | null;
  onRefresh: () => Promise<void>;
}

export const CutInventoryView: React.FC<CutInventoryViewProps> = ({
  sessionDetail,
  onRefresh,
}) => {
  const [scope, setScope] = useState<'session' | 'all'>('session');
  const [allPanels, setAllPanels] = useState<
    (PhysicalPanel & { sessionName: string })[]
  >([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [conditionFilter, setConditionFilter] = useState('ALL');
  const [materialFilter, setMaterialFilter] = useState('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const rows = await api.getGlobalInventory();
      setAllPanels(rows);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAll();
  }, [sessionDetail?.panels.length, sessionDetail?.session.stateVersion]);

  const rawList: (PhysicalPanel & { sessionName?: string })[] =
    scope === 'session' && sessionDetail
      ? sessionDetail.panels.map((p) => ({
          ...p,
          sessionName: sessionDetail.session.name,
        }))
      : allPanels;

  const uniqueTypes = Array.from(new Set(rawList.map((p) => p.roleName)));
  const uniqueMaterials = Array.from(new Set(rawList.map((p) => p.materialType)));

  const filtered = rawList.filter((p) => {
    if (
      search &&
      !p.panelCode.toLowerCase().includes(search.toLowerCase()) &&
      !p.scrapCode.toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    if (typeFilter !== 'ALL' && p.roleName !== typeFilter) return false;
    if (conditionFilter !== 'ALL' && p.condition !== conditionFilter) return false;
    if (materialFilter !== 'ALL' && p.materialType !== materialFilter) return false;
    return true;
  });

  const handlePanelAction = async (
    panel: PhysicalPanel,
    action: 'assign' | 'release' | 'mark_stitched' | 'mark_damaged',
    kitId?: string
  ) => {
    setBusyId(panel.id);
    setError(null);
    try {
      await api.panelAction(panel.sessionId, panel.id, action, kitId);
      await onRefresh();
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C201D] tracking-tight">
            Physical Cut Inventory
          </h1>
          <p className="text-sm text-[#555C57]">
            Tracked detached fabric panels created strictly from confirmed physical cuts. Unexecuted
            proposals never appear here.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE6] rounded-lg">
          <button
            type="button"
            onClick={() => setScope('session')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              scope === 'session' ? 'bg-white text-[#1C201D] shadow-sm' : 'text-[#555C57]'
            }`}
          >
            Active Session ({sessionDetail?.panels.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              scope === 'all' ? 'bg-white text-[#1C201D] shadow-sm' : 'text-[#555C57]'
            }`}
          >
            All Sessions ({allPanels.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-[#DC2626] bg-red-50 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white border border-[#E2DFD7] rounded-lg p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Panel ID (e.g. B01, H01, P01) or Scrap..."
            className="w-full pl-9 pr-3 py-1.5 text-sm rounded-md border border-[#E2DFD7]"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-1.5 text-xs rounded-md border border-[#E2DFD7] bg-white"
        >
          <option value="ALL">All Panel Types</option>
          {uniqueTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          value={materialFilter}
          onChange={(e) => setMaterialFilter(e.target.value)}
          className="px-3 py-1.5 text-xs rounded-md border border-[#E2DFD7] bg-white"
        >
          <option value="ALL">All Materials</option>
          {uniqueMaterials.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <select
          value={conditionFilter}
          onChange={(e) => setConditionFilter(e.target.value)}
          className="px-3 py-1.5 text-xs rounded-md border border-[#E2DFD7] bg-white"
        >
          <option value="ALL">All Conditions</option>
          <option value="Usable">Usable</option>
          <option value="Damaged">Damaged</option>
        </select>
      </div>

      {/* Inventory Table */}
      <div className="bg-white border border-[#E2DFD7] rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#555C57]">
            No physical cut panels match the selected filters. Confirm a cut in the Cutting
            Optimiser to add a detached panel to inventory.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F7F6F2] border-b border-[#E2DFD7] text-left text-xs text-[#555C57]">
                  <th className="py-2.5 px-4 font-medium">Panel ID</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium text-right">Dimensions</th>
                  <th className="py-2.5 px-4 font-medium">Material</th>
                  <th className="py-2.5 px-4 font-medium">Source Scrap</th>
                  <th className="py-2.5 px-4 font-medium">Condition / Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2DFD7]">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F7F6F2]/60">
                    <td className="py-3 px-4 font-mono font-semibold text-[#1C201D]">
                      {p.panelCode}
                      {p.isSubpanel && (
                        <span className="block text-[11px] font-sans font-normal text-[#1B4332]">
                          Joined subpanel
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#1C201D]">
                      {p.roleName}
                      <span className="block text-[11px] text-[#78716C]">{p.patternId}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                      {p.widthMm} × {p.heightMm} mm
                    </td>
                    <td className="py-3 px-4 text-xs text-[#555C57]">{p.materialType}</td>
                    <td className="py-3 px-4 text-xs font-mono text-[#1C201D]">
                      {p.scrapCode}
                      <span className="block font-sans text-[11px] text-[#78716C]">
                        {new Date(p.createdAt).toLocaleDateString()}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={`font-semibold ${
                          p.condition === 'Damaged'
                            ? 'text-[#DC2626]'
                            : p.status === 'Stitched'
                            ? 'text-[#2563EB]'
                            : 'text-[#1B4332]'
                        }`}
                      >
                        {p.status}
                      </span>
                      {p.assignedKitId && (
                        <span className="block text-[11px] font-mono text-[#555C57]">
                          Kit: {p.assignedKitId}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {p.status === 'Cut - Unassigned' && p.condition === 'Usable' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => handlePanelAction(p, 'assign', 'KIT-01')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[#E2DFD7] bg-white hover:bg-[#EFECE6]"
                          >
                            <Link2 className="w-3 h-3" />
                            Assign
                          </button>
                        )}
                        {p.status === 'Assigned' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === p.id}
                              onClick={() => handlePanelAction(p, 'release')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[#E2DFD7] bg-white hover:bg-[#EFECE6]"
                            >
                              <Unlink className="w-3 h-3" />
                              Release
                            </button>
                            <button
                              type="button"
                              disabled={busyId === p.id}
                              onClick={() => handlePanelAction(p, 'mark_stitched')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-[#1B4332] text-white"
                            >
                              <Lock className="w-3 h-3" />
                              Mark Stitched
                            </button>
                          </>
                        )}
                        {p.status === 'Stitched' && (
                          <span className="inline-flex items-center gap-1 text-xs text-[#2563EB] font-medium px-2">
                            <Lock className="w-3 h-3" />
                            Locked
                          </span>
                        )}
                        {p.condition === 'Usable' && p.status !== 'Stitched' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => handlePanelAction(p, 'mark_damaged')}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-[#E2DFD7] text-[#DC2626] hover:bg-red-50"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            Damaged
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
