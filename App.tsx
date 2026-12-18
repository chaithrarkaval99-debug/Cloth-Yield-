import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  PlusCircle,
  Image as ImageIcon,
  BookOpen,
  Cpu,
  Package,
  AlertTriangle,
  BarChart3,
  Settings,
  Plus,
  Scissors,
} from 'lucide-react';
import { api } from './api/client';
import { OverviewDashboard } from './components/OverviewDashboard';
import { NewSessionView } from './components/NewSessionView';
import { FabricWorkspace } from './components/FabricWorkspace';
import { PatternLibrary } from './components/PatternLibrary';
import { CuttingOptimiserView } from './components/CuttingOptimiserView';
import { CutInventoryView } from './components/CutInventoryView';
import { DamageRecoveryView } from './components/DamageRecoveryView';
import { ReportsAnalyticsView } from './components/ReportsAnalyticsView';
import { SettingsView } from './components/SettingsView';
import type {
  CuttingSession,
  DashboardSummary,
  PatternDefinition,
  SessionDetailResponse,
  SessionOrderItem,
  SolverParameters,
} from './shared/types';

type NavTab =
  | 'overview'
  | 'new-session'
  | 'workspace'
  | 'patterns'
  | 'optimiser'
  | 'inventory'
  | 'recovery'
  | 'reports'
  | 'settings';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] =
  [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'new-session', label: 'New Cutting Session', icon: PlusCircle },
    { id: 'workspace', label: 'Fabric Workspace', icon: ImageIcon },
    { id: 'patterns', label: 'Pattern Library', icon: BookOpen },
    { id: 'optimiser', label: 'Cutting Optimiser', icon: Cpu },
    { id: 'inventory', label: 'Cut Inventory', icon: Package },
    { id: 'recovery', label: 'Damage Recovery', icon: AlertTriangle },
    { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [sessions, setSessions] = useState<CuttingSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionDetail, setSessionDetail] = useState<SessionDetailResponse | null>(null);
  const [patterns, setPatterns] = useState<PatternDefinition[]>([]);
  const [loading, setLoading] = useState(true);

  const loadGlobalData = async (preferredSessionId?: string | null) => {
    try {
      const [dash, sessList, patList] = await Promise.all([
        api.getDashboard(),
        api.listSessions(),
        api.getPatterns(),
      ]);
      setDashboard(dash);
      setSessions(sessList);
      setPatterns(patList);

      const targetId =
        preferredSessionId !== undefined
          ? preferredSessionId
          : activeSessionId ?? sessList[0]?.id ?? null;

      if (targetId) {
        const detail = await api.getSession(targetId);
        setActiveSessionId(targetId);
        setSessionDetail(detail);
      } else {
        setActiveSessionId(null);
        setSessionDetail(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGlobalData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshActiveSession = async () => {
    await loadGlobalData(activeSessionId);
  };

  const handleSelectSession = async (id: string) => {
    setActiveSessionId(id);
    const detail = await api.getSession(id);
    setSessionDetail(detail);
  };

  const handleCreateSession = async (payload: {
    name: string;
    operatorName: string;
    orders: SessionOrderItem[];
    drawstringCordCount: number;
    solverParams: SolverParameters;
  }) => {
    const detail = await api.createSession(payload);
    await loadGlobalData(detail.session.id);
    setActiveTab('workspace');
  };

  const handleLaunchDemo = async () => {
    const detail = await api.createWorkedRecoveryDemo();
    await loadGlobalData(detail.session.id);
    setActiveTab('recovery');
  };

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Overview';

  return (
    <div className="min-h-screen flex bg-[#F7F6F2] text-[#1C201D]">
      {/* Persistent Sidebar Navigation (256px) */}
      <aside className="w-64 shrink-0 bg-white border-r border-[#E2DFD7] flex flex-col justify-between no-print">
        <div>
          <div className="px-5 py-5 border-b border-[#E2DFD7]">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#1B4332] text-white flex items-center justify-center shrink-0">
                <Scissors className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-base font-bold tracking-tight text-[#1C201D] whitespace-nowrap">
                  ClothYield
                </div>
                <div className="text-[11px] text-[#555C57] truncate">
                  Scrap-to-Bag Recovery
                </div>
              </div>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#E9F0EC] text-[#1B4332]'
                      : 'text-[#555C57] hover:bg-[#F7F6F2] hover:text-[#1C201D]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[#E2DFD7] text-xs text-[#555C57] space-y-1">
          <div className="font-medium text-[#1C201D]">Turn Every Scrap Into Something Useful.</div>
          <div>Millimetre-exact nesting &amp; SQLite state tracking</div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb / Active Session Switcher / 1 Primary Action */}
        <header className="h-14 px-6 bg-white border-b border-[#E2DFD7] flex items-center justify-between gap-8 no-print">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-[#555C57] whitespace-nowrap">ClothYield</span>
            <span className="text-[#78716C]">/</span>
            <span className="font-semibold text-[#1C201D] whitespace-nowrap">
              {currentNavLabel}
            </span>
          </div>

          <div className="flex items-center gap-3 min-w-0">
            {sessions.length > 0 && (
              <select
                aria-label="Active Cutting Session"
                value={activeSessionId ?? ''}
                onChange={(e) => handleSelectSession(e.target.value)}
                className="max-w-[260px] px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] text-[#1C201D] truncate"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (v{s.stateVersion})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('new-session')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New Session
            </button>
          </div>
        </header>

        {/* Viewport Content */}
        <main className="flex-1 p-6 max-w-[1380px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewDashboard
              summary={dashboard}
              loading={loading}
              onCreateNewSession={() => setActiveTab('new-session')}
              onLaunchDemo={handleLaunchDemo}
              onOpenSession={async (id) => {
                await handleSelectSession(id);
                setActiveTab('optimiser');
              }}
            />
          )}

          {activeTab === 'new-session' && (
            <NewSessionView
              patterns={patterns}
              onCreate={handleCreateSession}
              onLaunchDemo={handleLaunchDemo}
            />
          )}

          {activeTab === 'workspace' && (
            <FabricWorkspace
              sessionDetail={sessionDetail}
              onRefresh={refreshActiveSession}
              onGoToOptimiser={() => setActiveTab('optimiser')}
            />
          )}

          {activeTab === 'patterns' && (
            <PatternLibrary patterns={patterns} onRefresh={refreshActiveSession} />
          )}

          {activeTab === 'optimiser' && (
            <CuttingOptimiserView
              sessionDetail={sessionDetail}
              onRefresh={refreshActiveSession}
            />
          )}

          {activeTab === 'inventory' && (
            <CutInventoryView
              sessionDetail={sessionDetail}
              onRefresh={refreshActiveSession}
            />
          )}

          {activeTab === 'recovery' && (
            <DamageRecoveryView
              sessionDetail={sessionDetail}
              onRefresh={refreshActiveSession}
              onLaunchDemo={handleLaunchDemo}
              onGoToOptimiser={() => setActiveTab('optimiser')}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsAnalyticsView
              sessionDetail={sessionDetail}
              onRefresh={refreshActiveSession}
            />
          )}

          {activeTab === 'settings' && <SettingsView />}
        </main>
      </div>
    </div>
  );
}
