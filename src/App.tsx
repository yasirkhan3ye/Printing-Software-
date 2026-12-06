import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileCode2,
  Grid3x3,
  ImageDown,
  Layers,
  Moon,
  Palette,
  Printer,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { ContentBuilderPanel } from './components/ContentBuilderPanel';
import { LabelDesigner } from './components/LabelDesigner';
import { PaperCanvas } from './components/PaperCanvas';
import { PrintSheetLayer } from './components/PrintSheetLayer';
import { SheetConfigPanel } from './components/SheetConfigPanel';
import { PAPER_PRESETS, specFromPreset } from './data/presets';
import {
  AssetRecord,
  CellItem,
  CustomDesignCellItem,
  CustomLabelDesign,
  PaperSpec,
  SavedTemplate,
  SheetLayout,
  StudioPreferences,
} from './types/studio';
import {
  downloadExactPdf,
  downloadPagePng,
  downloadStandaloneHtml,
} from './utils/exportEngine';
import { calculateGridMetrics } from './utils/gridMath';
import {
  getAllAssetsFromIDB,
  loadLabelDesignsFromLS,
  loadLayoutFromLS,
  loadPrefsFromLS,
  loadSpecFromLS,
  loadTemplatesFromLS,
  loadTrayFromLS,
  putAssetInIDB,
  saveLabelDesignsToLS,
  saveLayoutToLS,
  savePrefsToLS,
  saveSpecToLS,
  saveTemplatesToLS,
  saveTrayToLS,
} from './utils/storage';

const DEFAULT_PREFS: StudioPreferences = {
  theme: 'dark',
  canvasBg: 'dark',
  showCutGuides: true,
  showRulers: true,
  zoom: 0,
};

const STARTER_TRAY: CellItem[] = [
  {
    id: 'starter-qr-1',
    type: 'qr',
    payload: 'https://office-grid.local/check-in',
    line1: 'Guest Wi-Fi Access',
    line2: 'Reception Desk',
    line3: 'PASS: STUDIO26',
    align: 'left',
  },
  {
    id: 'starter-bc-1',
    type: 'barcode',
    payload: 'INV-2026-0412',
    format: 'CODE128',
    line1: 'Projector Kit #04',
    line2: 'AV Cabinet B',
    showText: true,
  },
  {
    id: 'starter-txt-1',
    type: 'text',
    header: 'Archive Box 09',
    bodyLines: ['2026 Vendor Invoices', 'Shelf C · Bay 2'],
    align: 'left',
    fontSize: 'md',
  },
];

function createEmptyPage(slotCount: number): Array<CellItem | null> {
  return Array.from({ length: slotCount }, () => null);
}

function normalizeLayout(layout: SheetLayout, slotCount: number): SheetLayout {
  if (layout.length === 0) {
    return [createEmptyPage(slotCount)];
  }
  return layout.map((page) => {
    const next = createEmptyPage(slotCount);
    for (let i = 0; i < Math.min(page.length, slotCount); i++) {
      next[i] = page[i] ?? null;
    }
    return next;
  });
}

export default function App() {
  const [spec, setSpec] = useState<PaperSpec>(() => {
    return loadSpecFromLS() || specFromPreset(PAPER_PRESETS[0]);
  });

  const [layout, setLayout] = useState<SheetLayout>(() => {
    const initialSpec = loadSpecFromLS() || specFromPreset(PAPER_PRESETS[0]);
    const slotCount = initialSpec.rows * initialSpec.cols;
    const saved = loadLayoutFromLS();
    return saved ? normalizeLayout(saved, slotCount) : [createEmptyPage(slotCount)];
  });

  const [tray, setTray] = useState<CellItem[]>(() => {
    const saved = loadTrayFromLS();
    return saved !== null ? saved : STARTER_TRAY;
  });

  const [savedTemplates, setSavedTemplates] = useState<SavedTemplate[]>(() =>
    loadTemplatesFromLS()
  );

  const [savedLabelDesigns, setSavedLabelDesigns] = useState<CustomLabelDesign[]>(() =>
    loadLabelDesignsFromLS()
  );

  const [prefs, setPrefs] = useState<StudioPreferences>(() => {
    const loaded = loadPrefsFromLS();
    return loaded ? { ...DEFAULT_PREFS, ...loaded } : DEFAULT_PREFS;
  });

  const [assetsById, setAssetsById] = useState<Record<string, AssetRecord>>({});
  const [workspaceMode, setWorkspaceMode] = useState<'sheet' | 'designer'>('sheet');
  const [leftTab, setLeftTab] = useState<'sheet' | 'content'>('content');
  const [activePage, setActivePage] = useState(0);
  const [selectedTrayItemId, setSelectedTrayItemId] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  const [exportBanner, setExportBanner] = useState<{
    type: 'success' | 'error';
    message: string;
    downloadUrl?: string;
    filename?: string;
  } | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    savePrefsToLS(prefs);
  }, [prefs]);

  // Load IndexedDB assets on mount
  useEffect(() => {
    void getAllAssetsFromIDB().then((records) => {
      if (records.length === 0) return;
      const map: Record<string, AssetRecord> = {};
      for (const r of records) {
        map[r.id] = r;
      }
      setAssetsById((prev) => ({ ...map, ...prev }));
    });
  }, []);

  // Persist spec, layout, tray, templates, label designs
  useEffect(() => {
    saveSpecToLS(spec);
  }, [spec]);

  useEffect(() => {
    saveLayoutToLS(layout);
  }, [layout]);

  useEffect(() => {
    saveTrayToLS(tray);
  }, [tray]);

  useEffect(() => {
    saveTemplatesToLS(savedTemplates);
  }, [savedTemplates]);

  useEffect(() => {
    saveLabelDesignsToLS(savedLabelDesigns);
  }, [savedLabelDesigns]);

  const metrics = useMemo(() => calculateGridMetrics(spec), [spec]);

  const handleSpecChange = (nextSpec: PaperSpec) => {
    const nextSlots = Math.max(1, nextSpec.rows * nextSpec.cols);
    setSpec(nextSpec);
    setLayout((prev) => normalizeLayout(prev, nextSlots));
  };

  const handleSaveTemplate = (name: string) => {
    const tpl: SavedTemplate = {
      id: `tpl-${Date.now()}`,
      name,
      savedAt: Date.now(),
      spec: { ...spec, name },
    };
    setSavedTemplates((prev) => [tpl, ...prev]);
  };

  const handleDeleteTemplate = (id: string) => {
    setSavedTemplates((prev) => prev.filter((t) => t.id !== id));
  };

  const handleImportTemplateJson = (imported: PaperSpec) => {
    const next: PaperSpec = {
      ...imported,
      id: `imported-${Date.now()}`,
      presetId: 'custom',
    };
    handleSpecChange(next);
  };

  const handleRegisterAssets = (assets: AssetRecord[]) => {
    setAssetsById((prev) => {
      const next = { ...prev };
      for (const a of assets) {
        next[a.id] = a;
        void putAssetInIDB(a);
      }
      return next;
    });
  };

  const handleAddItemsToTray = (items: CellItem[]) => {
    setTray((prev) => [...items, ...prev]);
    if (items.length === 1) {
      setSelectedTrayItemId(items[0].id);
    }
  };

  const handleBringDesignToTray = (
    design: CustomLabelDesign,
    mode: 'tray' | 'tray_and_sheet' | 'place_next'
  ) => {
    const item: CustomDesignCellItem = {
      id: `design-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'custom_design',
      design,
    };
    setTray((prev) => [item, ...prev]);
    setSelectedTrayItemId(item.id);

    if (mode === 'place_next') {
      const slotsPerPage = spec.rows * spec.cols;
      setLayout((prev) => {
        const next = prev.map((p) => [...p]);
        for (let p = activePage; p < next.length; p++) {
          for (let s = 0; s < slotsPerPage; s++) {
            if (!next[p][s]) {
              next[p][s] = {
                ...item,
                id: `${item.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              };
              return next;
            }
          }
        }
        const newPage = createEmptyPage(slotsPerPage);
        newPage[0] = item;
        next.push(newPage);
        setActivePage(next.length - 1);
        return next;
      });
      setWorkspaceMode('sheet');
    } else if (mode === 'tray_and_sheet') {
      setWorkspaceMode('sheet');
    }
  };

  const handlePlaceItem = (pageIndex: number, slotIndex: number, item: CellItem) => {
    setLayout((prev) => {
      const next = prev.map((p) => [...p]);
      if (!next[pageIndex]) next[pageIndex] = createEmptyPage(spec.rows * spec.cols);
      next[pageIndex][slotIndex] = item;
      return next;
    });
  };

  const handleMoveOrSwapSlot = (
    fromPage: number,
    fromSlot: number,
    toPage: number,
    toSlot: number
  ) => {
    setLayout((prev) => {
      const next = prev.map((p) => [...p]);
      const sourceItem = next[fromPage]?.[fromSlot] ?? null;
      const targetItem = next[toPage]?.[toSlot] ?? null;
      if (!sourceItem) return prev;
      next[toPage][toSlot] = sourceItem;
      next[fromPage][fromSlot] = targetItem;
      return next;
    });
  };

  const handleDuplicateNextOpen = (pageIndex: number, slotIndex: number) => {
    const slotsPerPage = spec.rows * spec.cols;
    setLayout((prev) => {
      const source = prev[pageIndex]?.[slotIndex];
      if (!source) return prev;
      const next = prev.map((p) => [...p]);

      for (let p = pageIndex; p < next.length; p++) {
        const start = p === pageIndex ? slotIndex + 1 : 0;
        for (let s = start; s < slotsPerPage; s++) {
          if (!next[p][s]) {
            next[p][s] = {
              ...source,
              id: `${source.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            };
            return next;
          }
        }
      }

      const newPage = createEmptyPage(slotsPerPage);
      newPage[0] = {
        ...source,
        id: `${source.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      next.push(newPage);
      setActivePage(next.length - 1);
      return next;
    });
  };

  const handleClearSlot = (pageIndex: number, slotIndex: number) => {
    setLayout((prev) => {
      const next = prev.map((p) => [...p]);
      if (next[pageIndex]) {
        next[pageIndex][slotIndex] = null;
      }
      return next;
    });
  };

  const handleBatchFillFromSlot = (
    items: CellItem[],
    startPage: number,
    startRow: number,
    startCol: number
  ) => {
    if (items.length === 0) return;
    const slotsPerPage = spec.rows * spec.cols;
    const startSlot = startRow * spec.cols + startCol;

    setLayout((prev) => {
      const next = prev.map((p) => [...p]);
      while (next.length <= startPage) {
        next.push(createEmptyPage(slotsPerPage));
      }

      let curPage = startPage;
      let curSlot = startSlot;

      for (const item of items) {
        while (curSlot >= slotsPerPage) {
          curPage++;
          curSlot = 0;
          if (!next[curPage]) {
            next.push(createEmptyPage(slotsPerPage));
          }
        }
        next[curPage][curSlot] = {
          ...item,
          id: `${item.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        };
        curSlot++;
      }

      return next;
    });
    setActivePage(startPage);
  };

  const handleAddPage = () => {
    setLayout((prev) => [...prev, createEmptyPage(spec.rows * spec.cols)]);
    setActivePage(layout.length);
  };

  const handleDuplicatePage = () => {
    setLayout((prev) => {
      const copy = (prev[activePage] || createEmptyPage(spec.rows * spec.cols)).map((item) =>
        item
          ? {
              ...item,
              id: `${item.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            }
          : null
      );
      const next = [...prev];
      next.splice(activePage + 1, 0, copy);
      return next;
    });
    setActivePage(activePage + 1);
  };

  const handleDeletePage = (pageIndex: number) => {
    if (layout.length <= 1) return;
    setLayout((prev) => prev.filter((_, i) => i !== pageIndex));
    setActivePage((prev) => Math.max(0, Math.min(prev, layout.length - 2)));
  };

  const handleClearPage = (pageIndex: number) => {
    setLayout((prev) => {
      const next = prev.map((p) => [...p]);
      next[pageIndex] = createEmptyPage(spec.rows * spec.cols);
      return next;
    });
  };

  const handleDownloadPdf = async () => {
    setExportBusy(true);
    setExportBanner(null);
    try {
      const { blobUrl, filename } = await downloadExactPdf({
        spec,
        metrics,
        layout,
        assetsById,
        showCutGuides: prefs.showCutGuides,
      });
      setExportBanner({
        type: 'success',
        message: `Generated exact-mm PDF (${filename}).`,
        downloadUrl: blobUrl,
        filename,
      });
    } catch (err) {
      setExportBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'PDF export failed.',
      });
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadHtml = async () => {
    setExportBusy(true);
    setExportBanner(null);
    try {
      const { blobUrl, filename } = await downloadStandaloneHtml({
        spec,
        metrics,
        layout,
        assetsById,
        showCutGuides: prefs.showCutGuides,
      });
      setExportBanner({
        type: 'success',
        message: `Generated printable HTML (${filename}).`,
        downloadUrl: blobUrl,
        filename,
      });
    } catch (err) {
      setExportBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'HTML export failed.',
      });
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadPng = async () => {
    setExportBusy(true);
    try {
      await downloadPagePng({
        spec,
        metrics,
        layout,
        assetsById,
        showCutGuides: prefs.showCutGuides,
        pageIndex: activePage,
      });
    } finally {
      setExportBusy(false);
    }
  };

  const handlePrint100 = () => {
    try {
      window.print();
    } catch {
      // Ignored if sandbox blocks print
    }
    // In embedded preview iframes, window.print() is often blocked by sandbox permissions;
    // open a responsive Print Options modal so the user always gets immediate feedback and 100%-scale export routes.
    if (window.self !== window.top) {
      setShowPrintModal(true);
    }
  };

  const selectedTrayItem = useMemo(
    () => tray.find((t) => t.id === selectedTrayItemId) || null,
    [tray, selectedTrayItemId]
  );

  return (
    <>
      {/* Main Studio Shell (Hidden when printing) */}
      <div className="print:hidden h-screen w-screen overflow-hidden flex flex-col bg-zinc-100 dark:bg-slate-950 text-zinc-900 dark:text-slate-100">
        {/* Top Bar: Clean 3-Zone Drafting Header */}
        <header className="h-14 px-4 lg:px-6 bg-white dark:bg-slate-900 border-b border-zinc-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          {/* Zone 1: Brand Wordmark + Mode Switcher */}
          <div className="flex items-center gap-4 shrink-0">
            <div className="flex items-center gap-2 shrink-0">
              <Grid3x3 className="w-5 h-5 text-orange-600 shrink-0" />
              <span className="font-display text-base font-bold tracking-tight text-zinc-900 dark:text-white whitespace-nowrap">
                Office Grid Print Studio
              </span>
            </div>

            <div className="flex items-center p-0.5 rounded-md bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setWorkspaceMode('sheet')}
                className={`px-3 py-1 rounded text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  workspaceMode === 'sheet'
                    ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
                }`}
              >
                <Grid3x3 className="w-3.5 h-3.5" />
                Print Canvas
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceMode('designer')}
                className={`px-3 py-1 rounded text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  workspaceMode === 'designer'
                    ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
                }`}
              >
                <Palette className="w-3.5 h-3.5 text-orange-500" />
                Label Designer
              </button>
            </div>
          </div>

          {/* Zone 2: Clean Unboxed Sheet Spec Summary */}
          <div className="hidden xl:flex items-center gap-2 text-xs text-zinc-500 dark:text-slate-400 truncate">
            <span className="truncate font-medium text-zinc-700 dark:text-slate-300">
              {spec.name}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums whitespace-nowrap">
              {spec.rows} × {spec.cols}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums whitespace-nowrap">
              {metrics.cellWidthMm.toFixed(1)} × {metrics.cellHeightMm.toFixed(1)} mm cell
            </span>
          </div>

          {/* Zone 3: Export & Print Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setPrefs((p) => ({ ...p, theme: p.theme === 'light' ? 'dark' : 'light' }))
              }
              aria-label="Toggle workspace theme"
              title="Toggle light/dark interface theme"
              className="h-8 w-8 rounded-md border border-zinc-200 dark:border-slate-700 hover:bg-zinc-50 dark:hover:bg-slate-800 flex items-center justify-center text-zinc-600 dark:text-slate-300 transition-colors shrink-0"
            >
              {prefs.theme === 'light' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleDownloadPng()}
              title="Export current page preview as PNG"
              className="hidden sm:flex h-8 px-2.5 rounded-md border border-zinc-200 dark:border-slate-700 hover:bg-zinc-50 dark:hover:bg-slate-800 text-xs font-medium text-zinc-700 dark:text-slate-200 items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <ImageDown className="w-3.5 h-3.5" />
              PNG
            </button>

            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleDownloadHtml()}
              title="Download standalone offline printable HTML file"
              className="hidden md:flex h-8 px-2.5 rounded-md border border-zinc-200 dark:border-slate-700 hover:bg-zinc-50 dark:hover:bg-slate-800 text-xs font-medium text-zinc-700 dark:text-slate-200 items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              Standalone HTML
            </button>

            <button
              type="button"
              onClick={handlePrint100}
              className="h-8 px-3 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-zinc-50 dark:hover:bg-slate-700 text-xs font-medium text-zinc-800 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print 100%
            </button>

            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleDownloadPdf()}
              className="h-8 px-3.5 rounded-md bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {exportBusy ? 'Generating...' : 'Download Exact PDF'}
            </button>
          </div>
        </header>

        {/* Export Feedback / Fallback Link Bar */}
        {exportBanner && (
          <div
            className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-3 ${
              exportBanner.type === 'error'
                ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {exportBanner.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate font-medium">{exportBanner.message}</span>
              {exportBanner.downloadUrl && (
                <a
                  href={exportBanner.downloadUrl}
                  download={exportBanner.filename}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold hover:no-underline shrink-0"
                >
                  Open / Save File
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => setExportBanner(null)}
              className="p-0.5 opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Workspace Body */}
        {workspaceMode === 'designer' ? (
          <LabelDesigner
            metrics={metrics}
            canvasBg={prefs.canvasBg}
            assetsById={assetsById}
            savedDesigns={savedLabelDesigns}
            onChangeCanvasBg={(canvasBg) => setPrefs((p) => ({ ...p, canvasBg }))}
            onRegisterAssets={handleRegisterAssets}
            onSaveDesignPreset={(design) =>
              setSavedLabelDesigns((prev) => [design, ...prev])
            }
            onDeleteDesignPreset={(id) =>
              setSavedLabelDesigns((prev) => prev.filter((d) => d.id !== id))
            }
            onBringToTray={handleBringDesignToTray}
          />
        ) : (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
            {/* Left Workbench */}
            <aside className="w-full lg:w-[360px] xl:w-[384px] h-[44vh] lg:h-full bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-zinc-200 dark:border-slate-800 flex flex-col shrink-0">
              <div className="h-11 px-3 border-b border-zinc-200 dark:border-slate-800 flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setLeftTab('sheet')}
                  className={`flex-1 h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    leftTab === 'sheet'
                      ? 'bg-zinc-100 dark:bg-slate-800 text-zinc-900 dark:text-white'
                      : 'text-zinc-500 dark:text-slate-400 hover:text-zinc-800 dark:hover:text-slate-200'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Sheet & Grid
                </button>
                <button
                  type="button"
                  onClick={() => setLeftTab('content')}
                  className={`flex-1 h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    leftTab === 'content'
                      ? 'bg-zinc-100 dark:bg-slate-800 text-zinc-900 dark:text-white'
                      : 'text-zinc-500 dark:text-slate-400 hover:text-zinc-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Items & Tray ({tray.length})
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto studio-scroll">
                {leftTab === 'sheet' ? (
                  <SheetConfigPanel
                    spec={spec}
                    metrics={metrics}
                    savedTemplates={savedTemplates}
                    onChangeSpec={handleSpecChange}
                    onSaveTemplate={handleSaveTemplate}
                    onDeleteTemplate={handleDeleteTemplate}
                    onImportTemplateJson={handleImportTemplateJson}
                  />
                ) : (
                  <ContentBuilderPanel
                    spec={spec}
                    totalPages={layout.length}
                    activePage={activePage}
                    tray={tray}
                    selectedTrayItemId={selectedTrayItemId}
                    assetsById={assetsById}
                    onAddItemsToTray={handleAddItemsToTray}
                    onSelectTrayItem={setSelectedTrayItemId}
                    onRemoveTrayItem={(id) => {
                      setTray((prev) => prev.filter((t) => t.id !== id));
                      if (selectedTrayItemId === id) setSelectedTrayItemId(null);
                    }}
                    onClearTray={() => {
                      setTray([]);
                      setSelectedTrayItemId(null);
                    }}
                    onRegisterAssets={handleRegisterAssets}
                    onBatchFillFromSlot={handleBatchFillFromSlot}
                  />
                )}
              </div>
            </aside>

            {/* Center Paper Canvas */}
            <PaperCanvas
              spec={spec}
              metrics={metrics}
              layout={layout}
              activePage={activePage}
              canvasBg={prefs.canvasBg}
              showCutGuides={prefs.showCutGuides}
              showRulers={prefs.showRulers}
              zoom={prefs.zoom}
              assetsById={assetsById}
              selectedTrayItem={selectedTrayItem}
              onChangeActivePage={setActivePage}
              onChangeCanvasBg={(canvasBg) => setPrefs((p) => ({ ...p, canvasBg }))}
              onAddPage={handleAddPage}
              onDuplicatePage={handleDuplicatePage}
              onDeletePage={handleDeletePage}
              onClearPage={handleClearPage}
              onPlaceItem={handlePlaceItem}
              onMoveOrSwapSlot={handleMoveOrSwapSlot}
              onDuplicateNextOpen={handleDuplicateNextOpen}
              onClearSlot={handleClearSlot}
              onToggleCutGuides={() =>
                setPrefs((p) => ({ ...p, showCutGuides: !p.showCutGuides }))
              }
              onToggleRulers={() =>
                setPrefs((p) => ({ ...p, showRulers: !p.showRulers }))
              }
              onChangeZoom={(zoom) => setPrefs((p) => ({ ...p, zoom }))}
            />
          </div>
        )}
      </div>

      {/* Print Ready Modal (when embedded preview iframe blocks window.print()) */}
      {showPrintModal && (
        <div
          className="print:hidden fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setShowPrintModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-lg bg-white dark:bg-slate-900 border border-zinc-200 dark:border-slate-700 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-zinc-900 dark:text-white">
                  Print Sheet at 100% Scale
                </h2>
                <p className="text-xs text-zinc-500 dark:text-slate-400 mt-1">
                  {spec.name} · {metrics.paperWidthMm} × {metrics.paperHeightMm} mm · {layout.length} page(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-600 dark:text-slate-300 leading-relaxed">
              Browser preview frames may block direct <code className="font-mono">window.print()</code> calls. For guaranteed 1:1 millimeter accuracy on any printer, export the exact-scale PDF or standalone HTML sheet below, or open the app in a dedicated browser tab.
            </p>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShowPrintModal(false);
                  void handleDownloadPdf();
                }}
                className="w-full h-9 rounded-md bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                Download Exact-Millimeter PDF
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowPrintModal(false);
                  void handleDownloadHtml();
                }}
                className="w-full h-9 rounded-md border border-zinc-300 dark:border-slate-700 hover:bg-zinc-50 dark:hover:bg-slate-800 text-xs font-medium text-zinc-800 dark:text-slate-100 flex items-center justify-center gap-2"
              >
                <FileCode2 className="w-4 h-4" />
                Download Standalone Printable HTML
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowPrintModal(false);
                  window.print();
                }}
                className="w-full h-9 rounded-md border border-zinc-200 dark:border-slate-800 hover:bg-zinc-50 dark:hover:bg-slate-800 text-xs font-medium text-zinc-600 dark:text-slate-300 flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" />
                Retry Native Browser Print
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exact-Millimeter @media print Sheet Layer */}
      <PrintSheetLayer
        spec={spec}
        metrics={metrics}
        layout={layout}
        assetsById={assetsById}
        showCutGuides={prefs.showCutGuides}
      />
    </>
  );
}
