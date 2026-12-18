import type {
  CuttingPlan,
  CuttingSession,
  FabricScrap,
  PatternDefinition,
  PhysicalPanel,
  ValidationIssue,
  ValidationResult,
} from '../src/shared/types.ts';
import {
  computeResidualComponents,
  isRectInsideResidualComponent,
  rectsOverlapWithClearance,
} from './geometry.ts';

/**
 * Independent Geometry & Assembly Validation Engine.
 * Re-reads raw session physical state and verifies every single constraint
 * without trusting the optimiser's internal state.
 */
export function validateCuttingPlan(input: {
  session: CuttingSession;
  scraps: FabricScrap[];
  existingPanels: PhysicalPanel[];
  patterns: PatternDefinition[];
  plan: Omit<CuttingPlan, 'validationResult'> | CuttingPlan;
}): ValidationResult {
  const { session, scraps, existingPanels, patterns, plan } = input;
  const params = session.solverParams;
  const errors: ValidationIssue[] = [];
  const checksPassed: string[] = [];

  // 1. State version check
  if (plan.stateVersion !== session.stateVersion || plan.isStale) {
    errors.push({
      code: 'STALE_STATE_VERSION',
      severity: 'error',
      message: `Plan belongs to state v${plan.stateVersion}, but session is at state v${session.stateVersion}. Replan required before cutting.`,
      affectedId: plan.id,
      affectedLabel: `Plan v${plan.stateVersion}`,
    });
  } else {
    checksPassed.push(`State version synchronized (v${session.stateVersion})`);
  }

  // Recompute residual components from scratch
  const scrapMap = new Map<string, FabricScrap>();
  for (const s of scraps) {
    scrapMap.set(s.id, {
      ...s,
      residualComponents: computeResidualComponents(s, params),
    });
  }

  // 2. Check all placements lie inside safe residual fabric & no defect/confirmed-cut collisions
  let boundaryFailures = 0;
  for (const pl of plan.placements) {
    const scrap = scrapMap.get(pl.scrapId);
    if (!scrap) {
      errors.push({
        code: 'MISSING_SCRAP',
        severity: 'error',
        message: `Placement ${pl.panelCode} references unknown scrap ${pl.scrapId}.`,
        affectedId: pl.id,
        affectedLabel: pl.panelCode,
      });
      boundaryFailures++;
      continue;
    }

    if (!scrap.operatorConfirmed) {
      errors.push({
        code: 'UNCONFIRMED_SCRAP',
        severity: 'error',
        message: `Scrap ${scrap.scrapCode} boundary/defects have not been confirmed by an operator.`,
        affectedId: scrap.id,
        affectedLabel: scrap.scrapCode,
      });
      boundaryFailures++;
      continue;
    }

    const insideAny = (scrap.residualComponents ?? []).some((comp) =>
      isRectInsideResidualComponent(pl, comp, params.gridResolutionMm)
    );
    if (!insideAny) {
      errors.push({
        code: 'RESIDUAL_BOUNDARY_OR_DEFECT_COLLISION',
        severity: 'error',
        message: `Placement ${pl.panelCode} (${pl.widthMm}×${pl.heightMm} mm at ${pl.xMm},${pl.yMm} on ${scrap.scrapCode}) violates safe residual boundary, defect exclusion (${params.defectExclusionMarginMm} mm), or confirmed cut footprint.`,
        affectedId: pl.id,
        affectedLabel: pl.panelCode,
      });
      boundaryFailures++;
    }

    // Check approved rotation
    if (!params.approvedRotations.includes(pl.rotationDeg)) {
      errors.push({
        code: 'UNAPPROVED_ROTATION',
        severity: 'error',
        message: `Placement ${pl.panelCode} uses unapproved rotation ${pl.rotationDeg}° (allowed: ${params.approvedRotations.join('°, ')}°).`,
        affectedId: pl.id,
        affectedLabel: pl.panelCode,
      });
    }
  }
  if (boundaryFailures === 0) {
    checksPassed.push(
      `All ${plan.placements.length} placement(s) lie strictly inside safe residual fabric with ${params.boundaryUncertaintyMm} mm boundary & ${params.defectExclusionMarginMm} mm defect margins`
    );
  }

  // 3. Pairwise overlap + intercut clearance check
  let overlapCount = 0;
  for (let i = 0; i < plan.placements.length; i++) {
    for (let j = i + 1; j < plan.placements.length; j++) {
      const a = plan.placements[i];
      const b = plan.placements[j];
      if (a.scrapId === b.scrapId && rectsOverlapWithClearance(a, b, params.intercutClearanceMm)) {
        errors.push({
          code: 'PLACEMENT_OVERLAP_OR_CLEARANCE',
          severity: 'error',
          message: `Placements ${a.panelCode} and ${b.panelCode} on ${a.scrapCode} overlap or violate ${params.intercutClearanceMm} mm intercut clearance.`,
          affectedId: `${a.id}_${b.id}`,
          affectedLabel: `${a.panelCode} / ${b.panelCode}`,
        });
        overlapCount++;
      }
    }
  }
  if (overlapCount === 0) {
    checksPassed.push(
      `Zero overlaps; ${params.intercutClearanceMm} mm intercut clearance verified across all placements`
    );
  }

  // 4. Physical panel ID uniqueness & double-assignment & stitched-lock checks
  const seenPanelIds = new Set<string>();
  const seenPanelCodes = new Set<string>();
  let panelIntegrityOk = true;
  for (const p of existingPanels) {
    if (seenPanelIds.has(p.id) || seenPanelCodes.has(p.panelCode)) {
      errors.push({
        code: 'DUPLICATE_PANEL_ID',
        severity: 'error',
        message: `Duplicate physical panel identifier detected: ${p.panelCode}.`,
        affectedId: p.id,
        affectedLabel: p.panelCode,
      });
      panelIntegrityOk = false;
    }
    seenPanelIds.add(p.id);
    seenPanelCodes.add(p.panelCode);
  }

  const assignedInPlan = new Map<string, string>();
  const panelById = new Map(existingPanels.map((p) => [p.id, p]));

  for (const kit of plan.kitAssignments) {
    if (!kit.isComplete) continue;
    const pattern = patterns.find((p) => p.id === kit.patternId);
    if (!pattern) {
      errors.push({
        code: 'UNKNOWN_PATTERN',
        severity: 'error',
        message: `Kit ${kit.kitId} references unknown pattern ${kit.patternId}.`,
        affectedId: kit.kitId,
        affectedLabel: kit.kitId,
      });
      continue;
    }

    // Verify all roles are satisfied
    for (const reqRole of pattern.roles) {
      const fulfilled = kit.roles.find((r) => r.roleId === reqRole.roleId);
      if (!fulfilled || fulfilled.fulfilledCount < reqRole.quantityPerKit) {
        errors.push({
          code: 'INCOMPLETE_KIT_ROLE',
          severity: 'error',
          message: `${kit.kitId} (${pattern.name}) is missing required component(s) for role "${reqRole.name}".`,
          affectedId: kit.kitId,
          affectedLabel: `${kit.kitId} · ${reqRole.name}`,
        });
      }
    }

    // Verify reused panels are valid, unstitched, not damaged, and not double-assigned
    for (const r of kit.roles) {
      for (const a of r.assignments) {
        if (a.sourceType === 'existing_panel') {
          for (const pid of a.panelIds) {
            const p = panelById.get(pid);
            if (!p) {
              errors.push({
                code: 'MISSING_INVENTORY_PANEL',
                severity: 'error',
                message: `${kit.kitId} references missing inventory panel ${pid}.`,
                affectedId: pid,
              });
              panelIntegrityOk = false;
              continue;
            }
            if (p.condition !== 'Usable' || p.status === 'Damaged') {
              errors.push({
                code: 'DAMAGED_PANEL_ASSIGNED',
                severity: 'error',
                message: `Panel ${p.panelCode} is marked damaged and cannot be assigned to ${kit.kitId}.`,
                affectedId: p.id,
                affectedLabel: p.panelCode,
              });
              panelIntegrityOk = false;
            }
            if (p.status === 'Stitched' && p.assignedKitId !== kit.kitId) {
              errors.push({
                code: 'STITCHED_PANEL_LOCKED',
                severity: 'error',
                message: `Panel ${p.panelCode} is already stitched into ${p.assignedKitId} and locked against reassignment.`,
                affectedId: p.id,
                affectedLabel: p.panelCode,
              });
              panelIntegrityOk = false;
            }
            if (assignedInPlan.has(pid)) {
              errors.push({
                code: 'DOUBLE_ASSIGNED_PANEL',
                severity: 'error',
                message: `Panel ${p.panelCode} is assigned twice (${assignedInPlan.get(pid)} and ${kit.kitId}).`,
                affectedId: p.id,
                affectedLabel: p.panelCode,
              });
              panelIntegrityOk = false;
            } else {
              assignedInPlan.set(pid, kit.kitId);
            }
          }
        }

        // Verify joined subpanel seam math
        if (a.sourceType === 'joined_new_cuts') {
          const variant = pattern.variants.find((v) => v.variantId === kit.variantUsed);
          if (!variant) {
            errors.push({
              code: 'UNAPPROVED_JOIN_VARIANT',
              severity: 'error',
              message: `${kit.kitId} uses joined cuts without an approved pattern variant.`,
              affectedId: kit.kitId,
            });
          } else {
            const assembledH =
              variant.subpanelHeightMm * variant.subpanelCount -
              variant.joiningAllowanceMm * 2;
            if (Math.abs(assembledH - variant.assembledHeightMm) > 0.1) {
              errors.push({
                code: 'SEAM_ALLOWANCE_MISMATCH',
                severity: 'error',
                message: `Joined subpanel assembly height ${assembledH} mm does not match target ${variant.assembledHeightMm} mm.`,
                affectedId: kit.kitId,
              });
            }
          }
        }
      }
    }
  }

  // 5. External supplies check (e.g., drawstring cords)
  let cordsRequired = 0;
  for (const kit of plan.kitAssignments) {
    if (!kit.isComplete) continue;
    const pattern = patterns.find((p) => p.id === kit.patternId);
    if (!pattern) continue;
    for (const r of pattern.roles) {
      if (r.isExternalSupply) cordsRequired += r.quantityPerKit;
    }
  }
  if (cordsRequired > session.externalSupplies.drawstringCordCount) {
    errors.push({
      code: 'INSUFFICIENT_EXTERNAL_SUPPLY',
      severity: 'error',
      message: `Complete kits require ${cordsRequired} external drawstring cord(s), but only ${session.externalSupplies.drawstringCordCount} available.`,
      affectedLabel: 'External Drawstring Cord',
    });
  } else {
    checksPassed.push(
      `External supplies verified (${cordsRequired} cord(s) required / ${session.externalSupplies.drawstringCordCount} available)`
    );
  }

  if (panelIntegrityOk) {
    checksPassed.push('Physical panel uniqueness, stitched locks, and zero double-assignment verified');
  }

  if (plan.completeKitsRecovered === 0 && errors.length === 0) {
    checksPassed.push('Plan is geometrically valid (0 complete kits recoverable under current method)');
  }

  return {
    valid: errors.length === 0,
    checkedAt: new Date().toISOString(),
    stateVersion: session.stateVersion,
    checksPassed,
    errors,
  };
}
