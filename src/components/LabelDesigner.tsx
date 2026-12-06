import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  ArrowDown,
  ArrowUp,
  Barcode,
  BookmarkPlus,
  Check,
  ChevronsDown,
  ChevronsUp,
  Copy,
  Layers,
  Magnet,
  Moon,
  Plus,
  QrCode,
  Ruler,
  Square,
  Sun,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  BUILT_IN_LABEL_DESIGNS,
  BUILT_IN_SVG_ICONS,
  BuiltInSvgIcon,
  getSvgDataUrl,
  SvgIconCategory,
} from '../data/labelDesigns';
import {
  AssetRecord,
  BarcodeFormat,
  CanvasBackground,
  CustomLabelDesign,
  GridMetrics,
  LabelElement,
} from '../types/studio';
import {
  generateBarcodeDataUrl,
  generateQrDataUrl,
  readImageFileAsAsset,
} from '../utils/generators';

interface LabelDesignerProps {
  metrics: GridMetrics;
  canvasBg: CanvasBackground;
  assetsById: Record<string, AssetRecord>;
  savedDesigns: CustomLabelDesign[];
  onChangeCanvasBg: (bg: CanvasBackground) => void;
  onRegisterAssets: (assets: AssetRecord[]) => void;
  onSaveDesignPreset: (design: CustomLabelDesign) => void;
  onDeleteDesignPreset: (id: string) => void;
  onBringToTray: (design: CustomLabelDesign, mode: 'tray' | 'tray_and_sheet' | 'place_next') => void;
}

function makeElId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function cloneDesign(design: CustomLabelDesign): CustomLabelDesign {
  return {
    ...design,
    elements: design.elements.map((el) => ({ ...el })),
  };
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
  if (full.length !== 6) return true;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.55;
}

export const LabelDesigner: React.FC<LabelDesignerProps> = ({
  metrics,
  canvasBg,
  assetsById,
  savedDesigns,
  onChangeCanvasBg,
  onRegisterAssets,
  onSaveDesignPreset,
  onDeleteDesignPreset,
  onBringToTray,
}) => {
  const [design, setDesign] = useState<CustomLabelDesign>(() =>
    cloneDesign(BUILT_IN_LABEL_DESIGNS[0])
  );
  const [selectedElId, setSelectedElId] = useState<string | null>(
    BUILT_IN_LABEL_DESIGNS[0].elements[2]?.id || null
  );
  const [leftSection, setLeftSection] = useState<'presets' | 'elements' | 'inspector'>(
    'presets'
  );
  const [svgCategory, setSvgCategory] = useState<'All' | SvgIconCategory>('All');
  const [qrUrls, setQrUrls] = useState<Record<string, string>>({});
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [dragState, setDragState] = useState<{
    mode: 'move' | 'resize';
    corner?: 'nw' | 'ne' | 'sw' | 'se';
    elId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const [rulerUnit, setRulerUnit] = useState<'cm' | 'in'>('cm');
  const [showRulers, setShowRulers] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [guides, setGuides] = useState<
    Array<{ id: string; axis: 'v' | 'h'; posPct: number }>
  >([]);
  const [activeSmartGuides, setActiveSmartGuides] = useState<{
    v: number[];
    h: number[];
  }>({ v: [], h: [] });
  const [guideDrag, setGuideDrag] = useState<{
    id: string;
    axis: 'v' | 'h';
  } | null>(null);

  const elementsRef = useRef<LabelElement[]>(design.elements);
  elementsRef.current = design.elements;
  const guidesRef = useRef(guides);
  guidesRef.current = guides;

  // Generate QR data URLs for any QR elements in current design
  useEffect(() => {
    let active = true;
    const qrEls = design.elements.filter((e) => e.kind === 'qr');
    for (const q of qrEls) {
      if (q.kind !== 'qr') continue;
      void generateQrDataUrl(q.payload, 320).then((url) => {
        if (active) {
          setQrUrls((prev) => ({ ...prev, [q.id]: url }));
        }
      });
    }
    return () => {
      active = false;
    };
  }, [design.elements]);

  // Pointer drag/resize on stage with Photoshop-style smart alignment & guide snapping
  useEffect(() => {
    if (!dragState) return;
    const SNAP_THRESHOLD = 1.4;

    const handleMove = (e: PointerEvent) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxPct = ((e.clientX - dragState.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - dragState.startClientY) / rect.height) * 100;

      const otherEls = elementsRef.current.filter((el) => el.id !== dragState.elId);
      const vTargets: number[] = [
        0,
        50,
        100,
        ...guidesRef.current.filter((g) => g.axis === 'v').map((g) => g.posPct),
      ];
      const hTargets: number[] = [
        0,
        50,
        100,
        ...guidesRef.current.filter((g) => g.axis === 'h').map((g) => g.posPct),
      ];

      for (const o of otherEls) {
        vTargets.push(o.x, o.x + o.w / 2, o.x + o.w);
        hTargets.push(o.y, o.y + o.h / 2, o.y + o.h);
      }

      let nx = dragState.origX;
      let ny = dragState.origY;
      let nw = dragState.origW;
      let nh = dragState.origH;

      if (dragState.mode === 'move') {
        nx = Math.max(0, Math.min(100 - dragState.origW, dragState.origX + dxPct));
        ny = Math.max(0, Math.min(100 - dragState.origH, dragState.origY + dyPct));

        if (snapEnabled) {
          let bestV = SNAP_THRESHOLD + 1;
          let snappedX = nx;
          for (const t of vTargets) {
            for (const offset of [0, dragState.origW / 2, dragState.origW]) {
              const diff = t - (nx + offset);
              if (Math.abs(diff) < bestV) {
                bestV = Math.abs(diff);
                snappedX = nx + diff;
              }
            }
          }
          if (bestV <= SNAP_THRESHOLD) {
            nx = Math.max(0, Math.min(100 - dragState.origW, snappedX));
          }

          let bestH = SNAP_THRESHOLD + 1;
          let snappedY = ny;
          for (const t of hTargets) {
            for (const offset of [0, dragState.origH / 2, dragState.origH]) {
              const diff = t - (ny + offset);
              if (Math.abs(diff) < bestH) {
                bestH = Math.abs(diff);
                snappedY = ny + diff;
              }
            }
          }
          if (bestH <= SNAP_THRESHOLD) {
            ny = Math.max(0, Math.min(100 - dragState.origH, snappedY));
          }
        }
      } else {
        const corner = dragState.corner || 'se';
        const minW = 5;
        const minH = 4;
        const origRight = dragState.origX + dragState.origW;
        const origBottom = dragState.origY + dragState.origH;

        if (corner === 'ne' || corner === 'se') {
          let right = Math.max(dragState.origX + minW, Math.min(100, origRight + dxPct));
          if (snapEnabled) {
            const match = vTargets.find((t) => Math.abs(t - right) <= SNAP_THRESHOLD);
            if (match !== undefined && match >= dragState.origX + minW) right = match;
          }
          nw = right - dragState.origX;
        } else {
          let left = Math.max(0, Math.min(origRight - minW, dragState.origX + dxPct));
          if (snapEnabled) {
            const match = vTargets.find((t) => Math.abs(t - left) <= SNAP_THRESHOLD);
            if (match !== undefined && match <= origRight - minW) left = match;
          }
          nx = left;
          nw = origRight - nx;
        }

        if (corner === 'sw' || corner === 'se') {
          let bottom = Math.max(dragState.origY + minH, Math.min(100, origBottom + dyPct));
          if (snapEnabled) {
            const match = hTargets.find((t) => Math.abs(t - bottom) <= SNAP_THRESHOLD);
            if (match !== undefined && match >= dragState.origY + minH) bottom = match;
          }
          nh = bottom - dragState.origY;
        } else {
          let top = Math.max(0, Math.min(origBottom - minH, dragState.origY + dyPct));
          if (snapEnabled) {
            const match = hTargets.find((t) => Math.abs(t - top) <= SNAP_THRESHOLD);
            if (match !== undefined && match <= origBottom - minH) top = match;
          }
          ny = top;
          nh = origBottom - ny;
        }
      }

      const tol = 0.25;
      const elVPoints = [nx, nx + nw / 2, nx + nw];
      const elHPoints = [ny, ny + nh / 2, ny + nh];
      const matchedV = Array.from(
        new Set(vTargets.filter((t) => elVPoints.some((p) => Math.abs(p - t) <= tol)))
      );
      const matchedH = Array.from(
        new Set(hTargets.filter((t) => elHPoints.some((p) => Math.abs(p - t) <= tol)))
      );
      setActiveSmartGuides({ v: matchedV, h: matchedH });

      setDesign((prev) => ({
        ...prev,
        elements: prev.elements.map((el) =>
          el.id === dragState.elId
            ? {
                ...el,
                x: Number(nx.toFixed(1)),
                y: Number(ny.toFixed(1)),
                w: Number(nw.toFixed(1)),
                h: Number(nh.toFixed(1)),
              }
            : el
        ),
      }));
    };

    const handleUp = () => {
      setDragState(null);
      setActiveSmartGuides({ v: [], h: [] });
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragState, snapEnabled]);

  // Pointer drag for Photoshop-style ruler guide lines
  useEffect(() => {
    if (!guideDrag) return;
    const handleMove = (e: PointerEvent) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      let rawPct =
        guideDrag.axis === 'v'
          ? ((e.clientX - rect.left) / rect.width) * 100
          : ((e.clientY - rect.top) / rect.height) * 100;

      if (snapEnabled && Math.abs(rawPct - 50) <= 1.0) {
        rawPct = 50;
      }
      const rounded = Number(rawPct.toFixed(2));
      setGuides((prev) =>
        prev.map((g) => (g.id === guideDrag.id ? { ...g, posPct: rounded } : g))
      );
    };

    const handleUp = () => {
      setGuides((prev) => prev.filter((g) => g.posPct >= 0 && g.posPct <= 100));
      setGuideDrag(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [guideDrag, snapEnabled]);

  const selectedEl = useMemo(
    () => design.elements.find((e) => e.id === selectedElId) || null,
    [design.elements, selectedElId]
  );

  const showNotice = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2200);
  };

  const updateElement = (elId: string, patch: Partial<LabelElement>) => {
    setDesign((prev) => ({
      ...prev,
      elements: prev.elements.map((el) =>
        el.id === elId ? ({ ...el, ...patch } as LabelElement) : el
      ),
    }));
  };

  const addElement = (el: LabelElement) => {
    setDesign((prev) => ({
      ...prev,
      elements: [...prev.elements, el],
    }));
    setSelectedElId(el.id);
    setLeftSection('inspector');
  };

  const handleAddBuiltInSvg = (icon: BuiltInSvgIcon) => {
    const lightBg = isLightHex(design.backgroundColor);
    const primaryInk = lightBg ? '#09090B' : '#FFFFFF';
    const secondaryInk = lightBg ? '#3F3F46' : '#D4D4D8';

    const svgEl: LabelElement = {
      id: makeElId('svg'),
      kind: 'svg',
      svgId: icon.id,
      x: 34,
      y: 8,
      w: 32,
      h: 40,
      opacity: 1,
      color: primaryInk,
    };
    const titleEl: LabelElement = {
      id: makeElId('txt'),
      kind: 'text',
      x: 6,
      y: 50,
      w: 88,
      h: 17,
      opacity: 1,
      text: icon.title,
      fontSizePt: 8.5,
      fontWeight: 'bold',
      fontFamily: 'sans',
      color: primaryInk,
      align: 'center',
    };
    const descEl: LabelElement = {
      id: makeElId('txt'),
      kind: 'text',
      x: 6,
      y: 68,
      w: 88,
      h: 25,
      opacity: 1,
      text: icon.description,
      fontSizePt: 6.5,
      fontWeight: 'normal',
      fontFamily: 'sans',
      color: secondaryInk,
      align: 'center',
    };

    setDesign((prev) => ({
      ...prev,
      elements: [...prev.elements, svgEl, titleEl, descEl],
    }));
    setSelectedElId(svgEl.id);
    setLeftSection('inspector');
    showNotice(`Added "${icon.title}" with description`);
  };

  const handleAppendSvgTextPair = (icon: BuiltInSvgIcon) => {
    const lightBg = isLightHex(design.backgroundColor);
    const primaryInk = lightBg ? '#09090B' : '#FFFFFF';
    const secondaryInk = lightBg ? '#3F3F46' : '#D4D4D8';

    const titleEl: LabelElement = {
      id: makeElId('txt'),
      kind: 'text',
      x: 6,
      y: 52,
      w: 88,
      h: 17,
      opacity: 1,
      text: icon.title,
      fontSizePt: 8.5,
      fontWeight: 'bold',
      fontFamily: 'sans',
      color: primaryInk,
      align: 'center',
    };
    const descEl: LabelElement = {
      id: makeElId('txt'),
      kind: 'text',
      x: 6,
      y: 70,
      w: 88,
      h: 24,
      opacity: 1,
      text: icon.description,
      fontSizePt: 6.5,
      fontWeight: 'normal',
      fontFamily: 'sans',
      color: secondaryInk,
      align: 'center',
    };

    setDesign((prev) => ({
      ...prev,
      elements: [...prev.elements, titleEl, descEl],
    }));
    showNotice(`Added title & description for "${icon.title}"`);
  };

  const handleLoadPreset = (tpl: CustomLabelDesign) => {
    const cloned = cloneDesign(tpl);
    setDesign(cloned);
    setSelectedElId(cloned.elements[0]?.id || null);
  };

  const handleStartBlank = () => {
    const isDark = canvasBg === 'dark';
    setDesign({
      id: `custom-${Date.now()}`,
      name: 'Custom Label',
      backgroundColor: isDark ? '#18181B' : '#FFFFFF',
      borderColor: isDark ? '#3F3F46' : '#D4D4D8',
      borderWidthMm: 0.4,
      elements: [
        {
          id: makeElId('txt'),
          kind: 'text',
          x: 8,
          y: 18,
          w: 84,
          h: 30,
          text: 'Custom Label Title',
          fontSizePt: 11,
          fontWeight: 'bold',
          fontFamily: 'sans',
          color: isDark ? '#FFFFFF' : '#09090B',
          align: 'center',
        },
      ],
    });
    setSelectedElId(null);
  };

  const handleUploadImageOrSvg = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file.type.startsWith('image/') && !file.name.toLowerCase().endsWith('.svg')) {
      return;
    }
    const asset = await readImageFileAsAsset(file);
    onRegisterAssets([asset]);
    addElement({
      id: makeElId('img'),
      kind: 'image',
      assetId: asset.id,
      label: file.name.replace(/\.[^.]+$/, ''),
      x: 10,
      y: 15,
      w: 32,
      h: 68,
      fit: 'contain',
    });
  };

  const moveLayer = (elId: string, dir: 'back' | 'down' | 'up' | 'front') => {
    setDesign((prev) => {
      const idx = prev.elements.findIndex((e) => e.id === elId);
      if (idx < 0) return prev;
      let target = idx;
      if (dir === 'back') target = 0;
      else if (dir === 'front') target = prev.elements.length - 1;
      else if (dir === 'down') target = Math.max(0, idx - 1);
      else if (dir === 'up') target = Math.min(prev.elements.length - 1, idx + 1);
      if (target === idx) return prev;
      const next = [...prev.elements];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, elements: next };
    });
  };

  const duplicateElement = (el: LabelElement) => {
    const copy: LabelElement = {
      ...el,
      id: makeElId(el.kind),
      x: Math.min(85, el.x + 4),
      y: Math.min(85, el.y + 4),
    };
    addElement(copy);
  };

  const deleteElement = (elId: string) => {
    setDesign((prev) => ({
      ...prev,
      elements: prev.elements.filter((e) => e.id !== elId),
    }));
    if (selectedElId === elId) setSelectedElId(null);
  };

  // Scale label preview cleanly to fit the stage while keeping exact cell aspect ratio
  const aspectRatio = metrics.cellWidthMm / Math.max(1, metrics.cellHeightMm);
  const maxStageW = 540;
  const maxStageH = 380;
  let stageW = maxStageW;
  let stageH = stageW / aspectRatio;
  if (stageH > maxStageH) {
    stageH = maxStageH;
    stageW = stageH * aspectRatio;
  }
  const scaleFromMm = stageW / Math.max(1, metrics.cellWidthMm);
  const scaleFactor = Math.max(
    0.55,
    Math.min(1.4, Math.min(metrics.cellWidthMm, metrics.cellHeightMm) / 28)
  );

  const isDarkDesk = canvasBg === 'dark';

  const rulerTicks = useMemo(() => {
    const unitMm = rulerUnit === 'cm' ? 10 : 25.4;
    const totalX = metrics.cellWidthMm / unitMm;
    const totalY = metrics.cellHeightMm / unitMm;

    const getMajorStep = (total: number) => {
      if (rulerUnit === 'cm') {
        return total <= 3 ? 0.5 : total <= 10 ? 1 : 2;
      }
      return total <= 1.5 ? 0.25 : total <= 4 ? 0.5 : 1;
    };

    const buildAxis = (totalUnits: number, pxLen: number) => {
      const majorStep = getMajorStep(totalUnits);
      const subDivs = rulerUnit === 'cm' ? 5 : 4;
      const minorStep = majorStep / subDivs;
      const ticks: Array<{ posPx: number; major: boolean; label?: string }> = [];
      const count = Math.floor(totalUnits / minorStep + 0.0001);
      for (let i = 0; i <= count; i++) {
        const val = i * minorStep;
        const posPx = (val / Math.max(0.0001, totalUnits)) * pxLen;
        const major = i % subDivs === 0;
        const label = major
          ? Number.isInteger(Number(val.toFixed(2)))
            ? String(Math.round(val))
            : Number(val.toFixed(2)).toString()
          : undefined;
        ticks.push({ posPx, major, label });
      }
      return ticks;
    };

    return {
      x: buildAxis(totalX, stageW),
      y: buildAxis(totalY, stageH),
    };
  }, [rulerUnit, metrics.cellWidthMm, metrics.cellHeightMm, stageW, stageH]);

  const formatGuidePos = (axis: 'v' | 'h', posPct: number) => {
    const mm =
      ((axis === 'v' ? metrics.cellWidthMm : metrics.cellHeightMm) * posPct) / 100;
    return rulerUnit === 'cm'
      ? `${(mm / 10).toFixed(2)} cm`
      : `${(mm / 25.4).toFixed(2)} in`;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
      {/* Left Label Designer Workbench */}
      <aside className="w-full lg:w-[360px] xl:w-[384px] h-[44vh] lg:h-full bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-zinc-200 dark:border-slate-800 flex flex-col shrink-0">
        <div className="h-11 px-3 border-b border-zinc-200 dark:border-slate-800 grid grid-cols-3 gap-1 items-center shrink-0">
          {(
            [
              ['presets', 'Presets'],
              ['elements', 'Add / SVG'],
              ['inspector', 'Edit'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setLeftSection(id)}
              className={`h-8 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                leftSection === id
                  ? 'bg-zinc-100 dark:bg-slate-800 text-zinc-900 dark:text-white'
                  : 'text-zinc-500 dark:text-slate-400 hover:text-zinc-800 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-4 space-y-4 text-xs">
          {/* PRESETS SECTION */}
          {leftSection === 'presets' && (
            <>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-zinc-800 dark:text-slate-200">
                  Built-In Label Design Presets
                </span>
                <button
                  type="button"
                  onClick={handleStartBlank}
                  className="text-[11px] font-medium text-orange-600 hover:text-orange-700 dark:text-orange-400"
                >
                  + Blank Label
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {BUILT_IN_LABEL_DESIGNS.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleLoadPreset(tpl)}
                    className={`flex items-center justify-between gap-3 p-2.5 rounded-md border text-left transition-colors ${
                      design.name === tpl.name
                        ? 'border-orange-600 bg-orange-50/60 dark:bg-orange-950/30'
                        : 'border-zinc-200 dark:border-slate-800 hover:border-zinc-300 dark:hover:border-slate-700 bg-zinc-50/50 dark:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-7 h-5 rounded-xs border shrink-0"
                        style={{
                          backgroundColor: tpl.backgroundColor,
                          borderColor: tpl.borderColor,
                        }}
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-900 dark:text-slate-100 truncate">
                          {tpl.name}
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-slate-400 font-mono tabular-nums">
                          {tpl.elements.length} layers
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-orange-600 dark:text-orange-400 shrink-0">
                      Load
                    </span>
                  </button>
                ))}
              </div>

              <div className="border-t border-zinc-200 dark:border-slate-800 pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-800 dark:text-slate-200">
                    Saved Custom Designs ({savedDesigns.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onSaveDesignPreset({
                        ...cloneDesign(design),
                        id: `saved-${Date.now()}`,
                      });
                      showNotice('Saved label preset locally');
                    }}
                    className="px-2 py-1 rounded bg-zinc-900 dark:bg-slate-700 hover:bg-zinc-800 text-white text-[11px] font-medium flex items-center gap-1"
                  >
                    <BookmarkPlus className="w-3 h-3" />
                    Save Current
                  </button>
                </div>

                {savedDesigns.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 dark:text-slate-400">
                    Save any customized label here to reuse it across sessions.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {savedDesigns.map((sd) => (
                      <div
                        key={sd.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-slate-800/40"
                      >
                        <button
                          type="button"
                          onClick={() => handleLoadPreset(sd)}
                          className="flex-1 text-left font-medium text-zinc-800 dark:text-slate-200 hover:text-orange-600 truncate"
                        >
                          {sd.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteDesignPreset(sd.id)}
                          aria-label={`Delete ${sd.name}`}
                          className="text-zinc-400 hover:text-red-600 p-0.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* ADD ELEMENTS / SVGS / PNGS SECTION */}
          {leftSection === 'elements' && (
            <>
              <div className="space-y-2">
                <span className="block font-semibold text-zinc-800 dark:text-slate-200">
                  Add Content Layers
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      addElement({
                        id: makeElId('txt'),
                        kind: 'text',
                        x: 10,
                        y: 25,
                        w: 80,
                        h: 24,
                        text: 'New Label Text',
                        fontSizePt: 10,
                        fontWeight: 'bold',
                        fontFamily: 'sans',
                        color: design.backgroundColor === '#FFFFFF' ? '#09090B' : '#FFFFFF',
                        align: 'left',
                      })
                    }
                    className="h-8 px-2.5 rounded border border-zinc-200 dark:border-slate-700 hover:border-orange-600 bg-zinc-50 dark:bg-slate-800/60 font-medium flex items-center gap-1.5"
                  >
                    <Type className="w-3.5 h-3.5 text-orange-600" />
                    Text Block
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      addElement({
                        id: makeElId('qr'),
                        kind: 'qr',
                        x: 68,
                        y: 20,
                        w: 26,
                        h: 60,
                        payload: 'https://office-grid.local',
                      })
                    }
                    className="h-8 px-2.5 rounded border border-zinc-200 dark:border-slate-700 hover:border-orange-600 bg-zinc-50 dark:bg-slate-800/60 font-medium flex items-center gap-1.5"
                  >
                    <QrCode className="w-3.5 h-3.5 text-orange-600" />
                    QR Code
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      addElement({
                        id: makeElId('bc'),
                        kind: 'barcode',
                        x: 8,
                        y: 52,
                        w: 56,
                        h: 38,
                        payload: 'SKU-40218',
                        format: 'CODE128',
                        showText: true,
                      })
                    }
                    className="h-8 px-2.5 rounded border border-zinc-200 dark:border-slate-700 hover:border-orange-600 bg-zinc-50 dark:bg-slate-800/60 font-medium flex items-center gap-1.5"
                  >
                    <Barcode className="w-3.5 h-3.5 text-orange-600" />
                    1D Barcode
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      addElement({
                        id: makeElId('shp'),
                        kind: 'shape',
                        shape: 'rect',
                        x: 4,
                        y: 6,
                        w: 92,
                        h: 16,
                        fill: '#EA580C',
                        stroke: 'transparent',
                        strokeWidth: 0,
                      })
                    }
                    className="h-8 px-2.5 rounded border border-zinc-200 dark:border-slate-700 hover:border-orange-600 bg-zinc-50 dark:bg-slate-800/60 font-medium flex items-center gap-1.5"
                  >
                    <Square className="w-3.5 h-3.5 text-orange-600" />
                    Accent Bar / Box
                  </button>
                </div>

                {/* Upload Custom PNG / SVG / JPG */}
                <button
                  type="button"
                  onClick={() => uploadInputRef.current?.click()}
                  className="w-full h-9 rounded-md border border-dashed border-zinc-300 dark:border-slate-700 hover:border-orange-600 bg-zinc-50 dark:bg-slate-800/40 font-medium flex items-center justify-center gap-1.5 text-zinc-700 dark:text-slate-200"
                >
                  <Upload className="w-3.5 h-3.5 text-orange-600" />
                  Upload PNG / SVG / JPG Graphic
                </button>
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept="image/*,.svg"
                  onChange={(e) => {
                    void handleUploadImageOrSvg(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>

              <div className="border-t border-zinc-200 dark:border-slate-800 pt-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-800 dark:text-slate-200">
                    Built-In SVG Badges & Icons (
                    {svgCategory === 'All'
                      ? BUILT_IN_SVG_ICONS.length
                      : BUILT_IN_SVG_ICONS.filter((i) => i.category === svgCategory).length}
                    )
                  </span>
                </div>

                {/* Category Filter Tabs */}
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      'All',
                      'E-Commerce',
                      'Safety',
                      'Water & Sea',
                      'Oil & Chem',
                      'Shipping',
                      'Quality',
                      'Office',
                      'Event',
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSvgCategory(cat)}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors whitespace-nowrap ${
                        svgCategory === cat
                          ? 'border-orange-600 bg-orange-600 text-white'
                          : 'border-zinc-200 dark:border-slate-700 bg-zinc-50 dark:bg-slate-800/70 text-zinc-600 dark:text-slate-300 hover:border-zinc-300 dark:hover:border-slate-600'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {BUILT_IN_SVG_ICONS.filter(
                    (icon) => svgCategory === 'All' || icon.category === svgCategory
                  ).map((icon) => (
                    <button
                      key={icon.id}
                      type="button"
                      title={`${icon.title} — ${icon.description}`}
                      onClick={() => handleAddBuiltInSvg(icon)}
                      className="p-2 rounded border border-zinc-200 dark:border-slate-800 hover:border-orange-600 bg-zinc-50 dark:bg-slate-800/50 flex flex-col items-center gap-1 text-center transition-colors"
                    >
                      <img
                        src={getSvgDataUrl(
                          icon.id,
                          isDarkDesk ? '#F8FAFC' : '#18181B'
                        )}
                        alt={icon.title}
                        className="w-6 h-6 shrink-0"
                      />
                      <span className="text-[10px] font-semibold text-zinc-800 dark:text-slate-100 leading-tight line-clamp-1 w-full">
                        {icon.title}
                      </span>
                      <span className="text-[9px] text-zinc-500 dark:text-slate-400 leading-tight line-clamp-2 w-full">
                        {icon.description}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* INSPECTOR SECTION */}
          {leftSection === 'inspector' && (
            <>
              {/* Label Surface Properties */}
              <div className="space-y-2 pb-3 border-b border-zinc-200 dark:border-slate-800">
                <span className="block font-semibold text-zinc-800 dark:text-slate-200">
                  Label Card Settings
                </span>
                <input
                  type="text"
                  value={design.name}
                  onChange={(e) => setDesign((d) => ({ ...d, name: e.target.value }))}
                  placeholder="Label design name"
                  className="w-full h-8 px-2.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="block text-[10px] text-zinc-500 mb-1">
                      Label Fill
                    </span>
                    <div className="flex items-center gap-1">
                      {(['#18181B', '#FFFFFF', '#0F172A', '#FEF08A'] as const).map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() =>
                            setDesign((d) => ({ ...d, backgroundColor: hex }))
                          }
                          title={hex}
                          className={`w-5 h-5 rounded border ${
                            design.backgroundColor === hex
                              ? 'ring-2 ring-orange-600 border-white'
                              : 'border-zinc-400'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                      <input
                        type="color"
                        value={design.backgroundColor}
                        onChange={(e) =>
                          setDesign((d) => ({ ...d, backgroundColor: e.target.value }))
                        }
                        className="w-6 h-5 p-0 border-0 bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>
                  <div>
                    <span className="block text-[10px] text-zinc-500 mb-1">
                      Label Border
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={design.borderColor}
                        onChange={(e) =>
                          setDesign((d) => ({ ...d, borderColor: e.target.value }))
                        }
                        className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer"
                      />
                      <input
                        type="number"
                        step="0.2"
                        min="0"
                        max="3"
                        value={design.borderWidthMm}
                        onChange={(e) =>
                          setDesign((d) => ({
                            ...d,
                            borderWidthMm: Math.max(0, parseFloat(e.target.value) || 0),
                          }))
                        }
                        className="w-full h-7 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Selected Element Editor */}
              {selectedEl ? (
                <div className="space-y-2.5">
                  {(() => {
                    const selIdx = design.elements.findIndex((e) => e.id === selectedEl.id);
                    const totalLayers = design.elements.length;
                    const opacityPct = Math.round((selectedEl.opacity ?? 1) * 100);
                    return (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-semibold text-zinc-800 dark:text-slate-200 capitalize block truncate">
                              Selected: {selectedEl.kind}
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-slate-400">
                              Layer {selIdx + 1} of {totalLayers}
                              {selIdx === 0
                                ? ' (Back)'
                                : selIdx === totalLayers - 1
                                  ? ' (Front)'
                                  : ' (Middle)'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => duplicateElement(selectedEl)}
                              title="Duplicate layer"
                              className="p-1 rounded border border-zinc-200 dark:border-slate-700 hover:bg-zinc-100 dark:hover:bg-slate-800"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteElement(selectedEl.id)}
                              title="Delete layer"
                              className="p-1 rounded border border-zinc-200 dark:border-slate-700 hover:bg-red-50 text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Layer Depth / Stacking Controls */}
                        <div className="p-2 rounded border border-zinc-200 dark:border-slate-800 bg-zinc-50/70 dark:bg-slate-800/40 space-y-1.5">
                          <span className="block text-[10px] font-semibold text-zinc-600 dark:text-slate-300">
                            Layer Order (Behind / Middle / Front of Text)
                          </span>
                          <div className="grid grid-cols-4 gap-1">
                            <button
                              type="button"
                              disabled={selIdx <= 0}
                              onClick={() => moveLayer(selectedEl.id, 'back')}
                              title="Send behind all text and images"
                              className="h-7 px-1 rounded border border-zinc-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-orange-600 disabled:opacity-40 text-[10px] font-medium flex items-center justify-center gap-0.5 whitespace-nowrap"
                            >
                              <ChevronsDown className="w-3 h-3" />
                              Back
                            </button>
                            <button
                              type="button"
                              disabled={selIdx <= 0}
                              onClick={() => moveLayer(selectedEl.id, 'down')}
                              title="Move one layer backward"
                              className="h-7 px-1 rounded border border-zinc-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-orange-600 disabled:opacity-40 text-[10px] font-medium flex items-center justify-center gap-0.5 whitespace-nowrap"
                            >
                              <ArrowDown className="w-3 h-3" />
                              Back 1
                            </button>
                            <button
                              type="button"
                              disabled={selIdx >= totalLayers - 1}
                              onClick={() => moveLayer(selectedEl.id, 'up')}
                              title="Move one layer forward"
                              className="h-7 px-1 rounded border border-zinc-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-orange-600 disabled:opacity-40 text-[10px] font-medium flex items-center justify-center gap-0.5 whitespace-nowrap"
                            >
                              <ArrowUp className="w-3 h-3" />
                              Fwd 1
                            </button>
                            <button
                              type="button"
                              disabled={selIdx >= totalLayers - 1}
                              onClick={() => moveLayer(selectedEl.id, 'front')}
                              title="Bring in front of all text and images"
                              className="h-7 px-1 rounded border border-zinc-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-orange-600 disabled:opacity-40 text-[10px] font-medium flex items-center justify-center gap-0.5 whitespace-nowrap"
                            >
                              <ChevronsUp className="w-3 h-3" />
                              Front
                            </button>
                          </div>
                        </div>

                        {/* Transparency / Opacity Bar */}
                        <div className="p-2 rounded border border-zinc-200 dark:border-slate-800 bg-zinc-50/70 dark:bg-slate-800/40 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-semibold text-zinc-600 dark:text-slate-300">
                              Transparency / Opacity
                            </span>
                            <span className="font-mono tabular-nums text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                              {opacityPct}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={5}
                            max={100}
                            step={1}
                            value={opacityPct}
                            onChange={(e) =>
                              updateElement(selectedEl.id, {
                                opacity: Number((parseInt(e.target.value, 10) / 100).toFixed(2)),
                              })
                            }
                            aria-label="Element transparency opacity"
                            className="w-full h-1.5 accent-orange-600 cursor-pointer"
                          />
                          <div className="grid grid-cols-5 gap-1">
                            {[15, 35, 60, 85, 100].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() =>
                                  updateElement(selectedEl.id, { opacity: pct / 100 })
                                }
                                className={`h-6 rounded border text-[10px] font-mono tabular-nums ${
                                  opacityPct === pct
                                    ? 'border-orange-600 bg-orange-600 text-white font-semibold'
                                    : 'border-zinc-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-zinc-600 dark:text-slate-300 hover:border-orange-500'
                                }`}
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>
                        </div>
                      </>
                    );
                  })()}

                  {selectedEl.kind === 'text' && (
                    <div className="space-y-2">
                      <textarea
                        rows={2}
                        value={selectedEl.text}
                        onChange={(e) =>
                          updateElement(selectedEl.id, { text: e.target.value })
                        }
                        className="w-full p-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs resize-none"
                      />
                      <div className="grid grid-cols-3 gap-1.5">
                        <label className="block">
                          <span className="block text-[10px] text-zinc-500 mb-0.5">
                            Size (pt)
                          </span>
                          <input
                            type="number"
                            min="4"
                            max="36"
                            step="0.5"
                            value={selectedEl.fontSizePt}
                            onChange={(e) =>
                              updateElement(selectedEl.id, {
                                fontSizePt: Math.max(4, parseFloat(e.target.value) || 8),
                              })
                            }
                            className="w-full h-7 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-[11px]"
                          />
                        </label>
                        <label className="block">
                          <span className="block text-[10px] text-zinc-500 mb-0.5">
                            Weight
                          </span>
                          <select
                            value={selectedEl.fontWeight}
                            onChange={(e) =>
                              updateElement(selectedEl.id, {
                                fontWeight: e.target.value as 'normal' | 'bold',
                              })
                            }
                            className="w-full h-7 px-1 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px]"
                          >
                            <option value="normal">Regular</option>
                            <option value="bold">Bold</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="block text-[10px] text-zinc-500 mb-0.5">
                            Font
                          </span>
                          <select
                            value={selectedEl.fontFamily}
                            onChange={(e) =>
                              updateElement(selectedEl.id, {
                                fontFamily: e.target.value as 'sans' | 'mono',
                              })
                            }
                            className="w-full h-7 px-1 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px]"
                          >
                            <option value="sans">Sans</option>
                            <option value="mono">Mono</option>
                          </select>
                        </label>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {(
                            [
                              ['left', AlignLeft],
                              ['center', AlignCenter],
                              ['right', AlignRight],
                            ] as const
                          ).map(([al, Icon]) => (
                            <button
                              key={al}
                              type="button"
                              onClick={() =>
                                updateElement(selectedEl.id, { align: al })
                              }
                              className={`p-1.5 rounded border ${
                                selectedEl.align === al
                                  ? 'border-orange-600 text-orange-600'
                                  : 'border-zinc-200 dark:border-slate-700'
                              }`}
                            >
                              <Icon className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1">
                          {(['#FFFFFF', '#09090B', '#EA580C', '#FCD34D'] as const).map(
                            (c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => updateElement(selectedEl.id, { color: c })}
                                className="w-4 h-4 rounded border border-zinc-400"
                                style={{ backgroundColor: c }}
                              />
                            )
                          )}
                          <input
                            type="color"
                            value={selectedEl.color}
                            onChange={(e) =>
                              updateElement(selectedEl.id, { color: e.target.value })
                            }
                            className="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {selectedEl.kind === 'svg' && (
                    <div className="space-y-2">
                      <label className="block">
                        <span className="block text-[10px] text-zinc-500 mb-1">
                          SVG Vector Icon
                        </span>
                        <select
                          value={selectedEl.svgId}
                          onChange={(e) =>
                            updateElement(selectedEl.id, { svgId: e.target.value })
                          }
                          className="w-full h-8 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                        >
                          {BUILT_IN_SVG_ICONS.map((ic) => (
                            <option key={ic.id} value={ic.id}>
                              {ic.title} — {ic.name} ({ic.category})
                            </option>
                          ))}
                        </select>
                      </label>
                      {(() => {
                        const matchedIcon = BUILT_IN_SVG_ICONS.find(
                          (ic) => ic.id === selectedEl.svgId
                        );
                        if (!matchedIcon) return null;
                        return (
                          <div className="p-2 rounded border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-slate-800/40 space-y-1.5">
                            <div className="text-[11px] font-semibold text-zinc-800 dark:text-slate-100">
                              {matchedIcon.title}
                            </div>
                            <p className="text-[10px] text-zinc-500 dark:text-slate-400 leading-snug">
                              {matchedIcon.description}
                            </p>
                            <button
                              type="button"
                              onClick={() => handleAppendSvgTextPair(matchedIcon)}
                              className="w-full h-7 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-orange-600 text-[11px] font-medium text-zinc-800 dark:text-slate-100"
                            >
                              + Add Title &amp; Description to Canvas
                            </button>
                          </div>
                        );
                      })()}
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-zinc-500">Icon Color:</span>
                        {(['#FFFFFF', '#09090B', '#EA580C', '#16A34A', '#F59E0B'] as const).map(
                          (c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => updateElement(selectedEl.id, { color: c })}
                              className="w-4 h-4 rounded border border-zinc-400"
                              style={{ backgroundColor: c }}
                            />
                          )
                        )}
                        <input
                          type="color"
                          value={selectedEl.color}
                          onChange={(e) =>
                            updateElement(selectedEl.id, { color: e.target.value })
                          }
                          className="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"
                        />
                      </div>
                    </div>
                  )}

                  {selectedEl.kind === 'qr' && (
                    <label className="block">
                      <span className="block text-[10px] text-zinc-500 mb-1">
                        QR URL / Payload
                      </span>
                      <input
                        type="text"
                        value={selectedEl.payload}
                        onChange={(e) =>
                          updateElement(selectedEl.id, { payload: e.target.value })
                        }
                        className="w-full h-8 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                      />
                    </label>
                  )}

                  {selectedEl.kind === 'barcode' && (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={selectedEl.payload}
                        onChange={(e) =>
                          updateElement(selectedEl.id, { payload: e.target.value })
                        }
                        className="w-full h-8 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                      />
                      <select
                        value={selectedEl.format}
                        onChange={(e) =>
                          updateElement(selectedEl.id, {
                            format: e.target.value as BarcodeFormat,
                          })
                        }
                        className="w-full h-7 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                      >
                        <option value="CODE128">CODE128</option>
                        <option value="EAN13">EAN13</option>
                        <option value="CODE39">CODE39</option>
                      </select>
                    </div>
                  )}

                  {selectedEl.kind === 'shape' && (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-zinc-500">Fill:</span>
                      <input
                        type="color"
                        value={selectedEl.fill === 'transparent' ? '#EA580C' : selectedEl.fill}
                        onChange={(e) =>
                          updateElement(selectedEl.id, { fill: e.target.value })
                        }
                        className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer"
                      />
                      <select
                        value={selectedEl.shape}
                        onChange={(e) =>
                          updateElement(selectedEl.id, {
                            shape: e.target.value as 'rect' | 'pill' | 'line_h',
                          })
                        }
                        className="h-7 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                      >
                        <option value="rect">Rectangle</option>
                        <option value="pill">Rounded Pill</option>
                        <option value="line_h">Divider Line</option>
                      </select>
                    </div>
                  )}

                  {/* Position & Align Helpers */}
                  <div className="grid grid-cols-4 gap-1.5 pt-1">
                    {(
                      [
                        ['x', 'X%'],
                        ['y', 'Y%'],
                        ['w', 'W%'],
                        ['h', 'H%'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <label key={k} className="block">
                        <span className="block text-[10px] text-zinc-500">{lbl}</span>
                        <input
                          type="number"
                          value={Math.round(selectedEl[k])}
                          onChange={(e) =>
                            updateElement(selectedEl.id, {
                              [k]: Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)),
                            })
                          }
                          className="w-full h-7 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-[11px]"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateElement(selectedEl.id, {
                          x: Number(((100 - selectedEl.w) / 2).toFixed(1)),
                        })
                      }
                      className="h-7 rounded border border-zinc-200 dark:border-slate-700 hover:bg-zinc-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1 text-[11px]"
                    >
                      <AlignHorizontalJustifyCenter className="w-3 h-3" />
                      Center H
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateElement(selectedEl.id, {
                          y: Number(((100 - selectedEl.h) / 2).toFixed(1)),
                        })
                      }
                      className="h-7 rounded border border-zinc-200 dark:border-slate-700 hover:bg-zinc-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1 text-[11px]"
                    >
                      <AlignVerticalJustifyCenter className="w-3 h-3" />
                      Center V
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500 dark:text-slate-400">
                  Click any element on the label canvas to edit its text, icon, color, or size.
                </p>
              )}

              {/* Layer Stack (Front at top -> Back at bottom) */}
              <div className="border-t border-zinc-200 dark:border-slate-800 pt-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-700 dark:text-slate-300">
                    Layers ({design.elements.length})
                  </span>
                  <span className="text-[10px] text-zinc-400">Top = Front</span>
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto studio-scroll">
                  {[...design.elements]
                    .map((el, idx) => ({ el, idx }))
                    .reverse()
                    .map(({ el, idx }) => {
                      const pct = Math.round((el.opacity ?? 1) * 100);
                      const matchedSvg =
                        el.kind === 'svg'
                          ? BUILT_IN_SVG_ICONS.find((ic) => ic.id === el.svgId)
                          : null;
                      return (
                        <div
                          key={el.id}
                          className={`w-full px-2 py-1 rounded flex items-center justify-between gap-1.5 border text-[11px] ${
                            selectedElId === el.id
                              ? 'border-orange-600 bg-orange-50/60 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300'
                              : 'border-zinc-200 dark:border-slate-800 hover:bg-zinc-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedElId(el.id)}
                            className="flex-1 min-w-0 text-left flex items-center gap-1.5"
                          >
                            <span className="font-mono text-[10px] text-zinc-400 shrink-0">
                              #{idx + 1}
                            </span>
                            <span className="font-medium truncate">
                              {el.kind === 'text'
                                ? el.text.split('\n')[0] || 'Text'
                                : el.kind === 'svg'
                                  ? `SVG: ${matchedSvg?.title || el.svgId}`
                                  : el.kind === 'image'
                                    ? el.label
                                    : el.kind.toUpperCase()}
                            </span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {pct < 100 && (
                              <span className="font-mono text-[10px] text-orange-500">
                                {pct}%
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={idx >= design.elements.length - 1}
                              onClick={() => moveLayer(el.id, 'up')}
                              title="Move forward"
                              className="p-0.5 rounded hover:bg-zinc-200 dark:hover:bg-slate-700 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx <= 0}
                              onClick={() => moveLayer(el.id, 'down')}
                              title="Move backward"
                              className="p-0.5 rounded hover:bg-zinc-200 dark:hover:bg-slate-700 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* Center Label Design Canvas */}
      <div
        className={`flex-1 min-w-0 flex flex-col h-full ${
          isDarkDesk ? 'bg-slate-950 text-slate-100' : 'bg-zinc-100 text-zinc-900'
        }`}
      >
        {/* Designer Top Toolbar */}
        <div className="h-11 px-4 border-b border-zinc-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-3 text-xs whitespace-nowrap shrink-0">
            <span className="font-semibold text-zinc-800 dark:text-slate-100">
              {design.name}
            </span>
            <span aria-hidden="true" className="text-zinc-300 dark:text-slate-600">
              ·
            </span>
            <span className="font-mono tabular-nums text-zinc-500 dark:text-slate-400">
              Scaled to {metrics.cellWidthMm.toFixed(1)} × {metrics.cellHeightMm.toFixed(1)} mm cell
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Ruler Toggle + cm / in Unit Switch */}
            <div className="flex items-center p-0.5 rounded-md bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setShowRulers((v) => !v)}
                title="Toggle horizontal and vertical rulers"
                className={`px-2 py-0.5 rounded text-xs font-medium flex items-center gap-1 whitespace-nowrap ${
                  showRulers
                    ? 'bg-orange-600 text-white shadow-xs'
                    : 'text-zinc-600 dark:text-slate-400'
                }`}
              >
                <Ruler className="w-3 h-3" />
                Ruler
              </button>
              <button
                type="button"
                onClick={() => {
                  setRulerUnit('cm');
                  setShowRulers(true);
                }}
                className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold whitespace-nowrap ${
                  rulerUnit === 'cm'
                    ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-500 dark:text-slate-400'
                }`}
              >
                cm
              </button>
              <button
                type="button"
                onClick={() => {
                  setRulerUnit('in');
                  setShowRulers(true);
                }}
                className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold whitespace-nowrap ${
                  rulerUnit === 'in'
                    ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-500 dark:text-slate-400'
                }`}
              >
                in
              </button>
            </div>

            {/* Smart Alignment & Snap Toggle */}
            <button
              type="button"
              onClick={() => setSnapEnabled((s) => !s)}
              title="Toggle smart alignment overlay lines and snap"
              className={`h-7 px-2 rounded border text-xs font-medium flex items-center gap-1 whitespace-nowrap ${
                snapEnabled
                  ? 'border-cyan-600 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300'
                  : 'border-zinc-200 dark:border-slate-700 text-zinc-500 dark:text-slate-400'
              }`}
            >
              <Magnet className="w-3 h-3" />
              Snap
            </button>

            {guides.length > 0 && (
              <button
                type="button"
                onClick={() => setGuides([])}
                title="Clear all Photoshop guide lines"
                className="h-7 px-2 rounded border border-zinc-200 dark:border-slate-700 hover:border-red-500 text-xs font-medium text-zinc-600 dark:text-slate-300 whitespace-nowrap"
              >
                Clear Guides ({guides.length})
              </button>
            )}

            {/* Dark / White Canvas Background Toggle */}
            <div className="flex items-center p-0.5 rounded-md bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => onChangeCanvasBg('dark')}
                className={`px-2 py-0.5 rounded text-xs font-medium flex items-center gap-1 whitespace-nowrap ${
                  canvasBg === 'dark'
                    ? 'bg-zinc-900 text-white shadow-xs'
                    : 'text-zinc-600 dark:text-slate-400'
                }`}
              >
                <Moon className="w-3 h-3" />
                Dark Canvas
              </button>
              <button
                type="button"
                onClick={() => onChangeCanvasBg('white')}
                className={`px-2 py-0.5 rounded text-xs font-medium flex items-center gap-1 whitespace-nowrap ${
                  canvasBg === 'white'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 dark:text-slate-400'
                }`}
              >
                <Sun className="w-3 h-3" />
                White Canvas
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onBringToTray(cloneDesign(design), 'tray');
                showNotice('Added label design to Item Tray');
              }}
              className="h-7 px-2.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-zinc-50 dark:hover:bg-slate-700 text-xs font-medium text-zinc-800 dark:text-slate-100 flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Bring to Tray
            </button>

            <button
              type="button"
              onClick={() => {
                onBringToTray(cloneDesign(design), 'place_next');
              }}
              className="h-7 px-3 rounded bg-orange-600 hover:bg-orange-700 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              Tray & Place on Sheet
            </button>
          </div>
        </div>

        {toastMsg && (
          <div className="px-4 py-1.5 bg-emerald-600 text-white text-xs font-medium flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            {toastMsg}
          </div>
        )}

        {/* Interactive Label Stage */}
        <div
          className={`flex-1 min-h-0 overflow-auto studio-scroll flex ${
            isDarkDesk ? 'bg-slate-950' : 'bg-zinc-100'
          }`}
          style={{
            backgroundImage: isDarkDesk
              ? 'radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.14) 1px, transparent 0)'
              : 'radial-gradient(circle at 1px 1px, rgba(113, 113, 122, 0.16) 1px, transparent 0)',
            backgroundSize: '20px 20px',
          }}
          onClick={() => setSelectedElId(null)}
        >
          <div className="m-auto p-6 shrink-0 flex flex-col items-center">
            <div
              className="relative"
              style={{
                paddingTop: showRulers ? 24 : 0,
                paddingLeft: showRulers ? 28 : 0,
              }}
            >
              {/* Ruler Corner Unit Toggle (cm / in) */}
              {showRulers && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRulerUnit((u) => (u === 'cm' ? 'in' : 'cm'));
                  }}
                  title="Click to switch ruler units (cm / in)"
                  className={`absolute top-0 left-0 w-[28px] h-[24px] border-r border-b font-mono text-[9px] font-bold uppercase flex items-center justify-center transition-colors ${
                    isDarkDesk
                      ? 'border-slate-700 bg-slate-900 text-cyan-400 hover:bg-slate-800'
                      : 'border-zinc-300 bg-zinc-200 text-zinc-700 hover:bg-zinc-300'
                  }`}
                >
                  {rulerUnit}
                </button>
              )}

              {/* Top Horizontal Ruler (Drag down for Horizontal Guide, Double-click for Vertical Guide) */}
              {showRulers && (
                <div
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const id = makeElId('g-h');
                    setGuides((prev) => [...prev, { id, axis: 'h', posPct: -4 }]);
                    setGuideDrag({ id, axis: 'h' });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    const stage = stageRef.current;
                    if (!stage) return;
                    const rect = stage.getBoundingClientRect();
                    const posPct = Number(
                      Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)).toFixed(2)
                    );
                    setGuides((prev) => [
                      ...prev,
                      { id: makeElId('g-v'), axis: 'v', posPct },
                    ]);
                  }}
                  title="Drag down onto label to add horizontal guide · Double-click to drop vertical guide"
                  className={`absolute top-0 border-b font-mono tabular-nums select-none overflow-hidden cursor-row-resize ${
                    isDarkDesk
                      ? 'border-slate-700 bg-slate-900/95 text-slate-400'
                      : 'border-zinc-300 bg-zinc-200/80 text-zinc-600'
                  }`}
                  style={{ left: 28, width: stageW, height: 24, touchAction: 'none' }}
                >
                  {rulerTicks.x.map((t, idx) => (
                    <div
                      key={idx}
                      className={`absolute bottom-0 border-l ${
                        isDarkDesk
                          ? t.major
                            ? 'border-slate-500'
                            : 'border-slate-700'
                          : t.major
                            ? 'border-zinc-500'
                            : 'border-zinc-400'
                      }`}
                      style={{ left: t.posPx, height: t.major ? 10 : 5 }}
                    >
                      {t.label !== undefined && (
                        <span className="absolute -top-3 left-0.5 text-[9px] leading-none whitespace-nowrap">
                          {t.label}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Left Vertical Ruler (Drag right for Vertical Guide, Double-click for Horizontal Guide) */}
              {showRulers && (
                <div
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const id = makeElId('g-v');
                    setGuides((prev) => [...prev, { id, axis: 'v', posPct: -4 }]);
                    setGuideDrag({ id, axis: 'v' });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    const stage = stageRef.current;
                    if (!stage) return;
                    const rect = stage.getBoundingClientRect();
                    const posPct = Number(
                      Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)).toFixed(2)
                    );
                    setGuides((prev) => [
                      ...prev,
                      { id: makeElId('g-h'), axis: 'h', posPct },
                    ]);
                  }}
                  title="Drag right onto label to add vertical guide · Double-click to drop horizontal guide"
                  className={`absolute left-0 border-r font-mono tabular-nums select-none overflow-hidden cursor-col-resize ${
                    isDarkDesk
                      ? 'border-slate-700 bg-slate-900/95 text-slate-400'
                      : 'border-zinc-300 bg-zinc-200/80 text-zinc-600'
                  }`}
                  style={{ top: 24, width: 28, height: stageH, touchAction: 'none' }}
                >
                  {rulerTicks.y.map((t, idx) => (
                    <div
                      key={idx}
                      className={`absolute right-0 border-t ${
                        isDarkDesk
                          ? t.major
                            ? 'border-slate-500'
                            : 'border-slate-700'
                          : t.major
                            ? 'border-zinc-500'
                            : 'border-zinc-400'
                      }`}
                      style={{ top: t.posPx, width: t.major ? 10 : 5 }}
                    >
                      {t.label !== undefined && (
                        <span className="absolute right-3 -top-1.5 text-[9px] leading-none whitespace-nowrap">
                          {t.label}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

          <div
            ref={stageRef}
            onClick={(e) => e.stopPropagation()}
            className="relative shadow-2xl overflow-visible select-none"
            style={{
              width: stageW,
              height: stageH,
              backgroundColor: design.backgroundColor,
              border:
                design.borderWidthMm > 0
                  ? `${Math.max(1, design.borderWidthMm * scaleFromMm)}px solid ${design.borderColor}`
                  : 'none',
            }}
          >
            {design.elements.map((el, idx) => {
              const isSelected = selectedElId === el.id;

              return (
                <div
                  key={el.id}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedElId(el.id);
                    setLeftSection('inspector');
                    setDragState({
                      mode: 'move',
                      elId: el.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: el.x,
                      origY: el.y,
                      origW: el.w,
                      origH: el.h,
                    });
                  }}
                  style={{
                    left: `${el.x}%`,
                    top: `${el.y}%`,
                    width: `${el.w}%`,
                    height: `${el.h}%`,
                    zIndex: idx + 1,
                    touchAction: 'none',
                  }}
                  className={`absolute cursor-move ${
                    isSelected ? '' : 'hover:ring-1 hover:ring-orange-400/70'
                  }`}
                >
                  <div
                    className="w-full h-full pointer-events-none overflow-hidden"
                    style={{ opacity: el.opacity ?? 1 }}
                  >
                    {el.kind === 'text' && (
                      <div
                        className="w-full h-full flex flex-col justify-center overflow-hidden whitespace-pre-wrap leading-tight"
                        style={{
                          color: el.color,
                          fontWeight: el.fontWeight === 'bold' ? 700 : 400,
                          fontFamily:
                            el.fontFamily === 'mono' ? 'var(--font-mono)' : 'var(--font-sans)',
                          fontSize: `${(el.fontSizePt * 1.333 * scaleFactor * (scaleFromMm / 3.7795)).toFixed(1)}px`,
                          textAlign: el.align,
                        }}
                      >
                        {el.text}
                      </div>
                    )}

                    {el.kind === 'svg' && (
                      <img
                        src={getSvgDataUrl(el.svgId, el.color)}
                        alt={el.svgId}
                        draggable={false}
                        className="w-full h-full object-contain"
                      />
                    )}

                    {el.kind === 'image' && assetsById[el.assetId] && (
                      <img
                        src={assetsById[el.assetId].dataUrl}
                        alt={el.label}
                        draggable={false}
                        className={`w-full h-full ${
                          el.fit === 'cover' ? 'object-cover' : 'object-contain'
                        }`}
                      />
                    )}

                    {el.kind === 'qr' && qrUrls[el.id] && (
                      <img
                        src={qrUrls[el.id]}
                        alt="QR"
                        draggable={false}
                        className="w-full h-full object-contain bg-white p-0.5"
                      />
                    )}

                    {el.kind === 'barcode' && (
                      (() => {
                        const res = generateBarcodeDataUrl(el.payload, el.format, el.showText);
                        return res.dataUrl ? (
                          <img
                            src={res.dataUrl}
                            alt="Barcode"
                            draggable={false}
                            className="w-full h-full object-contain bg-white p-0.5"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-red-50 text-red-600 text-[10px] font-mono">
                            Invalid
                          </div>
                        );
                      })()
                    )}

                    {el.kind === 'shape' && (
                      <div
                        className="w-full h-full"
                        style={{
                          backgroundColor: el.fill,
                          border:
                            el.strokeWidth > 0
                              ? `${el.strokeWidth}px solid ${el.stroke}`
                              : 'none',
                          borderRadius: el.shape === 'pill' ? 9999 : 0,
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            })}

            {/* Photoshop-Style Draggable Ruler Guides */}
            {guides.map((g) => {
              const isDraggingThis = guideDrag?.id === g.id;
              return g.axis === 'v' ? (
                <div
                  key={g.id}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setGuideDrag({ id: g.id, axis: 'v' });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setGuides((prev) => prev.filter((item) => item.id !== g.id));
                  }}
                  title="Drag to move guide · Drag off canvas or double-click to remove"
                  style={{ left: `${g.posPct}%`, zIndex: 9992, touchAction: 'none' }}
                  className="absolute top-0 bottom-0 -translate-x-1/2 w-2.5 cursor-ew-resize flex justify-center group"
                >
                  <div className="w-[1.5px] h-full bg-cyan-400 shadow-[0_0_2px_rgba(6,182,212,0.8)] group-hover:bg-cyan-300" />
                  {isDraggingThis && (
                    <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-cyan-600 text-white font-mono text-[10px] tabular-nums whitespace-nowrap shadow">
                      {formatGuidePos('v', g.posPct)}
                    </span>
                  )}
                </div>
              ) : (
                <div
                  key={g.id}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setGuideDrag({ id: g.id, axis: 'h' });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setGuides((prev) => prev.filter((item) => item.id !== g.id));
                  }}
                  title="Drag to move guide · Drag off canvas or double-click to remove"
                  style={{ top: `${g.posPct}%`, zIndex: 9992, touchAction: 'none' }}
                  className="absolute left-0 right-0 -translate-y-1/2 h-2.5 cursor-ns-resize flex items-center group"
                >
                  <div className="h-[1.5px] w-full bg-cyan-400 shadow-[0_0_2px_rgba(6,182,212,0.8)] group-hover:bg-cyan-300" />
                  {isDraggingThis && (
                    <span className="absolute -left-16 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-cyan-600 text-white font-mono text-[10px] tabular-nums whitespace-nowrap shadow">
                      {formatGuidePos('h', g.posPct)}
                    </span>
                  )}
                </div>
              );
            })}

            {/* Smart Alignment Overlay Lines (active while dragging or resizing) */}
            {activeSmartGuides.v.map((vx) => (
              <div
                key={`sv-${vx}`}
                style={{ left: `${vx}%`, zIndex: 9995 }}
                className="pointer-events-none absolute top-0 bottom-0 w-px border-l border-dashed border-fuchsia-500 shadow-[0_0_3px_rgba(217,70,239,0.75)]"
              />
            ))}
            {activeSmartGuides.h.map((hy) => (
              <div
                key={`sh-${hy}`}
                style={{ top: `${hy}%`, zIndex: 9995 }}
                className="pointer-events-none absolute left-0 right-0 h-px border-t border-dashed border-fuchsia-500 shadow-[0_0_3px_rgba(217,70,239,0.75)]"
              />
            ))}

            {/* Always-on-top Selection Frame & 4 Corner Resize Handles */}
            {selectedEl && (
              <div
                className="absolute pointer-events-none border-2 border-orange-500"
                style={{
                  left: `${selectedEl.x}%`,
                  top: `${selectedEl.y}%`,
                  width: `${selectedEl.w}%`,
                  height: `${selectedEl.h}%`,
                  zIndex: 9999,
                }}
              >
                {(
                  [
                    {
                      corner: 'nw',
                      pos: '-top-2 -left-2',
                      cursor: 'cursor-nwse-resize',
                      label: 'Resize top-left corner',
                    },
                    {
                      corner: 'ne',
                      pos: '-top-2 -right-2',
                      cursor: 'cursor-nesw-resize',
                      label: 'Resize top-right corner',
                    },
                    {
                      corner: 'sw',
                      pos: '-bottom-2 -left-2',
                      cursor: 'cursor-nesw-resize',
                      label: 'Resize bottom-left corner',
                    },
                    {
                      corner: 'se',
                      pos: '-bottom-2 -right-2',
                      cursor: 'cursor-nwse-resize',
                      label: 'Resize bottom-right corner',
                    },
                  ] as const
                ).map((h) => (
                  <div
                    key={h.corner}
                    role="button"
                    aria-label={h.label}
                    title={h.label}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragState({
                        mode: 'resize',
                        corner: h.corner,
                        elId: selectedEl.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: selectedEl.x,
                        origY: selectedEl.y,
                        origW: selectedEl.w,
                        origH: selectedEl.h,
                      });
                    }}
                    style={{ touchAction: 'none' }}
                    className={`pointer-events-auto absolute ${h.pos} w-4 h-4 flex items-center justify-center ${h.cursor}`}
                  >
                    <span className="w-3 h-3 bg-orange-600 border-2 border-white rounded-xs shadow-sm" />
                  </div>
                ))}
              </div>
            )}
          </div>
            </div>

          <p
            className={`mt-4 text-xs text-center ${
              isDarkDesk ? 'text-slate-400' : 'text-zinc-500'
            }`}
          >
            Drag from rulers to place guides (double-click guide to delete) · Drag components to snap &amp; align · Drag any corner to resize
          </p>
          </div>
        </div>
      </div>
    </div>
  );
};
