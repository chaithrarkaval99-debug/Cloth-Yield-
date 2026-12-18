import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  db,
  getPatterns,
  initDatabase,
  recordEvent,
  runInTransaction,
} from './server/db.ts';
import {
  addDefectToScrap,
  addOrUpdateScrap,
  confirmPhysicalCut,
  createSession,
  createWorkedRecoveryDemoSession,
  deleteDefectFromScrap,
  generateAndSavePlan,
  getDashboardSummary,
  getSessionDetail,
  listSessions,
  runMethodComparisonEvaluation,
  updatePanelState,
} from './server/sessionService.ts';
import { computeHomographyMatrix } from './server/geometry.ts';
import { validateCuttingPlan } from './server/validator.ts';
import type { OptimisationMethod, SolverParameters } from './src/shared/types.ts';

initDatabase();

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png'].includes(ext) ? ext : '.png';
    cb(null, `scrap_${Date.now()}_${crypto.randomUUID().slice(0, 8)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB
  fileFilter: (_req, file, cb) => {
    const ok = ['image/jpeg', 'image/jpg', 'image/png'].includes(file.mimetype);
    if (!ok) {
      cb(new Error('Only JPG, JPEG, and PNG images are accepted.'));
    } else {
      cb(null, true);
    }
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // Serve uploaded scrap photographs safely
  app.use('/uploads', express.static(UPLOADS_DIR));

  // Health & runtime status
  app.get('/api/health', (_req, res) => {
    const settingRow = db
      .prepare('SELECT value_json FROM app_settings WHERE key = ?')
      .get('python_backend_url') as { value_json: string } | undefined;
    res.json({
      ok: true,
      engine: 'node-sqlite-exact-solver',
      pythonBackendUrl: settingRow ? JSON.parse(settingRow.value_json) : 'http://127.0.0.1:8000',
    });
  });

  // Dashboard metrics (computed strictly from SQLite records)
  app.get('/api/dashboard', (_req, res) => {
    try {
      res.json(getDashboardSummary());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Pattern Library
  app.get('/api/patterns', (_req, res) => {
    res.json(getPatterns());
  });

  app.post('/api/patterns', (req, res) => {
    try {
      const { code, name, description, materialRequirement, sewingInstructions, roles, variant } =
        req.body;
      if (!code || !name || !Array.isArray(roles) || roles.length === 0) {
        return res.status(400).json({ error: 'Pattern code, name, and at least one role are required.' });
      }
      const id = String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!id) return res.status(400).json({ error: 'Invalid pattern code.' });

      const area = roles.reduce(
        (sum: number, r: { isExternalSupply?: boolean; quantityPerKit: number; cutWidthMm: number; cutHeightMm: number }) =>
          r.isExternalSupply ? sum : sum + r.quantityPerKit * r.cutWidthMm * r.cutHeightMm,
        0
      );

      runInTransaction(() => {
        db.prepare(
          `INSERT INTO pattern_definitions (id, code, name, description, material_requirement, sewing_instructions_json, roles_json, estimated_area_mm2, is_built_in, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
        ).run(
          id,
          id,
          String(name),
          String(description || ''),
          String(materialRequirement || 'Medium-weight woven fabric'),
          JSON.stringify(sewingInstructions || []),
          JSON.stringify(roles),
          area,
          new Date().toISOString()
        );

        if (variant && variant.replacesRoleId) {
          db.prepare(
            `INSERT INTO pattern_variants (id, pattern_id, name, replaces_role_id, subpanel_count, subpanel_width_mm, subpanel_height_mm, joining_allowance_mm, max_joins_per_kit, additional_seam_length_mm, assembled_width_mm, assembled_height_mm, subpanel_prefix)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            `${id}_JOINED`,
            id,
            String(variant.name || 'Joined Subpanel Variant'),
            String(variant.replacesRoleId),
            Number(variant.subpanelCount || 2),
            Number(variant.subpanelWidthMm),
            Number(variant.subpanelHeightMm),
            Number(variant.joiningAllowanceMm || 10),
            Number(variant.maxJoinsPerKit || 1),
            Number(variant.additionalSeamLengthMm || variant.subpanelWidthMm),
            Number(variant.assembledWidthMm || variant.subpanelWidthMm),
            Number(
              variant.subpanelHeightMm * (variant.subpanelCount || 2) -
                2 * (variant.joiningAllowanceMm || 10)
            ),
            String(variant.subpanelPrefix || 'P')
          );
        }
      });

      res.status(201).json(getPatterns().find((p) => p.id === id));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Upload fabric scrap image (multipart JPG/PNG)
  app.post('/api/upload-image', upload.single('image'), (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }
    const imageUrl = `/uploads/${path.basename(req.file.path)}`;
    res.json({ imageUrl, originalName: req.file.originalname, sizeBytes: req.file.size });
  });

  // Save rectified image data URL safely inside uploads/
  app.post('/api/save-rectified-image', (req, res) => {
    try {
      const { dataUrl } = req.body as { dataUrl?: string };
      if (!dataUrl || !dataUrl.startsWith('data:image/')) {
        return res.status(400).json({ error: 'Valid image data URL is required.' });
      }
      const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ error: 'Unsupported image format.' });
      }
      const ext = match[1] === 'png' ? 'png' : 'jpg';
      const filename = `rectified_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
      const targetPath = path.resolve(UPLOADS_DIR, filename);
      if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid upload path.' });
      }
      fs.writeFileSync(targetPath, Buffer.from(match[2], 'base64'));
      res.json({ imageUrl: `/uploads/${filename}` });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Perspective Homography endpoint
  app.post('/api/geometry/homography', (req, res) => {
    try {
      const { points, targetWidthMm, targetHeightMm } = req.body;
      const dst = [
        { x: 0, y: 0 },
        { x: Number(targetWidthMm), y: 0 },
        { x: Number(targetWidthMm), y: Number(targetHeightMm) },
        { x: 0, y: Number(targetHeightMm) },
      ];
      const matrix = computeHomographyMatrix(points, dst);
      res.json({ matrix });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Sessions CRUD
  app.get('/api/sessions', (_req, res) => {
    res.json(listSessions());
  });

  app.post('/api/sessions', (req, res) => {
    try {
      const { name, operatorName, orders, drawstringCordCount, solverParams } = req.body;
      const session = createSession({
        name: String(name || 'New Cutting Session'),
        operatorName: String(operatorName || 'Workshop Lead'),
        orders: Array.isArray(orders) ? orders : [{ patternId: 'K1', quantity: 1 }],
        drawstringCordCount: Number(drawstringCordCount ?? 0),
        solverParams,
      });
      res.status(201).json(getSessionDetail(session.id));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Worked Recovery Demonstration Session
  app.post('/api/sessions/demo-worked-recovery', (_req, res) => {
    try {
      const detail = createWorkedRecoveryDemoSession();
      res.status(201).json(detail);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/sessions/:id', (req, res) => {
    const detail = getSessionDetail(req.params.id);
    if (!detail) return res.status(404).json({ error: 'Session not found.' });
    res.json(detail);
  });

  app.delete('/api/sessions/:id', (req, res) => {
    const info = db.prepare('DELETE FROM sessions WHERE id = ?').run(req.params.id);
    if (info.changes === 0) return res.status(404).json({ error: 'Session not found.' });
    res.json({ deleted: true });
  });

  app.patch('/api/sessions/:id/params', (req, res) => {
    try {
      const detail = getSessionDetail(req.params.id);
      if (!detail) return res.status(404).json({ error: 'Session not found.' });
      const { orders, drawstringCordCount, solverParams } = req.body as {
        orders?: { patternId: string; quantity: number }[];
        drawstringCordCount?: number;
        solverParams?: Partial<SolverParameters>;
      };
      const mergedParams = { ...detail.session.solverParams, ...(solverParams ?? {}) };
      const nextOrders = orders ?? detail.session.orders;
      const nextSupplies = {
        drawstringCordCount:
          drawstringCordCount !== undefined
            ? Math.max(0, Number(drawstringCordCount))
            : detail.session.externalSupplies.drawstringCordCount,
      };
      const now = new Date().toISOString();
      runInTransaction(() => {
        db.prepare(
          `UPDATE sessions SET orders_json = ?, external_supplies_json = ?, solver_params_json = ?, updated_at = ? WHERE id = ?`
        ).run(
          JSON.stringify(nextOrders),
          JSON.stringify(nextSupplies),
          JSON.stringify(mergedParams),
          now,
          req.params.id
        );
        db.prepare('UPDATE cutting_plans SET is_stale = 1 WHERE session_id = ?').run(
          req.params.id
        );
        recordEvent(
          req.params.id,
          'PARAMETERS_UPDATED',
          detail.session.stateVersion,
          'Updated session order quantities or solver geometric parameters',
          { orders: nextOrders, solverParams: mergedParams }
        );
      });
      res.json(getSessionDetail(req.params.id));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Add/Update Scrap
  app.post('/api/sessions/:id/scraps', (req, res) => {
    try {
      const scrap = addOrUpdateScrap({
        sessionId: req.params.id,
        ...req.body,
      });
      res.status(201).json(scrap);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Add defect or hidden damage event
  app.post('/api/sessions/:id/scraps/:scrapId/defects', (req, res) => {
    try {
      const { label, description, polygon, source } = req.body;
      const result = addDefectToScrap({
        sessionId: req.params.id,
        scrapId: req.params.scrapId,
        label: String(label || 'Defect'),
        description: String(description || ''),
        polygon,
        source: source === 'hidden_damage' ? 'hidden_damage' : 'initial',
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/sessions/:id/defects/:defectId', (req, res) => {
    try {
      deleteDefectFromScrap(req.params.id, req.params.defectId);
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Run Cutting Optimiser / Recovery Engine
  app.post('/api/sessions/:id/optimise', (req, res) => {
    try {
      const method = (req.body?.method || 'B3') as OptimisationMethod;
      const plan = generateAndSavePlan(req.params.id, method);
      res.json(plan);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Clear draft unexecuted plan
  app.post('/api/sessions/:id/clear-draft', (req, res) => {
    try {
      db.prepare('UPDATE cutting_plans SET is_stale = 1 WHERE session_id = ?').run(
        req.params.id
      );
      res.json(getSessionDetail(req.params.id));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Independent Validation check
  app.post('/api/sessions/:id/plans/:planId/validate', (req, res) => {
    try {
      const detail = getSessionDetail(req.params.id);
      if (!detail) return res.status(404).json({ error: 'Session not found.' });
      const plan = detail.plans.find((p) => p.id === req.params.planId);
      if (!plan) return res.status(404).json({ error: 'Plan not found.' });

      const validationResult = validateCuttingPlan({
        session: detail.session,
        scraps: detail.scraps,
        existingPanels: detail.panels,
        patterns: getPatterns(),
        plan,
      });

      db.prepare('UPDATE cutting_plans SET validation_result_json = ? WHERE id = ?').run(
        JSON.stringify(validationResult),
        plan.id
      );

      res.json(validationResult);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Confirm Actual Physical Cut (atomic transaction)
  app.post('/api/sessions/:id/confirm-cut', (req, res) => {
    try {
      const { planId, placementId } = req.body;
      const result = confirmPhysicalCut({
        sessionId: req.params.id,
        planId,
        placementId,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Physical Panel Inventory state actions
  app.post('/api/sessions/:id/panels/:panelId/action', (req, res) => {
    try {
      const { action, kitId } = req.body;
      const panel = updatePanelState({
        sessionId: req.params.id,
        panelId: req.params.panelId,
        action,
        kitId,
      });
      res.json(panel);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Global physical panels inventory across all sessions
  app.get('/api/inventory', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT pp.*, s.name as session_name
         FROM physical_panels pp
         JOIN sessions s ON s.id = pp.session_id
         ORDER BY pp.created_at DESC`
      )
      .all() as Record<string, unknown>[];

    res.json(
      rows.map((r) => ({
        id: String(r.id),
        panelCode: String(r.panel_code),
        sessionId: String(r.session_id),
        sessionName: String(r.session_name),
        scrapId: String(r.scrap_id),
        scrapCode: String(r.scrap_code),
        patternId: String(r.pattern_id),
        roleId: String(r.role_id),
        roleName: String(r.role_name),
        widthMm: Number(r.width_mm),
        heightMm: Number(r.height_mm),
        materialType: String(r.material_type),
        condition: String(r.condition),
        status: String(r.status),
        assignedKitId: r.assigned_kit_id ? String(r.assigned_kit_id) : null,
        confirmedCutId: String(r.confirmed_cut_id),
        isSubpanel: Boolean(r.is_subpanel),
        createdAt: String(r.created_at),
      }))
    );
  });

  // Comparative Evaluation (B0, B1, B2, B3)
  app.post('/api/sessions/:id/evaluate', (req, res) => {
    try {
      const runs = runMethodComparisonEvaluation(req.params.id);
      res.json(runs);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Event Replay reconstruction
  app.get('/api/sessions/:id/replay', (req, res) => {
    const detail = getSessionDetail(req.params.id);
    if (!detail) return res.status(404).json({ error: 'Session not found.' });

    // Reconstruct timeline snapshots from immutable event log
    let currentVer = 1;
    let scrapsCount = 0;
    let defectsCount = 0;
    let confirmedCutsCount = 0;
    let damageEventsCount = 0;
    const steps = detail.eventHistory.map((evt) => {
      currentVer = evt.stateVersion;
      if (evt.eventType === 'SCRAP_ADDED') scrapsCount++;
      if (evt.eventType === 'DEFECT_ADDED' || evt.eventType === 'DAMAGE_EVENT_RECORDED')
        defectsCount++;
      if (evt.eventType === 'CUT_CONFIRMED') confirmedCutsCount++;
      if (evt.eventType === 'DAMAGE_EVENT_RECORDED') damageEventsCount++;
      return {
        seq: evt.seq,
        eventType: evt.eventType,
        stateVersion: evt.stateVersion,
        summary: evt.summary,
        createdAt: evt.createdAt,
        reconstructedTotals: {
          stateVersion: currentVer,
          scrapsCount,
          defectsCount,
          confirmedCutsCount,
          damageEventsCount,
        },
      };
    });

    res.json({
      sessionId: detail.session.id,
      finalStateVersion: detail.session.stateVersion,
      verifiedParity: currentVer === detail.session.stateVersion,
      steps,
    });
  });

  // Settings
  app.get('/api/settings', (_req, res) => {
    const rows = db.prepare('SELECT * FROM app_settings').all() as {
      key: string;
      value_json: string;
    }[];
    const obj: Record<string, unknown> = {};
    for (const r of rows) obj[r.key] = JSON.parse(r.value_json);
    res.json(obj);
  });

  app.post('/api/settings', (req, res) => {
    const { pythonBackendUrl } = req.body;
    if (typeof pythonBackendUrl === 'string') {
      db.prepare(
        'INSERT INTO app_settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json'
      ).run('python_backend_url', JSON.stringify(pythonBackendUrl));
    }
    res.json({ saved: true });
  });

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ClothYield server listening on http://localhost:${PORT}`);
  });
}

startServer();
