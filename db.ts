import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  CuttingSession,
  PatternDefinition,
  SolverParameters,
  DEFAULT_SOLVER_PARAMS,
} from '../src/shared/types.ts';

const DB_PATH = path.resolve(process.cwd(), 'clothyield.db');

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS operators (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Workshop Operator',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      operator_name TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Draft',
      state_version INTEGER NOT NULL DEFAULT 1,
      orders_json TEXT NOT NULL,
      external_supplies_json TEXT NOT NULL,
      solver_params_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scraps (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      scrap_code TEXT NOT NULL,
      material_type TEXT NOT NULL,
      grain_direction_deg INTEGER NOT NULL DEFAULT 0,
      raw_image_url TEXT NOT NULL,
      rectified_image_url TEXT NOT NULL,
      width_mm REAL NOT NULL,
      height_mm REAL NOT NULL,
      calibration_json TEXT,
      outer_boundary_json TEXT NOT NULL,
      raw_area_mm2 REAL NOT NULL,
      operator_confirmed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS defects (
      id TEXT PRIMARY KEY,
      scrap_id TEXT NOT NULL REFERENCES scraps(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      polygon_json TEXT NOT NULL,
      area_mm2 REAL NOT NULL,
      source TEXT NOT NULL DEFAULT 'initial',
      state_version INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pattern_definitions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      material_requirement TEXT NOT NULL,
      sewing_instructions_json TEXT NOT NULL,
      roles_json TEXT NOT NULL,
      estimated_area_mm2 REAL NOT NULL,
      is_built_in INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pattern_variants (
      id TEXT PRIMARY KEY,
      pattern_id TEXT NOT NULL REFERENCES pattern_definitions(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      replaces_role_id TEXT NOT NULL,
      subpanel_count INTEGER NOT NULL,
      subpanel_width_mm REAL NOT NULL,
      subpanel_height_mm REAL NOT NULL,
      joining_allowance_mm REAL NOT NULL,
      max_joins_per_kit INTEGER NOT NULL,
      additional_seam_length_mm REAL NOT NULL,
      assembled_width_mm REAL NOT NULL,
      assembled_height_mm REAL NOT NULL,
      subpanel_prefix TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS confirmed_cuts (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      scrap_id TEXT NOT NULL REFERENCES scraps(id) ON DELETE CASCADE,
      panel_id TEXT NOT NULL,
      panel_code TEXT NOT NULL,
      role_id TEXT NOT NULL,
      role_name TEXT NOT NULL,
      x_mm REAL NOT NULL,
      y_mm REAL NOT NULL,
      width_mm REAL NOT NULL,
      height_mm REAL NOT NULL,
      rotation_deg INTEGER NOT NULL,
      area_mm2 REAL NOT NULL,
      state_version INTEGER NOT NULL,
      confirmed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS physical_panels (
      id TEXT PRIMARY KEY,
      panel_code TEXT NOT NULL,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      scrap_id TEXT NOT NULL REFERENCES scraps(id) ON DELETE CASCADE,
      scrap_code TEXT NOT NULL,
      pattern_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      role_name TEXT NOT NULL,
      width_mm REAL NOT NULL,
      height_mm REAL NOT NULL,
      material_type TEXT NOT NULL,
      condition TEXT NOT NULL DEFAULT 'Usable',
      status TEXT NOT NULL DEFAULT 'Cut - Unassigned',
      assigned_kit_id TEXT,
      confirmed_cut_id TEXT NOT NULL,
      is_subpanel INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(session_id, panel_code)
    );

    CREATE TABLE IF NOT EXISTS cutting_plans (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      state_version INTEGER NOT NULL,
      method TEXT NOT NULL,
      solver_status TEXT NOT NULL,
      is_stale INTEGER NOT NULL DEFAULT 0,
      solve_time_ms REAL NOT NULL,
      complete_kits_recovered INTEGER NOT NULL,
      total_requested_kits INTEGER NOT NULL,
      total_new_area_mm2 REAL NOT NULL,
      total_additional_seam_mm REAL NOT NULL,
      reused_panel_ids_json TEXT NOT NULL,
      reused_panel_codes_json TEXT NOT NULL,
      placements_json TEXT NOT NULL,
      kit_assignments_json TEXT NOT NULL,
      explanation_json TEXT NOT NULL,
      validation_result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS panel_assignments (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      panel_id TEXT NOT NULL REFERENCES physical_panels(id) ON DELETE CASCADE,
      kit_id TEXT NOT NULL,
      pattern_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      locked_stitched INTEGER NOT NULL DEFAULT 0,
      assigned_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS damage_events (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      scrap_id TEXT NOT NULL REFERENCES scraps(id) ON DELETE CASCADE,
      scrap_code TEXT NOT NULL,
      defect_id TEXT NOT NULL,
      description TEXT NOT NULL,
      damaged_area_mm2 REAL NOT NULL,
      invalidated_placement_ids_json TEXT NOT NULL,
      previous_state_version INTEGER NOT NULL,
      new_state_version INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS event_history (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      state_version INTEGER NOT NULL,
      summary TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS evaluation_runs (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      state_version INTEGER NOT NULL,
      method TEXT NOT NULL,
      method_label TEXT NOT NULL,
      solver_status TEXT NOT NULL,
      complete_kits INTEGER NOT NULL,
      kit_completion_rate_pct REAL NOT NULL,
      existing_panels_reused INTEGER NOT NULL,
      new_fabric_area_mm2 REAL NOT NULL,
      remaining_usable_area_mm2 REAL NOT NULL,
      damaged_area_mm2 REAL NOT NULL,
      additional_seam_length_mm REAL NOT NULL,
      recovery_time_ms REAL NOT NULL,
      validation_passed INTEGER NOT NULL,
      validation_failures_count INTEGER NOT NULL,
      unassigned_inventory_count INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );
  `);

  seedBuiltInPatterns();
  seedDefaultOperatorAndSettings();
}

function seedDefaultOperatorAndSettings(): void {
  const existingOp = db.prepare('SELECT id FROM operators LIMIT 1').get();
  if (!existingOp) {
    db.prepare(
      'INSERT INTO operators (id, name, role, created_at) VALUES (?, ?, ?, ?)'
    ).run('op_default', 'Workshop Lead', 'Master Cutter', new Date().toISOString());
  }

  const existingBackend = db
    .prepare('SELECT key FROM app_settings WHERE key = ?')
    .get('python_backend_url');
  if (!existingBackend) {
    db.prepare('INSERT INTO app_settings (key, value_json) VALUES (?, ?)').run(
      'python_backend_url',
      JSON.stringify('http://127.0.0.1:8000')
    );
  }
}

function seedBuiltInPatterns(): void {
  const now = new Date().toISOString();

  const k1Exists = db
    .prepare('SELECT id FROM pattern_definitions WHERE id = ?')
    .get('K1');
  if (!k1Exists) {
    const k1Roles = [
      {
        roleId: 'k1_body',
        name: 'Tote Body Panel',
        shortPrefix: 'B',
        quantityPerKit: 2,
        cutWidthMm: 280,
        cutHeightMm: 330,
        finishedWidthMm: 260,
        finishedHeightMm: 300,
        seamAllowanceMm: 10,
        hemAllowanceMm: 20,
        grainAxis: 'vertical',
        approvedRotations: [0, 180],
        isExternalSupply: false,
      },
      {
        roleId: 'k1_handle',
        name: 'Tote Handle Strap',
        shortPrefix: 'H',
        quantityPerKit: 2,
        cutWidthMm: 80,
        cutHeightMm: 400,
        finishedWidthMm: 30,
        finishedHeightMm: 380,
        seamAllowanceMm: 10,
        hemAllowanceMm: 10,
        grainAxis: 'vertical',
        approvedRotations: [0, 180],
        isExternalSupply: false,
      },
    ];

    const k1Instructions = [
      'Cut 2 Tote Body Panels (280 × 330 mm) along the fabric grain (0° or 180°). If using an approved joined body replacement, join two 280 × 175 mm subpanels along the 280 mm seam with 10 mm allowance on each edge (assembled height = 175 + 175 - 10 - 10 = 330 mm).',
      'Cut 2 Tote Handle Straps (80 × 400 mm). Fold lengthwise twice to enclose raw edges at 30 mm finished width and topstitch both edges.',
      'Stitch front and back body panels right-sides together along sides and bottom with 10 mm seam allowance.',
      'Turn top hem down 20 mm, insert handle ends 20 mm into top hem spaced 70 mm from side seams, and bar-tack securely.',
    ];

    const k1Area = 2 * (280 * 330) + 2 * (80 * 400); // 184,800 + 64,000 = 248,800 mm²

    db.prepare(
      `INSERT INTO pattern_definitions
      (id, code, name, description, material_requirement, sewing_instructions_json, roles_json, estimated_area_mm2, is_built_in, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      'K1',
      'K1',
      'Simple Tote Bag',
      'Standard two-panel reusable workshop tote bag with dual folded webbing handles and optional joined-body recovery variant.',
      'Medium-weight woven cotton canvas, denim, or linen (180–340 gsm)',
      JSON.stringify(k1Instructions),
      JSON.stringify(k1Roles),
      k1Area,
      now
    );

    db.prepare(
      `INSERT INTO pattern_variants
      (id, pattern_id, name, replaces_role_id, subpanel_count, subpanel_width_mm, subpanel_height_mm, joining_allowance_mm, max_joins_per_kit, additional_seam_length_mm, assembled_width_mm, assembled_height_mm, subpanel_prefix)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'V_JOINED',
      'K1',
      'Joined-Body Subpanel Variant',
      'k1_body',
      2,
      280,
      175,
      10,
      1,
      280,
      280,
      330,
      'P'
    );
  }

  const k2Exists = db
    .prepare('SELECT id FROM pattern_definitions WHERE id = ?')
    .get('K2');
  if (!k2Exists) {
    const k2Roles = [
      {
        roleId: 'k2_body',
        name: 'Pouch Body Panel',
        shortPrefix: 'D',
        quantityPerKit: 2,
        cutWidthMm: 220,
        cutHeightMm: 280,
        finishedWidthMm: 200,
        finishedHeightMm: 245,
        seamAllowanceMm: 10,
        hemAllowanceMm: 25,
        grainAxis: 'vertical',
        approvedRotations: [0, 180],
        isExternalSupply: false,
      },
      {
        roleId: 'k2_cord',
        name: 'External Drawstring Cord',
        shortPrefix: 'C',
        quantityPerKit: 1,
        cutWidthMm: 0,
        cutHeightMm: 0,
        finishedWidthMm: 6,
        finishedHeightMm: 650,
        seamAllowanceMm: 0,
        hemAllowanceMm: 0,
        grainAxis: 'any',
        approvedRotations: [0],
        isExternalSupply: true,
        externalSupplyName: '650 mm braided cotton drawstring cord',
      },
    ];

    const k2Instructions = [
      'Cut 2 Pouch Body Panels (220 × 280 mm) aligned to the fabric grain.',
      'Stitch side and bottom seams with 10 mm seam allowance, leaving the top 35 mm unstitched on one side for the cord casing.',
      'Fold top edge 10 mm then 25 mm to form the drawstring channel and topstitch.',
      'Thread 1 external 650 mm drawstring cord through the casing (recorded as external supply, not cut from scrap fabric).',
    ];

    const k2Area = 2 * (220 * 280); // 123,200 mm²

    db.prepare(
      `INSERT INTO pattern_definitions
      (id, code, name, description, material_requirement, sewing_instructions_json, roles_json, estimated_area_mm2, is_built_in, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      'K2',
      'K2',
      'Drawstring Pouch',
      'Compact utility drawstring pouch constructed from two rectangular fabric body panels and one externally supplied cord.',
      'Light-to-medium cotton poplin, linen, or chambray (120–240 gsm)',
      JSON.stringify(k2Instructions),
      JSON.stringify(k2Roles),
      k2Area,
      now
    );
  }
}

export function getPatterns(): PatternDefinition[] {
  const rows = db
    .prepare('SELECT * FROM pattern_definitions ORDER BY is_built_in DESC, code ASC')
    .all() as Record<string, unknown>[];

  const variantRows = db
    .prepare('SELECT * FROM pattern_variants')
    .all() as Record<string, unknown>[];

  return rows.map((row) => ({
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    description: String(row.description),
    materialRequirement: String(row.material_requirement),
    sewingInstructions: JSON.parse(String(row.sewing_instructions_json)),
    roles: JSON.parse(String(row.roles_json)),
    variants: variantRows
      .filter((v) => String(v.pattern_id) === String(row.id))
      .map((v) => ({
        variantId: String(v.id),
        name: String(v.name),
        replacesRoleId: String(v.replaces_role_id),
        subpanelCount: Number(v.subpanel_count),
        subpanelWidthMm: Number(v.subpanel_width_mm),
        subpanelHeightMm: Number(v.subpanel_height_mm),
        joiningAllowanceMm: Number(v.joining_allowance_mm),
        maxJoinsPerKit: Number(v.max_joins_per_kit),
        additionalSeamLengthMm: Number(v.additional_seam_length_mm),
        assembledWidthMm: Number(v.assembled_width_mm),
        assembledHeightMm: Number(v.assembled_height_mm),
        subpanelPrefix: String(v.subpanel_prefix),
      })),
    estimatedAreaMm2: Number(row.estimated_area_mm2),
    isBuiltIn: Boolean(row.is_built_in),
    createdAt: String(row.created_at),
  }));
}

export function recordEvent(
  sessionId: string,
  eventType: string,
  stateVersion: number,
  summary: string,
  payload: Record<string, unknown>
): void {
  const id = `evt_${crypto.randomUUID().slice(0, 12)}`;
  db.prepare(
    `INSERT INTO event_history (id, session_id, event_type, state_version, summary, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    sessionId,
    eventType,
    stateVersion,
    summary,
    JSON.stringify(payload),
    new Date().toISOString()
  );
}

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function defaultSolverParams(): SolverParameters {
  return {
    gridResolutionMm: 5,
    boundaryUncertaintyMm: 3,
    defectExclusionMarginMm: 5,
    intercutClearanceMm: 2,
    approvedRotations: [0, 180],
  };
}
