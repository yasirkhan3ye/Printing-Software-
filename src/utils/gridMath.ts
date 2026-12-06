import { GridMetrics, PaperSpec, Unit } from '../types/studio';

export const MM_PER_INCH = 25.4;

export function mmToUnit(mm: number, unit: Unit): number {
  if (unit === 'in') {
    return Number((mm / MM_PER_INCH).toFixed(3));
  }
  return Number(mm.toFixed(2));
}

export function unitToMm(val: number, unit: Unit): number {
  if (!Number.isFinite(val)) return 0;
  if (unit === 'in') {
    return Number((val * MM_PER_INCH).toFixed(3));
  }
  return Number(val.toFixed(3));
}

export function formatDim(mm: number, unit: Unit): string {
  if (unit === 'in') {
    return `${(mm / MM_PER_INCH).toFixed(2)} in`;
  }
  return `${mm.toFixed(1)} mm`;
}

export function formatInputVal(mm: number, unit: Unit): number {
  if (unit === 'in') {
    return Number((mm / MM_PER_INCH).toFixed(3));
  }
  return Number(mm.toFixed(2));
}

/**
 * Computes exact physical millimeter metrics and overflow checks for any PaperSpec.
 * Canonical dimensions: widthMm and heightMm represent the active sheet orientation.
 */
export function calculateGridMetrics(spec: PaperSpec): GridMetrics {
  const paperWidthMm = Math.max(10, spec.widthMm);
  const paperHeightMm = Math.max(10, spec.heightMm);

  const mLeft = Math.max(0, spec.margins.left);
  const mRight = Math.max(0, spec.margins.right);
  const mTop = Math.max(0, spec.margins.top);
  const mBottom = Math.max(0, spec.margins.bottom);

  const gapX = Math.max(0, spec.gapX);
  const gapY = Math.max(0, spec.gapY);

  const cols = Math.max(1, Math.floor(spec.cols));
  const rows = Math.max(1, Math.floor(spec.rows));

  const printableWidthMm = paperWidthMm - mLeft - mRight;
  const printableHeightMm = paperHeightMm - mTop - mBottom;

  let cellWidthMm: number;
  let cellHeightMm: number;

  if (spec.sizingMode === 'byCount') {
    cellWidthMm = (printableWidthMm - (cols - 1) * gapX) / cols;
    cellHeightMm = (printableHeightMm - (rows - 1) * gapY) / rows;
  } else {
    cellWidthMm = Math.max(2, spec.cellWidthMm);
    cellHeightMm = Math.max(2, spec.cellHeightMm);
  }

  const totalGridWidthMm = cols * cellWidthMm + Math.max(0, cols - 1) * gapX;
  const totalGridHeightMm = rows * cellHeightMm + Math.max(0, rows - 1) * gapY;

  const usedWidthMm = mLeft + totalGridWidthMm + mRight;
  const usedHeightMm = mTop + totalGridHeightMm + mBottom;

  // Small 0.05mm epsilon avoids floating-point false positives on exact fits
  const EPS = 0.05;
  const overflowXMm = usedWidthMm - paperWidthMm > EPS ? usedWidthMm - paperWidthMm : 0;
  const overflowYMm = usedHeightMm - paperHeightMm > EPS ? usedHeightMm - paperHeightMm : 0;

  const invalidCell = cellWidthMm <= 1 || cellHeightMm <= 1 || printableWidthMm <= 1 || printableHeightMm <= 1;
  const fitsPaper = overflowXMm === 0 && overflowYMm === 0 && !invalidCell;

  const maxFitCols =
    cellWidthMm > 0 && printableWidthMm >= cellWidthMm
      ? Math.max(1, Math.floor((printableWidthMm + gapX + EPS) / (cellWidthMm + gapX)))
      : 1;
  const maxFitRows =
    cellHeightMm > 0 && printableHeightMm >= cellHeightMm
      ? Math.max(1, Math.floor((printableHeightMm + gapY + EPS) / (cellHeightMm + gapY)))
      : 1;

  return {
    paperWidthMm,
    paperHeightMm,
    printableWidthMm,
    printableHeightMm,
    cellWidthMm: Math.max(1, cellWidthMm),
    cellHeightMm: Math.max(1, cellHeightMm),
    totalGridWidthMm,
    totalGridHeightMm,
    usedWidthMm,
    usedHeightMm,
    overflowXMm,
    overflowYMm,
    fitsPaper,
    maxFitCols,
    maxFitRows,
  };
}

export function getCellOriginMm(
  spec: PaperSpec,
  metrics: GridMetrics,
  rowIndex: number,
  colIndex: number
): { xMm: number; yMm: number } {
  const xMm = spec.margins.left + colIndex * (metrics.cellWidthMm + spec.gapX);
  const yMm = spec.margins.top + rowIndex * (metrics.cellHeightMm + spec.gapY);
  return { xMm, yMm };
}
