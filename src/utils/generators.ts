import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { AssetRecord, BarcodeFormat } from '../types/studio';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const qrCache = new Map<string, string>();
const barcodeCache = new Map<string, { dataUrl: string; error?: string }>();

export async function generateQrDataUrl(text: string, width = 320): Promise<string> {
  const payload = text.trim() || 'https://example.com';
  const key = `${payload}__${width}`;
  const cached = qrCache.get(key);
  if (cached) return cached;

  const url = await QRCode.toDataURL(payload, {
    width,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#09090B',
      light: '#FFFFFF',
    },
  });
  qrCache.set(key, url);
  return url;
}

export function generateBarcodeDataUrl(
  text: string,
  format: BarcodeFormat,
  displayValue = true
): { dataUrl: string; error?: string } {
  const raw = text.trim();
  const key = `${format}__${raw}__${displayValue}`;
  const cached = barcodeCache.get(key);
  if (cached) return cached;

  if (!raw) {
    return { dataUrl: '', error: 'Enter barcode value' };
  }

  try {
    const canvas = document.createElement('canvas');
    JsBarcode(canvas, raw, {
      format,
      lineColor: '#09090B',
      background: '#FFFFFF',
      width: 2.2,
      height: 64,
      displayValue,
      fontSize: 14,
      font: 'monospace',
      margin: 4,
    });
    const res = { dataUrl: canvas.toDataURL('image/png') };
    barcodeCache.set(key, res);
    return res;
  } catch (err) {
    const message =
      format === 'EAN13'
        ? 'EAN-13 requires 12 or 13 numeric digits'
        : format === 'CODE39'
          ? 'Code39 supports A–Z, 0–9, and - . $ / + % space'
          : err instanceof Error
            ? err.message
            : 'Invalid barcode value';
    return { dataUrl: '', error: message };
  }
}

export async function readImageFileAsAsset(file: File): Promise<AssetRecord> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const dims = await new Promise<{ width: number; height: number }>((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 400, height: img.naturalHeight || 400 });
    img.onerror = () => resolve({ width: 400, height: 400 });
    img.src = dataUrl;
  });

  return {
    id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    mimeType: file.type || 'image/png',
    dataUrl,
    width: dims.width,
    height: dims.height,
    createdAt: Date.now(),
  };
}

export interface RenderedPdfPage {
  pageNumber: number;
  totalPages: number;
  asset: AssetRecord;
}

export async function rasterizePdfFile(
  file: File,
  maxPages = 20,
  scale = 2.0
): Promise<RenderedPdfPage[]> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;
  const count = Math.min(totalPages, maxPages);
  const pages: RenderedPdfPage[] = [];

  for (let p = 1; p <= count; p++) {
    const page = await pdfDoc.getPage(p);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const dataUrl = canvas.toDataURL('image/png');
    pages.push({
      pageNumber: p,
      totalPages,
      asset: {
        id: `pdf-${Date.now()}-${p}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${file.name} (p.${p})`,
        mimeType: 'image/png',
        dataUrl,
        width: canvas.width,
        height: canvas.height,
        createdAt: Date.now(),
      },
    });
  }

  return pages;
}

export function formatTicketSerial(
  prefix: string,
  num: number,
  padDigits: number,
  suffix: string
): string {
  const padded = String(Math.max(0, Math.floor(num))).padStart(Math.max(1, padDigits), '0');
  return `${prefix}${padded}${suffix}`;
}

export function parseCsvOrLines(rawText: string): string[][] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  return lines.map((line) => {
    // Support TSV or quoted CSV
    if (line.includes('\t')) {
      return line.split('\t').map((c) => c.trim());
    }
    const cols: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if ((ch === ',' || ch === ';') && !inQuotes) {
        cols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cols.push(current.trim());
    return cols;
  });
}
