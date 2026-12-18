import type { CalibrationPoint, Point2D, Polygon } from '../shared/types';

/**
 * Computes 3x3 homography matrix mapping dst -> src (for inverse warping)
 * or src -> dst. Uses Gaussian elimination with partial pivoting.
 */
export function solveHomography(src: Point2D[], dst: Point2D[]): number[][] {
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
  const aug = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivotRow][col])) pivotRow = r;
    }
    [aug[col], aug[pivotRow]] = [aug[pivotRow], aug[col]];
    const piv = aug[col][col];
    if (Math.abs(piv) < 1e-10) throw new Error('Calibration points are collinear.');
    for (let j = col; j <= n; j++) aug[col][j] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = aug[r][col];
      for (let j = col; j <= n; j++) aug[r][j] -= f * aug[col][j];
    }
  }
  const h = aug.map((row) => row[n]);
  return [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1],
  ];
}

/**
 * Performs true pixel-by-pixel perspective rectification on an HTMLImageElement
 * mapping the 4 selected calibration points (in image pixels) onto a metric rectangle
 * of size targetWidthMm x targetHeightMm.
 * Also performs color-contrast fabric foreground segmentation + simplified outer boundary estimation!
 */
export async function rectifyAndSegmentFabricImage(input: {
  imageUrl: string;
  points: CalibrationPoint[]; // TL, TR, BR, BL in natural pixel coordinates
  targetWidthMm: number;
  targetHeightMm: number;
}): Promise<{
  rectifiedDataUrl: string;
  estimatedBoundaryMm: Polygon;
  foregroundMaskRatio: number;
}> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load fabric image for rectification.'));
    el.src = input.imageUrl;
  });

  // Draw source image onto offscreen canvas to read RGBA pixels
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = img.naturalWidth;
  srcCanvas.height = img.naturalHeight;
  const srcCtx = srcCanvas.getContext('2d')!;
  srcCtx.drawImage(img, 0, 0);
  const srcData = srcCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);

  // Target rectified canvas size (capped to 900px max dimension for crispness + speed)
  const maxOut = 900;
  const scale = Math.min(
    maxOut / input.targetWidthMm,
    maxOut / input.targetHeightMm,
    2.0
  );
  const outW = Math.max(200, Math.round(input.targetWidthMm * scale));
  const outH = Math.max(200, Math.round(input.targetHeightMm * scale));

  // Solve inverse homography: dst (outW x outH) -> src (image px)
  const dstPts: Point2D[] = [
    { x: 0, y: 0 },
    { x: outW, y: 0 },
    { x: outW, y: outH },
    { x: 0, y: outH },
  ];
  const srcPts: Point2D[] = input.points.map((p) => ({ x: p.px, y: p.py }));
  const Hinv = solveHomography(dstPts, srcPts);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(outW, outH);

  const sW = srcCanvas.width;
  const sH = srcCanvas.height;
  const sBuf = srcData.data;
  const dBuf = outImg.data;

  // Estimate background RGB color from 4 corner border strips of rectified frame
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = Hinv[2][0] * x + Hinv[2][1] * y + Hinv[2][2];
      const sx = (Hinv[0][0] * x + Hinv[0][1] * y + Hinv[0][2]) / denom;
      const sy = (Hinv[1][0] * x + Hinv[1][1] * y + Hinv[1][2]) / denom;

      const ix = Math.round(sx);
      const iy = Math.round(sy);
      const di = (y * outW + x) * 4;

      if (ix >= 0 && ix < sW && iy >= 0 && iy < sH) {
        const si = (iy * sW + ix) * 4;
        dBuf[di] = sBuf[si];
        dBuf[di + 1] = sBuf[si + 1];
        dBuf[di + 2] = sBuf[si + 2];
        dBuf[di + 3] = 255;
      } else {
        dBuf[di] = 225;
        dBuf[di + 1] = 223;
        dBuf[di + 2] = 216;
        dBuf[di + 3] = 255;
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);

  // Foreground fabric segmentation using border color reference + grid downsampling
  const gridCols = 80;
  const gridRows = Math.max(40, Math.round((80 * outH) / outW));
  const cellW = outW / gridCols;
  const cellH = outH / gridRows;

  // Sample border cells to estimate table/mat background RGB
  let bgR = 0,
    bgG = 0,
    bgB = 0,
    bgCount = 0;
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      if (r === 0 || r === gridRows - 1 || c === 0 || c === gridCols - 1) {
        const px = Math.min(outW - 1, Math.floor((c + 0.5) * cellW));
        const py = Math.min(outH - 1, Math.floor((r + 0.5) * cellH));
        const idx = (py * outW + px) * 4;
        bgR += dBuf[idx];
        bgG += dBuf[idx + 1];
        bgB += dBuf[idx + 2];
        bgCount++;
      }
    }
  }
  bgR /= bgCount || 1;
  bgG /= bgCount || 1;
  bgB /= bgCount || 1;

  const mask = new Uint8Array(gridCols * gridRows);
  let fgCount = 0;
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const px = Math.min(outW - 1, Math.floor((c + 0.5) * cellW));
      const py = Math.min(outH - 1, Math.floor((r + 0.5) * cellH));
      const idx = (py * outW + px) * 4;
      const dist = Math.hypot(
        dBuf[idx] - bgR,
        dBuf[idx + 1] - bgG,
        dBuf[idx + 2] - bgB
      );
      if (dist > 34) {
        mask[r * gridCols + c] = 1;
        fgCount++;
      }
    }
  }

  // Extract boundary polygon in mm from the binary mask using radial/hull or row-span envelope
  let estimatedBoundaryMm: Polygon;
  const ratio = fgCount / (gridCols * gridRows);
  if (ratio > 0.08 && ratio < 0.92) {
    // Trace left/right envelope across foreground rows to form an irregular scrap contour
    const leftPts: Point2D[] = [];
    const rightPts: Point2D[] = [];
    for (let r = 0; r < gridRows; r += 3) {
      let minC = -1;
      let maxC = -1;
      for (let c = 0; c < gridCols; c++) {
        if (mask[r * gridCols + c] === 1) {
          if (minC === -1) minC = c;
          maxC = c;
        }
      }
      if (minC !== -1 && maxC - minC >= 3) {
        const yMm = Number((((r + 0.5) / gridRows) * input.targetHeightMm).toFixed(1));
        leftPts.push({
          x: Number(((minC / gridCols) * input.targetWidthMm).toFixed(1)),
          y: yMm,
        });
        rightPts.push({
          x: Number((((maxC + 1) / gridCols) * input.targetWidthMm).toFixed(1)),
          y: yMm,
        });
      }
    }

    if (leftPts.length >= 3) {
      estimatedBoundaryMm = simplifyPolygon(
        [...rightPts, ...leftPts.reverse()],
        Math.max(4, input.targetWidthMm * 0.012)
      );
    } else {
      estimatedBoundaryMm = defaultInsetPolygon(input.targetWidthMm, input.targetHeightMm);
    }
  } else {
    estimatedBoundaryMm = defaultInsetPolygon(input.targetWidthMm, input.targetHeightMm);
  }

  return {
    rectifiedDataUrl: outCanvas.toDataURL('image/jpeg', 0.9),
    estimatedBoundaryMm,
    foregroundMaskRatio: Number(ratio.toFixed(2)),
  };
}

function defaultInsetPolygon(w: number, h: number): Polygon {
  const m = Math.round(Math.min(w, h) * 0.04);
  return [
    { x: m, y: m },
    { x: w - m, y: m },
    { x: w - m, y: h - m },
    { x: m, y: h - m },
  ];
}

function perpendicularDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
}

export function simplifyPolygon(pts: Polygon, epsilon: number): Polygon {
  if (pts.length <= 4) return pts;
  let dmax = 0;
  let index = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDist(pts[i], pts[0], pts[end]);
    if (d > dmax) {
      index = i;
      dmax = d;
    }
  }
  if (dmax > epsilon) {
    const rec1 = simplifyPolygon(pts.slice(0, index + 1), epsilon);
    const rec2 = simplifyPolygon(pts.slice(index), epsilon);
    return [...rec1.slice(0, -1), ...rec2];
  }
  return [pts[0], pts[end]];
}
