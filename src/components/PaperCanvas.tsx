import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Eraser,
  Moon,
  Plus,
  Ruler,
  Scissors,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  AssetRecord,
  CanvasBackground,
  CellItem,
  GridMetrics,
  PaperSpec,
  SheetLayout,
} from '../types/studio';
import { formatDim, getCellOriginMm, MM_PER_INCH } from '../utils/gridMath';
import { CellContentRenderer } from './CellContentRenderer';

interface PaperCanvasProps {
  spec: PaperSpec;
  metrics: GridMetrics;
  layout: SheetLayout;
  activePage: number;
  canvasBg: CanvasBackground;
  showCutGuides: boolean;
  showRulers: boolean;
  zoom: number; // 0 = auto-fit
  assetsById: Record<string, AssetRecord>;
  selectedTrayItem: CellItem | null;
  onChangeActivePage: (page: number) => void;
  onChangeCanvasBg: (bg: CanvasBackground) => void;
  onAddPage: () => void;
  onDuplicatePage: () => void;
  onDeletePage: (pageIndex: number) => void;
  onClearPage: (pageIndex: number) => void;
  onPlaceItem: (pageIndex: number, slotIndex: number, item: CellItem) => void;
  onMoveOrSwapSlot: (
    fromPage: number,
    fromSlot: number,
    toPage: number,
    toSlot: number
  ) => void;
  onDuplicateNextOpen: (pageIndex: number, slotIndex: number) => void;
  onClearSlot: (pageIndex: number, slotIndex: number) => void;
  onToggleCutGuides: () => void;
  onToggleRulers: () => void;
  onChangeZoom: (zoom: number) => void;
}

export const PaperCanvas: React.FC<PaperCanvasProps> = ({
  spec,
  metrics,
  layout,
  activePage,
  canvasBg,
  showCutGuides,
  showRulers,
  zoom,
  assetsById,
  selectedTrayItem,
  onChangeActivePage,
  onChangeCanvasBg,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  onClearPage,
  onPlaceItem,
  onMoveOrSwapSlot,
  onDuplicateNextOpen,
  onClearSlot,
  onToggleCutGuides,
  onToggleRulers,
  onChangeZoom,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState({ width: 820, height: 680 });
  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setViewportSize({
        width: Math.max(300, el.clientWidth),
        height: Math.max(300, el.clientHeight),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 1 CSS inch = 96px -> 96 / 25.4 = 3.779527559 px/mm at 100% scale
  const BASE_PX_PER_MM = 96 / MM_PER_INCH;

  const pxPerMm = useMemo(() => {
    if (zoom > 0) {
      return BASE_PX_PER_MM * zoom;
    }
    const padding = showRulers ? 96 : 64;
    const availW = Math.max(200, viewportSize.width - padding);
    const availH = Math.max(200, viewportSize.height - padding);
    const fitW = availW / metrics.paperWidthMm;
    const fitH = availH / metrics.paperHeightMm;
    return Math.max(0.8, Math.min(fitW, fitH, BASE_PX_PER_MM * 1.4));
  }, [zoom, showRulers, viewportSize, metrics.paperWidthMm, metrics.paperHeightMm]);

  const sheetPxW = metrics.paperWidthMm * pxPerMm;
  const sheetPxH = metrics.paperHeightMm * pxPerMm;
  const pageCells = layout[activePage] || [];
  const totalSlots = spec.rows * spec.cols;
  const filledCount = pageCells.slice(0, totalSlots).filter(Boolean).length;

  // Compute ruler ticks
  const rulerStepMm = spec.unit === 'in' ? MM_PER_INCH * 0.5 : metrics.paperWidthMm > 250 ? 20 : 10;
  const xTicks = useMemo(() => {
    const arr: number[] = [];
    for (let mm = 0; mm <= metrics.paperWidthMm + 0.01; mm += rulerStepMm) {
      arr.push(mm);
    }
    return arr;
  }, [metrics.paperWidthMm, rulerStepMm]);

  const yTicks = useMemo(() => {
    const arr: number[] = [];
    for (let mm = 0; mm <= metrics.paperHeightMm + 0.01; mm += rulerStepMm) {
      arr.push(mm);
    }
    return arr;
  }, [metrics.paperHeightMm, rulerStepMm]);

  const handleSlotDrop = (e: React.DragEvent, targetSlot: number) => {
    e.preventDefault();
    setDragOverSlot(null);

    const trayJson = e.dataTransfer.getData('application/x-ogps-tray-item');
    if (trayJson) {
      try {
        const item = JSON.parse(trayJson) as CellItem;
        onPlaceItem(activePage, targetSlot, {
          ...item,
          id: `${item.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        });
        return;
      } catch {
        // Ignore parse error
      }
    }

    const slotJson = e.dataTransfer.getData('application/x-ogps-placed-slot');
    if (slotJson) {
      try {
        const { pageIndex, slotIndex } = JSON.parse(slotJson) as {
          pageIndex: number;
          slotIndex: number;
        };
        if (pageIndex !== activePage || slotIndex !== targetSlot) {
          onMoveOrSwapSlot(pageIndex, slotIndex, activePage, targetSlot);
        }
      } catch {
        // Ignore
      }
    }
  };

  const handleSlotClick = (slotIdx: number, existing: CellItem | null) => {
    if (selectedTrayItem) {
      onPlaceItem(activePage, slotIdx, {
        ...selectedTrayItem,
        id: `${selectedTrayItem.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      });
      return;
    }

    if (selectedSlot !== null && selectedSlot !== slotIdx) {
      // Tap-to-swap / tap-to-move when a slot is selected
      onMoveOrSwapSlot(activePage, selectedSlot, activePage, slotIdx);
      setSelectedSlot(null);
      return;
    }

    if (existing) {
      setSelectedSlot(selectedSlot === slotIdx ? null : slotIdx);
    } else {
      setSelectedSlot(null);
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-zinc-100 dark:bg-slate-950">
      {/* Canvas Sub-Toolbar */}
      <div className="h-11 px-4 border-b border-zinc-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0 overflow-x-auto">
        {/* Left: Sheet Geometry Summary & Page Controls */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-slate-300 font-mono tabular-nums whitespace-nowrap">
            <span>
              {formatDim(metrics.paperWidthMm, spec.unit)} ×{' '}
              {formatDim(metrics.paperHeightMm, spec.unit)}
            </span>
            <span aria-hidden="true" className="text-zinc-300 dark:text-slate-600">
              ·
            </span>
            <span>
              {spec.rows}×{spec.cols} ({filledCount}/{totalSlots} filled)
            </span>
          </div>

          <div className="h-4 w-px bg-zinc-200 dark:bg-slate-700" />

          {/* Pagination */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={activePage === 0}
              onClick={() => onChangeActivePage(Math.max(0, activePage - 1))}
              aria-label="Previous page"
              className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-slate-800 disabled:opacity-35 text-zinc-700 dark:text-slate-300"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-mono tabular-nums px-1 text-zinc-700 dark:text-slate-200 whitespace-nowrap">
              Page {activePage + 1} / {layout.length}
            </span>
            <button
              type="button"
              disabled={activePage >= layout.length - 1}
              onClick={() => onChangeActivePage(Math.min(layout.length - 1, activePage + 1))}
              aria-label="Next page"
              className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-slate-800 disabled:opacity-35 text-zinc-700 dark:text-slate-300"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onAddPage}
              title="Add blank page"
              className="ml-1 px-2 py-1 rounded border border-zinc-200 dark:border-slate-700 hover:bg-zinc-50 dark:hover:bg-slate-800 text-xs font-medium text-zinc-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              Page
            </button>
            <button
              type="button"
              onClick={onDuplicatePage}
              title="Duplicate current page"
              className="px-2 py-1 rounded border border-zinc-200 dark:border-slate-700 hover:bg-zinc-50 dark:hover:bg-slate-800 text-xs font-medium text-zinc-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
            >
              <CopyPlus className="w-3 h-3" />
              Clone
            </button>
            {layout.length > 1 && (
              <button
                type="button"
                onClick={() => onDeletePage(activePage)}
                title="Delete current page"
                className="p-1 rounded text-zinc-500 hover:text-red-600 dark:hover:text-red-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Right: Canvas BG, Guides, Rulers, Zoom & Clear */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center p-0.5 rounded bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => onChangeCanvasBg('dark')}
              title="Work on dark canvas"
              className={`px-2 py-0.5 rounded text-xs font-medium flex items-center gap-1 whitespace-nowrap ${
                canvasBg === 'dark'
                  ? 'bg-zinc-900 text-white shadow-xs'
                  : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
              }`}
            >
              <Moon className="w-3 h-3" />
              Dark
            </button>
            <button
              type="button"
              onClick={() => onChangeCanvasBg('white')}
              title="Work on white canvas"
              className={`px-2 py-0.5 rounded text-xs font-medium flex items-center gap-1 whitespace-nowrap ${
                canvasBg === 'white'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
              }`}
            >
              <Sun className="w-3 h-3" />
              White
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleCutGuides}
            className={`px-2.5 py-1 rounded border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              showCutGuides
                ? 'border-orange-600 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300'
                : 'border-zinc-200 dark:border-slate-700 text-zinc-600 dark:text-slate-300 hover:bg-zinc-50 dark:hover:bg-slate-800'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            Cut Guides
          </button>

          <button
            type="button"
            onClick={onToggleRulers}
            className={`px-2.5 py-1 rounded border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              showRulers
                ? 'border-orange-600 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300'
                : 'border-zinc-200 dark:border-slate-700 text-zinc-600 dark:text-slate-300 hover:bg-zinc-50 dark:hover:bg-slate-800'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
            Rulers
          </button>

          <select
            aria-label="Canvas Zoom"
            value={zoom}
            onChange={(e) => onChangeZoom(parseFloat(e.target.value))}
            className="h-7 px-2 rounded border border-zinc-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs text-zinc-700 dark:text-slate-200 focus:outline-none focus:border-orange-600"
          >
            <option value={0}>Fit</option>
            <option value={0.5}>50%</option>
            <option value={0.75}>75%</option>
            <option value={1}>100%</option>
            <option value={1.25}>125%</option>
            <option value={1.5}>150%</option>
          </select>

          <button
            type="button"
            onClick={() => onClearPage(activePage)}
            title="Clear all slots on this page"
            className="px-2.5 py-1 rounded border border-zinc-200 dark:border-slate-700 hover:bg-zinc-50 dark:hover:bg-slate-800 text-xs font-medium text-zinc-600 dark:text-slate-300 flex items-center gap-1 whitespace-nowrap"
          >
            <Eraser className="w-3.5 h-3.5" />
            Clear Page
          </button>
        </div>
      </div>

      {/* Placement Mode Banner when an item or slot is active */}
      {(selectedTrayItem || selectedSlot !== null) && (
        <div className="px-4 py-1.5 bg-orange-50 dark:bg-orange-950/40 border-b border-orange-200 dark:border-orange-900/60 flex items-center justify-between text-xs text-orange-800 dark:text-orange-200">
          <span>
            {selectedTrayItem
              ? 'Tap any slot on the sheet below to place the selected tray item.'
              : `Slot R${Math.floor((selectedSlot || 0) / spec.cols) + 1}·C${((selectedSlot || 0) % spec.cols) + 1} selected — tap another slot to swap or move.`}
          </span>
          <button
            type="button"
            onClick={() => setSelectedSlot(null)}
            className="font-medium underline hover:no-underline"
          >
            {selectedSlot !== null ? 'Deselect slot' : ''}
          </button>
        </div>
      )}

      {/* Drafting-Table Viewport */}
      <div
        ref={containerRef}
        className={`flex-1 min-h-0 overflow-auto studio-scroll flex ${
          canvasBg === 'dark' ? 'bg-slate-950' : 'bg-zinc-100'
        }`}
        style={{
          backgroundImage:
            canvasBg === 'dark'
              ? 'radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.12) 1px, transparent 0)'
              : 'radial-gradient(circle at 1px 1px, rgba(113, 113, 122, 0.14) 1px, transparent 0)',
          backgroundSize: '20px 20px',
        }}
      >
        <div className="m-auto p-6 shrink-0">
          <div
            className="relative shrink-0"
            style={{
              paddingTop: showRulers ? 24 : 0,
              paddingLeft: showRulers ? 28 : 0,
            }}
          >
          {/* Top Millimeter/Inch Ruler */}
          {showRulers && (
            <div
              className={`absolute top-0 border-b font-mono tabular-nums select-none overflow-hidden ${
                canvasBg === 'dark'
                  ? 'border-slate-700 bg-slate-900/95 text-slate-400'
                  : 'border-zinc-300 bg-zinc-200/70 text-zinc-600'
              }`}
              style={{
                left: 28,
                width: sheetPxW,
                height: 24,
              }}
            >
              {xTicks.map((mm) => (
                <div
                  key={mm}
                  className={`absolute bottom-0 border-l ${
                    canvasBg === 'dark' ? 'border-slate-600' : 'border-zinc-400'
                  }`}
                  style={{ left: mm * pxPerMm, height: 10 }}
                >
                  <span className="absolute -top-3.5 left-0.5 text-[9px] leading-none">
                    {spec.unit === 'in' ? (mm / MM_PER_INCH).toFixed(1) : Math.round(mm)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Left Millimeter/Inch Ruler */}
          {showRulers && (
            <div
              className={`absolute left-0 border-r font-mono tabular-nums select-none overflow-hidden ${
                canvasBg === 'dark'
                  ? 'border-slate-700 bg-slate-900/95 text-slate-400'
                  : 'border-zinc-300 bg-zinc-200/70 text-zinc-600'
              }`}
              style={{
                top: 24,
                width: 28,
                height: sheetPxH,
              }}
            >
              {yTicks.map((mm) => (
                <div
                  key={mm}
                  className={`absolute right-0 border-t ${
                    canvasBg === 'dark' ? 'border-slate-600' : 'border-zinc-400'
                  }`}
                  style={{ top: mm * pxPerMm, width: 10 }}
                >
                  <span className="absolute right-3 -top-1.5 text-[9px] leading-none">
                    {spec.unit === 'in' ? (mm / MM_PER_INCH).toFixed(1) : Math.round(mm)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Physical Sheet Surface (Dark or White Canvas) */}
          <div
            className={`relative shadow-lg ring-1 overflow-hidden select-none ${
              canvasBg === 'dark'
                ? 'bg-zinc-900 ring-slate-700'
                : 'bg-white ring-zinc-300'
            }`}
            style={{
              width: sheetPxW,
              height: sheetPxH,
            }}
          >
            {/* Margin Guide Frame (Screen-only hairline) */}
            {(spec.margins.top > 0 ||
              spec.margins.left > 0 ||
              spec.margins.right > 0 ||
              spec.margins.bottom > 0) && (
              <div
                className="pointer-events-none absolute border border-sky-400/35"
                style={{
                  left: spec.margins.left * pxPerMm,
                  top: spec.margins.top * pxPerMm,
                  width: Math.max(0, metrics.printableWidthMm * pxPerMm),
                  height: Math.max(0, metrics.printableHeightMm * pxPerMm),
                }}
              />
            )}

            {/* Grid Slots */}
            {Array.from({ length: totalSlots }).map((_, slotIdx) => {
              const row = Math.floor(slotIdx / spec.cols);
              const col = slotIdx % spec.cols;
              const { xMm, yMm } = getCellOriginMm(spec, metrics, row, col);
              const cell = pageCells[slotIdx] || null;
              const isDragTarget = dragOverSlot === slotIdx;
              const isSelected = selectedSlot === slotIdx;
              const coordLabel = `R${row + 1}·C${col + 1}`;

              return (
                <div
                  key={slotIdx}
                  draggable={Boolean(cell)}
                  onDragStart={(e) => {
                    if (!cell) return;
                    e.dataTransfer.setData(
                      'application/x-ogps-placed-slot',
                      JSON.stringify({ pageIndex: activePage, slotIndex: slotIdx })
                    );
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverSlot !== slotIdx) setDragOverSlot(slotIdx);
                  }}
                  onDragLeave={() => {
                    if (dragOverSlot === slotIdx) setDragOverSlot(null);
                  }}
                  onDrop={(e) => handleSlotDrop(e, slotIdx)}
                  onClick={() => handleSlotClick(slotIdx, cell)}
                  style={{
                    left: xMm * pxPerMm,
                    top: yMm * pxPerMm,
                    width: metrics.cellWidthMm * pxPerMm,
                    height: metrics.cellHeightMm * pxPerMm,
                  }}
                  className={`group absolute transition-colors duration-100 ${
                    isDragTarget
                      ? 'z-20 ring-2 ring-orange-600 bg-orange-500/20'
                      : isSelected
                        ? 'z-20 ring-2 ring-orange-600'
                        : cell
                          ? showCutGuides
                            ? `border border-dashed ${canvasBg === 'dark' ? 'border-zinc-600' : 'border-zinc-400'} hover:ring-1 hover:ring-orange-500 cursor-grab active:cursor-grabbing`
                            : 'hover:ring-1 hover:ring-orange-500 cursor-grab active:cursor-grabbing'
                          : showCutGuides
                            ? `border border-dashed ${
                                canvasBg === 'dark'
                                  ? 'border-zinc-700 bg-zinc-800/35 hover:bg-orange-950/30'
                                  : 'border-zinc-300 bg-zinc-50/40 hover:bg-orange-50/40'
                              } hover:border-orange-400 cursor-pointer`
                            : `border ${
                                canvasBg === 'dark'
                                  ? 'border-zinc-800 bg-zinc-800/25 hover:bg-orange-950/30'
                                  : 'border-zinc-200/80 bg-zinc-50/30 hover:bg-orange-50/40'
                              } hover:border-orange-400 cursor-pointer`
                  }`}
                >
                  {cell ? (
                    <>
                      <CellContentRenderer
                        item={cell}
                        cellWidthMm={metrics.cellWidthMm}
                        cellHeightMm={metrics.cellHeightMm}
                        assetsById={assetsById}
                        pxPerMm={pxPerMm}
                        canvasBg={canvasBg}
                      />

                      {/* Screen-only Slot Coordinate & Quick Actions (+1 / ×) */}
                      <div className="pointer-events-none group-hover:pointer-events-auto opacity-0 group-hover:opacity-100 transition-opacity duration-100 absolute top-0.5 right-0.5 flex items-center gap-0.5 z-30">
                        <span className="px-1 py-0.5 bg-zinc-900/80 text-white font-mono tabular-nums text-[9px] leading-none rounded-xs">
                          {coordLabel}
                        </span>
                        <button
                          type="button"
                          title="Duplicate (+1) to next open slot"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDuplicateNextOpen(activePage, slotIdx);
                          }}
                          className="px-1 py-0.5 bg-zinc-900/85 hover:bg-orange-600 text-white font-mono text-[9px] leading-none rounded-xs"
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          title="Clear slot (leave blank for reuse)"
                          onClick={(e) => {
                            e.stopPropagation();
                            onClearSlot(activePage, slotIdx);
                          }}
                          className="p-0.5 bg-zinc-900/85 hover:bg-red-600 text-white rounded-xs"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center pointer-events-none">
                      <span
                        className={`font-mono tabular-nums text-[10px] ${
                          canvasBg === 'dark' ? 'text-zinc-500' : 'text-zinc-400/90'
                        }`}
                      >
                        {coordLabel}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};
