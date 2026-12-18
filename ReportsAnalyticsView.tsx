import React, { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { Play, Download, FileJson, History, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';
import type { SessionDetailResponse } from '../shared/types';

interface ReportsAnalyticsViewProps {
  sessionDetail: SessionDetailResponse | null;
  onRefresh: () => Promise<void>;
}

export const ReportsAnalyticsView: React.FC<ReportsAnalyticsViewProps> = ({
  sessionDetail,
  onRefresh,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replayData, setReplayData] = useState<{
    finalStateVersion: number;
    verifiedParity: boolean;
    steps: {
      seq: number;
      eventType: string;
      stateVersion: number;
      summary: string;
      createdAt: string;
    }[];
  } | null>(null);

  if (!sessionDetail) {
    return (
      <div className="bg-white border border-[#E2DFD7] rounded-lg p-8 text-center">
        <p className="text-sm text-[#555C57]">
          Select or create a session to run comparative method evaluations (B0–B3) and inspect
          event replay history.
        </p>
      </div>
    );
  }

  const { session, evaluationRuns, eventHistory } = sessionDetail;

  // Latest run per method at latest evaluated checkpoint
  const latestRunsByMethod = ['B0', 'B1', 'B2', 'B3']
    .map((m) => evaluationRuns.find((r) => r.method === m))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));

  const handleRunComparison = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.evaluateMethods(session.id);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleReplay = async () => {
    setBusy(true);
    try {
      const data = await api.getReplay(session.id);
      setReplayData(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (evaluationRuns.length === 0) return;
    const headers = [
      'id',
      'sessionId',
      'stateVersion',
      'method',
      'solverStatus',
      'completeKits',
      'kitCompletionRatePct',
      'existingPanelsReused',
      'newFabricAreaMm2',
      'remainingUsableAreaMm2',
      'damagedAreaMm2',
      'additionalSeamLengthMm',
      'recoveryTimeMs',
      'validationPassed',
      'validationFailuresCount',
      'unassignedInventoryCount',
      'createdAt',
    ];
    const rows = evaluationRuns.map((r) =>
      [
        r.id,
        r.sessionId,
        r.stateVersion,
        r.method,
        r.solverStatus,
        r.completeKits,
        r.kitCompletionRatePct,
        r.existingPanelsReused,
        r.newFabricAreaMm2,
        r.remainingUsableAreaMm2,
        r.damagedAreaMm2,
        r.additionalSeamLengthMm,
        r.recoveryTimeMs,
        r.validationPassed,
        r.validationFailuresCount,
        r.unassignedInventoryCount,
        r.createdAt,
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ClothYield_Evaluation_${session.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    if (evaluationRuns.length === 0) return;
    const blob = new Blob(
      [
        JSON.stringify(
          {
            session,
            evaluationRuns,
            eventHistory,
          },
          null,
          2
        ),
      ],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ClothYield_Evaluation_${session.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C201D] tracking-tight">
            Reports, Research Evaluation &amp; Event Replay
          </h1>
          <p className="text-sm text-[#555C57]">
            Session: {session.name} (State v{session.stateVersion}) · Compare methods B0–B3 on
            the exact same session checkpoint with real calculated metrics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleRunComparison}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            {busy ? 'Running B0–B3...' : 'Run B0–B3 Method Comparison'}
          </button>
          <button
            type="button"
            disabled={evaluationRuns.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E2DFD7] bg-white text-[#1C201D] hover:bg-[#EFECE6] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={evaluationRuns.length === 0}
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E2DFD7] bg-white text-[#1C201D] hover:bg-[#EFECE6] disabled:opacity-40"
          >
            <FileJson className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-[#DC2626] bg-red-50 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Charts comparing B0, B1, B2, B3 */}
      {latestRunsByMethod.length > 0 ? (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E2DFD7] rounded-lg p-5">
              <h2 className="text-sm font-semibold text-[#1C201D] mb-1">
                Kit Recovery &amp; Inventory Reuse Comparison
              </h2>
              <p className="text-xs text-[#555C57] mb-4">
                Complete bag kits recovered vs existing inventory panels reused (B0–B3)
              </p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={latestRunsByMethod}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2DFD7" />
                    <XAxis dataKey="method" tick={{ fontSize: 12, fill: '#1C201D' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#555C57' }} />
                    <Tooltip />
                    <Bar dataKey="completeKits" name="Complete Kits" fill="#1B4332" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="existingPanelsReused" name="Inventory Panels Reused" fill="#D97706" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-[#E2DFD7] rounded-lg p-5">
              <h2 className="text-sm font-semibold text-[#1C201D] mb-1">
                New Material Consumption &amp; Recovery Time
              </h2>
              <p className="text-xs text-[#555C57] mb-4">
                New fabric consumed (mm²) and solver latency (ms) across methods
              </p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={latestRunsByMethod}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2DFD7" />
                    <XAxis dataKey="method" tick={{ fontSize: 12, fill: '#1C201D' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#555C57' }} />
                    <Tooltip />
                    <Bar dataKey="newFabricAreaMm2" name="New Fabric (mm²)" fill="#2563EB" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="additionalSeamLengthMm" name="Extra Seam (mm)" fill="#DC2626" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* 10-Metric Evaluation Table */}
          <div className="bg-white border border-[#E2DFD7] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2DFD7] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1C201D]">
                Evaluated Method Comparison Matrix
              </h2>
              <span className="text-xs text-[#555C57]">
                {session.isDemo ? 'Demonstration Scenario Checkpoint' : 'Actual Production Checkpoint'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#F7F6F2] border-b border-[#E2DFD7] text-left text-[#555C57]">
                    <th className="py-2.5 px-3 font-medium">Method</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">Kits</th>
                    <th className="py-2.5 px-3 font-medium text-right">Rate</th>
                    <th className="py-2.5 px-3 font-medium text-right">Reused Inv.</th>
                    <th className="py-2.5 px-3 font-medium text-right">New Area (cm²)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Residual (cm²)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Extra Seam</th>
                    <th className="py-2.5 px-3 font-medium text-right">Time</th>
                    <th className="py-2.5 px-3 font-medium text-right">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2DFD7]">
                  {latestRunsByMethod.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-3 font-medium text-[#1C201D]">{r.methodLabel}</td>
                      <td className="py-2.5 px-3 font-mono">{r.solverStatus}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {r.completeKits}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.kitCompletionRatePct}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.existingPanelsReused}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {(r.newFabricAreaMm2 / 100).toFixed(1)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {(r.remainingUsableAreaMm2 / 100).toFixed(1)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.additionalSeamLengthMm} mm
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.recoveryTimeMs} ms
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {r.validationPassed ? 'PASS (0 err)' : `FAIL (${r.validationFailuresCount})`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white border border-[#E2DFD7] rounded-lg p-8 text-center text-sm text-[#555C57]">
          No comparative benchmark has been executed on this session yet. Click{' '}
          <strong>Run B0–B3 Method Comparison</strong> to compute exact metrics across all four
          methods.
        </div>
      )}

      {/* Event History & Deterministic Event Replay */}
      <div className="bg-white border border-[#E2DFD7] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-3">
          <div>
            <h2 className="text-sm font-semibold text-[#1C201D]">
              Session Event History &amp; Deterministic State Replay
            </h2>
            <p className="text-xs text-[#555C57]">
              Every physical state transition is persisted in SQLite so the session can be closed,
              reopened, and reconstructed cleanly.
            </p>
          </div>
          <button
            type="button"
            onClick={handleReplay}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] text-[#1C201D] hover:bg-[#EFECE6]"
          >
            <History className="w-3.5 h-3.5 text-[#1B4332]" />
            Verify Event Replay
          </button>
        </div>

        {replayData && (
          <div className="p-3 rounded-lg border border-[#1B4332]/30 bg-[#E9F0EC] text-xs text-[#1B4332] flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              Event Replay verified {replayData.steps.length} sequential events → reconstructed
              state v{replayData.finalStateVersion}
            </span>
            <span className="font-mono font-semibold">
              Parity: {replayData.verifiedParity ? 'EXACT MATCH' : 'MISMATCH'}
            </span>
          </div>
        )}

        <div className="space-y-2 max-h-72 overflow-y-auto">
          {eventHistory.map((evt) => (
            <div
              key={evt.id}
              className="flex items-start justify-between gap-4 py-2 border-b border-[#E2DFD7] last:border-0 text-xs"
            >
              <div>
                <span className="font-mono font-semibold text-[#1B4332]">
                  #{evt.seq} [{evt.eventType}]
                </span>{' '}
                <span className="text-[#1C201D]">{evt.summary}</span>
              </div>
              <div className="font-mono tabular-nums text-[#78716C] whitespace-nowrap shrink-0">
                v{evt.stateVersion} · {new Date(evt.createdAt).toLocaleTimeString()}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
