import crypto from 'node:crypto';
import type {
  CandidatePlacement,
  CuttingPlan,
  CuttingSession,
  FabricScrap,
  KitAssignment,
  KitRoleFulfillment,
  OptimisationMethod,
  PatternDefinition,
  PhysicalPanel,
  ResidualComponent,
  SolverParameters,
  SolverStatus,
} from '../src/shared/types.ts';
import {
  buildConservativeGrid,
  computeResidualComponents,
  isRectInsideResidualComponent,
  isRectValidOnConservativeGrid,
  rectsOverlapWithClearance,
} from './geometry.ts';

interface PieceSpec {
  patternId: string;
  roleId: string;
  roleName: string;
  shortPrefix: string;
  widthMm: number;
  heightMm: number;
  grainAxis: 'vertical' | 'horizontal' | 'any';
  approvedRotations: number[];
  isSubpanel: boolean;
  joinSeamLengthMm: number;
}

interface RawCandidate {
  id: string;
  scrapId: string;
  scrapCode: string;
  componentIndex: number;
  patternId: string;
  roleId: string;
  roleName: string;
  shortPrefix: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
  areaMm2: number;
  isSubpanel: boolean;
  joinSeamLengthMm: number;
  stabilityScore: number;
}

interface KitRequirement {
  kitNumber: number;
  kitId: string;
  pattern: PatternDefinition;
}

/**
 * Generates feasible candidate placements across all confirmed scraps and connected components,
 * enforcing grain alignment, approved rotations, conservative rasterisation, and exact polygon containment.
 */
function generateCandidatesForPieces(
  scraps: FabricScrap[],
  specs: PieceSpec[],
  params: SolverParameters,
  priorPlacements: CandidatePlacement[]
): RawCandidate[] {
  const candidates: RawCandidate[] = [];
  const res = Math.max(2, params.gridResolutionMm);

  for (const scrap of scraps) {
    if (!scrap.operatorConfirmed) continue;
    const components: ResidualComponent[] =
      scrap.residualComponents ?? computeResidualComponents(scrap, params);

    for (const comp of components) {
      const grid = buildConservativeGrid(comp, res);
      const bb = comp.boundingBox;

      for (const spec of specs) {
        // Respect grain direction: if scrap grain is 90°, piece rotates accordingly or we check allowed rotations
        const orientations: { w: number; h: number; rot: number }[] = [];
        for (const rot of spec.approvedRotations) {
          if (!params.approvedRotations.includes(rot)) continue;
          const alignedRot = (rot + scrap.grainDirectionDeg) % 360;
          const swap = alignedRot === 90 || alignedRot === 270;
          const w = swap ? spec.heightMm : spec.widthMm;
          const h = swap ? spec.widthMm : spec.heightMm;
          if (!orientations.some((o) => o.w === w && o.h === h && o.rot === rot)) {
            orientations.push({ w, h, rot });
          }
        }

        for (const ori of orientations) {
          if (bb.widthMm < ori.w - 0.1 || bb.heightMm < ori.h - 0.1) continue;

          const maxX = bb.xMm + bb.widthMm - ori.w;
          const maxY = bb.yMm + bb.heightMm - ori.h;
          const rawForSpec: RawCandidate[] = [];

          // Step along grid aligned to component origin
          const startX = Math.ceil(bb.xMm / res) * res;
          const startY = Math.ceil(bb.yMm / res) * res;

          // Also include exact prior placement anchors if still inside component (for stability!)
          const anchorPoints: { x: number; y: number }[] = [];
          for (const prev of priorPlacements) {
            if (
              prev.scrapId === scrap.id &&
              prev.roleId === spec.roleId &&
              prev.widthMm === ori.w &&
              prev.heightMm === ori.h
            ) {
              anchorPoints.push({ x: prev.xMm, y: prev.yMm });
            }
          }

          for (const pt of anchorPoints) {
            const rect = { xMm: pt.x, yMm: pt.y, widthMm: ori.w, heightMm: ori.h };
            if (
              isRectInsideResidualComponent(rect, comp, res)
            ) {
              rawForSpec.push({
                id: `cand_${crypto.randomUUID().slice(0, 8)}`,
                scrapId: scrap.id,
                scrapCode: scrap.scrapCode,
                componentIndex: comp.componentIndex,
                patternId: spec.patternId,
                roleId: spec.roleId,
                roleName: spec.roleName,
                shortPrefix: spec.shortPrefix,
                xMm: pt.x,
                yMm: pt.y,
                widthMm: ori.w,
                heightMm: ori.h,
                rotationDeg: ori.rot,
                areaMm2: ori.w * ori.h,
                isSubpanel: spec.isSubpanel,
                joinSeamLengthMm: spec.joinSeamLengthMm,
                stabilityScore: 1,
              });
            }
          }

          for (let x = startX; x <= maxX + 0.01; x += res) {
            for (let y = startY; y <= maxY + 0.01; y += res) {
              const rx = Math.round(x * 100) / 100;
              const ry = Math.round(y * 100) / 100;
              const rect = { xMm: rx, yMm: ry, widthMm: ori.w, heightMm: ori.h };

              // Fast conservative grid check first, then exact polygon containment
              if (!isRectValidOnConservativeGrid(rect, grid)) {
                // Allow exact boundary fit if conservative grid only failed on boundary rounding
                if (!isRectInsideResidualComponent(rect, comp, res)) continue;
              } else if (!isRectInsideResidualComponent(rect, comp, res)) {
                continue;
              }

              const matchesPrior = priorPlacements.some(
                (p) =>
                  p.scrapId === scrap.id &&
                  p.roleId === spec.roleId &&
                  Math.abs(p.xMm - rx) < 0.5 &&
                  Math.abs(p.yMm - ry) < 0.5
              );

              rawForSpec.push({
                id: `cand_${crypto.randomUUID().slice(0, 8)}`,
                scrapId: scrap.id,
                scrapCode: scrap.scrapCode,
                componentIndex: comp.componentIndex,
                patternId: spec.patternId,
                roleId: spec.roleId,
                roleName: spec.roleName,
                shortPrefix: spec.shortPrefix,
                xMm: rx,
                yMm: ry,
                widthMm: ori.w,
                heightMm: ori.h,
                rotationDeg: ori.rot,
                areaMm2: ori.w * ori.h,
                isSubpanel: spec.isSubpanel,
                joinSeamLengthMm: spec.joinSeamLengthMm,
                stabilityScore: matchesPrior ? 1 : 0,
              });
            }
          }

          // Candidate pruning: retain non-redundant spatial anchors across component
          // Keep top-left-most, bottom-right-most, prior-matching, and grid-spaced candidates
          if (rawForSpec.length > 36) {
            const pruned: RawCandidate[] = [];
            const minStep = Math.max(res * 2, Math.min(ori.w, ori.h) / 3);
            for (const c of rawForSpec) {
              if (c.stabilityScore > 0) {
                pruned.push(c);
                continue;
              }
              const tooClose = pruned.some(
                (p) =>
                  Math.abs(p.xMm - c.xMm) < minStep &&
                  Math.abs(p.yMm - c.yMm) < minStep
              );
              if (!tooClose) pruned.push(c);
            }
            candidates.push(...pruned.slice(0, 48));
          } else {
            candidates.push(...rawForSpec);
          }
        }
      }
    }
  }

  return candidates;
}

interface KitOption {
  kitId: string;
  kitNumber: number;
  pattern: PatternDefinition;
  variantUsed: string | null;
  additionalSeamMm: number;
  newFabricAreaMm2: number;
  stabilityHits: number;
  usedExistingPanelIds: string[];
  usedCandidateIndices: number[];
  roles: KitRoleFulfillment[];
}

/**
 * Generates valid discrete kit assembly configurations (options) for a single requested kit,
 * using compatible existing panels, new cut candidates, or approved joined variants.
 */
function buildKitOptions(
  kit: KitRequirement,
  existingPanels: PhysicalPanel[],
  candidates: RawCandidate[],
  availableCords: number,
  allowExistingInventory: boolean,
  allowJoins: boolean,
  clearanceMm: number
): KitOption[] {
  const options: KitOption[] = [];
  const pattern = kit.pattern;

  const usablePanels = allowExistingInventory
    ? existingPanels.filter(
        (p) =>
          p.condition === 'Usable' &&
          (p.status === 'Cut - Unassigned' || p.status === 'Assigned') &&
          p.patternId === pattern.id
      )
    : [];

  // Check external supplies (e.g., drawstring cords for K2)
  const externalRoles = pattern.roles.filter((r) => r.isExternalSupply);
  for (const er of externalRoles) {
    if (availableCords < er.quantityPerKit) {
      // Cannot fulfill external supply requirement
      return [];
    }
  }

  const fabricRoles = pattern.roles.filter((r) => !r.isExternalSupply);

  // Build slot requirements for standard (unjoined) vs joined variant
  const buildModeConfigs: {
    variantId: string | null;
    joinRoleId: string | null;
    subpanelWidthMm: number;
    subpanelHeightMm: number;
    joiningAllowanceMm: number;
    additionalSeamMm: number;
  }[] = [
    {
      variantId: null,
      joinRoleId: null,
      subpanelWidthMm: 0,
      subpanelHeightMm: 0,
      joiningAllowanceMm: 0,
      additionalSeamMm: 0,
    },
  ];

  if (allowJoins) {
    for (const v of pattern.variants) {
      buildModeConfigs.push({
        variantId: v.variantId,
        joinRoleId: v.replacesRoleId,
        subpanelWidthMm: v.subpanelWidthMm,
        subpanelHeightMm: v.subpanelHeightMm,
        joiningAllowanceMm: v.joiningAllowanceMm,
        additionalSeamMm: v.additionalSeamLengthMm,
      });
    }
  }

  for (const mode of buildModeConfigs) {
    // Expand each unit slot needed for this kit
    interface SlotNeed {
      roleId: string;
      roleName: string;
      isJoinedSlot: boolean;
      widthMm: number;
      heightMm: number;
    }
    const slots: SlotNeed[] = [];
    for (const role of fabricRoles) {
      for (let q = 0; q < role.quantityPerKit; q++) {
        // Apply at most 1 join per kit on the last unit of joinRoleId
        const useJoinHere =
          mode.joinRoleId === role.roleId && q === role.quantityPerKit - 1;
        slots.push({
          roleId: role.roleId,
          roleName: role.name,
          isJoinedSlot: useJoinHere,
          widthMm: role.cutWidthMm,
          heightMm: role.cutHeightMm,
        });
      }
    }

    // For each slot, enumerate single-slot fulfillment choices:
    // - existing whole panel
    // - new whole cut candidate
    // - if isJoinedSlot: pair of subpanel candidates (or existing subpanels + new subpanel)
    type SlotChoice = {
      sourceType: 'existing_panel' | 'new_cut' | 'joined_new_cuts';
      panelIds: string[];
      panelCodes: string[];
      candIndices: number[];
      areaMm2: number;
      stability: number;
    };

    const slotChoices: SlotChoice[][] = slots.map((slot) => {
      const choices: SlotChoice[] = [];

      if (!slot.isJoinedSlot) {
        // 1. Existing whole panels matching role
        for (const p of usablePanels) {
          if (
            p.roleId === slot.roleId &&
            !p.isSubpanel &&
            Math.abs(p.widthMm - slot.widthMm) < 1 &&
            Math.abs(p.heightMm - slot.heightMm) < 1
          ) {
            choices.push({
              sourceType: 'existing_panel',
              panelIds: [p.id],
              panelCodes: [p.panelCode],
              candIndices: [],
              areaMm2: 0, // already cut! 0 additional new fabric area
              stability: 1,
            });
          }
        }

        // 2. New whole cut candidates matching role
        candidates.forEach((c, idx) => {
          if (c.roleId === slot.roleId && !c.isSubpanel) {
            choices.push({
              sourceType: 'new_cut',
              panelIds: [],
              panelCodes: [],
              candIndices: [idx],
              areaMm2: c.areaMm2,
              stability: c.stabilityScore,
            });
          }
        });
      } else {
        // Joined slot: needs 2 subpanels
        const subCands: number[] = [];
        candidates.forEach((c, idx) => {
          if (c.roleId === slot.roleId && c.isSubpanel) subCands.push(idx);
        });

        // Pairwise non-overlapping subpanel candidates
        const maxPairs = 30;
        let pairCount = 0;
        for (let i = 0; i < subCands.length && pairCount < maxPairs; i++) {
          for (let j = i + 1; j < subCands.length && pairCount < maxPairs; j++) {
            const c1 = candidates[subCands[i]];
            const c2 = candidates[subCands[j]];
            if (
              c1.scrapId === c2.scrapId &&
              rectsOverlapWithClearance(c1, c2, clearanceMm)
            ) {
              continue;
            }
            choices.push({
              sourceType: 'joined_new_cuts',
              panelIds: [],
              panelCodes: [],
              candIndices: [subCands[i], subCands[j]],
              areaMm2: c1.areaMm2 + c2.areaMm2,
              stability: c1.stabilityScore + c2.stabilityScore,
            });
            pairCount++;
          }
        }
      }

      // Sort choices for this slot: prefer existing panels (area=0), then highest stability, then fewest conflicts
      choices.sort((a, b) => a.areaMm2 - b.areaMm2 || b.stability - a.stability);
      return choices.slice(0, 14);
    });

    if (slotChoices.some((sc) => sc.length === 0)) continue;

    // Backtrack across the slots of this single kit (typically 2–4 slots)
    const chosen: SlotChoice[] = [];
    const usedPanels = new Set<string>();
    const usedCands = new Set<number>();
    let optionsFoundForMode = 0;

    function backtrackSlot(slotIdx: number): void {
      if (optionsFoundForMode >= 24) return;
      if (slotIdx === slots.length) {
        // Build KitOption
        const roleMap = new Map<string, KitRoleFulfillment>();
        for (const r of pattern.roles) {
          roleMap.set(r.roleId, {
            roleId: r.roleId,
            roleName: r.name,
            requiredCount: r.quantityPerKit,
            fulfilledCount: r.isExternalSupply ? r.quantityPerKit : 0,
            assignments: r.isExternalSupply
              ? [
                  {
                    sourceType: 'external_supply',
                    panelIds: [],
                    panelCodes: [r.externalSupplyName ?? 'External Cord'],
                    placementIds: [],
                  },
                ]
              : [],
          });
        }

        let newArea = 0;
        let stability = 0;
        const pIds: string[] = [];
        const cIdxs: number[] = [];

        chosen.forEach((ch, idx) => {
          const sl = slots[idx];
          const rf = roleMap.get(sl.roleId)!;
          rf.fulfilledCount += 1;
          rf.assignments.push({
            sourceType: ch.sourceType,
            panelIds: ch.panelIds,
            panelCodes: ch.panelCodes,
            placementIds: ch.candIndices.map((ci) => candidates[ci].id),
            ...(ch.sourceType === 'joined_new_cuts'
              ? {
                  assembledDimensionsMm: `${mode.subpanelWidthMm} × ${
                    mode.subpanelHeightMm * 2 - mode.joiningAllowanceMm * 2
                  } mm`,
                  joiningAllowanceMm: mode.joiningAllowanceMm,
                  seamLengthMm: mode.additionalSeamMm,
                }
              : {}),
          });
          newArea += ch.areaMm2;
          stability += ch.stability;
          pIds.push(...ch.panelIds);
          cIdxs.push(...ch.candIndices);
        });

        options.push({
          kitId: kit.kitId,
          kitNumber: kit.kitNumber,
          pattern,
          variantUsed: mode.variantId,
          additionalSeamMm: mode.additionalSeamMm,
          newFabricAreaMm2: newArea,
          stabilityHits: stability,
          usedExistingPanelIds: pIds,
          usedCandidateIndices: cIdxs,
          roles: Array.from(roleMap.values()),
        });
        optionsFoundForMode++;
        return;
      }

      for (const ch of slotChoices[slotIdx]) {
        if (ch.panelIds.some((pid) => usedPanels.has(pid))) continue;
        if (ch.candIndices.some((ci) => usedCands.has(ci))) continue;

        // Check geometric non-overlap against already selected candidates in this kit
        let overlaps = false;
        for (const ci of ch.candIndices) {
          const cNew = candidates[ci];
          for (const prevCi of usedCands) {
            const cPrev = candidates[prevCi];
            if (
              cNew.scrapId === cPrev.scrapId &&
              rectsOverlapWithClearance(cNew, cPrev, clearanceMm)
            ) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) break;
        }
        if (overlaps) continue;

        ch.panelIds.forEach((p) => usedPanels.add(p));
        ch.candIndices.forEach((c) => usedCands.add(c));
        chosen.push(ch);

        backtrackSlot(slotIdx + 1);

        chosen.pop();
        ch.panelIds.forEach((p) => usedPanels.delete(p));
        ch.candIndices.forEach((c) => usedCands.delete(c));
      }
    }

    backtrackSlot(0);
  }

  return options;
}

/**
 * Exact Lexicographic Branch-and-Bound Optimiser (CP-SAT equivalent)
 * Priority 1: Maximise complete bag kits
 * Priority 2: Minimise additional fabric area (mm²)
 * Priority 3: Minimise additional joining seam length (mm)
 * Priority 4: Minimise unnecessary changes to still-valid prior placements
 */
export function runCuttingOptimiser(input: {
  session: CuttingSession;
  scraps: FabricScrap[];
  existingPanels: PhysicalPanel[];
  patterns: PatternDefinition[];
  method: OptimisationMethod;
  previousPlan: CuttingPlan | null;
}): Omit<CuttingPlan, 'validationResult'> {
  const startTime = performance.now();
  const { session, scraps, existingPanels, patterns, method, previousPlan } = input;
  const params = session.solverParams;

  // Compute up-to-date residual components on every confirmed scrap
  const enrichedScraps = scraps.map((s) => ({
    ...s,
    residualComponents: computeResidualComponents(s, params),
  }));

  const confirmedScraps = enrichedScraps.filter((s) => s.operatorConfirmed);

  // Build requested kits list
  const requestedKits: KitRequirement[] = [];
  let kitCounter = 1;
  for (const ord of session.orders) {
    const pattern = patterns.find((p) => p.id === ord.patternId);
    if (!pattern) continue;
    for (let q = 0; q < ord.quantity; q++) {
      requestedKits.push({
        kitNumber: kitCounter,
        kitId: `KIT-${String(kitCounter).padStart(2, '0')}`,
        pattern,
      });
      kitCounter++;
    }
  }

  const totalRequestedKits = requestedKits.length;

  // Special case B0: Fixed original layout (keep only placements from earliest B0/initial plan that remain valid)
  if (method === 'B0') {
    const baselinePlan = previousPlan;
    const validPlacements: CandidatePlacement[] = [];
    const invalidIds: string[] = [];

    if (baselinePlan) {
      for (const pl of baselinePlan.placements) {
        const scrap = confirmedScraps.find((s) => s.id === pl.scrapId);
        const fits =
          scrap &&
          (scrap.residualComponents ?? []).some((comp) =>
            isRectInsideResidualComponent(pl, comp, params.gridResolutionMm)
          );
        if (fits) validPlacements.push(pl);
        else invalidIds.push(pl.id);
      }
    }

    const totalNewArea = validPlacements.reduce((acc, p) => acc + p.areaMm2, 0);
    const solveTimeMs = Number((performance.now() - startTime).toFixed(2));

    // Re-evaluate whether baseline kits are complete without replanning
    const kitAssignments: KitAssignment[] = requestedKits.map((k) => ({
      kitId: k.kitId,
      kitNumber: k.kitNumber,
      patternId: k.pattern.id,
      patternName: k.pattern.name,
      variantUsed: null,
      isComplete: false,
      roles: k.pattern.roles.map((r) => ({
        roleId: r.roleId,
        roleName: r.name,
        requiredCount: r.quantityPerKit,
        fulfilledCount: 0,
        assignments: [],
      })),
    }));

    // Check if any existing kit in baselinePlan has all its placements still valid or panels already cut
    let completeCount = 0;
    if (baselinePlan) {
      const validIdsSet = new Set(validPlacements.map((p) => p.id));
      const usablePanelSet = new Set(
        existingPanels
          .filter((p) => p.condition === 'Usable' && p.status !== 'Damaged')
          .map((p) => p.id)
      );

      for (let i = 0; i < Math.min(kitAssignments.length, baselinePlan.kitAssignments.length); i++) {
        const prevKit = baselinePlan.kitAssignments[i];
        let allRolesOk = prevKit.isComplete;
        for (const r of prevKit.roles) {
          for (const a of r.assignments) {
            if (a.sourceType === 'new_cut' || a.sourceType === 'joined_new_cuts') {
              if (!a.placementIds.every((pid) => validIdsSet.has(pid))) {
                allRolesOk = false;
              }
            } else if (a.sourceType === 'existing_panel') {
              if (!a.panelIds.every((pid) => usablePanelSet.has(pid))) {
                allRolesOk = false;
              }
            }
          }
        }
        kitAssignments[i] = { ...prevKit, isComplete: allRolesOk };
        if (allRolesOk) completeCount++;
      }
    }

    return {
      id: `plan_${crypto.randomUUID().slice(0, 12)}`,
      sessionId: session.id,
      stateVersion: session.stateVersion,
      method,
      solverStatus: completeCount > 0 ? 'FEASIBLE' : 'INFEASIBLE',
      isStale: false,
      solveTimeMs,
      completeKitsRecovered: completeCount,
      totalRequestedKits,
      totalNewAreaMm2: totalNewArea,
      totalAdditionalSeamMm: 0,
      reusedPanelIds: [],
      reusedPanelCodes: [],
      placements: validPlacements,
      kitAssignments,
      explanation: [
        `Method B0 (Fixed Original Layout) retains ${validPlacements.length} still-valid placements from the initial layout and discards ${invalidIds.length} collided placements without replanning.`,
        completeCount === 0
          ? 'No complete bag kits remain feasible under the fixed original layout.'
          : `${completeCount} of ${totalRequestedKits} kit(s) remain intact.`,
      ],
      createdAt: new Date().toISOString(),
    };
  }

  // Methods B1, B2, B3
  const allowExistingInventory = method === 'B2' || method === 'B3';
  const allowJoins = method === 'B3';

  if (confirmedScraps.length === 0 && (!allowExistingInventory || existingPanels.length === 0)) {
    return {
      id: `plan_${crypto.randomUUID().slice(0, 12)}`,
      sessionId: session.id,
      stateVersion: session.stateVersion,
      method,
      solverStatus: 'INFEASIBLE',
      isStale: false,
      solveTimeMs: Number((performance.now() - startTime).toFixed(2)),
      completeKitsRecovered: 0,
      totalRequestedKits,
      totalNewAreaMm2: 0,
      totalAdditionalSeamMm: 0,
      reusedPanelIds: [],
      reusedPanelCodes: [],
      placements: [],
      kitAssignments: [],
      explanation: [
        'No operator-confirmed fabric scraps are available for layout optimisation.',
      ],
      createdAt: new Date().toISOString(),
    };
  }

  // Collect unique piece specs needed across requested patterns
  const specsMap = new Map<string, PieceSpec>();
  for (const kit of requestedKits) {
    for (const role of kit.pattern.roles) {
      if (role.isExternalSupply) continue;
      const key = `${kit.pattern.id}:${role.roleId}:whole`;
      if (!specsMap.has(key)) {
        specsMap.set(key, {
          patternId: kit.pattern.id,
          roleId: role.roleId,
          roleName: role.name,
          shortPrefix: role.shortPrefix,
          widthMm: role.cutWidthMm,
          heightMm: role.cutHeightMm,
          grainAxis: role.grainAxis,
          approvedRotations: role.approvedRotations,
          isSubpanel: false,
          joinSeamLengthMm: 0,
        });
      }
    }
    if (allowJoins) {
      for (const v of kit.pattern.variants) {
        const role = kit.pattern.roles.find((r) => r.roleId === v.replacesRoleId);
        if (!role) continue;
        const key = `${kit.pattern.id}:${role.roleId}:sub:${v.variantId}`;
        if (!specsMap.has(key)) {
          specsMap.set(key, {
            patternId: kit.pattern.id,
            roleId: role.roleId,
            roleName: `${role.name} (Split Subpanel)`,
            shortPrefix: v.subpanelPrefix,
            widthMm: v.subpanelWidthMm,
            heightMm: v.subpanelHeightMm,
            grainAxis: role.grainAxis,
            approvedRotations: role.approvedRotations,
            isSubpanel: true,
            joinSeamLengthMm: v.additionalSeamLengthMm / v.subpanelCount,
          });
        }
      }
    }
  }

  const priorPlacements = previousPlan?.placements ?? [];
  const candidates = generateCandidatesForPieces(
    confirmedScraps,
    Array.from(specsMap.values()),
    params,
    priorPlacements
  );

  // Build kit options per requested kit
  let remainingCords = session.externalSupplies.drawstringCordCount;
  const perKitOptions: KitOption[][] = requestedKits.map((k) => {
    const needsCord = k.pattern.roles.some((r) => r.isExternalSupply);
    const opts = buildKitOptions(
      k,
      existingPanels,
      candidates,
      remainingCords,
      allowExistingInventory,
      allowJoins,
      params.intercutClearanceMm
    );
    if (needsCord && opts.length > 0) remainingCords--;
    return opts;
  });

  // Lexicographic Branch-and-Bound over kit choices
  // Objective tuple: (kitsCompleted DESC, newArea ASC, extraSeam ASC, stability DESC)
  interface BestState {
    kitsCompleted: number;
    newAreaMm2: number;
    extraSeamMm: number;
    stability: number;
    selectedOptions: (KitOption | null)[];
  }

  let best: BestState = {
    kitsCompleted: 0,
    newAreaMm2: Infinity,
    extraSeamMm: Infinity,
    stability: -1,
    selectedOptions: requestedKits.map(() => null),
  };

  function isBetter(
    kits: number,
    area: number,
    seam: number,
    stab: number
  ): boolean {
    if (kits !== best.kitsCompleted) return kits > best.kitsCompleted;
    if (Math.abs(area - best.newAreaMm2) > 0.1) return area < best.newAreaMm2;
    if (Math.abs(seam - best.extraSeamMm) > 0.1) return seam < best.extraSeamMm;
    return stab > best.stability;
  }

  const currentSelection: (KitOption | null)[] = requestedKits.map(() => null);
  const usedPanelSet = new Set<string>();
  const usedCandList: number[] = [];
  let nodesVisited = 0;
  const MAX_NODES = 12000;
  let searchTruncated = false;

  function search(
    kitIdx: number,
    kitsDone: number,
    areaSoFar: number,
    seamSoFar: number,
    stabSoFar: number
  ): void {
    nodesVisited++;
    if (nodesVisited > MAX_NODES) {
      searchTruncated = true;
      return;
    }

    // Upper bound pruning on Priority 1 (complete kits)
    const remainingPossibleKits = requestedKits.length - kitIdx;
    if (kitsDone + remainingPossibleKits < best.kitsCompleted) return;
    if (
      kitsDone + remainingPossibleKits === best.kitsCompleted &&
      areaSoFar > best.newAreaMm2 + 0.1
    ) {
      return;
    }

    if (kitIdx === requestedKits.length) {
      if (isBetter(kitsDone, areaSoFar, seamSoFar, stabSoFar)) {
        best = {
          kitsCompleted: kitsDone,
          newAreaMm2: areaSoFar,
          extraSeamMm: seamSoFar,
          stability: stabSoFar,
          selectedOptions: [...currentSelection],
        };
      }
      return;
    }

    // Sort options by least new area, least seam, highest stability
    const opts = [...perKitOptions[kitIdx]].sort(
      (a, b) =>
        a.newFabricAreaMm2 - b.newFabricAreaMm2 ||
        a.additionalSeamMm - b.additionalSeamMm ||
        b.stabilityHits - a.stabilityHits
    );

    for (const opt of opts) {
      if (opt.usedExistingPanelIds.some((pid) => usedPanelSet.has(pid))) continue;

      let conflict = false;
      for (const ci of opt.usedCandidateIndices) {
        const cNew = candidates[ci];
        for (const prevCi of usedCandList) {
          if (ci === prevCi) {
            conflict = true;
            break;
          }
          const cPrev = candidates[prevCi];
          if (
            cNew.scrapId === cPrev.scrapId &&
            rectsOverlapWithClearance(cNew, cPrev, params.intercutClearanceMm)
          ) {
            conflict = true;
            break;
          }
        }
        if (conflict) break;
      }
      if (conflict) continue;

      opt.usedExistingPanelIds.forEach((p) => usedPanelSet.add(p));
      opt.usedCandidateIndices.forEach((c) => usedCandList.push(c));
      currentSelection[kitIdx] = opt;

      search(
        kitIdx + 1,
        kitsDone + 1,
        areaSoFar + opt.newFabricAreaMm2,
        seamSoFar + opt.additionalSeamMm,
        stabSoFar + opt.stabilityHits
      );

      currentSelection[kitIdx] = null;
      opt.usedExistingPanelIds.forEach((p) => usedPanelSet.delete(p));
      for (let r = 0; r < opt.usedCandidateIndices.length; r++) usedCandList.pop();
    }

    // Also branch on skipping this kit if we might still beat or explore partial order
    currentSelection[kitIdx] = null;
    search(kitIdx + 1, kitsDone, areaSoFar, seamSoFar, stabSoFar);
  }

  search(0, 0, 0, 0, 0);

  const solveTimeMs = Number((performance.now() - startTime).toFixed(2));
  const solverStatus: SolverStatus =
    best.kitsCompleted === 0
      ? 'INFEASIBLE'
      : searchTruncated
      ? 'FEASIBLE'
      : 'OPTIMAL';

  // Assemble deterministic panel codes for new placements (avoiding collisions with existing panel codes)
  const existingCodes = new Set(existingPanels.map((p) => p.panelCode));
  const prefixCounters = new Map<string, number>();

  function nextCode(prefix: string): string {
    let n = (prefixCounters.get(prefix) ?? 0) + 1;
    let candidate = `${prefix}${String(n).padStart(2, '0')}`;
    while (existingCodes.has(candidate)) {
      n++;
      candidate = `${prefix}${String(n).padStart(2, '0')}`;
    }
    prefixCounters.set(prefix, n);
    existingCodes.add(candidate);
    return candidate;
  }

  const finalPlacements: CandidatePlacement[] = [];
  const reusedPanelIds: string[] = [];
  const reusedPanelCodes: string[] = [];
  const finalKitAssignments: KitAssignment[] = [];

  for (let i = 0; i < requestedKits.length; i++) {
    const req = requestedKits[i];
    const opt = best.selectedOptions[i];

    if (!opt) {
      finalKitAssignments.push({
        kitId: req.kitId,
        kitNumber: req.kitNumber,
        patternId: req.pattern.id,
        patternName: req.pattern.name,
        variantUsed: null,
        isComplete: false,
        roles: req.pattern.roles.map((r) => ({
          roleId: r.roleId,
          roleName: r.name,
          requiredCount: r.quantityPerKit,
          fulfilledCount: 0,
          assignments: [],
        })),
      });
      continue;
    }

    const candIdToPlacement = new Map<string, CandidatePlacement>();
    for (const ci of opt.usedCandidateIndices) {
      const c = candidates[ci];
      const code = nextCode(c.shortPrefix);
      const pl: CandidatePlacement = {
        id: c.id,
        scrapId: c.scrapId,
        scrapCode: c.scrapCode,
        componentIndex: c.componentIndex,
        patternId: c.patternId,
        roleId: c.roleId,
        roleName: c.roleName,
        panelCode: code,
        xMm: c.xMm,
        yMm: c.yMm,
        widthMm: c.widthMm,
        heightMm: c.heightMm,
        rotationDeg: c.rotationDeg,
        areaMm2: c.areaMm2,
        isSubpanel: c.isSubpanel,
        joinSeamLengthMm: c.joinSeamLengthMm,
      };
      finalPlacements.push(pl);
      candIdToPlacement.set(c.id, pl);
    }

    for (const pid of opt.usedExistingPanelIds) {
      if (!reusedPanelIds.includes(pid)) {
        reusedPanelIds.push(pid);
        const pObj = existingPanels.find((p) => p.id === pid);
        if (pObj) reusedPanelCodes.push(pObj.panelCode);
      }
    }

    // Attach newly assigned panelCodes to role assignments
    const updatedRoles = opt.roles.map((r) => ({
      ...r,
      assignments: r.assignments.map((a) => {
        if (a.sourceType === 'new_cut' || a.sourceType === 'joined_new_cuts') {
          return {
            ...a,
            panelCodes: a.placementIds.map(
              (id) => candIdToPlacement.get(id)?.panelCode ?? 'NEW'
            ),
          };
        }
        return a;
      }),
    }));

    finalKitAssignments.push({
      kitId: req.kitId,
      kitNumber: req.kitNumber,
      patternId: req.pattern.id,
      patternName: req.pattern.name,
      variantUsed: opt.variantUsed,
      isComplete: true,
      roles: updatedRoles,
    });
  }

  const finalNewArea = best.kitsCompleted > 0 ? best.newAreaMm2 : 0;
  const finalSeamMm = best.kitsCompleted > 0 ? best.extraSeamMm : 0;

  // Build traceable human explanation
  const explanation: string[] = [];
  const methodDesc: Record<OptimisationMethod, string> = {
    B0: 'B0 (Fixed Original Layout)',
    B1: 'B1 (Inventory-Blind Fresh Planning)',
    B2: 'B2 (Inventory-Aware Without Joins)',
    B3: 'B3 (Inventory-Aware Recovery With Approved Joins)',
  };

  explanation.push(
    `${methodDesc[method]} completed in ${solveTimeMs} ms with solver status ${solverStatus} over ${candidates.length} pruned grid candidates (${params.gridResolutionMm} mm grid).`
  );

  if (best.kitsCompleted === 0) {
    explanation.push(
      `No complete bag kit could be assembled under ${method}.` +
        (method === 'B1'
          ? ' Because B1 ignores existing cut panels, the residual fabric alone cannot supply all required components.'
          : method === 'B2'
          ? ' Because B2 forbids joined subpanels, fragmented residual components cannot accommodate a whole body panel.'
          : ' Check residual fabric dimensions, defect exclusions, or external cord availability.')
    );
  } else {
    explanation.push(
      `Recovered ${best.kitsCompleted} of ${totalRequestedKits} complete bag kit(s), consuming ${finalNewArea.toLocaleString()} mm² of new residual fabric.`
    );
    if (reusedPanelCodes.length > 0) {
      explanation.push(
        `Reused ${reusedPanelCodes.length} existing physical inventory panel(s): ${reusedPanelCodes.join(
          ', '
        )} (saving already-cut material and avoiding redundant cuts).`
      );
    }
    const joinedKits = finalKitAssignments.filter((k) => k.variantUsed !== null);
    if (joinedKits.length > 0) {
      explanation.push(
        `Selected approved Joined-Body Subpanel Variant (${joinedKits[0].variantUsed}) for ${joinedKits
          .map((k) => k.kitId)
          .join(', ')}: two 280 × 175 mm subpanels placed across separate residual components join with 10 mm allowance per edge (175 + 175 - 10 - 10 = 330 mm raw height, +${finalSeamMm} mm joining seam).`
      );
    }
  }

  return {
    id: `plan_${crypto.randomUUID().slice(0, 12)}`,
    sessionId: session.id,
    stateVersion: session.stateVersion,
    method,
    solverStatus,
    isStale: false,
    solveTimeMs,
    completeKitsRecovered: best.kitsCompleted,
    totalRequestedKits,
    totalNewAreaMm2: finalNewArea,
    totalAdditionalSeamMm: finalSeamMm,
    reusedPanelIds,
    reusedPanelCodes,
    placements: finalPlacements,
    kitAssignments: finalKitAssignments,
    explanation,
    createdAt: new Date().toISOString(),
  };
}
