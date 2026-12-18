import type {
  CuttingPlan,
  CuttingSession,
  DashboardSummary,
  DefectZone,
  DamageEvent,
  EvaluationRun,
  FabricScrap,
  OptimisationMethod,
  PatternDefinition,
  PhysicalPanel,
  Polygon,
  SessionDetailResponse,
  SessionOrderItem,
  SolverParameters,
  ValidationResult,
  CalibrationData,
} from '../shared/types';

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) msg = body.error;
    } catch {
      // ignore parse failure
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getHealth: () =>
    apiFetch<{ ok: boolean; engine: string; pythonBackendUrl: string }>('/api/health'),

  getDashboard: () => apiFetch<DashboardSummary>('/api/dashboard'),

  getPatterns: () => apiFetch<PatternDefinition[]>('/api/patterns'),

  createPattern: (payload: Record<string, unknown>) =>
    apiFetch<PatternDefinition>('/api/patterns', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listSessions: () => apiFetch<CuttingSession[]>('/api/sessions'),

  getSession: (id: string) => apiFetch<SessionDetailResponse>(`/api/sessions/${id}`),

  createSession: (payload: {
    name: string;
    operatorName: string;
    orders: SessionOrderItem[];
    drawstringCordCount: number;
    solverParams?: Partial<SolverParameters>;
  }) =>
    apiFetch<SessionDetailResponse>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createWorkedRecoveryDemo: () =>
    apiFetch<SessionDetailResponse>('/api/sessions/demo-worked-recovery', {
      method: 'POST',
    }),

  deleteSession: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/sessions/${id}`, { method: 'DELETE' }),

  updateSessionParams: (
    sessionId: string,
    payload: {
      orders?: SessionOrderItem[];
      drawstringCordCount?: number;
      solverParams?: Partial<SolverParameters>;
    }
  ) =>
    apiFetch<SessionDetailResponse>(`/api/sessions/${sessionId}/params`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  uploadImage: async (file: File): Promise<{ imageUrl: string }> => {
    const form = new FormData();
    form.append('image', file);
    const res = await fetch('/api/upload-image', { method: 'POST', body: form });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Image upload failed');
    }
    return res.json();
  },

  saveRectifiedImage: (dataUrl: string) =>
    apiFetch<{ imageUrl: string }>('/api/save-rectified-image', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    }),

  saveScrap: (
    sessionId: string,
    payload: {
      scrapId?: string;
      scrapCode: string;
      materialType: string;
      grainDirectionDeg: number;
      rawImageUrl: string;
      rectifiedImageUrl: string;
      widthMm: number;
      heightMm: number;
      calibration?: CalibrationData;
      outerBoundary: Polygon;
      operatorConfirmed: boolean;
    }
  ) =>
    apiFetch<FabricScrap>(`/api/sessions/${sessionId}/scraps`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  addDefect: (
    sessionId: string,
    scrapId: string,
    payload: {
      label: string;
      description: string;
      polygon: Polygon;
      source: 'initial' | 'hidden_damage';
    }
  ) =>
    apiFetch<{ defect: DefectZone; damageEvent?: DamageEvent }>(
      `/api/sessions/${sessionId}/scraps/${scrapId}/defects`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  deleteDefect: (sessionId: string, defectId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/sessions/${sessionId}/defects/${defectId}`, {
      method: 'DELETE',
    }),

  optimise: (sessionId: string, method: OptimisationMethod) =>
    apiFetch<CuttingPlan>(`/api/sessions/${sessionId}/optimise`, {
      method: 'POST',
      body: JSON.stringify({ method }),
    }),

  clearDraftPlan: (sessionId: string) =>
    apiFetch<SessionDetailResponse>(`/api/sessions/${sessionId}/clear-draft`, {
      method: 'POST',
    }),

  validatePlan: (sessionId: string, planId: string) =>
    apiFetch<ValidationResult>(`/api/sessions/${sessionId}/plans/${planId}/validate`, {
      method: 'POST',
    }),

  confirmCut: (sessionId: string, planId: string, placementId: string) =>
    apiFetch<{ panel: PhysicalPanel; updatedPlan: CuttingPlan }>(
      `/api/sessions/${sessionId}/confirm-cut`,
      {
        method: 'POST',
        body: JSON.stringify({ planId, placementId }),
      }
    ),

  panelAction: (
    sessionId: string,
    panelId: string,
    action: 'assign' | 'release' | 'mark_stitched' | 'mark_damaged',
    kitId?: string
  ) =>
    apiFetch<PhysicalPanel>(`/api/sessions/${sessionId}/panels/${panelId}/action`, {
      method: 'POST',
      body: JSON.stringify({ action, kitId }),
    }),

  getGlobalInventory: () =>
    apiFetch<(PhysicalPanel & { sessionName: string })[]>('/api/inventory'),

  evaluateMethods: (sessionId: string) =>
    apiFetch<EvaluationRun[]>(`/api/sessions/${sessionId}/evaluate`, {
      method: 'POST',
    }),

  getReplay: (sessionId: string) =>
    apiFetch<{
      sessionId: string;
      finalStateVersion: number;
      verifiedParity: boolean;
      steps: {
        seq: number;
        eventType: string;
        stateVersion: number;
        summary: string;
        createdAt: string;
        reconstructedTotals: Record<string, number>;
      }[];
    }>(`/api/sessions/${sessionId}/replay`),

  getSettings: () => apiFetch<{ pythonBackendUrl: string }>('/api/settings'),

  saveSettings: (pythonBackendUrl: string) =>
    apiFetch<{ saved: boolean }>('/api/settings', {
      method: 'POST',
      body: JSON.stringify({ pythonBackendUrl }),
    }),
};
