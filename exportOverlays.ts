import { jsPDF } from 'jspdf';
import type { CuttingPlan, CuttingSession, FabricScrap } from '../shared/types';

const A4_W_MM = 210;
const A4_H_MM = 297;
const MARGIN_MM = 12;
const PRINTABLE_W_MM = A4_W_MM - 2 * MARGIN_MM; // 186 mm
const PRINTABLE_H_MM = A4_H_MM - 2 * MARGIN_MM - 16; // 257 mm (leave header/footer space)

/**
 * Generates an exact 1:1 millimetre SVG cutting overlay for a given scrap and validated plan.
 * Never scales down arbitrarily — uses true mm SVG viewBox and physical width/height attributes.
 */
export function buildCuttingOverlaySvg(input: {
  session: CuttingSession;
  scrap: FabricScrap;
  plan: CuttingPlan;
}): string {
  const { session, scrap, plan } = input;
  const w = Math.max(scrap.widthMm, 120);
  const h = Math.max(scrap.heightMm + 45, 160);

  const placements = plan.placements.filter((p) => p.scrapId === scrap.id);
  const outerPts = scrap.outerBoundary.map((p) => `${p.x},${p.y}`).join(' ');

  const defectSvg = scrap.defects
    .map(
      (d) =>
        `<polygon points="${d.polygon
          .map((p) => `${p.x},${p.y}`)
          .join(' ')}" fill="rgba(220,38,38,0.18)" stroke="#DC2626" stroke-width="0.8" stroke-dasharray="3,2" />`
    )
    .join('\n');

  const confirmedCutSvg = scrap.confirmedCuts
    .map(
      (c) =>
        `<g>
          <rect x="${c.xMm}" y="${c.yMm}" width="${c.widthMm}" height="${c.heightMm}" fill="rgba(37,99,235,0.12)" stroke="#2563EB" stroke-width="0.8" stroke-dasharray="4,2" />
          <text x="${c.xMm + c.widthMm / 2}" y="${c.yMm + c.heightMm / 2}" text-anchor="middle" font-family="monospace" font-size="7" fill="#1D4ED8">${c.panelCode} (CONFIRMED CUT)</text>
        </g>`
    )
    .join('\n');

  const placementSvg = placements
    .map((p) => {
      const seamInset = 10;
      const cx = p.xMm + p.widthMm / 2;
      const cy = p.yMm + p.heightMm / 2;
      return `<g>
        <rect x="${p.xMm}" y="${p.yMm}" width="${p.widthMm}" height="${p.heightMm}" fill="rgba(217,119,6,0.10)" stroke="#D97706" stroke-width="1.0" />
        <rect x="${p.xMm + seamInset}" y="${p.yMm + seamInset}" width="${Math.max(
          10,
          p.widthMm - 2 * seamInset
        )}" height="${Math.max(
          10,
          p.heightMm - 2 * seamInset
        )}" fill="none" stroke="#1B4332" stroke-width="0.5" stroke-dasharray="2.5,2" />
        <line x1="${cx}" y1="${cy + 14}" x2="${cx}" y2="${cy - 14}" stroke="#1C201D" stroke-width="0.7" />
        <polygon points="${cx},${cy - 16} ${cx - 2.5},${cy - 10} ${cx + 2.5},${cy - 10}" fill="#1C201D" />
        <text x="${cx}" y="${cy - 22}" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="9" fill="#1C201D">${p.panelCode} · ${p.roleName}</text>
        <text x="${cx}" y="${cy + 26}" text-anchor="middle" font-family="monospace" font-size="7" fill="#555C57">${p.widthMm} × ${p.heightMm} mm · Rot ${p.rotationDeg}°</text>
      </g>`;
    })
    .join('\n');

  // 100 mm calibration bar
  const calY = scrap.heightMm + 16;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">
  <rect x="0" y="0" width="${w}" height="${h}" fill="#FFFFFF" />
  <polygon points="${outerPts}" fill="rgba(27,67,50,0.06)" stroke="#1B4332" stroke-width="1.2" />
  ${defectSvg}
  ${confirmedCutSvg}
  ${placementSvg}
  <g transform="translate(10, ${calY})">
    <line x1="0" y1="0" x2="100" y2="0" stroke="#1C201D" stroke-width="1.2" />
    <line x1="0" y1="-4" x2="0" y2="4" stroke="#1C201D" stroke-width="1.2" />
    <line x1="100" y1="-4" x2="100" y2="4" stroke="#1C201D" stroke-width="1.2" />
    <text x="50" y="-5" text-anchor="middle" font-family="monospace" font-size="7" fill="#1C201D">100 mm CALIBRATION BAR (PRINT AT 100% / ACTUAL SIZE)</text>
    <text x="0" y="14" font-family="monospace" font-size="6.5" fill="#555C57">Session: ${session.id} | Scrap: ${scrap.scrapCode} (${scrap.materialType}) | Method: ${plan.method} | State v${plan.stateVersion} | Validated: ${plan.validationResult.valid ? 'PASS' : 'BLOCKED'}</text>
  </g>
</svg>`;
}

/**
 * Generates an A4 Tiled PDF at true 1:1 millimetre scale.
 * Never shrinks large layouts onto one page — tiles horizontally & vertically with alignment crosshairs.
 */
export function exportCuttingOverlayPdf(input: {
  session: CuttingSession;
  scrap: FabricScrap;
  plan: CuttingPlan;
}): void {
  const { session, scrap, plan } = input;
  if (!plan.validationResult.valid) {
    throw new Error('Export blocked: cutting plan has not passed independent validation.');
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const cols = Math.max(1, Math.ceil(scrap.widthMm / PRINTABLE_W_MM));
  const rows = Math.max(1, Math.ceil(scrap.heightMm / PRINTABLE_H_MM));
  const placements = plan.placements.filter((p) => p.scrapId === scrap.id);

  let pageNum = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (pageNum > 0) doc.addPage('a4', 'portrait');
      pageNum++;

      const tileX0 = c * PRINTABLE_W_MM;
      const tileY0 = r * PRINTABLE_H_MM;
      const offsetX = MARGIN_MM - tileX0;
      const offsetY = MARGIN_MM + 12 - tileY0;

      // Header metadata
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(28, 32, 29);
      doc.text(
        `ClothYield 1:1 Cutting Template — ${scrap.scrapCode} (Tile R${r + 1}/C${c + 1} of ${rows}×${cols})`,
        MARGIN_MM,
        10
      );
      doc.setFont('courier', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(85, 92, 87);
      doc.text(
        `Session ${session.id} | State v${plan.stateVersion} | Method ${plan.method} | Print at 100% Actual Size`,
        MARGIN_MM,
        14.5
      );

      // 100 mm calibration bar at top of every tile
      const calX = A4_W_MM - MARGIN_MM - 100;
      doc.setDrawColor(28, 32, 29);
      doc.setLineWidth(0.4);
      doc.line(calX, 11, calX + 100, 11);
      doc.line(calX, 9.5, calX, 12.5);
      doc.line(calX + 100, 9.5, calX + 100, 12.5);
      doc.text('100 mm scale bar', calX + 36, 9);

      // Tile frame & alignment marks
      doc.setDrawColor(180, 180, 175);
      doc.setLineWidth(0.2);
      doc.rect(MARGIN_MM, MARGIN_MM + 12, PRINTABLE_W_MM, PRINTABLE_H_MM);
      // Alignment crosshairs at corners
      const corners = [
        [MARGIN_MM, MARGIN_MM + 12],
        [MARGIN_MM + PRINTABLE_W_MM, MARGIN_MM + 12],
        [MARGIN_MM, MARGIN_MM + 12 + PRINTABLE_H_MM],
        [MARGIN_MM + PRINTABLE_W_MM, MARGIN_MM + 12 + PRINTABLE_H_MM],
      ];
      doc.setDrawColor(27, 67, 50);
      for (const [cx, cy] of corners) {
        doc.line(cx - 3, cy, cx + 3, cy);
        doc.line(cx, cy - 3, cx, cy + 3);
      }

      // Clip inside tile area manually by checking overlap with tile bounds
      // Draw outer boundary edges
      doc.setDrawColor(27, 67, 50);
      doc.setLineWidth(0.5);
      for (let i = 0; i < scrap.outerBoundary.length; i++) {
        const a = scrap.outerBoundary[i];
        const b = scrap.outerBoundary[(i + 1) % scrap.outerBoundary.length];
        if (
          Math.max(a.x, b.x) >= tileX0 &&
          Math.min(a.x, b.x) <= tileX0 + PRINTABLE_W_MM &&
          Math.max(a.y, b.y) >= tileY0 &&
          Math.min(a.y, b.y) <= tileY0 + PRINTABLE_H_MM
        ) {
          doc.line(
            Math.max(MARGIN_MM, Math.min(MARGIN_MM + PRINTABLE_W_MM, a.x + offsetX)),
            Math.max(
              MARGIN_MM + 12,
              Math.min(MARGIN_MM + 12 + PRINTABLE_H_MM, a.y + offsetY)
            ),
            Math.max(MARGIN_MM, Math.min(MARGIN_MM + PRINTABLE_W_MM, b.x + offsetX)),
            Math.max(
              MARGIN_MM + 12,
              Math.min(MARGIN_MM + 12 + PRINTABLE_H_MM, b.y + offsetY)
            )
          );
        }
      }

      // Draw placements overlapping this tile
      for (const p of placements) {
        const ix0 = Math.max(p.xMm, tileX0);
        const iy0 = Math.max(p.yMm, tileY0);
        const ix1 = Math.min(p.xMm + p.widthMm, tileX0 + PRINTABLE_W_MM);
        const iy1 = Math.min(p.yMm + p.heightMm, tileY0 + PRINTABLE_H_MM);
        if (ix1 <= ix0 || iy1 <= iy0) continue;

        doc.setDrawColor(217, 119, 6);
        doc.setLineWidth(0.6);
        doc.rect(ix0 + offsetX, iy0 + offsetY, ix1 - ix0, iy1 - iy0);

        // Seam line (10 mm inset)
        const sx0 = Math.max(p.xMm + 10, tileX0);
        const sy0 = Math.max(p.yMm + 10, tileY0);
        const sx1 = Math.min(p.xMm + p.widthMm - 10, tileX0 + PRINTABLE_W_MM);
        const sy1 = Math.min(p.yMm + p.heightMm - 10, tileY0 + PRINTABLE_H_MM);
        if (sx1 > sx0 && sy1 > sy0) {
          doc.setDrawColor(27, 67, 50);
          doc.setLineWidth(0.25);
          doc.setLineDashPattern([2, 2], 0);
          doc.rect(sx0 + offsetX, sy0 + offsetY, sx1 - sx0, sy1 - sy0);
          doc.setLineDashPattern([], 0);
        }

        // Label inside tile if center is in this tile
        const cx = p.xMm + p.widthMm / 2;
        const cy = p.yMm + p.heightMm / 2;
        if (
          cx >= tileX0 &&
          cx <= tileX0 + PRINTABLE_W_MM &&
          cy >= tileY0 &&
          cy <= tileY0 + PRINTABLE_H_MM
        ) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.setTextColor(28, 32, 29);
          doc.text(`${p.panelCode} (${p.roleName})`, cx + offsetX, cy + offsetY - 4, {
            align: 'center',
          });
          doc.setFont('courier', 'normal');
          doc.setFontSize(8);
          doc.text(
            `${p.widthMm} x ${p.heightMm} mm | Grain ${scrap.grainDirectionDeg} deg`,
            cx + offsetX,
            cy + offsetY + 3,
            { align: 'center' }
          );
          // Grain arrow
          doc.setDrawColor(28, 32, 29);
          doc.setLineWidth(0.4);
          doc.line(cx + offsetX, cy + offsetY + 18, cx + offsetX, cy + offsetY + 7);
          doc.line(cx + offsetX, cy + offsetY + 7, cx + offsetX - 2, cy + offsetY + 10);
          doc.line(cx + offsetX, cy + offsetY + 7, cx + offsetX + 2, cy + offsetY + 10);
        }
      }
    }
  }

  doc.save(`ClothYield_${session.id}_${scrap.scrapCode}_v${plan.stateVersion}_A4_1to1.pdf`);
}
