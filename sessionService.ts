import crypto from 'node:crypto';
import {
  db,
  defaultSolverParams,
  getPatterns,
  recordEvent,
  runInTransaction,
} from './db.ts';
import {
  computeHomographyMatrix,
  computePolygonAreaMm2,
  computeResidualComponents,
  isRectInsideResidualComponent,
} from './geometry.ts';
import { runCuttingOptimiser } from './optimiser.ts';
import { validateCuttingPlan } from './validator.ts';
import type {
  CalibrationData,
  CandidatePlacement,
  ConfirmedCutRegion,
  CuttingPlan,
  CuttingSession,
  DamageEvent,
  DashboardSummary,
  DefectZone,
  EvaluationRun,
  EventHistoryEntry,
  FabricScrap,
  OptimisationMethod,
  PhysicalPanel,
  Polygon,
  SessionDetailResponse,
  SessionOrderItem,
  SolverParameters,
} from '../src/shared/types.ts';

function rowToSession(row: Record<string, unknown>): CuttingSession {
  return {
    id: String(row.id),
    name: String(row.name),
    operatorName: String(row.operator_name),
    isDemo: Boolean(row.is_demo),
    status: String(row.status) as CuttingSession['status'],
    stateVersion: Number(row.state_version),
    orders: JSON.parse(String(row.orders_json)),
    externalSupplies: JSON.parse(String(row.external_supplies_json)),
    solverParams: JSON.parse(String(row.solver_params_json)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function rowToDefect(row: Record<string, unknown>): DefectZone {
  return {
    id: String(row.id),
    scrapId: String(row.scrap_id),
    label: String(row.label),
    description: String(row.description),
    polygon: JSON.parse(String(row.polygon_json)),
    areaMm2: Number(row.area_mm2),
    source: String(row.source) as DefectZone['source'],
    stateVersion: Number(row.state_version),
    createdAt: String(row.created_at),
  };
}

function rowToConfirmedCut(row: Record<string, unknown>): ConfirmedCutRegion {
  return {
    id: String(row.id),
    scrapId: String(row.scrap_id),
    panelId: String(row.panel_id),
    panelCode: String(row.panel_code),
    roleId: String(row.role_id),
    roleName: String(row.role_name),
    xMm: Number(row.x_mm),
    yMm: Number(row.y_mm),
    widthMm: Number(row.width_mm),
    heightMm: Number(row.height_mm),
    rotationDeg: Number(row.rotation_deg),
    areaMm2: Number(row.area_mm2),
    stateVersion: Number(row.state_version),
    confirmedAt: String(row.confirmed_at),
  };
}

function rowToPanel(row: Record<string, unknown>): PhysicalPanel {
  return {
    id: String(row.id),
    panelCode: String(row.panel_code),
    sessionId: String(row.session_id),
    scrapId: String(row.scrap_id),
    scrapCode: String(row.scrap_code),
    patternId: String(row.pattern_id),
    roleId: String(row.role_id),
    roleName: String(row.role_name),
    widthMm: Number(row.width_mm),
    heightMm: Number(row.height_mm),
    materialType: String(row.material_type),
    condition: String(row.condition) as PhysicalPanel['condition'],
    status: String(row.status) as PhysicalPanel['status'],
    assignedKitId: row.assigned_kit_id ? String(row.assigned_kit_id) : null,
    confirmedCutId: String(row.confirmed_cut_id),
    isSubpanel: Boolean(row.is_subpanel),
    createdAt: String(row.created_at),
  };
}

function rowToPlan(row: Record<string, unknown>): CuttingPlan {
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    stateVersion: Number(row.state_version),
    method: String(row.method) as OptimisationMethod,
    solverStatus: String(row.solver_status) as CuttingPlan['solverStatus'],
    isStale: Boolean(row.is_stale),
    solveTimeMs: Number(row.solve_time_ms),
    completeKitsRecovered: Number(row.complete_kits_recovered),
    totalRequestedKits: Number(row.total_requested_kits),
    totalNewAreaMm2: Number(row.total_new_area_mm2),
    totalAdditionalSeamMm: Number(row.total_additional_seam_mm),
    reusedPanelIds: JSON.parse(String(row.reused_panel_ids_json)),
    reusedPanelCodes: JSON.parse(String(row.reused_panel_codes_json)),
    placements: JSON.parse(String(row.placements_json)),
    kitAssignments: JSON.parse(String(row.kit_assignments_json)),
    explanation: JSON.parse(String(row.explanation_json)),
    validationResult: JSON.parse(String(row.validation_result_json)),
    createdAt: String(row.created_at),
  };
}

export function getSessionDetail(sessionId: string): SessionDetailResponse | null {
  const sRow = db
    .prepare('SELECT * FROM sessions WHERE id = ?')
    .get(sessionId) as Record<string, unknown> | undefined;
  if (!sRow) return null;

  const session = rowToSession(sRow);

  const scrapRows = db
    .prepare('SELECT * FROM scraps WHERE session_id = ? ORDER BY scrap_code ASC')
    .all(sessionId) as Record<string, unknown>[];

  const defectRows = db
    .prepare('SELECT * FROM defects WHERE session_id = ? ORDER BY created_at ASC')
    .all(sessionId) as Record<string, unknown>[];

  const cutRows = db
    .prepare('SELECT * FROM confirmed_cuts WHERE session_id = ? ORDER BY confirmed_at ASC')
    .all(sessionId) as Record<string, unknown>[];

  const scraps: FabricScrap[] = scrapRows.map((sr) => {
    const sid = String(sr.id);
    const sDefects = defectRows
      .filter((d) => String(d.scrap_id) === sid)
      .map(rowToDefect);
    const sCuts = cutRows
      .filter((c) => String(c.scrap_id) === sid)
      .map(rowToConfirmedCut);

    const scrap: FabricScrap = {
      id: sid,
      sessionId,
      scrapCode: String(sr.scrap_code),
      materialType: String(sr.material_type),
      grainDirectionDeg: Number(sr.grain_direction_deg),
      rawImageUrl: String(sr.raw_image_url),
      rectifiedImageUrl: String(sr.rectified_image_url),
      widthMm: Number(sr.width_mm),
      heightMm: Number(sr.height_mm),
      calibration: sr.calibration_json
        ? JSON.parse(String(sr.calibration_json))
        : undefined,
      outerBoundary: JSON.parse(String(sr.outer_boundary_json)),
      rawAreaMm2: Number(sr.raw_area_mm2),
      operatorConfirmed: Boolean(sr.operator_confirmed),
      defects: sDefects,
      confirmedCuts: sCuts,
      createdAt: String(sr.created_at),
    };

    const comps = computeResidualComponents(scrap, session.solverParams);
    scrap.residualComponents = comps;
    scrap.residualAreaMm2 = comps.reduce((sum, c) => sum + c.areaMm2, 0);
    return scrap;
  });

  const panels = (
    db
      .prepare('SELECT * FROM physical_panels WHERE session_id = ? ORDER BY panel_code ASC')
      .all(sessionId) as Record<string, unknown>[]
  ).map(rowToPanel);

  const plans = (
    db
      .prepare('SELECT * FROM cutting_plans WHERE session_id = ? ORDER BY created_at DESC')
      .all(sessionId) as Record<string, unknown>[]
  ).map(rowToPlan);

  const activePlan = plans.find((p) => !p.isStale) ?? plans[0] ?? null;

  const damageEvents: DamageEvent[] = (
    db
      .prepare('SELECT * FROM damage_events WHERE session_id = ? ORDER BY created_at DESC')
      .all(sessionId) as Record<string, unknown>[]
  ).map((r) => ({
    id: String(r.id),
    sessionId: String(r.session_id),
    scrapId: String(r.scrap_id),
    scrapCode: String(r.scrap_code),
    defectId: String(r.defect_id),
    description: String(r.description),
    damagedAreaMm2: Number(r.damaged_area_mm2),
    invalidatedPlacementIds: JSON.parse(String(r.invalidated_placement_ids_json)),
    previousStateVersion: Number(r.previous_state_version),
    newStateVersion: Number(r.new_state_version),
    createdAt: String(r.created_at),
  }));

  const eventHistory: EventHistoryEntry[] = (
    db
      .prepare('SELECT * FROM event_history WHERE session_id = ? ORDER BY seq ASC')
      .all(sessionId) as Record<string, unknown>[]
  ).map((r) => ({
    seq: Number(r.seq),
    id: String(r.id),
    sessionId: String(r.session_id),
    eventType: String(r.event_type),
    stateVersion: Number(r.state_version),
    summary: String(r.summary),
    payload: JSON.parse(String(r.payload_json)),
    createdAt: String(r.created_at),
  }));

  const evaluationRuns: EvaluationRun[] = (
    db
      .prepare('SELECT * FROM evaluation_runs WHERE session_id = ? ORDER BY created_at DESC')
      .all(sessionId) as Record<string, unknown>[]
  ).map((r) => ({
    id: String(r.id),
    sessionId: String(r.session_id),
    stateVersion: Number(r.state_version),
    method: String(r.method) as OptimisationMethod,
    methodLabel: String(r.method_label),
    solverStatus: String(r.solver_status) as EvaluationRun['solverStatus'],
    completeKits: Number(r.complete_kits),
    kitCompletionRatePct: Number(r.kit_completion_rate_pct),
    existingPanelsReused: Number(r.existing_panels_reused),
    newFabricAreaMm2: Number(r.new_fabric_area_mm2),
    remainingUsableAreaMm2: Number(r.remaining_usable_area_mm2),
    damagedAreaMm2: Number(r.damaged_area_mm2),
    additionalSeamLengthMm: Number(r.additional_seam_length_mm),
    recoveryTimeMs: Number(r.recovery_time_ms),
    validationPassed: Boolean(r.validation_passed),
    validationFailuresCount: Number(r.validation_failures_count),
    unassignedInventoryCount: Number(r.unassigned_inventory_count),
    createdAt: String(r.created_at),
  }));

  return {
    session,
    scraps,
    panels,
    plans,
    activePlan,
    damageEvents,
    eventHistory,
    evaluationRuns,
  };
}

export function listSessions(): CuttingSession[] {
  const rows = db
    .prepare('SELECT * FROM sessions ORDER BY updated_at DESC')
    .all() as Record<string, unknown>[];
  return rows.map(rowToSession);
}

export function createSession(input: {
  name: string;
  operatorName: string;
  orders: SessionOrderItem[];
  drawstringCordCount: number;
  solverParams?: Partial<SolverParameters>;
  isDemo?: boolean;
}): CuttingSession {
  const id = `ses_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const params: SolverParameters = {
    ...defaultSolverParams(),
    ...(input.solverParams ?? {}),
  };
  const supplies = { drawstringCordCount: Math.max(0, input.drawstringCordCount) };

  return runInTransaction(() => {
    db.prepare(
      `INSERT INTO sessions (id, name, operator_name, is_demo, status, state_version, orders_json, external_supplies_json, solver_params_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'Draft', 1, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.name.trim() || 'Untitled Cutting Session',
      input.operatorName.trim() || 'Workshop Lead',
      input.isDemo ? 1 : 0,
      JSON.stringify(input.orders),
      JSON.stringify(supplies),
      JSON.stringify(params),
      now,
      now
    );

    recordEvent(id, 'SESSION_CREATED', 1, `Created session "${input.name}"`, {
      orders: input.orders,
      externalSupplies: supplies,
    });

    return rowToSession(
      db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Record<string, unknown>
    );
  });
}

export function addOrUpdateScrap(input: {
  sessionId: string;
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
}): FabricScrap {
  const now = new Date().toISOString();
  const area = Math.round(computePolygonAreaMm2(input.outerBoundary));

  let calData = input.calibration;
  if (calData && calData.points.length === 4) {
    try {
      const dst = [
        { x: 0, y: 0 },
        { x: calData.targetWidthMm, y: 0 },
        { x: calData.targetWidthMm, y: calData.targetHeightMm },
        { x: 0, y: calData.targetHeightMm },
      ];
      const src = calData.points.map((p) => ({ x: p.px, y: p.py }));
      calData = {
        ...calData,
        homographyMatrix: computeHomographyMatrix(src, dst),
      };
    } catch {
      // Keep calibration without matrix if degenerate
    }
  }

  return runInTransaction(() => {
    const sess = db
      .prepare('SELECT state_version FROM sessions WHERE id = ?')
      .get(input.sessionId) as { state_version: number } | undefined;
    if (!sess) throw new Error('Session not found.');

    const id = input.scrapId ?? `scr_${crypto.randomUUID().slice(0, 10)}`;
    const existing = db
      .prepare('SELECT id FROM scraps WHERE id = ?')
      .get(id) as { id: string } | undefined;

    if (existing) {
      db.prepare(
        `UPDATE scraps SET scrap_code = ?, material_type = ?, grain_direction_deg = ?,
         raw_image_url = ?, rectified_image_url = ?, width_mm = ?, height_mm = ?,
         calibration_json = ?, outer_boundary_json = ?, raw_area_mm2 = ?, operator_confirmed = ?
         WHERE id = ?`
      ).run(
        input.scrapCode,
        input.materialType,
        input.grainDirectionDeg,
        input.rawImageUrl,
        input.rectifiedImageUrl,
        input.widthMm,
        input.heightMm,
        calData ? JSON.stringify(calData) : null,
        JSON.stringify(input.outerBoundary),
        area,
        input.operatorConfirmed ? 1 : 0,
        id
      );

      recordEvent(
        input.sessionId,
        input.operatorConfirmed ? 'CALIBRATION_CONFIRMED' : 'SCRAP_UPDATED',
        sess.state_version,
        `Updated scrap ${input.scrapCode} (${Math.round(input.widthMm)}×${Math.round(input.heightMm)} mm, confirmed=${input.operatorConfirmed})`,
        { scrapId: id, scrapCode: input.scrapCode, areaMm2: area }
      );
    } else {
      db.prepare(
        `INSERT INTO scraps (id, session_id, scrap_code, material_type, grain_direction_deg, raw_image_url, rectified_image_url, width_mm, height_mm, calibration_json, outer_boundary_json, raw_area_mm2, operator_confirmed, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        input.sessionId,
        input.scrapCode,
        input.materialType,
        input.grainDirectionDeg,
        input.rawImageUrl,
        input.rectifiedImageUrl,
        input.widthMm,
        input.heightMm,
        calData ? JSON.stringify(calData) : null,
        JSON.stringify(input.outerBoundary),
        area,
        input.operatorConfirmed ? 1 : 0,
        now
      );

      recordEvent(
        input.sessionId,
        'SCRAP_ADDED',
        sess.state_version,
        `Added scrap ${input.scrapCode} (${input.materialType}, ${Math.round(input.widthMm)}×${Math.round(input.heightMm)} mm)`,
        { scrapId: id, scrapCode: input.scrapCode, areaMm2: area }
      );
    }

    if (input.operatorConfirmed) {
      db.prepare(
        `UPDATE sessions SET status = CASE WHEN status = 'Draft' THEN 'Calibrated' ELSE status END, updated_at = ? WHERE id = ?`
      ).run(now, input.sessionId);
    }

    const detail = getSessionDetail(input.sessionId)!;
    return detail.scraps.find((s) => s.id === id)!;
  });
}

export function addDefectToScrap(input: {
  sessionId: string;
  scrapId: string;
  label: string;
  description: string;
  polygon: Polygon;
  source: 'initial' | 'hidden_damage';
}): { defect: DefectZone; damageEvent?: DamageEvent } {
  const area = Math.round(computePolygonAreaMm2(input.polygon));
  if (area < 10) {
    throw new Error('Defect polygon area is too small (minimum 10 mm²).');
  }

  return runInTransaction(() => {
    const detail = getSessionDetail(input.sessionId);
    if (!detail) throw new Error('Session not found.');
    const scrap = detail.scraps.find((s) => s.id === input.scrapId);
    if (!scrap) throw new Error('Scrap not found.');

    const now = new Date().toISOString();
    const prevVersion = detail.session.stateVersion;
    const newVersion =
      input.source === 'hidden_damage' ? prevVersion + 1 : prevVersion;

    const defectId = `def_${crypto.randomUUID().slice(0, 10)}`;
    db.prepare(
      `INSERT INTO defects (id, scrap_id, session_id, label, description, polygon_json, area_mm2, source, state_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      defectId,
      input.scrapId,
      input.sessionId,
      input.label,
      input.description,
      JSON.stringify(input.polygon),
      area,
      input.source,
      newVersion,
      now
    );

    let damageEvent: DamageEvent | undefined;

    if (input.source === 'hidden_damage') {
      // Increment state version and mark all prior plans stale
      db.prepare(
        `UPDATE sessions SET state_version = ?, status = 'Damaged', updated_at = ? WHERE id = ?`
      ).run(newVersion, now, input.sessionId);
      db.prepare('UPDATE cutting_plans SET is_stale = 1 WHERE session_id = ?').run(
        input.sessionId
      );

      // Recompute residual fabric with the new defect and detect invalidated unexecuted placements
      const updatedDetail = getSessionDetail(input.sessionId)!;
      const updatedScrap = updatedDetail.scraps.find((s) => s.id === input.scrapId)!;
      const invalidatedIds: string[] = [];

      const latestPlan = detail.activePlan;
      if (latestPlan) {
        for (const pl of latestPlan.placements) {
          if (pl.scrapId !== input.scrapId) continue;
          const stillFits = (updatedScrap.residualComponents ?? []).some((comp) =>
            isRectInsideResidualComponent(
              pl,
              comp,
              detail.session.solverParams.gridResolutionMm
            )
          );
          if (!stillFits) invalidatedIds.push(pl.id);
        }
      }

      const dmgId = `dmg_${crypto.randomUUID().slice(0, 10)}`;
      db.prepare(
        `INSERT INTO damage_events (id, session_id, scrap_id, scrap_code, defect_id, description, damaged_area_mm2, invalidated_placement_ids_json, previous_state_version, new_state_version, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        dmgId,
        input.sessionId,
        input.scrapId,
        scrap.scrapCode,
        defectId,
        input.description || input.label,
        area,
        JSON.stringify(invalidatedIds),
        prevVersion,
        newVersion,
        now
      );

      recordEvent(
        input.sessionId,
        'DAMAGE_EVENT_RECORDED',
        newVersion,
        `Hidden damage "${input.label}" (${area.toLocaleString()} mm²) discovered on ${scrap.scrapCode}; state v${prevVersion} -> v${newVersion}, invalidated ${invalidatedIds.length} unexecuted placement(s).`,
        {
          damageEventId: dmgId,
          defectId,
          scrapCode: scrap.scrapCode,
          damagedAreaMm2: area,
          invalidatedPlacementIds: invalidatedIds,
        }
      );

      damageEvent = {
        id: dmgId,
        sessionId: input.sessionId,
        scrapId: input.scrapId,
        scrapCode: scrap.scrapCode,
        defectId,
        description: input.description || input.label,
        damagedAreaMm2: area,
        invalidatedPlacementIds: invalidatedIds,
        previousStateVersion: prevVersion,
        newStateVersion: newVersion,
        createdAt: now,
      };
    } else {
      recordEvent(
        input.sessionId,
        'DEFECT_ADDED',
        newVersion,
        `Annotated defect "${input.label}" (${area.toLocaleString()} mm²) on ${scrap.scrapCode}`,
        { defectId, scrapId: input.scrapId, areaMm2: area }
      );
    }

    const defect: DefectZone = {
      id: defectId,
      scrapId: input.scrapId,
      label: input.label,
      description: input.description,
      polygon: input.polygon,
      areaMm2: area,
      source: input.source,
      stateVersion: newVersion,
      createdAt: now,
    };

    return { defect, damageEvent };
  });
}

export function deleteDefectFromScrap(sessionId: string, defectId: string): void {
  runInTransaction(() => {
    const sess = db
      .prepare('SELECT state_version FROM sessions WHERE id = ?')
      .get(sessionId) as { state_version: number } | undefined;
    if (!sess) throw new Error('Session not found.');
    db.prepare('DELETE FROM defects WHERE id = ? AND session_id = ?').run(
      defectId,
      sessionId
    );
    recordEvent(
      sessionId,
      'DEFECT_REMOVED',
      sess.state_version,
      `Removed initial defect annotation ${defectId}`,
      { defectId }
    );
  });
}

export function generateAndSavePlan(
  sessionId: string,
  method: OptimisationMethod
): CuttingPlan {
  const detail = getSessionDetail(sessionId);
  if (!detail) throw new Error('Session not found.');

  const patterns = getPatterns();
  // For B0, pass the earliest original plan if present, otherwise activePlan
  const baselineForB0 =
    method === 'B0'
      ? detail.plans[detail.plans.length - 1] ?? detail.activePlan
      : detail.activePlan;

  const rawPlan = runCuttingOptimiser({
    session: detail.session,
    scraps: detail.scraps,
    existingPanels: detail.panels,
    patterns,
    method,
    previousPlan: baselineForB0,
  });

  const validationResult = validateCuttingPlan({
    session: detail.session,
    scraps: detail.scraps,
    existingPanels: detail.panels,
    patterns,
    plan: rawPlan,
  });

  const fullPlan: CuttingPlan = {
    ...rawPlan,
    validationResult,
  };

  return runInTransaction(() => {
    // Mark older plans stale if this is an active replan
    db.prepare('UPDATE cutting_plans SET is_stale = 1 WHERE session_id = ?').run(
      sessionId
    );

    db.prepare(
      `INSERT INTO cutting_plans (
        id, session_id, state_version, method, solver_status, is_stale, solve_time_ms,
        complete_kits_recovered, total_requested_kits, total_new_area_mm2, total_additional_seam_mm,
        reused_panel_ids_json, reused_panel_codes_json, placements_json, kit_assignments_json,
        explanation_json, validation_result_json, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      fullPlan.id,
      fullPlan.sessionId,
      fullPlan.stateVersion,
      fullPlan.method,
      fullPlan.solverStatus,
      fullPlan.solveTimeMs,
      fullPlan.completeKitsRecovered,
      fullPlan.totalRequestedKits,
      fullPlan.totalNewAreaMm2,
      fullPlan.totalAdditionalSeamMm,
      JSON.stringify(fullPlan.reusedPanelIds),
      JSON.stringify(fullPlan.reusedPanelCodes),
      JSON.stringify(fullPlan.placements),
      JSON.stringify(fullPlan.kitAssignments),
      JSON.stringify(fullPlan.explanation),
      JSON.stringify(fullPlan.validationResult),
      fullPlan.createdAt
    );

    const newStatus =
      detail.session.status === 'Damaged' && fullPlan.completeKitsRecovered > 0
        ? 'Recovered'
        : fullPlan.completeKitsRecovered > 0
        ? 'Optimised'
        : detail.session.status;

    db.prepare('UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?').run(
      newStatus,
      new Date().toISOString(),
      sessionId
    );

    recordEvent(
      sessionId,
      detail.session.status === 'Damaged' ? 'RECOVERY_EXECUTED' : 'PLAN_GENERATED',
      detail.session.stateVersion,
      `Generated ${method} plan (${fullPlan.solverStatus}): ${fullPlan.completeKitsRecovered}/${fullPlan.totalRequestedKits} kit(s), ${fullPlan.placements.length} new cut(s), ${fullPlan.reusedPanelCodes.length} reused panel(s)`,
      {
        planId: fullPlan.id,
        method,
        solverStatus: fullPlan.solverStatus,
        completeKitsRecovered: fullPlan.completeKitsRecovered,
        validationValid: fullPlan.validationResult.valid,
      }
    );

    return fullPlan;
  });
}

export function confirmPhysicalCut(input: {
  sessionId: string;
  planId: string;
  placementId: string;
}): { panel: PhysicalPanel; cut: ConfirmedCutRegion; updatedPlan: CuttingPlan } {
  return runInTransaction(() => {
    const detail = getSessionDetail(input.sessionId);
    if (!detail) throw new Error('Session not found.');

    const plan = detail.plans.find((p) => p.id === input.planId);
    if (!plan) throw new Error('Cutting plan not found.');
    if (plan.isStale || plan.stateVersion !== detail.session.stateVersion) {
      throw new Error(
        `Cannot execute cut from stale plan (plan v${plan.stateVersion}, current session v${detail.session.stateVersion}). Replan first.`
      );
    }

    const placement = plan.placements.find((pl) => pl.id === input.placementId);
    if (!placement) throw new Error('Placement not found in cutting plan.');

    // Independently validate this specific placement against current residual fabric
    const scrap = detail.scraps.find((s) => s.id === placement.scrapId);
    if (!scrap) throw new Error('Target scrap not found.');
    const fits = (scrap.residualComponents ?? []).some((comp) =>
      isRectInsideResidualComponent(
        placement,
        comp,
        detail.session.solverParams.gridResolutionMm
      )
    );
    if (!fits) {
      throw new Error(
        `Physical cut blocked: placement ${placement.panelCode} no longer fits safely inside ${scrap.scrapCode} residual fabric.`
      );
    }

    // Ensure unique panelCode in session inventory
    const existingCodes = new Set(detail.panels.map((p) => p.panelCode));
    let finalCode = placement.panelCode;
    if (existingCodes.has(finalCode)) {
      const prefix = finalCode.replace(/[0-9]/g, '') || 'X';
      let num = 1;
      while (existingCodes.has(`${prefix}${String(num).padStart(2, '0')}`)) num++;
      finalCode = `${prefix}${String(num).padStart(2, '0')}`;
    }

    const now = new Date().toISOString();
    const panelId = `pan_${crypto.randomUUID().slice(0, 10)}`;
    const cutId = `cut_${crypto.randomUUID().slice(0, 10)}`;

    db.prepare(
      `INSERT INTO confirmed_cuts (id, session_id, scrap_id, panel_id, panel_code, role_id, role_name, x_mm, y_mm, width_mm, height_mm, rotation_deg, area_mm2, state_version, confirmed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      cutId,
      input.sessionId,
      placement.scrapId,
      panelId,
      finalCode,
      placement.roleId,
      placement.roleName,
      placement.xMm,
      placement.yMm,
      placement.widthMm,
      placement.heightMm,
      placement.rotationDeg,
      placement.areaMm2,
      detail.session.stateVersion,
      now
    );

    db.prepare(
      `INSERT INTO physical_panels (id, panel_code, session_id, scrap_id, scrap_code, pattern_id, role_id, role_name, width_mm, height_mm, material_type, condition, status, assigned_kit_id, confirmed_cut_id, is_subpanel, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Usable', 'Cut - Unassigned', NULL, ?, ?, ?)`
    ).run(
      panelId,
      finalCode,
      input.sessionId,
      placement.scrapId,
      placement.scrapCode,
      placement.patternId,
      placement.roleId,
      placement.roleName,
      placement.widthMm,
      placement.heightMm,
      scrap.materialType,
      cutId,
      placement.isSubpanel ? 1 : 0,
      now
    );

    // Remove the executed placement from remaining unexecuted draft placements of this plan
    // and convert any kit role reference from 'new_cut' to 'existing_panel' so kit assembly tracks the real panel!
    const remainingPlacements = plan.placements.filter((pl) => pl.id !== placement.id);
    const updatedKitAssignments = plan.kitAssignments.map((kit) => ({
      ...kit,
      roles: kit.roles.map((role) => ({
        ...role,
        assignments: role.assignments.map((a) => {
          if (a.placementIds.includes(placement.id)) {
            const newPlacementIds = a.placementIds.filter((id) => id !== placement.id);
            if (newPlacementIds.length === 0 && a.sourceType === 'new_cut') {
              return {
                ...a,
                sourceType: 'existing_panel' as const,
                panelIds: [panelId],
                panelCodes: [finalCode],
                placementIds: [],
              };
            }
            return {
              ...a,
              panelIds: [...a.panelIds, panelId],
              panelCodes: Array.from(new Set([...a.panelCodes, finalCode])),
              placementIds: newPlacementIds,
            };
          }
          return a;
        }),
      })),
    }));

    const updatedPlan: CuttingPlan = {
      ...plan,
      placements: remainingPlacements,
      kitAssignments: updatedKitAssignments,
    };

    db.prepare(
      `UPDATE cutting_plans SET placements_json = ?, kit_assignments_json = ? WHERE id = ?`
    ).run(
      JSON.stringify(updatedPlan.placements),
      JSON.stringify(updatedPlan.kitAssignments),
      plan.id
    );

    db.prepare(`UPDATE sessions SET status = 'Cutting', updated_at = ? WHERE id = ?`).run(
      now,
      input.sessionId
    );

    recordEvent(
      input.sessionId,
      'CUT_CONFIRMED',
      detail.session.stateVersion,
      `Confirmed physical cut ${finalCode} (${placement.widthMm}×${placement.heightMm} mm) from ${scrap.scrapCode}; permanently removed ${placement.areaMm2.toLocaleString()} mm² from residual fabric.`,
      {
        panelId,
        panelCode: finalCode,
        cutId,
        scrapCode: scrap.scrapCode,
        xMm: placement.xMm,
        yMm: placement.yMm,
        widthMm: placement.widthMm,
        heightMm: placement.heightMm,
      }
    );

    const panel = rowToPanel(
      db.prepare('SELECT * FROM physical_panels WHERE id = ?').get(panelId) as Record<
        string,
        unknown
      >
    );
    const cut = rowToConfirmedCut(
      db.prepare('SELECT * FROM confirmed_cuts WHERE id = ?').get(cutId) as Record<
        string,
        unknown
      >
    );

    return { panel, cut, updatedPlan };
  });
}

export function updatePanelState(input: {
  sessionId: string;
  panelId: string;
  action: 'assign' | 'release' | 'mark_stitched' | 'mark_damaged';
  kitId?: string;
}): PhysicalPanel {
  return runInTransaction(() => {
    const sess = db
      .prepare('SELECT state_version FROM sessions WHERE id = ?')
      .get(input.sessionId) as { state_version: number } | undefined;
    if (!sess) throw new Error('Session not found.');

    const pRow = db
      .prepare('SELECT * FROM physical_panels WHERE id = ? AND session_id = ?')
      .get(input.panelId, input.sessionId) as Record<string, unknown> | undefined;
    if (!pRow) throw new Error('Physical panel not found.');
    const panel = rowToPanel(pRow);

    if (panel.status === 'Stitched' && input.action !== 'mark_damaged') {
      throw new Error(
        `Panel ${panel.panelCode} is stitched into ${panel.assignedKitId} and locked against reassignment or release.`
      );
    }

    const now = new Date().toISOString();

    if (input.action === 'assign') {
      if (panel.condition === 'Damaged') {
        throw new Error(`Damaged panel ${panel.panelCode} cannot be assigned to a kit.`);
      }
      const kitId = input.kitId || 'KIT-01';
      db.prepare(
        `UPDATE physical_panels SET status = 'Assigned', assigned_kit_id = ? WHERE id = ?`
      ).run(kitId, panel.id);
      db.prepare(
        `INSERT INTO panel_assignments (id, session_id, panel_id, kit_id, pattern_id, role_id, locked_stitched, assigned_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(
        `asg_${crypto.randomUUID().slice(0, 10)}`,
        input.sessionId,
        panel.id,
        kitId,
        panel.patternId,
        panel.roleId,
        now
      );
      recordEvent(
        input.sessionId,
        'PANEL_ASSIGNED',
        sess.state_version,
        `Assigned physical panel ${panel.panelCode} to ${kitId}`,
        { panelId: panel.id, panelCode: panel.panelCode, kitId }
      );
    } else if (input.action === 'release') {
      db.prepare(
        `UPDATE physical_panels SET status = 'Cut - Unassigned', assigned_kit_id = NULL WHERE id = ?`
      ).run(panel.id);
      db.prepare('DELETE FROM panel_assignments WHERE panel_id = ? AND locked_stitched = 0').run(
        panel.id
      );
      recordEvent(
        input.sessionId,
        'PANEL_RELEASED',
        sess.state_version,
        `Released unstitched assignment for panel ${panel.panelCode}`,
        { panelId: panel.id, panelCode: panel.panelCode }
      );
    } else if (input.action === 'mark_stitched') {
      if (panel.condition === 'Damaged') {
        throw new Error(`Damaged panel ${panel.panelCode} cannot be stitched.`);
      }
      const kitId = input.kitId || panel.assignedKitId || 'KIT-01';
      db.prepare(
        `UPDATE physical_panels SET status = 'Stitched', assigned_kit_id = ? WHERE id = ?`
      ).run(kitId, panel.id);
      db.prepare(
        `UPDATE panel_assignments SET locked_stitched = 1 WHERE panel_id = ?`
      ).run(panel.id);
      recordEvent(
        input.sessionId,
        'PANEL_STITCHED',
        sess.state_version,
        `Marked panel ${panel.panelCode} as Stitched into ${kitId} (locked against reassignment)`,
        { panelId: panel.id, panelCode: panel.panelCode, kitId }
      );
    } else if (input.action === 'mark_damaged') {
      db.prepare(
        `UPDATE physical_panels SET condition = 'Damaged', status = 'Damaged', assigned_kit_id = NULL WHERE id = ?`
      ).run(panel.id);
      db.prepare('UPDATE cutting_plans SET is_stale = 1 WHERE session_id = ?').run(
        input.sessionId
      );
      const newVer = sess.state_version + 1;
      db.prepare('UPDATE sessions SET state_version = ?, updated_at = ? WHERE id = ?').run(
        newVer,
        now,
        input.sessionId
      );
      recordEvent(
        input.sessionId,
        'PANEL_DAMAGED',
        newVer,
        `Marked physical panel ${panel.panelCode} as Damaged; incremented state to v${newVer}`,
        { panelId: panel.id, panelCode: panel.panelCode }
      );
    }

    return rowToPanel(
      db.prepare('SELECT * FROM physical_panels WHERE id = ?').get(panel.id) as Record<
        string,
        unknown
      >
    );
  });
}

export function runMethodComparisonEvaluation(sessionId: string): EvaluationRun[] {
  const detail = getSessionDetail(sessionId);
  if (!detail) throw new Error('Session not found.');

  const patterns = getPatterns();
  const methods: { method: OptimisationMethod; label: string }[] = [
    { method: 'B0', label: 'B0: Fixed Original Layout' },
    { method: 'B1', label: 'B1: Inventory-Blind Fresh Planning' },
    { method: 'B2', label: 'B2: Inventory-Aware Without Joins' },
    { method: 'B3', label: 'B3: Inventory-Aware With Approved Joins' },
  ];

  const remainingUsableAreaMm2 = detail.scraps.reduce(
    (sum, s) => sum + (s.residualAreaMm2 ?? 0),
    0
  );
  const damagedAreaMm2 = detail.scraps.reduce(
    (sum, s) => sum + s.defects.reduce((ds, d) => ds + d.areaMm2, 0),
    0
  );
  const unassignedInventoryCount = detail.panels.filter(
    (p) => p.condition === 'Usable' && p.status === 'Cut - Unassigned'
  ).length;

  const baselinePlan = detail.plans[detail.plans.length - 1] ?? detail.activePlan;
  const results: EvaluationRun[] = [];

  runInTransaction(() => {
    for (const m of methods) {
      const rawPlan = runCuttingOptimiser({
        session: detail.session,
        scraps: detail.scraps,
        existingPanels: detail.panels,
        patterns,
        method: m.method,
        previousPlan: m.method === 'B0' ? baselinePlan : detail.activePlan,
      });

      const validation = validateCuttingPlan({
        session: detail.session,
        scraps: detail.scraps,
        existingPanels: detail.panels,
        patterns,
        plan: rawPlan,
      });

      const totalReq = Math.max(1, rawPlan.totalRequestedKits);
      const rate = Number(
        ((rawPlan.completeKitsRecovered / totalReq) * 100).toFixed(1)
      );

      const run: EvaluationRun = {
        id: `eval_${crypto.randomUUID().slice(0, 10)}`,
        sessionId,
        stateVersion: detail.session.stateVersion,
        method: m.method,
        methodLabel: m.label,
        solverStatus: rawPlan.solverStatus,
        completeKits: rawPlan.completeKitsRecovered,
        kitCompletionRatePct: rate,
        existingPanelsReused: rawPlan.reusedPanelIds.length,
        newFabricAreaMm2: rawPlan.totalNewAreaMm2,
        remainingUsableAreaMm2,
        damagedAreaMm2,
        additionalSeamLengthMm: rawPlan.totalAdditionalSeamMm,
        recoveryTimeMs: rawPlan.solveTimeMs,
        validationPassed: validation.valid,
        validationFailuresCount: validation.errors.length,
        unassignedInventoryCount,
        createdAt: new Date().toISOString(),
      };

      db.prepare(
        `INSERT INTO evaluation_runs (
          id, session_id, state_version, method, method_label, solver_status,
          complete_kits, kit_completion_rate_pct, existing_panels_reused, new_fabric_area_mm2,
          remaining_usable_area_mm2, damaged_area_mm2, additional_seam_length_mm,
          recovery_time_ms, validation_passed, validation_failures_count,
          unassigned_inventory_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        run.id,
        run.sessionId,
        run.stateVersion,
        run.method,
        run.methodLabel,
        run.solverStatus,
        run.completeKits,
        run.kitCompletionRatePct,
        run.existingPanelsReused,
        run.newFabricAreaMm2,
        run.remainingUsableAreaMm2,
        run.damagedAreaMm2,
        run.additionalSeamLengthMm,
        run.recoveryTimeMs,
        run.validationPassed ? 1 : 0,
        run.validationFailuresCount,
        run.unassignedInventoryCount,
        run.createdAt
      );

      results.push(run);
    }

    recordEvent(
      sessionId,
      'EVALUATION_BENCHMARK_RUN',
      detail.session.stateVersion,
      `Executed comparative evaluation (B0, B1, B2, B3) at state v${detail.session.stateVersion}`,
      { methods: methods.map((m) => m.method) }
    );
  });

  return results;
}

/**
 * Creates the Worked Recovery Demonstration Session matching Section 11 exact specification.
 * Clearly marked with isDemo = true.
 */
export function createWorkedRecoveryDemoSession(): SessionDetailResponse {
  const session = createSession({
    name: 'Worked Recovery Demo — Joined Tote Kit',
    operatorName: 'Demonstration Operator',
    orders: [{ patternId: 'K1', quantity: 1 }],
    drawstringCordCount: 0,
    solverParams: defaultSolverParams(),
    isDemo: true,
  });

  // Scrap S01: 800 x 470 mm Cotton Canvas.
  // Left/mid region holds B01 (280x330), H01 (80x400), H02 (80x400).
  // Right region (x: 495..797, y: 3..467) holds a whole 280x330 body initially,
  // and splits into Upper (300x195 mm) and Lower (300x195 mm) once hidden damage band is added.
  const scrap = addOrUpdateScrap({
    sessionId: session.id,
    scrapCode: 'S01',
    materialType: 'Undyed Cotton Canvas (280 gsm)',
    grainDirectionDeg: 0,
    rawImageUrl: '/src/assets/images/sample_cotton_offcut_1797584458122.jpg',
    rectifiedImageUrl: '/src/assets/images/sample_cotton_offcut_1797584458122.jpg',
    widthMm: 800,
    heightMm: 470,
    calibration: {
      points: [
        { px: 80, py: 70 },
        { px: 880, py: 70 },
        { px: 880, py: 540 },
        { px: 80, py: 540 },
      ],
      targetWidthMm: 800,
      targetHeightMm: 470,
      independentMeasuredMm: 800,
      independentActualMm: 798,
      errorPct: 0.25,
      confidence: 'High',
    },
    outerBoundary: [
      { x: 0, y: 0 },
      { x: 800, y: 0 },
      { x: 800, y: 470 },
      { x: 0, y: 470 },
    ],
    operatorConfirmed: true,
  });

  // Generate an explicit deterministic initial B0 plan on v1 containing B01, H01, H02, B02
  // so the operator can step through: View original layout -> Confirm first 3 cuts -> Introduce hidden damage -> Trigger recovery.
  const now = new Date().toISOString();
  const initialPlacements: CandidatePlacement[] = [
    {
      id: 'demo_pl_b01',
      scrapId: scrap.id,
      scrapCode: 'S01',
      componentIndex: 0,
      patternId: 'K1',
      roleId: 'k1_body',
      roleName: 'Tote Body Panel',
      panelCode: 'B01',
      xMm: 15,
      yMm: 20,
      widthMm: 280,
      heightMm: 330,
      rotationDeg: 0,
      areaMm2: 280 * 330,
      isSubpanel: false,
      joinSeamLengthMm: 0,
    },
    {
      id: 'demo_pl_h01',
      scrapId: scrap.id,
      scrapCode: 'S01',
      componentIndex: 0,
      patternId: 'K1',
      roleId: 'k1_handle',
      roleName: 'Tote Handle Strap',
      panelCode: 'H01',
      xMm: 305,
      yMm: 20,
      widthMm: 80,
      heightMm: 400,
      rotationDeg: 0,
      areaMm2: 80 * 400,
      isSubpanel: false,
      joinSeamLengthMm: 0,
    },
    {
      id: 'demo_pl_h02',
      scrapId: scrap.id,
      scrapCode: 'S01',
      componentIndex: 0,
      patternId: 'K1',
      roleId: 'k1_handle',
      roleName: 'Tote Handle Strap',
      panelCode: 'H02',
      xMm: 395,
      yMm: 20,
      widthMm: 80,
      heightMm: 400,
      rotationDeg: 0,
      areaMm2: 80 * 400,
      isSubpanel: false,
      joinSeamLengthMm: 0,
    },
    {
      id: 'demo_pl_b02',
      scrapId: scrap.id,
      scrapCode: 'S01',
      componentIndex: 0,
      patternId: 'K1',
      roleId: 'k1_body',
      roleName: 'Tote Body Panel',
      panelCode: 'B02',
      xMm: 495,
      yMm: 40,
      widthMm: 280,
      heightMm: 330,
      rotationDeg: 0,
      areaMm2: 280 * 330,
      isSubpanel: false,
      joinSeamLengthMm: 0,
    },
  ];

  const detailBeforePlan = getSessionDetail(session.id)!;
  const patterns = getPatterns();
  const initialPlanRaw: Omit<CuttingPlan, 'validationResult'> = {
    id: `plan_demo_${crypto.randomUUID().slice(0, 8)}`,
    sessionId: session.id,
    stateVersion: 1,
    method: 'B3',
    solverStatus: 'OPTIMAL',
    isStale: false,
    solveTimeMs: 4.2,
    completeKitsRecovered: 1,
    totalRequestedKits: 1,
    totalNewAreaMm2: 2 * (280 * 330) + 2 * (80 * 400),
    totalAdditionalSeamMm: 0,
    reusedPanelIds: [],
    reusedPanelCodes: [],
    placements: initialPlacements,
    kitAssignments: [
      {
        kitId: 'KIT-01',
        kitNumber: 1,
        patternId: 'K1',
        patternName: 'Simple Tote Bag',
        variantUsed: null,
        isComplete: true,
        roles: [
          {
            roleId: 'k1_body',
            roleName: 'Tote Body Panel',
            requiredCount: 2,
            fulfilledCount: 2,
            assignments: [
              {
                sourceType: 'new_cut',
                panelIds: [],
                panelCodes: ['B01'],
                placementIds: ['demo_pl_b01'],
              },
              {
                sourceType: 'new_cut',
                panelIds: [],
                panelCodes: ['B02'],
                placementIds: ['demo_pl_b02'],
              },
            ],
          },
          {
            roleId: 'k1_handle',
            roleName: 'Tote Handle Strap',
            requiredCount: 2,
            fulfilledCount: 2,
            assignments: [
              {
                sourceType: 'new_cut',
                panelIds: [],
                panelCodes: ['H01'],
                placementIds: ['demo_pl_h01'],
              },
              {
                sourceType: 'new_cut',
                panelIds: [],
                panelCodes: ['H02'],
                placementIds: ['demo_pl_h02'],
              },
            ],
          },
        ],
      },
    ],
    explanation: [
      'Initial layout generated for 1 Simple Tote Bag (K1) on S01 (800 × 470 mm): places two whole body panels (B01, B02) and two handle straps (H01, H02) with zero additional joining seams.',
    ],
    createdAt: now,
  };

  const validation = validateCuttingPlan({
    session: detailBeforePlan.session,
    scraps: detailBeforePlan.scraps,
    existingPanels: detailBeforePlan.panels,
    patterns,
    plan: initialPlanRaw,
  });

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO cutting_plans (
        id, session_id, state_version, method, solver_status, is_stale, solve_time_ms,
        complete_kits_recovered, total_requested_kits, total_new_area_mm2, total_additional_seam_mm,
        reused_panel_ids_json, reused_panel_codes_json, placements_json, kit_assignments_json,
        explanation_json, validation_result_json, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      initialPlanRaw.id,
      initialPlanRaw.sessionId,
      initialPlanRaw.stateVersion,
      initialPlanRaw.method,
      initialPlanRaw.solverStatus,
      initialPlanRaw.solveTimeMs,
      initialPlanRaw.completeKitsRecovered,
      initialPlanRaw.totalRequestedKits,
      initialPlanRaw.totalNewAreaMm2,
      initialPlanRaw.totalAdditionalSeamMm,
      JSON.stringify(initialPlanRaw.reusedPanelIds),
      JSON.stringify(initialPlanRaw.reusedPanelCodes),
      JSON.stringify(initialPlanRaw.placements),
      JSON.stringify(initialPlanRaw.kitAssignments),
      JSON.stringify(initialPlanRaw.explanation),
      JSON.stringify(validation),
      now
    );

    db.prepare(`UPDATE sessions SET status = 'Optimised', updated_at = ? WHERE id = ?`).run(
      now,
      session.id
    );

    recordEvent(
      session.id,
      'PLAN_GENERATED',
      1,
      'Generated initial K1 tote layout (B01, H01, H02, B02) for Worked Recovery Demonstration',
      { planId: initialPlanRaw.id }
    );
  });

  return getSessionDetail(session.id)!;
}

export function getDashboardSummary(): DashboardSummary {
  const sessions = listSessions();
  const activeStatuses = new Set(['Draft', 'Calibrated', 'Optimised', 'Cutting', 'Damaged', 'Recovered']);
  const activeSessions = sessions.filter((s) => activeStatuses.has(s.status)).length;

  let totalProcessedMm2 = 0;
  let totalReusedMm2 = 0;
  let totalKitsRecovered = 0;
  let availableCutPanels = 0;
  let materialAwaitingAllocationMm2 = 0;

  const utilizationBySession: DashboardSummary['utilizationBySession'] = [];
  const kitsByDayMap = new Map<string, number>();
  const recentSessions: DashboardSummary['recentSessions'] = [];

  for (const s of sessions) {
    const detail = getSessionDetail(s.id);
    if (!detail) continue;

    const sessionRawMm2 = detail.scraps.reduce((acc, sc) => acc + sc.rawAreaMm2, 0);
    const sessionResidualMm2 = detail.scraps.reduce(
      (acc, sc) => acc + (sc.residualAreaMm2 ?? 0),
      0
    );
    const sessionCutMm2 = detail.scraps.reduce(
      (acc, sc) => acc + sc.confirmedCuts.reduce((cAcc, c) => cAcc + c.areaMm2, 0),
      0
    );
    const sessionDamagedMm2 = detail.scraps.reduce(
      (acc, sc) => acc + sc.defects.reduce((dAcc, d) => dAcc + d.areaMm2, 0),
      0
    );

    totalProcessedMm2 += sessionRawMm2;
    totalReusedMm2 += sessionCutMm2;
    materialAwaitingAllocationMm2 += sessionResidualMm2;

    const sessionUnassigned = detail.panels.filter(
      (p) => p.condition === 'Usable' && p.status === 'Cut - Unassigned'
    ).length;
    availableCutPanels += sessionUnassigned;

    const kitsRecovered = detail.activePlan?.completeKitsRecovered ?? 0;
    const totalKitsOrdered = s.orders.reduce((acc, o) => acc + o.quantity, 0);
    totalKitsRecovered += kitsRecovered;

    const dateKey = s.updatedAt.slice(0, 10);
    kitsByDayMap.set(dateKey, (kitsByDayMap.get(dateKey) ?? 0) + kitsRecovered);

    utilizationBySession.push({
      name: s.name.length > 20 ? `${s.name.slice(0, 18)}…` : s.name,
      usableM2: Number((sessionResidualMm2 / 1_000_000).toFixed(3)),
      reusedM2: Number((sessionCutMm2 / 1_000_000).toFixed(3)),
      damagedM2: Number((sessionDamagedMm2 / 1_000_000).toFixed(3)),
    });

    recentSessions.push({
      id: s.id,
      name: s.name,
      operatorName: s.operatorName,
      status: s.status,
      stateVersion: s.stateVersion,
      isDemo: s.isDemo,
      kitsRecovered,
      totalKitsOrdered,
      scrapCount: detail.scraps.length,
      updatedAt: s.updatedAt,
    });
  }

  const allPanels = (
    db.prepare('SELECT status, COUNT(*) as cnt FROM physical_panels GROUP BY status').all() as {
      status: string;
      cnt: number;
    }[]
  ).map((r) => ({ status: r.status, count: Number(r.cnt) }));

  const recentDamageEvents: DamageEvent[] = (
    db.prepare('SELECT * FROM damage_events ORDER BY created_at DESC LIMIT 6').all() as Record<
      string,
      unknown
    >[]
  ).map((r) => ({
    id: String(r.id),
    sessionId: String(r.session_id),
    scrapId: String(r.scrap_id),
    scrapCode: String(r.scrap_code),
    defectId: String(r.defect_id),
    description: String(r.description),
    damagedAreaMm2: Number(r.damaged_area_mm2),
    invalidatedPlacementIds: JSON.parse(String(r.invalidated_placement_ids_json)),
    previousStateVersion: Number(r.previous_state_version),
    newStateVersion: Number(r.new_state_version),
    createdAt: String(r.created_at),
  }));

  const recentRecoveryPlans = (
    db
      .prepare(
        `SELECT cp.id, cp.session_id, s.name as session_name, cp.method, cp.complete_kits_recovered,
                cp.reused_panel_ids_json, cp.solve_time_ms, cp.created_at
         FROM cutting_plans cp
         JOIN sessions s ON s.id = cp.session_id
         ORDER BY cp.created_at DESC LIMIT 6`
      )
      .all() as Record<string, unknown>[]
  ).map((r) => ({
    planId: String(r.id),
    sessionId: String(r.session_id),
    sessionName: String(r.session_name),
    method: String(r.method) as OptimisationMethod,
    kitsRecovered: Number(r.complete_kits_recovered),
    reusedPanels: (JSON.parse(String(r.reused_panel_ids_json)) as string[]).length,
    solveTimeMs: Number(r.solve_time_ms),
    createdAt: String(r.created_at),
  }));

  return {
    totalSessions: sessions.length,
    activeSessions,
    totalFabricProcessedM2: Number((totalProcessedMm2 / 1_000_000).toFixed(3)),
    totalFabricReusedM2: Number((totalReusedMm2 / 1_000_000).toFixed(3)),
    totalKitsRecovered,
    availableCutPanels,
    materialAwaitingAllocationM2: Number((materialAwaitingAllocationMm2 / 1_000_000).toFixed(3)),
    recentSessions: recentSessions.slice(0, 8),
    utilizationBySession: utilizationBySession.slice(0, 6),
    kitsOverTime: Array.from(kitsByDayMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, kits]) => ({ date, kits })),
    panelInventoryBreakdown: allPanels,
    recentDamageEvents,
    recentRecoveryPlans,
  };
}
