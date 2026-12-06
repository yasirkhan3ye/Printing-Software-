import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Download,
  Maximize2,
  RotateCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { PAPER_PRESETS, QUICK_GRID_TEMPLATES, specFromPreset } from '../data/presets';
import {
  GridMetrics,
  GridSizingMode,
  Orientation,
  PaperCategory,
  PaperSpec,
  SavedTemplate,
  Unit,
} from '../types/studio';
import { formatDim, formatInputVal, unitToMm } from '../utils/gridMath';

interface SheetConfigPanelProps {
  spec: PaperSpec;
  metrics: GridMetrics;
  savedTemplates: SavedTemplate[];
  onChangeSpec: (next: PaperSpec) => void;
  onSaveTemplate: (name: string) => void;
  onDeleteTemplate: (id: string) => void;
  onImportTemplateJson: (spec: PaperSpec) => void;
}

const CATEGORIES: PaperCategory[] = [
  'Standard Office',
  'North American',
  'Envelopes & Cards',
  'Tickets & Thermal',
];

export const SheetConfigPanel: React.FC<SheetConfigPanelProps> = ({
  spec,
  metrics,
  savedTemplates,
  onChangeSpec,
  onSaveTemplate,
  onDeleteTemplate,
  onImportTemplateJson,
}) => {
  const [templateName, setTemplateName] = useState('');
  const [saveFeedback, setSaveFeedback] = useState(false);
  const [fitFeedback, setFitFeedback] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const unit = spec.unit;

  const handlePresetChange = (presetId: string) => {
    const customTpl = savedTemplates.find((t) => t.id === presetId);
    if (customTpl) {
      onChangeSpec({ ...customTpl.spec });
      return;
    }
    const preset = PAPER_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      onChangeSpec(specFromPreset(preset));
    }
  };

  const handleQuickTemplate = (tplId: string) => {
    const tpl = QUICK_GRID_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    const basePreset = PAPER_PRESETS.find((p) => p.id === tpl.presetId) || PAPER_PRESETS[0];
    const next = specFromPreset(basePreset);
    next.presetId = tpl.presetId;
    next.name = tpl.label;
    next.rows = tpl.rows;
    next.cols = tpl.cols;
    next.margins = { ...tpl.marginsMm };
    next.gapX = tpl.gapXMm;
    next.gapY = tpl.gapYMm;
    next.sizingMode = 'byCount';
    onChangeSpec(next);
  };

  const handleUnitChange = (nextUnit: Unit) => {
    if (nextUnit === spec.unit) return;
    onChangeSpec({ ...spec, unit: nextUnit });
  };

  const handleOrientationChange = (nextOrientation: Orientation) => {
    if (nextOrientation === spec.orientation) return;
    onChangeSpec({
      ...spec,
      orientation: nextOrientation,
      widthMm: spec.heightMm,
      heightMm: spec.widthMm,
    });
  };

  const handleSizingModeChange = (mode: GridSizingMode) => {
    if (mode === spec.sizingMode) return;
    if (mode === 'byCellSize') {
      onChangeSpec({
        ...spec,
        sizingMode: 'byCellSize',
        cellWidthMm: Number(metrics.cellWidthMm.toFixed(2)),
        cellHeightMm: Number(metrics.cellHeightMm.toFixed(2)),
      });
    } else {
      onChangeSpec({
        ...spec,
        sizingMode: 'byCount',
      });
    }
  };

  const updatePaperDim = (dim: 'widthMm' | 'heightMm', rawVal: string) => {
    const parsed = parseFloat(rawVal);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const mm = Math.max(10, unitToMm(parsed, unit));
    const nextW = dim === 'widthMm' ? mm : spec.widthMm;
    const nextH = dim === 'heightMm' ? mm : spec.heightMm;
    onChangeSpec({
      ...spec,
      presetId: 'custom',
      name: 'Custom Sheet',
      widthMm: nextW,
      heightMm: nextH,
      orientation: nextW > nextH ? 'landscape' : 'portrait',
    });
  };

  const updateMargin = (side: keyof PaperSpec['margins'], rawVal: string) => {
    const parsed = parseFloat(rawVal);
    const mm = Number.isFinite(parsed) ? Math.max(0, unitToMm(parsed, unit)) : 0;
    onChangeSpec({
      ...spec,
      margins: {
        ...spec.margins,
        [side]: mm,
      },
    });
  };

  const updateGap = (axis: 'gapX' | 'gapY', rawVal: string) => {
    const parsed = parseFloat(rawVal);
    const mm = Number.isFinite(parsed) ? Math.max(0, unitToMm(parsed, unit)) : 0;
    onChangeSpec({
      ...spec,
      [axis]: mm,
    });
  };

  const applyMaxFitCounts = () => {
    const alreadyMax =
      spec.rows === metrics.maxFitRows && spec.cols === metrics.maxFitCols;
    onChangeSpec({
      ...spec,
      cols: metrics.maxFitCols,
      rows: metrics.maxFitRows,
    });
    setFitFeedback(
      alreadyMax
        ? `Already at max fit (${metrics.maxFitRows} × ${metrics.maxFitCols})`
        : `Fitted to ${metrics.maxFitRows} × ${metrics.maxFitCols}`
    );
    setTimeout(() => setFitFeedback(null), 2000);
  };

  const handleSaveTemplateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const label = templateName.trim() || `${spec.name} (${spec.rows}×${spec.cols})`;
    onSaveTemplate(label);
    setTemplateName('');
    setSaveFeedback(true);
    setTimeout(() => setSaveFeedback(false), 1800);
  };

  const handleExportTemplateJson = () => {
    const payload = JSON.stringify(spec, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(spec.name || 'paper-template').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as PaperSpec;
      if (!parsed.widthMm || !parsed.heightMm || !parsed.rows || !parsed.cols) {
        setImportError('Invalid template JSON structure.');
        return;
      }
      setImportError(null);
      onImportTemplateJson(parsed);
    } catch {
      setImportError('Could not read JSON template file.');
    }
  };

  return (
    <div className="p-4 space-y-5 text-sm">
      {/* Paper Preset Selector */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="paper-preset-select"
            className="text-xs font-semibold text-zinc-700 dark:text-slate-300"
          >
            Paper Preset
          </label>
          <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-slate-400">
            16 built-in
          </span>
        </div>
        <select
          id="paper-preset-select"
          value={
            PAPER_PRESETS.some((p) => p.id === spec.presetId) ||
            savedTemplates.some((t) => t.id === spec.presetId)
              ? spec.presetId
              : 'custom'
          }
          onChange={(e) => handlePresetChange(e.target.value)}
          className="w-full h-9 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-zinc-900 dark:text-slate-100 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-orange-600/30 focus:border-orange-600"
        >
          {spec.presetId === 'custom' && <option value="custom">Custom Manual Size</option>}
          {savedTemplates.length > 0 && (
            <optgroup label="Saved Custom Templates">
              {savedTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} ({tpl.spec.rows}×{tpl.spec.cols})
                </option>
              ))}
            </optgroup>
          )}
          {CATEGORIES.map((cat) => (
            <optgroup key={cat} label={cat}>
              {PAPER_PRESETS.filter((p) => p.category === cat).map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        {/* Quick Office Grid Templates */}
        <div className="pt-1">
          <label
            htmlFor="quick-grid-select"
            className="block text-[11px] text-zinc-500 dark:text-slate-400 mb-1"
          >
            Quick Sticker / Ticket Grids
          </label>
          <select
            id="quick-grid-select"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) handleQuickTemplate(e.target.value);
              e.target.value = '';
            }}
            className="w-full h-8 px-2.5 rounded-md border border-zinc-200 dark:border-slate-700 bg-zinc-50 dark:bg-slate-800/70 text-zinc-700 dark:text-slate-200 text-xs focus:outline-none focus:border-orange-600"
          >
            <option value="" disabled>
              Apply standard sticker/ticket grid...
            </option>
            {QUICK_GRID_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      <div className="border-t border-zinc-200 dark:border-slate-800" />

      {/* Units, Orientation & Custom Dimensions */}
      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className="block text-[11px] font-medium text-zinc-500 dark:text-slate-400 mb-1">
              Units
            </span>
            <div className="grid grid-cols-2 p-0.5 rounded-md bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
              {(['mm', 'in'] as Unit[]).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => handleUnitChange(u)}
                  className={`py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap ${
                    unit === u
                      ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-[11px] font-medium text-zinc-500 dark:text-slate-400 mb-1">
              Orientation
            </span>
            <div className="grid grid-cols-2 p-0.5 rounded-md bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => handleOrientationChange('portrait')}
                className={`py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  spec.orientation === 'portrait'
                    ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
                }`}
              >
                Portrait
              </button>
              <button
                type="button"
                onClick={() => handleOrientationChange('landscape')}
                className={`py-1 text-xs font-medium rounded transition-colors whitespace-nowrap flex items-center justify-center gap-1 ${
                  spec.orientation === 'landscape'
                    ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
                }`}
              >
                <RotateCw className="w-3 h-3" />
                Land
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="block text-[11px] text-zinc-500 dark:text-slate-400 mb-1">
              Paper Width ({unit})
            </span>
            <input
              type="number"
              step={unit === 'in' ? '0.05' : '0.5'}
              min="1"
              value={formatInputVal(spec.widthMm, unit)}
              onChange={(e) => updatePaperDim('widthMm', e.target.value)}
              className="w-full h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] text-zinc-500 dark:text-slate-400 mb-1">
              Paper Height ({unit})
            </span>
            <input
              type="number"
              step={unit === 'in' ? '0.05' : '0.5'}
              min="1"
              value={formatInputVal(spec.heightMm, unit)}
              onChange={(e) => updatePaperDim('heightMm', e.target.value)}
              className="w-full h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
            />
          </label>
        </div>
      </section>

      <div className="border-t border-zinc-200 dark:border-slate-800" />

      {/* Grid Geometry Mode */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-700 dark:text-slate-300">
            Grid Calibration
          </span>
          <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-slate-400">
            {spec.rows * spec.cols} slots/sheet
          </span>
        </div>

        <div className="grid grid-cols-2 p-0.5 rounded-md bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => handleSizingModeChange('byCount')}
            className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              spec.sizingMode === 'byCount'
                ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
            }`}
          >
            By Rows × Cols
          </button>
          <button
            type="button"
            onClick={() => handleSizingModeChange('byCellSize')}
            className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              spec.sizingMode === 'byCellSize'
                ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
            }`}
          >
            By Label Size
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="block text-[11px] text-zinc-500 dark:text-slate-400 mb-1">Rows</span>
            <input
              type="number"
              min="1"
              max="40"
              value={spec.rows}
              onChange={(e) => {
                const r = Math.max(1, Math.min(40, parseInt(e.target.value, 10) || 1));
                onChangeSpec({ ...spec, rows: r });
              }}
              className="w-full h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] text-zinc-500 dark:text-slate-400 mb-1">
              Columns
            </span>
            <input
              type="number"
              min="1"
              max="25"
              value={spec.cols}
              onChange={(e) => {
                const c = Math.max(1, Math.min(25, parseInt(e.target.value, 10) || 1));
                onChangeSpec({ ...spec, cols: c });
              }}
              className="w-full h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
            />
          </label>
        </div>

        {spec.sizingMode === 'byCellSize' ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="block text-[11px] text-zinc-500 dark:text-slate-400 mb-1">
                  Label W ({unit})
                </span>
                <input
                  type="number"
                  step={unit === 'in' ? '0.05' : '0.5'}
                  min="0.2"
                  value={formatInputVal(spec.cellWidthMm, unit)}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isFinite(v) || v <= 0) return;
                    onChangeSpec({ ...spec, cellWidthMm: Math.max(2, unitToMm(v, unit)) });
                  }}
                  className="w-full h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] text-zinc-500 dark:text-slate-400 mb-1">
                  Label H ({unit})
                </span>
                <input
                  type="number"
                  step={unit === 'in' ? '0.05' : '0.5'}
                  min="0.2"
                  value={formatInputVal(spec.cellHeightMm, unit)}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isFinite(v) || v <= 0) return;
                    onChangeSpec({ ...spec, cellHeightMm: Math.max(2, unitToMm(v, unit)) });
                  }}
                  className="w-full h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={applyMaxFitCounts}
              className="w-full py-1.5 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-zinc-50 dark:bg-slate-800/80 hover:bg-zinc-100 dark:hover:bg-slate-800 text-xs font-medium text-zinc-700 dark:text-slate-200 flex items-center justify-center gap-1.5 transition-colors"
            >
              {fitFeedback ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 text-orange-600" />
              )}
              {fitFeedback || `Auto-Fit Max Grid (${metrics.maxFitRows} × ${metrics.maxFitCols})`}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between px-2.5 py-2 rounded-md bg-zinc-50 dark:bg-slate-800/60 border border-zinc-200 dark:border-slate-800 text-xs">
            <span className="text-zinc-500 dark:text-slate-400">Computed Cell</span>
            <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-slate-100">
              {formatDim(metrics.cellWidthMm, unit)} × {formatDim(metrics.cellHeightMm, unit)}
            </span>
          </div>
        )}

        {/* Margins */}
        <div className="space-y-1.5 pt-1">
          <span className="block text-[11px] font-medium text-zinc-500 dark:text-slate-400">
            Margins ({unit})
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                ['top', 'Top'],
                ['right', 'Right'],
                ['bottom', 'Bot'],
                ['left', 'Left'],
              ] as const
            ).map(([side, label]) => (
              <label key={side} className="block">
                <span className="block text-[10px] text-zinc-500 dark:text-slate-400 mb-0.5">
                  {label}
                </span>
                <input
                  type="number"
                  step={unit === 'in' ? '0.05' : '0.5'}
                  min="0"
                  value={formatInputVal(spec.margins[side], unit)}
                  onChange={(e) => updateMargin(side, e.target.value)}
                  className="w-full h-7 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-[11px] text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Gaps */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-slate-400">
              Gaps / Gutters ({unit})
            </span>
            <button
              type="button"
              onClick={() =>
                onChangeSpec({
                  ...spec,
                  margins: { top: 0, right: 0, bottom: 0, left: 0 },
                  gapX: 0,
                  gapY: 0,
                })
              }
              className="text-[11px] font-medium text-orange-600 hover:text-orange-700 dark:text-orange-400 dark:hover:text-orange-300"
            >
              0 mm edge-to-edge
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-[10px] text-zinc-500 dark:text-slate-400 mb-0.5">
                Horizontal Gap
              </span>
              <input
                type="number"
                step={unit === 'in' ? '0.05' : '0.5'}
                min="0"
                value={formatInputVal(spec.gapX, unit)}
                onChange={(e) => updateGap('gapX', e.target.value)}
                className="w-full h-7 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-[11px] text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
            </label>
            <label className="block">
              <span className="block text-[10px] text-zinc-500 dark:text-slate-400 mb-0.5">
                Vertical Gap
              </span>
              <input
                type="number"
                step={unit === 'in' ? '0.05' : '0.5'}
                min="0"
                value={formatInputVal(spec.gapY, unit)}
                onChange={(e) => updateGap('gapY', e.target.value)}
                className="w-full h-7 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-[11px] text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
            </label>
          </div>
        </div>

        {/* Live Millimeter Math & Overflow Warning */}
        {!metrics.fitsPaper ? (
          <div
            role="alert"
            className="p-2.5 rounded-md border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs space-y-1"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-600 dark:text-red-400" />
              <span>Grid exceeds paper bounds</span>
            </div>
            <div className="font-mono tabular-nums text-[11px] space-y-0.5">
              {metrics.overflowXMm > 0 && (
                <div>
                  Width overflow: +{formatDim(metrics.overflowXMm, unit)} (used{' '}
                  {formatDim(metrics.usedWidthMm, unit)} / {formatDim(metrics.paperWidthMm, unit)})
                </div>
              )}
              {metrics.overflowYMm > 0 && (
                <div>
                  Height overflow: +{formatDim(metrics.overflowYMm, unit)} (used{' '}
                  {formatDim(metrics.usedHeightMm, unit)} /{' '}
                  {formatDim(metrics.paperHeightMm, unit)})
                </div>
              )}
              {(metrics.cellWidthMm <= 1 || metrics.cellHeightMm <= 1) && (
                <div>Margins or gaps leave insufficient space for cells.</div>
              )}
            </div>
          </div>
        ) : (
          <div className="px-2.5 py-2 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300 text-[11px] flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Check className="w-3.5 h-3.5 shrink-0" />
              Calibrated within sheet
            </span>
            <span className="font-mono tabular-nums">
              {formatDim(metrics.usedWidthMm, unit)} × {formatDim(metrics.usedHeightMm, unit)}
            </span>
          </div>
        )}
      </section>

      <div className="border-t border-zinc-200 dark:border-slate-800" />

      {/* Local Templates & JSON Backup */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-700 dark:text-slate-300">
            Save & Backup Template
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportTemplateJson}
              title="Export paper spec as JSON"
              className="px-2 py-1 rounded border border-zinc-200 dark:border-slate-700 text-[11px] font-medium text-zinc-600 dark:text-slate-300 hover:bg-zinc-100 dark:hover:bg-slate-800 flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Import paper spec JSON"
              className="px-2 py-1 rounded border border-zinc-200 dark:border-slate-700 text-[11px] font-medium text-zinc-600 dark:text-slate-300 hover:bg-zinc-100 dark:hover:bg-slate-800 flex items-center gap-1"
            >
              <Upload className="w-3 h-3" />
              Import
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJsonFile}
              className="hidden"
            />
          </div>
        </div>

        {importError && (
          <p className="text-[11px] text-red-600 dark:text-red-400">{importError}</p>
        )}

        <form onSubmit={handleSaveTemplateSubmit} className="flex gap-1.5">
          <input
            type="text"
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            placeholder="e.g. Avery 48.3×25.4"
            className="flex-1 min-w-0 h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:outline-none focus:border-orange-600"
          />
          <button
            type="submit"
            className="h-8 px-3 rounded-md bg-zinc-900 dark:bg-slate-700 hover:bg-zinc-800 dark:hover:bg-slate-600 text-white text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            {saveFeedback ? <Check className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
            {saveFeedback ? 'Saved' : 'Save'}
          </button>
        </form>

        {savedTemplates.length > 0 && (
          <div className="space-y-1 pt-1 max-h-32 overflow-y-auto studio-scroll">
            {savedTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-slate-800/40 text-xs"
              >
                <button
                  type="button"
                  onClick={() => onChangeSpec({ ...tpl.spec })}
                  className="text-left truncate flex-1 font-medium text-zinc-800 dark:text-slate-200 hover:text-orange-600 dark:hover:text-orange-400"
                >
                  {tpl.name}
                </button>
                <span className="font-mono tabular-nums text-[10px] text-zinc-500 dark:text-slate-400 shrink-0">
                  {tpl.spec.rows}×{tpl.spec.cols}
                </span>
                <button
                  type="button"
                  onClick={() => onDeleteTemplate(tpl.id)}
                  aria-label={`Delete ${tpl.name}`}
                  className="p-0.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
