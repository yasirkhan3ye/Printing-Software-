import React, { useRef, useState } from 'react';
import {
  Barcode,
  FileSpreadsheet,
  FileText,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Plus,
  QrCode,
  Ticket,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  AssetRecord,
  BarcodeFormat,
  CellItem,
  PaperSpec,
} from '../types/studio';
import {
  formatTicketSerial,
  generateBarcodeDataUrl,
  parseCsvOrLines,
  rasterizePdfFile,
  readImageFileAsAsset,
} from '../utils/generators';

type BuilderTab = 'qr' | 'barcode' | 'ticket' | 'text' | 'media' | 'csv';

interface ContentBuilderPanelProps {
  spec: PaperSpec;
  totalPages: number;
  activePage: number;
  tray: CellItem[];
  selectedTrayItemId: string | null;
  assetsById: Record<string, AssetRecord>;
  onAddItemsToTray: (items: CellItem[]) => void;
  onSelectTrayItem: (id: string | null) => void;
  onRemoveTrayItem: (id: string) => void;
  onClearTray: () => void;
  onRegisterAssets: (assets: AssetRecord[]) => void;
  onBatchFillFromSlot: (
    items: CellItem[],
    startPage: number,
    startRow: number,
    startCol: number
  ) => void;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const ContentBuilderPanel: React.FC<ContentBuilderPanelProps> = ({
  spec,
  totalPages,
  activePage,
  tray,
  selectedTrayItemId,
  assetsById,
  onAddItemsToTray,
  onSelectTrayItem,
  onRemoveTrayItem,
  onClearTray,
  onRegisterAssets,
  onBatchFillFromSlot,
}) => {
  const [tab, setTab] = useState<BuilderTab>('qr');

  // Start at slot helper state (1-indexed for human display)
  const [startPage, setStartPage] = useState(activePage + 1);
  const [startRow, setStartRow] = useState(1);
  const [startCol, setStartCol] = useState(1);

  // 1. QR State
  const [qrPayload, setQrPayload] = useState('https://office-grid.local/asset/A-104');
  const [qrLine1, setQrLine1] = useState('Conference Wi-Fi');
  const [qrLine2, setQrLine2] = useState('Network: Studio-Guest');
  const [qrLine3, setQrLine3] = useState('ID: A-104');
  const [qrAlign, setQrAlign] = useState<'left' | 'center'>('left');
  const [qrShowPayload, setQrShowPayload] = useState(false);

  // 2. Barcode State
  const [bcPayload, setBcPayload] = useState('SKU-88420-BL');
  const [bcFormat, setBcFormat] = useState<BarcodeFormat>('CODE128');
  const [bcLine1, setBcLine1] = useState('Archive Box 12');
  const [bcLine2, setBcLine2] = useState('Shelf B · Row 3');
  const [bcShowText, setBcShowText] = useState(true);

  // 3. Ticket State
  const [tkTitle, setTkTitle] = useState('Annual Office Gala');
  const [tkSubtitle, setTkSubtitle] = useState('Main Hall · Admit One');
  const [tkPrefix, setTkPrefix] = useState('#');
  const [tkStart, setTkStart] = useState(1);
  const [tkEnd, setTkEnd] = useState(10);
  const [tkPad, setTkPad] = useState(4);
  const [tkSuffix, setTkSuffix] = useState('');
  const [tkPerforation, setTkPerforation] = useState(true);
  const [tkStubNote, setTkStubNote] = useState('STUB');

  // 4. Text Label State
  const [txtHeader, setTxtHeader] = useState('Storage Bin A-14');
  const [txtBody, setTxtBody] = useState('HDMI & USB-C Adapters\nInventory Checked Q4');
  const [txtAlign, setTxtAlign] = useState<'left' | 'center' | 'right'>('left');
  const [txtSize, setTxtSize] = useState<'sm' | 'md' | 'lg' | 'xl'>('md');

  // 5. Image / PDF State
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaFit, setMediaFit] = useState<'contain' | 'cover'>('contain');
  const [mediaCaption, setMediaCaption] = useState('');
  const [pdfPages, setPdfPages] = useState<
    Array<{ fileName: string; pageNumber: number; totalPages: number; asset: AssetRecord }>
  >([]);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  // 6. CSV / Pasted List State
  const [csvRaw, setCsvRaw] = useState(
    'Table 01, VIP Guest, Zone A\nTable 02, Speaker Pass, Zone A\nTable 03, Press Badge, Zone B\nTable 04, Staff Access, Backstage'
  );
  const [csvMode, setCsvMode] = useState<'text' | 'qr' | 'barcode'>('text');
  const csvFileRef = useRef<HTMLInputElement>(null);

  const clampedPage = Math.max(1, Math.min(totalPages, startPage));
  const clampedRow = Math.max(1, Math.min(spec.rows, startRow));
  const clampedCol = Math.max(1, Math.min(spec.cols, startCol));

  const buildSingleItem = (): CellItem | null => {
    if (tab === 'qr') {
      return {
        id: makeId('qr'),
        type: 'qr',
        payload: qrPayload.trim() || 'https://example.com',
        line1: qrLine1.trim(),
        line2: qrLine2.trim(),
        line3: qrLine3.trim(),
        align: qrAlign,
        showPayload: qrShowPayload,
      };
    }
    if (tab === 'barcode') {
      const check = generateBarcodeDataUrl(bcPayload, bcFormat, bcShowText);
      if (check.error) return null;
      return {
        id: makeId('bc'),
        type: 'barcode',
        payload: bcPayload.trim(),
        format: bcFormat,
        line1: bcLine1.trim(),
        line2: bcLine2.trim(),
        showText: bcShowText,
      };
    }
    if (tab === 'text') {
      return {
        id: makeId('txt'),
        type: 'text',
        header: txtHeader.trim(),
        bodyLines: txtBody
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        align: txtAlign,
        fontSize: txtSize,
      };
    }
    return null;
  };

  const buildTicketRange = (): CellItem[] => {
    const from = Math.max(0, Math.floor(tkStart));
    const to = Math.max(from, Math.min(from + 299, Math.floor(tkEnd)));
    const items: CellItem[] = [];
    for (let n = from; n <= to; n++) {
      items.push({
        id: makeId('tkt'),
        type: 'ticket',
        title: tkTitle.trim() || 'Ticket',
        subtitle: tkSubtitle.trim(),
        prefix: tkPrefix,
        numberValue: n,
        padDigits: tkPad,
        suffix: tkSuffix,
        serialText: formatTicketSerial(tkPrefix, n, tkPad, tkSuffix),
        perforation: tkPerforation,
        stubNote: tkStubNote.trim(),
      });
    }
    return items;
  };

  const buildCsvItems = (): CellItem[] => {
    const rows = parseCsvOrLines(csvRaw);
    return rows.map((cols) => {
      const c1 = cols[0] || '';
      const c2 = cols[1] || '';
      const c3 = cols[2] || '';
      if (csvMode === 'qr') {
        return {
          id: makeId('csvqr'),
          type: 'qr',
          payload: c1,
          line1: c2 || c1,
          line2: c3,
          line3: cols[3] || '',
          align: 'left',
        };
      }
      if (csvMode === 'barcode') {
        return {
          id: makeId('csvbc'),
          type: 'barcode',
          payload: c1,
          format: 'CODE128',
          line1: c2,
          line2: c3,
          showText: true,
        };
      }
      return {
        id: makeId('csvtxt'),
        type: 'text',
        header: c1,
        bodyLines: cols.slice(1).filter(Boolean),
        align: 'left',
        fontSize: 'md',
      };
    });
  };

  const handleMediaFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setMediaLoading(true);
    setMediaError(null);
    try {
      const uploadedAssets: AssetRecord[] = [];
      const newTrayItems: CellItem[] = [];

      for (const file of Array.from(files)) {
        if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
          const pages = await rasterizePdfFile(file, 20, 2.0);
          const pageAssets = pages.map((p) => p.asset);
          uploadedAssets.push(...pageAssets);
          setPdfPages(
            pages.map((p) => ({
              fileName: file.name,
              pageNumber: p.pageNumber,
              totalPages: p.totalPages,
              asset: p.asset,
            }))
          );
        } else if (file.type.startsWith('image/')) {
          const asset = await readImageFileAsAsset(file);
          uploadedAssets.push(asset);
          newTrayItems.push({
            id: makeId('img'),
            type: 'image',
            assetId: asset.id,
            label: file.name.replace(/\.[^.]+$/, ''),
            fit: mediaFit,
            caption: mediaCaption.trim(),
          });
        }
      }

      if (uploadedAssets.length > 0) {
        onRegisterAssets(uploadedAssets);
      }
      if (newTrayItems.length > 0) {
        onAddItemsToTray(newTrayItems);
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Failed to process file.');
    } finally {
      setMediaLoading(false);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setCsvRaw(text);
  };

  const barcodeCheck =
    tab === 'barcode' ? generateBarcodeDataUrl(bcPayload, bcFormat, bcShowText) : null;

  const describeItem = (item: CellItem): { title: string; subtitle: string; kind: string } => {
    switch (item.type) {
      case 'qr':
        return {
          kind: 'QR',
          title: item.line1 || item.payload,
          subtitle: item.line2 || item.payload,
        };
      case 'barcode':
        return {
          kind: item.format,
          title: item.line1 || item.payload,
          subtitle: item.payload,
        };
      case 'ticket':
        return {
          kind: 'Ticket',
          title: `${item.title} ${item.serialText}`,
          subtitle: item.subtitle || (item.perforation ? 'With stub' : 'Standard'),
        };
      case 'text':
        return {
          kind: 'Text',
          title: item.header || item.bodyLines[0] || 'Text Label',
          subtitle: item.bodyLines.join(' · ') || 'Empty label',
        };
      case 'image':
        return {
          kind: 'Image',
          title: item.label || 'Image',
          subtitle: item.caption || item.fit,
        };
      case 'pdf_page':
        return {
          kind: 'PDF',
          title: `${item.fileName} (p.${item.pageNumber})`,
          subtitle: `Page ${item.pageNumber} of ${item.totalPages}`,
        };
      case 'custom_design':
        return {
          kind: 'Design',
          title: item.design.name,
          subtitle: `${item.design.elements.length} layers`,
        };
    }
  };

  const formatTabs: Array<{ id: BuilderTab; label: string; icon: React.ReactNode }> = [
    { id: 'qr', label: 'QR', icon: <QrCode className="w-3.5 h-3.5" /> },
    { id: 'barcode', label: 'Barcode', icon: <Barcode className="w-3.5 h-3.5" /> },
    { id: 'ticket', label: 'Tickets', icon: <Ticket className="w-3.5 h-3.5" /> },
    { id: 'text', label: 'Text', icon: <Type className="w-3.5 h-3.5" /> },
    { id: 'media', label: 'Img/PDF', icon: <ImageIcon className="w-3.5 h-3.5" /> },
    { id: 'csv', label: 'CSV List', icon: <FileSpreadsheet className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="flex flex-col h-full">
      {/* Builder Section */}
      <div className="p-4 space-y-3.5 border-b border-zinc-200 dark:border-slate-800">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
          {formatTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`py-1.5 px-1.5 rounded text-xs font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-slate-400 hover:text-zinc-900 dark:hover:text-slate-200'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* 1. QR Builder */}
        {tab === 'qr' && (
          <div className="space-y-2.5 text-xs">
            <label className="block">
              <span className="block text-[11px] text-zinc-500 dark:text-slate-400 mb-1">
                URL or QR Payload
              </span>
              <input
                type="text"
                value={qrPayload}
                onChange={(e) => setQrPayload(e.target.value)}
                placeholder="https://..."
                className="w-full h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
            </label>
            <div className="grid grid-cols-1 gap-1.5">
              <input
                type="text"
                value={qrLine1}
                onChange={(e) => setQrLine1(e.target.value)}
                placeholder="Line 1 (Bold Title)"
                className="w-full h-7 px-2.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
              <input
                type="text"
                value={qrLine2}
                onChange={(e) => setQrLine2(e.target.value)}
                placeholder="Line 2 (Subtitle)"
                className="w-full h-7 px-2.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
              <input
                type="text"
                value={qrLine3}
                onChange={(e) => setQrLine3(e.target.value)}
                placeholder="Line 3 (Plate / Asset ID)"
                className="w-full h-7 px-2.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <label className="flex items-center gap-1.5 text-zinc-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={qrShowPayload}
                  onChange={(e) => setQrShowPayload(e.target.checked)}
                  className="accent-orange-600 rounded"
                />
                <span>Show raw URL</span>
              </label>
              <div className="flex items-center gap-1">
                {(['left', 'center'] as const).map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setQrAlign(a)}
                    className={`px-2 py-0.5 rounded border text-[11px] capitalize ${
                      qrAlign === a
                        ? 'border-orange-600 text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30'
                        : 'border-zinc-200 dark:border-slate-700 text-zinc-500 dark:text-slate-400'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const item = buildSingleItem();
                if (item) onAddItemsToTray([item]);
              }}
              className="w-full h-8 rounded-md bg-orange-600 hover:bg-orange-700 text-white font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add QR Card to Tray
            </button>
          </div>
        )}

        {/* 2. 1D Barcode Builder */}
        {tab === 'barcode' && (
          <div className="space-y-2.5 text-xs">
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
              {(['CODE128', 'EAN13', 'CODE39'] as BarcodeFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setBcFormat(fmt)}
                  className={`py-1 rounded font-mono text-[11px] font-medium transition-colors ${
                    bcFormat === fmt
                      ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-slate-400'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
            <label className="block">
              <span className="block text-[11px] text-zinc-500 dark:text-slate-400 mb-1">
                Barcode Value
              </span>
              <input
                type="text"
                value={bcPayload}
                onChange={(e) => setBcPayload(e.target.value)}
                placeholder={bcFormat === 'EAN13' ? '5901234123457 (12-13 digits)' : 'SKU-88420-BL'}
                className="w-full h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
            </label>
            {barcodeCheck?.error && (
              <p className="text-[11px] text-red-600 dark:text-red-400">{barcodeCheck.error}</p>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={bcLine1}
                onChange={(e) => setBcLine1(e.target.value)}
                placeholder="Header Line"
                className="h-7 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
              <input
                type="text"
                value={bcLine2}
                onChange={(e) => setBcLine2(e.target.value)}
                placeholder="Sub-line"
                className="h-7 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
            </div>
            <label className="flex items-center gap-1.5 text-zinc-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={bcShowText}
                onChange={(e) => setBcShowText(e.target.checked)}
                className="accent-orange-600 rounded"
              />
              <span>Print human-readable digits below bars</span>
            </label>
            <button
              type="button"
              disabled={Boolean(barcodeCheck?.error)}
              onClick={() => {
                const item = buildSingleItem();
                if (item) onAddItemsToTray([item]);
              }}
              className="w-full h-8 rounded-md bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Barcode to Tray
            </button>
          </div>
        )}

        {/* 3. Numbered Tickets */}
        {tab === 'ticket' && (
          <div className="space-y-2.5 text-xs">
            <div className="grid grid-cols-1 gap-1.5">
              <input
                type="text"
                value={tkTitle}
                onChange={(e) => setTkTitle(e.target.value)}
                placeholder="Ticket Title"
                className="w-full h-7 px-2.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
              <input
                type="text"
                value={tkSubtitle}
                onChange={(e) => setTkSubtitle(e.target.value)}
                placeholder="Venue / Date / Rule"
                className="w-full h-7 px-2.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
              />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              <label className="block">
                <span className="block text-[10px] text-zinc-500 dark:text-slate-400 mb-0.5">
                  Prefix
                </span>
                <input
                  type="text"
                  value={tkPrefix}
                  onChange={(e) => setTkPrefix(e.target.value)}
                  className="w-full h-7 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] text-zinc-500 dark:text-slate-400 mb-0.5">
                  Start #
                </span>
                <input
                  type="number"
                  min="0"
                  value={tkStart}
                  onChange={(e) => setTkStart(parseInt(e.target.value, 10) || 0)}
                  className="w-full h-7 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-xs"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] text-zinc-500 dark:text-slate-400 mb-0.5">
                  End #
                </span>
                <input
                  type="number"
                  min={tkStart}
                  value={tkEnd}
                  onChange={(e) => setTkEnd(parseInt(e.target.value, 10) || tkStart)}
                  className="w-full h-7 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-xs"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] text-zinc-500 dark:text-slate-400 mb-0.5">
                  Digits
                </span>
                <input
                  type="number"
                  min="1"
                  max="8"
                  value={tkPad}
                  onChange={(e) => setTkPad(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-full h-7 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-xs"
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-zinc-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tkPerforation}
                  onChange={(e) => setTkPerforation(e.target.checked)}
                  className="accent-orange-600 rounded"
                />
                <span>Tear-off stub line</span>
              </label>
              {tkPerforation && (
                <input
                  type="text"
                  value={tkStubNote}
                  onChange={(e) => setTkStubNote(e.target.value)}
                  placeholder="Stub note"
                  className="w-24 h-6 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px]"
                />
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onAddItemsToTray(buildTicketRange())}
                className="h-8 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-zinc-50 dark:hover:bg-slate-700 text-zinc-800 dark:text-slate-100 font-medium flex items-center justify-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Range ({Math.max(1, tkEnd - tkStart + 1)})
              </button>
              <button
                type="button"
                onClick={() =>
                  onBatchFillFromSlot(
                    buildTicketRange(),
                    clampedPage - 1,
                    clampedRow - 1,
                    clampedCol - 1
                  )
                }
                className="h-8 rounded-md bg-orange-600 hover:bg-orange-700 text-white font-medium flex items-center justify-center gap-1 transition-colors"
              >
                <Layers className="w-3.5 h-3.5" />
                Fill From R{clampedRow}·C{clampedCol}
              </button>
            </div>
          </div>
        )}

        {/* 4. Text Label Builder */}
        {tab === 'text' && (
          <div className="space-y-2.5 text-xs">
            <input
              type="text"
              value={txtHeader}
              onChange={(e) => setTxtHeader(e.target.value)}
              placeholder="Bold Header Line"
              className="w-full h-8 px-2.5 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
            />
            <textarea
              rows={3}
              value={txtBody}
              onChange={(e) => setTxtBody(e.target.value)}
              placeholder="Body lines (one per line)..."
              className="w-full p-2 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600 resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(['left', 'center', 'right'] as const).map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setTxtAlign(a)}
                    className={`px-2 py-1 rounded border text-[11px] capitalize ${
                      txtAlign === a
                        ? 'border-orange-600 text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30'
                        : 'border-zinc-200 dark:border-slate-700 text-zinc-500 dark:text-slate-400'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                {(['sm', 'md', 'lg', 'xl'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setTxtSize(sz)}
                    className={`px-2 py-1 rounded border text-[11px] uppercase font-mono ${
                      txtSize === sz
                        ? 'border-orange-600 text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30'
                        : 'border-zinc-200 dark:border-slate-700 text-zinc-500 dark:text-slate-400'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const item = buildSingleItem();
                if (item) onAddItemsToTray([item]);
              }}
              className="w-full h-8 rounded-md bg-orange-600 hover:bg-orange-700 text-white font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Text Label to Tray
            </button>
          </div>
        )}

        {/* 5. Images, Logos & PDF Pages */}
        {tab === 'media' && (
          <div className="space-y-2.5 text-xs">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleMediaFiles(e.dataTransfer.files);
              }}
              onClick={() => mediaInputRef.current?.click()}
              className="border border-dashed border-zinc-300 dark:border-slate-700 rounded-md p-3 text-center cursor-pointer hover:border-orange-600 dark:hover:border-orange-500 bg-zinc-50/70 dark:bg-slate-800/40 transition-colors"
            >
              <Upload className="w-4 h-4 mx-auto mb-1 text-zinc-500 dark:text-slate-400" />
              <p className="font-medium text-zinc-700 dark:text-slate-200">
                {mediaLoading ? 'Processing file...' : 'Drop PNG, JPG, SVG, or PDF here'}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-slate-400 mt-0.5">
                Stored locally in browser IndexedDB
              </p>
              <input
                ref={mediaInputRef}
                type="file"
                multiple
                accept="image/*,.pdf,application/pdf"
                onChange={(e) => {
                  void handleMediaFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>

            {mediaError && (
              <p className="text-[11px] text-red-600 dark:text-red-400">{mediaError}</p>
            )}

            <div className="flex items-center justify-between gap-2">
              <input
                type="text"
                value={mediaCaption}
                onChange={(e) => setMediaCaption(e.target.value)}
                placeholder="Optional caption under image"
                className="flex-1 h-7 px-2 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <div className="flex items-center gap-1 shrink-0">
                {(['contain', 'cover'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setMediaFit(f)}
                    className={`px-2 py-1 rounded border text-[11px] capitalize ${
                      mediaFit === f
                        ? 'border-orange-600 text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30'
                        : 'border-zinc-200 dark:border-slate-700 text-zinc-500 dark:text-slate-400'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {pdfPages.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-zinc-600 dark:text-slate-300 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" />
                    PDF Pages ({pdfPages.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onAddItemsToTray(
                        pdfPages.map((p) => ({
                          id: makeId('pdf'),
                          type: 'pdf_page',
                          assetId: p.asset.id,
                          fileName: p.fileName,
                          pageNumber: p.pageNumber,
                          totalPages: p.totalPages,
                          fit: mediaFit,
                          caption: mediaCaption.trim(),
                        }))
                      )
                    }
                    className="text-[11px] font-medium text-orange-600 hover:text-orange-700 dark:text-orange-400"
                  >
                    Add All to Tray
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5 max-h-36 overflow-y-auto studio-scroll">
                  {pdfPages.map((p) => (
                    <button
                      key={p.asset.id}
                      type="button"
                      onClick={() =>
                        onAddItemsToTray([
                          {
                            id: makeId('pdf'),
                            type: 'pdf_page',
                            assetId: p.asset.id,
                            fileName: p.fileName,
                            pageNumber: p.pageNumber,
                            totalPages: p.totalPages,
                            fit: mediaFit,
                            caption: mediaCaption.trim(),
                          },
                        ])
                      }
                      className="group border border-zinc-200 dark:border-slate-700 rounded p-1 bg-white dark:bg-slate-800 hover:border-orange-600 text-center"
                    >
                      <img
                        src={p.asset.dataUrl}
                        alt={`Page ${p.pageNumber}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-14 object-contain bg-zinc-50"
                      />
                      <span className="block text-[10px] font-mono tabular-nums text-zinc-600 dark:text-slate-300 mt-0.5">
                        Page {p.pageNumber}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 6. CSV / Pasted List Merge */}
        {tab === 'csv' && (
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-500 dark:text-slate-400">
                Paste lines or CSV columns
              </span>
              <button
                type="button"
                onClick={() => csvFileRef.current?.click()}
                className="text-[11px] font-medium text-orange-600 hover:text-orange-700 dark:text-orange-400 flex items-center gap-1"
              >
                <Upload className="w-3 h-3" />
                Upload .csv
              </button>
              <input
                ref={csvFileRef}
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/plain"
                onChange={handleCsvUpload}
                className="hidden"
              />
            </div>
            <textarea
              rows={4}
              value={csvRaw}
              onChange={(e) => setCsvRaw(e.target.value)}
              placeholder="Col 1, Col 2, Col 3..."
              className="w-full p-2 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-[11px] text-zinc-900 dark:text-slate-100 focus:outline-none focus:border-orange-600 resize-none"
            />
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-zinc-100 dark:bg-slate-800 border border-zinc-200 dark:border-slate-700">
              {(
                [
                  ['text', 'Text Cards'],
                  ['qr', 'QR (Col 1)'],
                  ['barcode', 'Bar (Col 1)'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setCsvMode(mode)}
                  className={`py-1 rounded text-[11px] font-medium transition-colors ${
                    csvMode === mode
                      ? 'bg-white dark:bg-slate-700 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onAddItemsToTray(buildCsvItems())}
                className="h-8 rounded-md border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-zinc-50 dark:hover:bg-slate-700 text-zinc-800 dark:text-slate-100 font-medium flex items-center justify-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add ({parseCsvOrLines(csvRaw).length})
              </button>
              <button
                type="button"
                onClick={() =>
                  onBatchFillFromSlot(
                    buildCsvItems(),
                    clampedPage - 1,
                    clampedRow - 1,
                    clampedCol - 1
                  )
                }
                className="h-8 rounded-md bg-orange-600 hover:bg-orange-700 text-white font-medium flex items-center justify-center gap-1 transition-colors"
              >
                <Layers className="w-3.5 h-3.5" />
                Fill From R{clampedRow}·C{clampedCol}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Start at Slot Helper + Item Tray */}
      <div className="flex-1 min-h-0 flex flex-col p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-zinc-800 dark:text-slate-200">
              Item Tray ({tray.length})
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-slate-400">
              Drag onto slots or click item then tap a slot
            </p>
          </div>
          {tray.length > 0 && (
            <button
              type="button"
              onClick={onClearTray}
              className="text-[11px] text-zinc-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
            >
              Clear tray
            </button>
          )}
        </div>

        {/* Start at Slot R·C helper */}
        <div className="p-2 rounded-md bg-zinc-50 dark:bg-slate-800/60 border border-zinc-200 dark:border-slate-800 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-zinc-700 dark:text-slate-300">
              Batch Start Slot
            </span>
            <span className="font-mono tabular-nums text-zinc-500 dark:text-slate-400">
              P{clampedPage} · R{clampedRow}·C{clampedCol}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex items-center gap-1 text-[11px]">
              <span className="text-zinc-500">P</span>
              <input
                type="number"
                min="1"
                max={totalPages}
                value={clampedPage}
                onChange={(e) => setStartPage(parseInt(e.target.value, 10) || 1)}
                className="w-full h-6 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-[11px]"
              />
            </label>
            <label className="flex items-center gap-1 text-[11px]">
              <span className="text-zinc-500">R</span>
              <input
                type="number"
                min="1"
                max={spec.rows}
                value={clampedRow}
                onChange={(e) => setStartRow(parseInt(e.target.value, 10) || 1)}
                className="w-full h-6 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-[11px]"
              />
            </label>
            <label className="flex items-center gap-1 text-[11px]">
              <span className="text-zinc-500">C</span>
              <input
                type="number"
                min="1"
                max={spec.cols}
                value={clampedCol}
                onChange={(e) => setStartCol(parseInt(e.target.value, 10) || 1)}
                className="w-full h-6 px-1.5 rounded border border-zinc-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums text-[11px]"
              />
            </label>
          </div>
          {tray.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onBatchFillFromSlot(tray, clampedPage - 1, clampedRow - 1, clampedCol - 1)
              }
              className="w-full py-1 rounded bg-zinc-900 dark:bg-slate-700 hover:bg-zinc-800 dark:hover:bg-slate-600 text-white text-[11px] font-medium transition-colors"
            >
              Fill Tray Items From R{clampedRow}·C{clampedCol}
            </button>
          )}
        </div>

        {/* Tray Items List */}
        {tray.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-4 border border-dashed border-zinc-200 dark:border-slate-800 rounded-md text-xs text-zinc-500 dark:text-slate-400">
            <p>Your Item Tray is empty.</p>
            <p className="mt-1 text-[11px]">
              Build a QR code, barcode, ticket range, text label, or upload an image/PDF above.
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto studio-scroll space-y-1.5 pr-0.5">
            {tray.map((item) => {
              const meta = describeItem(item);
              const isSelected = selectedTrayItemId === item.id;
              const thumbAsset =
                item.type === 'image' || item.type === 'pdf_page'
                  ? assetsById[item.assetId]
                  : null;

              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(
                      'application/x-ogps-tray-item',
                      JSON.stringify(item)
                    );
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => onSelectTrayItem(isSelected ? null : item.id)}
                  className={`group flex items-center gap-2 p-2 rounded-md border cursor-grab active:cursor-grabbing transition-colors ${
                    isSelected
                      ? 'border-orange-600 bg-orange-50/70 dark:bg-orange-950/30'
                      : 'border-zinc-200 dark:border-slate-800 bg-white dark:bg-slate-800/70 hover:border-zinc-300 dark:hover:border-slate-700'
                  }`}
                >
                  <GripVertical className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  {thumbAsset && (
                    <img
                      src={thumbAsset.dataUrl}
                      alt={meta.title}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 object-contain rounded border border-zinc-200 bg-white shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-900 dark:text-slate-100 truncate">
                      <span className="font-mono text-[10px] text-orange-600 dark:text-orange-400 shrink-0">
                        {meta.kind}
                      </span>
                      <span aria-hidden="true" className="text-zinc-300 dark:text-slate-600">
                        ·
                      </span>
                      <span className="truncate">{meta.title}</span>
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-slate-400 truncate">
                      {meta.subtitle}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveTrayItem(item.id);
                    }}
                    aria-label="Remove item"
                    className="p-1 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 opacity-70 group-hover:opacity-100 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
