import polygonClipping, { type Pair, type Ring, type MultiPolygon } from 'polygon-clipping';
import type {
  Point2D,
  Polygon,
  RectMm,
  FabricScrap,
  ResidualComponent,
  SolverParameters,
} from '../src/shared/types.ts';

export function computePolygonAreaMm2(poly: Polygon): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

export function polygonBoundingBox(poly: Polygon): RectMm {
  if (poly.length === 0) {
    return { xMm: 0, yMm: 0, widthMm: 0, heightMm: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    xMm: minX,
    yMm: minY,
    widthMm: Math.max(0, maxX - minX),
    heightMm: Math.max(0, maxY - minY),
  };
}

function ensureCCW(poly: Polygon): Polygon {
  let signed = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    signed += (b.x - a.x) * (b.y + a.y);
  }
  // In standard y-down screen/mm coords, shoelace signed sum > 0 means CW, < 0 means CCW.
  // Normalize consistently so outward edge normal calculation is deterministic.
  if (signed > 0) {
    return [...poly].reverse();
  }
  return poly;
}

function toRing(poly: Polygon): Ring {
  if (poly.length === 0) return [];
  const ring: Ring = poly.map((p) => [p.x, p.y] as Pair);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return ring;
}

function fromRing(ring: Ring): Polygon {
  if (ring.length <= 1) return [];
  const last = ring[ring.length - 1];
  const first = ring[0];
  const len =
    last[0] === first[0] && last[1] === first[1] ? ring.length - 1 : ring.length;
  const pts: Polygon = [];
  for (let i = 0; i < len; i++) {
    pts.push({ x: Number(ring[i][0].toFixed(3)), y: Number(ring[i][1].toFixed(3)) });
  }
  return pts;
}

/**
 * Offsets a simple polygon outward (distance > 0) or inward (distance < 0)
 * using edge normal displacement + miter intersection clamping.
 */
export function offsetPolygon(poly: Polygon, distance: number): Polygon {
  if (poly.length < 3 || Math.abs(distance) < 1e-6) return poly;
  const normPoly = ensureCCW(poly);
  const n = normPoly.length;
  const result: Polygon = [];

  for (let i = 0; i < n; i++) {
    const prev = normPoly[(i - 1 + n) % n];
    const curr = normPoly[i];
    const next = normPoly[(i + 1) % n];

    const e1x = curr.x - prev.x;
    const e1y = curr.y - prev.y;
    const l1 = Math.hypot(e1x, e1y) || 1;
    // Outward normal for CCW in y-up / CW in y-down:
    // ensureCCW leaves signed < 0 => in y-down that's CCW => outward normal is (dy, -dx)
    const n1x = e1y / l1;
    const n1y = -e1x / l1;

    const e2x = next.x - curr.x;
    const e2y = next.y - curr.y;
    const l2 = Math.hypot(e2x, e2y) || 1;
    const n2x = e2y / l2;
    const n2y = -e2x / l2;

    const bisX = n1x + n2x;
    const bisY = n1y + n2y;
    const bisLen = Math.hypot(bisX, bisY);

    if (bisLen < 1e-5) {
      result.push({
        x: curr.x + n1x * distance,
        y: curr.y + n1y * distance,
      });
    } else {
      const ux = bisX / bisLen;
      const uy = bisY / bisLen;
      const cosHalf = ux * n1x + uy * n1y;
      const scale = Math.min(2.5, 1 / Math.max(0.4, Math.abs(cosHalf)));
      result.push({
        x: curr.x + ux * distance * scale,
        y: curr.y + uy * distance * scale,
      });
    }
  }
  return result;
}

export function rectToPolygon(rect: RectMm, expandMm = 0): Polygon {
  return [
    { x: rect.xMm - expandMm, y: rect.yMm - expandMm },
    { x: rect.xMm + rect.widthMm + expandMm, y: rect.yMm - expandMm },
    {
      x: rect.xMm + rect.widthMm + expandMm,
      y: rect.yMm + rect.heightMm + expandMm,
    },
    { x: rect.xMm - expandMm, y: rect.yMm + rect.heightMm + expandMm },
  ];
}

export function pointInRing(pt: Point2D, ring: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;

    // Check boundary proximity within 0.05 mm tolerance
    if (pointToSegmentDistance(pt, ring[j], ring[i]) <= 0.05) {
      return true;
    }

    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToSegmentDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function pointInComponent(pt: Point2D, comp: ResidualComponent): boolean {
  if (!pointInRing(pt, comp.polygon)) return false;
  for (const hole of comp.holes) {
    // Strictly inside hole (with tiny shrink so boundary touches don't false-positive)
    if (pointInRingStrict(pt, hole)) return false;
  }
  return true;
}

function pointInRingStrict(pt: Point2D, ring: Polygon): boolean {
  if (pointToRingBoundaryMinDist(pt, ring) <= 0.05) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToRingBoundaryMinDist(pt: Point2D, ring: Polygon): number {
  let minD = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const d = pointToSegmentDistance(pt, ring[i], ring[(i + 1) % ring.length]);
    if (d < minD) minD = d;
  }
  return minD;
}

function ccw(A: Point2D, B: Point2D, C: Point2D): number {
  return (C.y - A.y) * (B.x - A.x) - (B.y - A.y) * (C.x - A.x);
}

function properSegmentsIntersect(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): boolean {
  const d1 = ccw(a1, a2, b1);
  const d2 = ccw(a1, a2, b2);
  const d3 = ccw(b1, b2, a1);
  const d4 = ccw(b1, b2, a2);
  const eps = 1e-4;
  return (
    ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
    ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))
  );
}

/**
 * Computes exact safe residual connected components for a scrap after:
 * 1. Eroding outer boundary by boundaryUncertaintyMm
 * 2. Subtracting defects expanded by defectExclusionMarginMm
 * 3. Subtracting confirmed cuts expanded by intercutClearanceMm
 */
export function computeResidualComponents(
  scrap: FabricScrap,
  params: SolverParameters
): ResidualComponent[] {
  if (!scrap.outerBoundary || scrap.outerBoundary.length < 3) return [];

  // Contract outer boundary conservatively by boundaryUncertaintyMm
  const erodedOuter =
    params.boundaryUncertaintyMm > 0
      ? offsetPolygon(scrap.outerBoundary, -params.boundaryUncertaintyMm)
      : scrap.outerBoundary;

  const baseRing = toRing(erodedOuter);
  if (baseRing.length < 4) return [];

  // Intersect with raw outer boundary to prevent miter self-intersection artifacts
  let current: MultiPolygon = polygonClipping.intersection(
    [toRing(scrap.outerBoundary)],
    [baseRing]
  );

  // Subtract each defect expanded by defectExclusionMarginMm
  for (const defect of scrap.defects) {
    if (defect.polygon.length < 3) continue;
    const expanded =
      params.defectExclusionMarginMm > 0
        ? offsetPolygon(defect.polygon, params.defectExclusionMarginMm)
        : defect.polygon;
    const defectGeom = [toRing(expanded)];
    current = polygonClipping.difference(current, defectGeom);
    if (current.length === 0) break;
  }

  // Permanently subtract each confirmed cut expanded by intercutClearanceMm
  for (const cut of scrap.confirmedCuts) {
    const cutPoly = rectToPolygon(
      {
        xMm: cut.xMm,
        yMm: cut.yMm,
        widthMm: cut.widthMm,
        heightMm: cut.heightMm,
      },
      params.intercutClearanceMm
    );
    current = polygonClipping.difference(current, [toRing(cutPoly)]);
    if (current.length === 0) break;
  }

  const components: ResidualComponent[] = [];
  let idx = 0;

  for (const poly of current) {
    if (!poly || poly.length === 0) continue;
    const outer = fromRing(poly[0]);
    const outerArea = computePolygonAreaMm2(outer);
    if (outerArea < 100) continue; // prune tiny numerical slivers < 1 cm²

    const holes: Polygon[] = [];
    let holeArea = 0;
    for (let h = 1; h < poly.length; h++) {
      const holePts = fromRing(poly[h]);
      const ha = computePolygonAreaMm2(holePts);
      if (ha > 10) {
        holes.push(holePts);
        holeArea += ha;
      }
    }

    const netArea = Math.max(0, outerArea - holeArea);
    if (netArea < 100) continue;

    components.push({
      componentIndex: idx++,
      polygon: outer,
      holes,
      areaMm2: Math.round(netArea),
      boundingBox: polygonBoundingBox(outer),
    });
  }

  return components;
}

/**
 * Exact polygon containment check for an axis-aligned rectangle inside a ResidualComponent.
 * Checks bounding box, all 4 corners, dense edge sampling, center, and polygon edge intersections.
 */
export function isRectInsideResidualComponent(
  rect: RectMm,
  comp: ResidualComponent,
  sampleStepMm = 5
): boolean {
  const bb = comp.boundingBox;
  if (
    rect.xMm < bb.xMm - 0.05 ||
    rect.yMm < bb.yMm - 0.05 ||
    rect.xMm + rect.widthMm > bb.xMm + bb.widthMm + 0.05 ||
    rect.yMm + rect.heightMm > bb.yMm + bb.heightMm + 0.05
  ) {
    return false;
  }

  const corners: Point2D[] = [
    { x: rect.xMm, y: rect.yMm },
    { x: rect.xMm + rect.widthMm, y: rect.yMm },
    { x: rect.xMm + rect.widthMm, y: rect.yMm + rect.heightMm },
    { x: rect.xMm, y: rect.yMm + rect.heightMm },
  ];

  for (const c of corners) {
    if (!pointInComponent(c, comp)) return false;
  }

  // Sample perimeter + interior grid conservatively
  const step = Math.max(5, Math.min(sampleStepMm * 2, 15));
  for (let x = rect.xMm; x <= rect.xMm + rect.widthMm; x += step) {
    if (!pointInComponent({ x, y: rect.yMm }, comp)) return false;
    if (!pointInComponent({ x, y: rect.yMm + rect.heightMm }, comp)) return false;
  }
  for (let y = rect.yMm; y <= rect.yMm + rect.heightMm; y += step) {
    if (!pointInComponent({ x: rect.xMm, y }, comp)) return false;
    if (!pointInComponent({ x: rect.xMm + rect.widthMm, y }, comp)) return false;
  }

  // Check center and quarter points against interior holes
  if (
    !pointInComponent(
      { x: rect.xMm + rect.widthMm / 2, y: rect.yMm + rect.heightMm / 2 },
      comp
    )
  ) {
    return false;
  }

  // Edge intersection check against outer ring and holes
  const rectEdges: [Point2D, Point2D][] = [
    [corners[0], corners[1]],
    [corners[1], corners[2]],
    [corners[2], corners[3]],
    [corners[3], corners[0]],
  ];

  const allRings = [comp.polygon, ...comp.holes];
  for (const ring of allRings) {
    for (let i = 0; i < ring.length; i++) {
      const e1 = ring[i];
      const e2 = ring[(i + 1) % ring.length];
      for (const [r1, r2] of rectEdges) {
        if (properSegmentsIntersect(r1, r2, e1, e2)) return false;
      }
    }
  }

  // Also ensure no hole vertex lies strictly inside the rectangle
  for (const hole of comp.holes) {
    for (const v of hole) {
      if (
        v.x > rect.xMm + 0.05 &&
        v.x < rect.xMm + rect.widthMm - 0.05 &&
        v.y > rect.yMm + 0.05 &&
        v.y < rect.yMm + rect.heightMm - 0.05
      ) {
        return false;
      }
    }
  }

  return true;
}

export function rectsOverlapWithClearance(
  a: RectMm,
  b: RectMm,
  clearanceMm: number
): boolean {
  return !(
    a.xMm + a.widthMm + clearanceMm <= b.xMm + 0.01 ||
    b.xMm + b.widthMm + clearanceMm <= a.xMm + 0.01 ||
    a.yMm + a.heightMm + clearanceMm <= b.yMm + 0.01 ||
    b.yMm + b.heightMm + clearanceMm <= a.yMm + 0.01
  );
}

/**
 * Builds a conservative binary rasterisation grid of a ResidualComponent at gridResolutionMm.
 * A grid cell [gx, gy] is true ONLY if all 4 corners + center of that cell are inside the safe component.
 */
export interface ConservativeGrid {
  originX: number;
  originY: number;
  resMm: number;
  cols: number;
  rows: number;
  cells: Uint8Array;
}

export function buildConservativeGrid(
  comp: ResidualComponent,
  resMm: number
): ConservativeGrid {
  const bb = comp.boundingBox;
  const originX = Math.floor(bb.xMm / resMm) * resMm;
  const originY = Math.floor(bb.yMm / resMm) * resMm;
  const cols = Math.max(1, Math.ceil((bb.xMm + bb.widthMm - originX) / resMm));
  const rows = Math.max(1, Math.ceil((bb.yMm + bb.heightMm - originY) / resMm));
  const cells = new Uint8Array(cols * rows);

  for (let r = 0; r < rows; r++) {
    const y0 = originY + r * resMm;
    const y1 = y0 + resMm;
    const ym = (y0 + y1) / 2;
    for (let c = 0; c < cols; c++) {
      const x0 = originX + c * resMm;
      const x1 = x0 + resMm;
      const xm = (x0 + x1) / 2;
      if (
        pointInComponent({ x: xm, y: ym }, comp) &&
        pointInComponent({ x: x0, y: y0 }, comp) &&
        pointInComponent({ x: x1, y: y0 }, comp) &&
        pointInComponent({ x: x1, y: y1 }, comp) &&
        pointInComponent({ x: x0, y: y1 }, comp)
      ) {
        cells[r * cols + c] = 1;
      }
    }
  }

  return { originX, originY, resMm, cols, rows, cells };
}

export function isRectValidOnConservativeGrid(
  rect: RectMm,
  grid: ConservativeGrid
): boolean {
  const c0 = Math.floor((rect.xMm - grid.originX + 1e-4) / grid.resMm);
  const r0 = Math.floor((rect.yMm - grid.originY + 1e-4) / grid.resMm);
  const c1 = Math.ceil((rect.xMm + rect.widthMm - grid.originX - 1e-4) / grid.resMm);
  const r1 = Math.ceil((rect.yMm + rect.heightMm - grid.originY - 1e-4) / grid.resMm);

  if (c0 < 0 || r0 < 0 || c1 > grid.cols || r1 > grid.rows) return false;

  for (let r = r0; r < r1; r++) {
    for (let c = c0; c < c1; c++) {
      if (grid.cells[r * grid.cols + c] === 0) return false;
    }
  }
  return true;
}

/**
 * Solves 3x3 perspective homography H mapping 4 source points -> 4 destination points
 * using Direct Linear Transform (DLT) and Gaussian elimination with partial pivoting.
 */
export function computeHomographyMatrix(
  src: Point2D[],
  dst: Point2D[]
): number[][] {
  if (src.length !== 4 || dst.length !== 4) {
    throw new Error('Exactly 4 point correspondences are required for homography.');
  }

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const n = 8;
  const aug = A.map((row, idx) => [...row, b[idx]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(aug[row][col]) > Math.abs(aug[pivotRow][col])) {
        pivotRow = row;
      }
    }
    [aug[col], aug[pivotRow]] = [aug[pivotRow], aug[col]];

    const pivot = aug[col][col];
    if (Math.abs(pivot) < 1e-10) {
      throw new Error('Degenerate calibration points: collinear points cannot define perspective.');
    }

    for (let j = col; j <= n; j++) aug[col][j] /= pivot;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = aug[row][col];
      for (let j = col; j <= n; j++) {
        aug[row][j] -= factor * aug[col][j];
      }
    }
  }

  const h = aug.map((row) => row[n]);
  return [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1],
  ];
}

export function applyHomography(H: number[][], p: Point2D): Point2D {
  const w = H[2][0] * p.x + H[2][1] * p.y + H[2][2];
  return {
    x: (H[0][0] * p.x + H[0][1] * p.y + H[0][2]) / w,
    y: (H[1][0] * p.x + H[1][1] * p.y + H[1][2]) / w,
  };
}
