import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import { Plus, Scissors, Play, ArrowRight } from 'lucide-react';
import type { DashboardSummary } from '../shared/types';

interface OverviewDashboardProps {
  summary: DashboardSummary | null;
  loading: boolean;
  onCreateNewSession: () => void;
  onLaunchDemo: () => void;
  onOpenSession: (sessionId: string) => void;
}

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  summary,
  loading,
  onCreateNewSession,
  onLaunchDemo,
  onOpenSession,
}) => {
  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-24 bg-white border border-[#E2DFD7] rounded-lg animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 bg-white border border-[#E2DFD7] rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!summary || summary.totalSessions === 0) {
    return (
      <div className="bg-white border border-[#E2DFD7] rounded-lg p-10 max-w-4xl mx-auto mt-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-[#1B4332] tracking-wide mb-2">
            Workshop Production &amp; Recovery Console
          </p>
          <h1 className="text-3xl font-bold text-[#1C201D] tracking-tight mb-3 text-balance">
            Turn Every Scrap Into Something Useful.
          </h1>
          <p className="text-base text-[#555C57] leading-relaxed mb-8">
            No cutting sessions have been recorded yet. Create a new cutting session to calibrate
            fabric offcut photographs, annotate defects, and generate validated nesting layouts—or
            run the built-in Worked Recovery Demonstration to see inventory-aware joined recovery
            in action.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onCreateNewSession}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create New Session
            </button>
            <button
              type="button"
              onClick={onLaunchDemo}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-[#EFECE6] text-[#1C201D] border border-[#E2DFD7] hover:bg-[#E5E1D8] transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 text-[#1B4332]" />
              Load Worked Recovery Demo
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-10 pt-8 border-t border-[#E2DFD7]">
          <div>
            <h3 className="text-sm font-semibold text-[#1C201D] mb-1">
              01. Perspective Calibration
            </h3>
            <p className="text-sm text-[#555C57]">
              Rectify scrap photographs to true millimetre coordinates with 4-point homography and
              operator boundary verification.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#1C201D] mb-1">
              02. Inventory-Aware Replanning
            </h3>
            <p className="text-sm text-[#555C57]">
              Combine already-cut detached panels in physical inventory with remaining fragmented
              fabric to recover complete sewable kits.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#1C201D] mb-1">
              03. Verified 1:1 Overlays
            </h3>
            <p className="text-sm text-[#555C57]">
              Independently validate clearances, grain orientation, and stitched locks before
              exporting A4 tiled 1:1 PDF/SVG templates.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const kpis = [
    {
      label: 'Total Fabric Processed',
      value: `${summary.totalFabricProcessedM2.toFixed(3)} m²`,
      sub: 'Raw calibrated offcuts',
    },
    {
      label: 'Total Fabric Reused',
      value: `${summary.totalFabricReusedM2.toFixed(3)} m²`,
      sub: 'Confirmed physical cuts',
    },
    {
      label: 'Complete Kits Recovered',
      value: String(summary.totalKitsRecovered),
      sub: 'Validated sewable bags',
    },
    {
      label: 'Available Cut Panels',
      value: String(summary.availableCutPanels),
      sub: 'Cut – Unassigned inventory',
    },
    {
      label: 'Active Cutting Sessions',
      value: String(summary.activeSessions),
      sub: `of ${summary.totalSessions} total`,
    },
    {
      label: 'Awaiting Allocation',
      value: `${summary.materialAwaitingAllocationM2.toFixed(3)} m²`,
      sub: 'Safe residual fabric',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C201D] tracking-tight">
            Workshop Overview
          </h1>
          <p className="text-sm text-[#555C57]">
            Live metrics calculated directly from saved SQLite cutting sessions, confirmed cuts,
            and panel inventory.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onLaunchDemo}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-white border border-[#E2DFD7] text-[#1C201D] hover:bg-[#EFECE6] transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4 text-[#1B4332]" />
            Worked Recovery Demo
          </button>
          <button
            type="button"
            onClick={onCreateNewSession}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Create New Session
          </button>
        </div>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white border border-[#E2DFD7] rounded-lg p-4 flex flex-col justify-between"
          >
            <span className="text-xs font-medium text-[#555C57]">{kpi.label}</span>
            <span className="text-2xl font-bold text-[#1C201D] font-mono tabular-nums mt-2">
              {kpi.value}
            </span>
            <span className="text-xs text-[#78716C] mt-1">{kpi.sub}</span>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2DFD7] rounded-lg p-5">
          <h2 className="text-sm font-semibold text-[#1C201D] mb-1">
            Fabric Utilisation by Session (m²)
          </h2>
          <p className="text-xs text-[#555C57] mb-4">
            Confirmed reused fabric vs remaining usable area vs damaged exclusions
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.utilizationBySession}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2DFD7" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#555C57' }} />
                <YAxis tick={{ fontSize: 11, fill: '#555C57' }} />
                <Tooltip />
                <Bar dataKey="reusedM2" name="Reused (Cut) m²" fill="#1B4332" radius={[3, 3, 0, 0]} />
                <Bar dataKey="usableM2" name="Usable Residual m²" fill="#74C69D" radius={[3, 3, 0, 0]} />
                <Bar dataKey="damagedM2" name="Damaged m²" fill="#DC2626" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-[#E2DFD7] rounded-lg p-5">
          <h2 className="text-sm font-semibold text-[#1C201D] mb-1">
            Complete Bag Kits Generated Over Time
          </h2>
          <p className="text-xs text-[#555C57] mb-4">
            Aggregated complete sewable kits from validated session plans
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={summary.kitsOverTime}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2DFD7" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#555C57' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#555C57' }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="kits"
                  name="Complete Kits"
                  stroke="#1B4332"
                  fill="#E9F0EC"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Sessions + Inventory Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-[#E2DFD7] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2DFD7] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1C201D]">Recent Cutting Sessions</h2>
            <span className="text-xs text-[#555C57] font-mono tabular-nums">
              {summary.recentSessions.length} shown
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2DFD7] bg-[#F7F6F2] text-left text-xs text-[#555C57]">
                  <th className="py-2.5 px-4 font-medium">Session</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">State</th>
                  <th className="py-2.5 px-4 font-medium text-right">Kits</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2DFD7]">
                {summary.recentSessions.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F7F6F2]/60">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#1C201D]">
                        {s.name}
                        {s.isDemo && (
                          <span className="ml-2 text-xs text-[#1B4332] font-normal">
                            (Demonstration)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#78716C]">
                        {s.operatorName} · {s.scrapCount} scrap(s)
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-[#1C201D]">{s.status}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#555C57]">
                      v{s.stateVersion}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                      {s.kitsRecovered}/{s.totalKitsOrdered}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenSession(s.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4332] hover:underline"
                      >
                        Open
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-[#E2DFD7] rounded-lg p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[#1C201D] mb-3">
              Panel Inventory Breakdown
            </h2>
            {summary.panelInventoryBreakdown.length === 0 ? (
              <p className="text-xs text-[#78716C]">
                No physical panels cut yet. Confirm a cutting placement to record physical panels.
              </p>
            ) : (
              <div className="space-y-2">
                {summary.panelInventoryBreakdown.map((item) => (
                  <div
                    key={item.status}
                    className="flex items-center justify-between text-sm py-1.5 border-b border-[#E2DFD7] last:border-0"
                  >
                    <span className="text-[#555C57]">{item.status}</span>
                    <span className="font-mono tabular-nums font-semibold text-[#1C201D]">
                      {item.count}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#E2DFD7]">
            <h2 className="text-sm font-semibold text-[#1C201D] mb-3">Recent Damage Events</h2>
            {summary.recentDamageEvents.length === 0 ? (
              <p className="text-xs text-[#78716C]">No hidden damage events recorded.</p>
            ) : (
              <div className="space-y-2.5">
                {summary.recentDamageEvents.map((d) => (
                  <div key={d.id} className="text-xs">
                    <div className="font-medium text-[#DC2626]">
                      {d.scrapCode} · {d.description}
                    </div>
                    <div className="text-[#78716C] font-mono tabular-nums">
                      v{d.previousStateVersion} → v{d.newStateVersion} ·{' '}
                      {d.invalidatedPlacementIds.length} placement(s) invalidated
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#E2DFD7]">
            <h2 className="text-sm font-semibold text-[#1C201D] mb-3">
              Recent Recovery Operations
            </h2>
            {summary.recentRecoveryPlans.length === 0 ? (
              <p className="text-xs text-[#78716C]">No optimisation runs recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {summary.recentRecoveryPlans.map((r) => (
                  <div key={r.planId} className="text-xs flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium text-[#1C201D]">
                        {r.sessionName} ({r.method})
                      </div>
                      <div className="text-[#78716C] font-mono tabular-nums">
                        {r.kitsRecovered} kit(s) · {r.reusedPanels} reused · {r.solveTimeMs} ms
                      </div>
                    </div>
                    <Scissors className="w-3.5 h-3.5 text-[#1B4332] shrink-0 mt-0.5" />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
