export interface Point2D {
  x: number;
  y: number;
}

export type Polygon = Point2D[];

export interface RectMm {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export type SolverStatus = 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'UNKNOWN';
export type OptimisationMethod = 'B0' | 'B1' | 'B2' | 'B3';

export interface SolverParameters {
  gridResolutionMm: number; // 5 default, 2 refined
  boundaryUncertaintyMm: number; // 3 default
  defectExclusionMarginMm: number; // 5 default
  intercutClearanceMm: number; // 2 default
  approvedRotations: number[]; // [0, 180]
}

export const DEFAULT_SOLVER_PARAMS: SolverParameters = {
  gridResolutionMm: 5,
  boundaryUncertaintyMm: 3,
  defectExclusionMarginMm: 5,
  intercutClearanceMm: 2,
  approvedRotations: [0, 180],
};

export interface CalibrationPoint {
  px: number;
  py: number;
}

export interface CalibrationData {
  points: CalibrationPoint[]; // 4 points: TL, TR, BR, BL in raw image pixels
  targetWidthMm: number;
  targetHeightMm: number;
  independentMeasuredMm: number;
  independentActualMm: number;
  errorPct: number;
  confidence: 'High' | 'Moderate' | 'Low';
  homographyMatrix?: number[][];
}

export interface DefectZone {
  id: string;
  scrapId: string;
  label: string;
  description: string;
  polygon: Polygon; // in mm
  areaMm2: number;
  source: 'initial' | 'hidden_damage';
  stateVersion: number;
  createdAt: string;
}

export interface ConfirmedCutRegion {
  id: string;
  scrapId: string;
  panelId: string;
  panelCode: string;
  roleId: string;
  roleName: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
  areaMm2: number;
  stateVersion: number;
  confirmedAt: string;
}

export interface ResidualComponent {
  componentIndex: number;
  polygon: Polygon; // outer ring in mm
  holes: Polygon[]; // inner holes in mm
  areaMm2: number;
  boundingBox: RectMm;
}

export interface FabricScrap {
  id: string;
  sessionId: string;
  scrapCode: string;
  materialType: string;
  grainDirectionDeg: number; // 0 or 90
  rawImageUrl: string;
  rectifiedImageUrl: string;
  widthMm: number;
  heightMm: number;
  calibration?: CalibrationData;
  outerBoundary: Polygon; // in mm
  rawAreaMm2: number;
  operatorConfirmed: boolean;
  defects: DefectZone[];
  confirmedCuts: ConfirmedCutRegion[];
  residualComponents?: ResidualComponent[];
  residualAreaMm2?: number;
  createdAt: string;
}

export interface PatternComponentRole {
  roleId: string;
  name: string;
  shortPrefix: string; // e.g. 'B', 'H', 'P'
  quantityPerKit: number;
  cutWidthMm: number;
  cutHeightMm: number;
  finishedWidthMm: number;
  finishedHeightMm: number;
  seamAllowanceMm: number;
  hemAllowanceMm: number;
  grainAxis: 'vertical' | 'horizontal' | 'any';
  approvedRotations: number[];
  isExternalSupply: boolean;
  externalSupplyName?: string;
}

export interface PatternJoinedVariant {
  variantId: string;
  name: string;
  replacesRoleId: string;
  subpanelCount: number;
  subpanelWidthMm: number;
  subpanelHeightMm: number;
  joiningAllowanceMm: number; // 10 mm on each joining edge
  maxJoinsPerKit: number; // 1
  additionalSeamLengthMm: number; // 280 mm
  assembledWidthMm: number;
  assembledHeightMm: number; // 175 + 175 - 10 - 10 = 330 mm
  subpanelPrefix: string; // 'P'
}

export interface PatternDefinition {
  id: string; // e.g. 'K1', 'K2'
  code: string;
  name: string;
  description: string;
  materialRequirement: string;
  sewingInstructions: string[];
  roles: PatternComponentRole[];
  variants: PatternJoinedVariant[];
  estimatedAreaMm2: number;
  isBuiltIn: boolean;
  createdAt: string;
}

export interface PhysicalPanel {
  id: string;
  panelCode: string; // B01, H01, H02, P01, P02
  sessionId: string;
  scrapId: string;
  scrapCode: string;
  patternId: string;
  roleId: string;
  roleName: string;
  widthMm: number;
  heightMm: number;
  materialType: string;
  condition: 'Usable' | 'Damaged';
  status: 'Cut - Unassigned' | 'Assigned' | 'Stitched' | 'Damaged';
  assignedKitId: string | null;
  confirmedCutId: string;
  isSubpanel: boolean;
  createdAt: string;
}

export interface CandidatePlacement {
  id: string;
  scrapId: string;
  scrapCode: string;
  componentIndex: number;
  patternId: string;
  roleId: string;
  roleName: string;
  panelCode: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
  areaMm2: number;
  isSubpanel: boolean;
  subpanelGroupId?: string;
  joinSeamLengthMm: number;
}

export interface KitRoleFulfillment {
  roleId: string;
  roleName: string;
  requiredCount: number;
  fulfilledCount: number;
  assignments: {
    sourceType: 'existing_panel' | 'new_cut' | 'joined_new_cuts' | 'external_supply';
    panelIds: string[];
    panelCodes: string[];
    placementIds: string[];
    assembledDimensionsMm?: string;
    joiningAllowanceMm?: number;
    seamLengthMm?: number;
  }[];
}

export interface KitAssignment {
  kitId: string;
  kitNumber: number;
  patternId: string;
  patternName: string;
  variantUsed: string | null; // null or 'V_JOINED'
  isComplete: boolean;
  roles: KitRoleFulfillment[];
}

export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  affectedId?: string;
  affectedLabel?: string;
}

export interface ValidationResult {
  valid: boolean;
  checkedAt: string;
  stateVersion: number;
  checksPassed: string[];
  errors: ValidationIssue[];
}

export interface CuttingPlan {
  id: string;
  sessionId: string;
  stateVersion: number;
  method: OptimisationMethod;
  solverStatus: SolverStatus;
  isStale: boolean;
  solveTimeMs: number;
  completeKitsRecovered: number;
  totalRequestedKits: number;
  totalNewAreaMm2: number;
  totalAdditionalSeamMm: number;
  reusedPanelIds: string[];
  reusedPanelCodes: string[];
  placements: CandidatePlacement[];
  kitAssignments: KitAssignment[];
  explanation: string[];
  validationResult: ValidationResult;
  createdAt: string;
}

export interface DamageEvent {
  id: string;
  sessionId: string;
  scrapId: string;
  scrapCode: string;
  defectId: string;
  description: string;
  damagedAreaMm2: number;
  invalidatedPlacementIds: string[];
  previousStateVersion: number;
  newStateVersion: number;
  createdAt: string;
}

export interface EventHistoryEntry {
  seq: number;
  id: string;
  sessionId: string;
  eventType: string;
  stateVersion: number;
  summary: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface EvaluationRun {
  id: string;
  sessionId: string;
  stateVersion: number;
  method: OptimisationMethod;
  methodLabel: string;
  solverStatus: SolverStatus;
  completeKits: number;
  kitCompletionRatePct: number;
  existingPanelsReused: number;
  newFabricAreaMm2: number;
  remainingUsableAreaMm2: number;
  damagedAreaMm2: number;
  additionalSeamLengthMm: number;
  recoveryTimeMs: number;
  validationPassed: boolean;
  validationFailuresCount: number;
  unassignedInventoryCount: number;
  createdAt: string;
}

export interface SessionOrderItem {
  patternId: string;
  quantity: number;
}

export interface CuttingSession {
  id: string;
  name: string;
  operatorName: string;
  isDemo: boolean;
  status: 'Draft' | 'Calibrated' | 'Optimised' | 'Cutting' | 'Damaged' | 'Recovered' | 'Completed';
  stateVersion: number;
  orders: SessionOrderItem[];
  externalSupplies: {
    drawstringCordCount: number;
  };
  solverParams: SolverParameters;
  createdAt: string;
  updatedAt: string;
}

export interface SessionDetailResponse {
  session: CuttingSession;
  scraps: FabricScrap[];
  panels: PhysicalPanel[];
  plans: CuttingPlan[];
  activePlan: CuttingPlan | null;
  damageEvents: DamageEvent[];
  eventHistory: EventHistoryEntry[];
  evaluationRuns: EvaluationRun[];
}

export interface DashboardSummary {
  totalSessions: number;
  activeSessions: number;
  totalFabricProcessedM2: number;
  totalFabricReusedM2: number;
  totalKitsRecovered: number;
  availableCutPanels: number;
  materialAwaitingAllocationM2: number;
  recentSessions: {
    id: string;
    name: string;
    operatorName: string;
    status: string;
    stateVersion: number;
    isDemo: boolean;
    kitsRecovered: number;
    totalKitsOrdered: number;
    scrapCount: number;
    updatedAt: string;
  }[];
  utilizationBySession: {
    name: string;
    usableM2: number;
    reusedM2: number;
    damagedM2: number;
  }[];
  kitsOverTime: {
    date: string;
    kits: number;
  }[];
  panelInventoryBreakdown: {
    status: string;
    count: number;
  }[];
  recentDamageEvents: DamageEvent[];
  recentRecoveryPlans: {
    planId: string;
    sessionId: string;
    sessionName: string;
    method: OptimisationMethod;
    kitsRecovered: number;
    reusedPanels: number;
    solveTimeMs: number;
    createdAt: string;
  }[];
}
