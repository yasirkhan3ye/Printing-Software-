import React from 'react';
import {
  AssetRecord,
  GridMetrics,
  PaperSpec,
  SheetLayout,
} from '../types/studio';
import { getCellOriginMm } from '../utils/gridMath';
import { CellContentRenderer } from './CellContentRenderer';

interface PrintSheetLayerProps {
  spec: PaperSpec;
  metrics: GridMetrics;
  layout: SheetLayout;
  assetsById: Record<string, AssetRecord>;
  showCutGuides: boolean;
}

/**
 * Hidden on screen, visible ONLY during @media print.
 * Uses exact CSS millimeter units and leaves empty/null slots 100% blank.
 */
export const PrintSheetLayer: React.FC<PrintSheetLayerProps> = ({
  spec,
  metrics,
  layout,
  assetsById,
  showCutGuides,
}) => {
  const totalSlots = spec.rows * spec.cols;

  return (
    <div className="hidden print:block bg-white">
      <style>{`@media print { @page { size: ${metrics.paperWidthMm}mm ${metrics.paperHeightMm}mm; margin: 0; } }`}</style>
      {layout.map((page, pIdx) => (
        <div
          key={pIdx}
          className="print-sheet-page relative bg-white"
          style={{
            width: `${metrics.paperWidthMm}mm`,
            height: `${metrics.paperHeightMm}mm`,
          }}
        >
          {Array.from({ length: totalSlots }).map((_, slotIdx) => {
            const cell = page[slotIdx];
            if (!cell) return null; // Empty/already-used paper slots output zero ink & zero borders!

            const row = Math.floor(slotIdx / spec.cols);
            const col = slotIdx % spec.cols;
            const { xMm, yMm } = getCellOriginMm(spec, metrics, row, col);

            return (
              <div
                key={slotIdx}
                className="absolute overflow-hidden box-border"
                style={{
                  left: `${xMm}mm`,
                  top: `${yMm}mm`,
                  width: `${metrics.cellWidthMm}mm`,
                  height: `${metrics.cellHeightMm}mm`,
                  border: showCutGuides ? '0.15mm dashed #a1a1aa' : 'none',
                }}
              >
                <CellContentRenderer
                  item={cell}
                  cellWidthMm={metrics.cellWidthMm}
                  cellHeightMm={metrics.cellHeightMm}
                  assetsById={assetsById}
                  isPrintMode
                />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};
