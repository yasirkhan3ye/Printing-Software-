import { jsPDF } from 'jspdf';
import { getSvgDataUrl } from '../data/labelDesigns';
import {
  AssetRecord,
  CellItem,
  GridMetrics,
  PaperSpec,
  SheetLayout,
} from '../types/studio';
import { getCellOriginMm } from './gridMath';
import { generateBarcodeDataUrl, generateQrDataUrl } from './generators';

interface ExportOptions {
  spec: PaperSpec;
  metrics: GridMetrics;
  layout: SheetLayout;
  assetsById: Record<string, AssetRecord>;
  showCutGuides: boolean;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function triggerBrowserDownload(blob: Blob, filename: string): string {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
  }, 150);
  return url;
}

function getImageDims(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 300, height: img.naturalHeight || 120 });
    img.onerror = () => resolve({ width: 300, height: 120 });
    img.src = dataUrl;
  });
}

/**
 * Ensures any SVG or WebP dataURL is rasterized to PNG so jsPDF.addImage never throws.
 */
async function ensureRasterPngDataUrl(
  dataUrl: string,
  targetSize = 480
): Promise<{ dataUrl: string; width: number; height: number; format: 'PNG' | 'JPEG' }> {
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) {
    const dims = await getImageDims(dataUrl);
    return { dataUrl, width: dims.width, height: dims.height, format: 'JPEG' };
  }
  if (dataUrl.startsWith('data:image/png')) {
    const dims = await getImageDims(dataUrl);
    return { dataUrl, width: dims.width, height: dims.height, format: 'PNG' };
  }

  // Convert SVG or WebP to PNG on offscreen canvas
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || targetSize;
      const h = img.naturalHeight || targetSize;
      const scale = Math.max(1, targetSize / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          width: canvas.width,
          height: canvas.height,
          format: 'PNG',
        });
      } else {
        resolve({ dataUrl, width: w, height: h, format: 'PNG' });
      }
    };
    img.onerror = () => resolve({ dataUrl, width: targetSize, height: targetSize, format: 'PNG' });
    img.src = dataUrl;
  });
}

async function resolveItemGraphicDataUrl(
  item: CellItem,
  assetsById: Record<string, AssetRecord>
): Promise<{ dataUrl: string; width: number; height: number; format: 'PNG' | 'JPEG' } | null> {
  if (item.type === 'qr') {
    const dataUrl = await generateQrDataUrl(item.payload, 420);
    return { dataUrl, width: 420, height: 420, format: 'PNG' };
  }
  if (item.type === 'barcode') {
    const res = generateBarcodeDataUrl(item.payload, item.format, item.showText);
    if (!res.dataUrl) return null;
    const dims = await getImageDims(res.dataUrl);
    return { dataUrl: res.dataUrl, width: dims.width, height: dims.height, format: 'PNG' };
  }
  if (item.type === 'image' || item.type === 'pdf_page') {
    const asset = assetsById[item.assetId];
    if (!asset) return null;
    return ensureRasterPngDataUrl(asset.dataUrl, 640);
  }
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    return [r, g, b];
  }
  return [24, 24, 27];
}

/**
 * Generates an exact-millimeter PDF at 100% physical scale.
 * Empty/null slots output zero ink and zero borders.
 */
export async function downloadExactPdf(
  opts: ExportOptions
): Promise<{ blobUrl: string; filename: string }> {
  const { spec, metrics, layout, assetsById, showCutGuides } = opts;
  const w = metrics.paperWidthMm;
  const h = metrics.paperHeightMm;
  const orientation = w > h ? 'landscape' : 'portrait';

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [w, h],
    compress: true,
  });

  // Pre-resolve unique graphic data URLs for speed
  const graphicCache = new Map<
    string,
    { dataUrl: string; width: number; height: number; format: 'PNG' | 'JPEG' } | null
  >();
  const customElGraphicCache = new Map<
    string,
    { dataUrl: string; width: number; height: number; format: 'PNG' | 'JPEG' } | null
  >();

  for (const page of layout) {
    for (const cell of page) {
      if (!cell) continue;
      if (cell.type === 'custom_design') {
        for (const el of cell.design.elements) {
          const cacheKey = `${el.id}__${el.kind === 'svg' ? `${el.svgId}_${el.color}` : el.kind === 'qr' ? el.payload : el.kind === 'barcode' ? `${el.format}_${el.payload}` : el.kind === 'image' ? el.assetId : ''}`;
          if (customElGraphicCache.has(cacheKey)) continue;
          if (el.kind === 'svg') {
            const svgUrl = getSvgDataUrl(el.svgId, el.color);
            customElGraphicCache.set(cacheKey, await ensureRasterPngDataUrl(svgUrl, 360));
          } else if (el.kind === 'qr') {
            const url = await generateQrDataUrl(el.payload, 360);
            customElGraphicCache.set(cacheKey, { dataUrl: url, width: 360, height: 360, format: 'PNG' });
          } else if (el.kind === 'barcode') {
            const res = generateBarcodeDataUrl(el.payload, el.format, el.showText);
            if (res.dataUrl) {
              const dims = await getImageDims(res.dataUrl);
              customElGraphicCache.set(cacheKey, { ...dims, dataUrl: res.dataUrl, format: 'PNG' });
            } else {
              customElGraphicCache.set(cacheKey, null);
            }
          } else if (el.kind === 'image') {
            const asset = assetsById[el.assetId];
            customElGraphicCache.set(
              cacheKey,
              asset ? await ensureRasterPngDataUrl(asset.dataUrl, 540) : null
            );
          }
        }
      } else if (!graphicCache.has(cell.id)) {
        const g = await resolveItemGraphicDataUrl(cell, assetsById);
        graphicCache.set(cell.id, g);
      }
    }
  }

  for (let pIdx = 0; pIdx < layout.length; pIdx++) {
    if (pIdx > 0) {
      doc.addPage([w, h], orientation);
    }

    const page = layout[pIdx];
    for (let slotIdx = 0; slotIdx < spec.rows * spec.cols; slotIdx++) {
      const cell = page[slotIdx];
      if (!cell) continue; // Null/empty slots stay 100% blank!

      const row = Math.floor(slotIdx / spec.cols);
      const col = slotIdx % spec.cols;
      const { xMm, yMm } = getCellOriginMm(spec, metrics, row, col);
      const cw = metrics.cellWidthMm;
      const ch = metrics.cellHeightMm;
      const pad = Math.max(1.2, Math.min(3.5, Math.min(cw, ch) * 0.08));
      const scaleFactor = Math.max(0.55, Math.min(1.4, Math.min(cw, ch) / 28));

      doc.saveGraphicsState();

      if (showCutGuides) {
        doc.setDrawColor(161, 161, 170);
        doc.setLineWidth(0.15);
        doc.setLineDashPattern([1.2, 1.2], 0);
        doc.rect(xMm, yMm, cw, ch);
        doc.setLineDashPattern([], 0);
      }

      if (cell.type === 'custom_design') {
        const d = cell.design;
        const [bgR, bgG, bgB] = hexToRgb(d.backgroundColor);
        doc.setFillColor(bgR, bgG, bgB);
        doc.rect(xMm, yMm, cw, ch, 'F');

        if (d.borderWidthMm > 0) {
          const [bdR, bdG, bdB] = hexToRgb(d.borderColor);
          doc.setDrawColor(bdR, bdG, bdB);
          doc.setLineWidth(d.borderWidthMm);
          doc.rect(xMm, yMm, cw, ch, 'S');
        }

        for (const el of d.elements) {
          const ex = xMm + (el.x / 100) * cw;
          const ey = yMm + (el.y / 100) * ch;
          const ew = (el.w / 100) * cw;
          const eh = (el.h / 100) * ch;
          const elOpacity = el.opacity ?? 1;

          doc.saveGraphicsState();
          if (elOpacity < 0.999) {
            doc.setGState(doc.GState({ opacity: elOpacity, 'stroke-opacity': elOpacity }));
          }

          if (el.kind === 'shape') {
            if (el.fill && el.fill !== 'transparent') {
              const [fr, fg, fb] = hexToRgb(el.fill);
              doc.setFillColor(fr, fg, fb);
              doc.rect(ex, ey, ew, eh, 'F');
            }
          } else if (el.kind === 'text') {
            const [tr, tg, tb] = hexToRgb(el.color);
            doc.setTextColor(tr, tg, tb);
            doc.setFont(
              el.fontFamily === 'mono' ? 'courier' : 'helvetica',
              el.fontWeight === 'bold' ? 'bold' : 'normal'
            );
            doc.setFontSize(el.fontSizePt * scaleFactor);
            const lines = el.text.split(/\r?\n/);
            const step = el.fontSizePt * 0.42 * scaleFactor;
            const totalH = lines.length * step;
            let ty = ey + Math.max(step * 0.8, (eh - totalH) / 2 + step * 0.8);
            const anchorX =
              el.align === 'center' ? ex + ew / 2 : el.align === 'right' ? ex + ew : ex;
            for (const l of lines) {
              if (ty > ey + eh + 1) break;
              doc.text(l, anchorX, ty, { align: el.align, maxWidth: Math.max(2, ew) });
              ty += step;
            }
          } else {
            const cacheKey = `${el.id}__${el.kind === 'svg' ? `${el.svgId}_${el.color}` : el.kind === 'qr' ? el.payload : el.kind === 'barcode' ? `${el.format}_${el.payload}` : el.kind === 'image' ? el.assetId : ''}`;
            const g = customElGraphicCache.get(cacheKey);
            if (g?.dataUrl) {
              if (el.kind === 'qr' || el.kind === 'barcode') {
                doc.setFillColor(255, 255, 255);
                doc.rect(ex, ey, ew, eh, 'F');
              }
              const ratio = g.width / Math.max(1, g.height);
              let dw = ew;
              let dh = dw / ratio;
              if (dh > eh) {
                dh = eh;
                dw = dh * ratio;
              }
              doc.addImage(
                g.dataUrl,
                g.format,
                ex + (ew - dw) / 2,
                ey + (eh - dh) / 2,
                dw,
                dh
              );
            }
          }

          doc.restoreGraphicsState();
        }
      } else if (cell.type === 'qr') {
        const graphic = graphicCache.get(cell.id);
        const isWide = cw >= ch * 1.35;
        const hasText = Boolean(cell.line1 || cell.line2 || cell.line3 || cell.showPayload);

        if (graphic?.dataUrl) {
          if (isWide) {
            const qrSize = Math.min(ch - pad * 2, hasText ? (cw - pad * 2) * 0.45 : cw - pad * 2);
            const qrX = xMm + pad;
            const qrY = yMm + (ch - qrSize) / 2;
            doc.addImage(graphic.dataUrl, graphic.format, qrX, qrY, qrSize, qrSize);

            if (hasText) {
              const tx = qrX + qrSize + 2;
              const maxTw = Math.max(4, xMm + cw - pad - tx);
              const align = cell.align === 'center' ? 'center' : 'left';
              const anchorX = align === 'center' ? tx + maxTw / 2 : tx;
              let ty = yMm + ch / 2 - 2;
              if (cell.line1) {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(8.5 * scaleFactor);
                doc.setTextColor(9, 9, 11);
                doc.text(cell.line1, anchorX, ty, { align, maxWidth: maxTw });
                ty += 3.5 * scaleFactor;
              }
              if (cell.line2) {
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7 * scaleFactor);
                doc.setTextColor(63, 63, 70);
                doc.text(cell.line2, anchorX, ty, { align, maxWidth: maxTw });
                ty += 3 * scaleFactor;
              }
              if (cell.line3) {
                doc.setFont('courier', 'normal');
                doc.setFontSize(6.5 * scaleFactor);
                doc.setTextColor(82, 82, 91);
                doc.text(cell.line3, anchorX, ty, { align, maxWidth: maxTw });
                ty += 2.6 * scaleFactor;
              }
              if (cell.showPayload) {
                doc.setFont('courier', 'normal');
                doc.setFontSize(5.5 * scaleFactor);
                doc.setTextColor(113, 113, 122);
                doc.text(cell.payload, anchorX, ty, { align, maxWidth: maxTw });
              }
            }
          } else {
            const availH = hasText ? (ch - pad * 2) * 0.58 : ch - pad * 2;
            const qrSize = Math.min(cw - pad * 2, availH);
            const qrX = xMm + (cw - qrSize) / 2;
            const qrY = hasText ? yMm + pad : yMm + (ch - qrSize) / 2;
            doc.addImage(graphic.dataUrl, graphic.format, qrX, qrY, qrSize, qrSize);

            if (hasText) {
              const cx = xMm + cw / 2;
              const maxTw = Math.max(4, cw - pad * 2);
              let ty = qrY + qrSize + 3.2 * scaleFactor;
              if (cell.line1) {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(8 * scaleFactor);
                doc.setTextColor(9, 9, 11);
                doc.text(cell.line1, cx, ty, { align: 'center', maxWidth: maxTw });
                ty += 3.2 * scaleFactor;
              }
              if (cell.line2) {
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(6.8 * scaleFactor);
                doc.setTextColor(63, 63, 70);
                doc.text(cell.line2, cx, ty, { align: 'center', maxWidth: maxTw });
                ty += 2.8 * scaleFactor;
              }
              if (cell.line3) {
                doc.setFont('courier', 'normal');
                doc.setFontSize(6.2 * scaleFactor);
                doc.setTextColor(82, 82, 91);
                doc.text(cell.line3, cx, ty, { align: 'center', maxWidth: maxTw });
              }
            }
          }
        }
      } else if (cell.type === 'barcode') {
        const graphic = graphicCache.get(cell.id);
        let topOffset = yMm + pad;
        const cx = xMm + cw / 2;
        const maxTw = Math.max(4, cw - pad * 2);

        if (cell.line1) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8 * scaleFactor);
          doc.setTextColor(9, 9, 11);
          doc.text(cell.line1, cx, topOffset + 2.5 * scaleFactor, { align: 'center', maxWidth: maxTw });
          topOffset += 3.6 * scaleFactor;
        }
        if (cell.line2) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5 * scaleFactor);
          doc.setTextColor(82, 82, 91);
          doc.text(cell.line2, cx, topOffset + 2 * scaleFactor, { align: 'center', maxWidth: maxTw });
          topOffset += 3.0 * scaleFactor;
        }

        if (graphic?.dataUrl) {
          const availW = Math.max(4, cw - pad * 2);
          const availH = Math.max(4, yMm + ch - pad - topOffset);
          const ratio = graphic.width / Math.max(1, graphic.height);
          let drawW = availW;
          let drawH = drawW / ratio;
          if (drawH > availH) {
            drawH = availH;
            drawW = drawH * ratio;
          }
          const bx = xMm + (cw - drawW) / 2;
          const by = topOffset + (availH - drawH) / 2;
          doc.addImage(graphic.dataUrl, graphic.format, bx, by, drawW, drawH);
        }
      } else if (cell.type === 'ticket') {
        const isWide = cw >= ch * 1.2;
        doc.setDrawColor(161, 161, 170);
        doc.setLineWidth(0.2);
        doc.rect(xMm, yMm, cw, ch);

        const stubRatio = cell.perforation ? 0.28 : 0;
        const mainW = isWide ? cw * (1 - stubRatio) : cw;
        const mainH = isWide ? ch : ch * (1 - stubRatio);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5 * scaleFactor);
        doc.setTextColor(9, 9, 11);
        doc.text(cell.title || 'Event Pass', xMm + pad, yMm + pad + 3.2 * scaleFactor, {
          maxWidth: Math.max(4, mainW - pad * 2),
        });

        if (cell.subtitle) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7 * scaleFactor);
          doc.setTextColor(82, 82, 91);
          doc.text(cell.subtitle, xMm + pad, yMm + pad + 6.8 * scaleFactor, {
            maxWidth: Math.max(4, mainW - pad * 2),
          });
        }

        doc.setDrawColor(228, 228, 231);
        doc.setLineWidth(0.15);
        doc.line(xMm + pad, yMm + mainH - pad - 4.2 * scaleFactor, xMm + mainW - pad, yMm + mainH - pad - 4.2 * scaleFactor);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6 * scaleFactor);
        doc.setTextColor(113, 113, 122);
        doc.text('NO.', xMm + pad, yMm + mainH - pad - 0.8 * scaleFactor);

        doc.setFont('courier', 'bold');
        doc.setFontSize(9 * scaleFactor);
        doc.setTextColor(9, 9, 11);
        doc.text(cell.serialText, xMm + mainW - pad, yMm + mainH - pad - 0.8 * scaleFactor, {
          align: 'right',
        });

        if (cell.perforation) {
          doc.setDrawColor(113, 113, 122);
          doc.setLineWidth(0.2);
          doc.setLineDashPattern([1, 1], 0);
          if (isWide) {
            const divX = xMm + mainW;
            doc.line(divX, yMm, divX, yMm + ch);
            doc.setLineDashPattern([], 0);
            doc.setFont('courier', 'bold');
            doc.setFontSize(7.5 * scaleFactor);
            doc.setTextColor(39, 39, 42);
            doc.text(cell.serialText, divX + (cw - mainW) / 2, yMm + ch / 2, {
              align: 'center',
              maxWidth: cw - mainW - 2,
            });
            if (cell.stubNote) {
              doc.setFont('helvetica', 'normal');
              doc.setFontSize(5.5 * scaleFactor);
              doc.setTextColor(113, 113, 122);
              doc.text(cell.stubNote, divX + (cw - mainW) / 2, yMm + ch / 2 + 3.2 * scaleFactor, {
                align: 'center',
                maxWidth: cw - mainW - 2,
              });
            }
          } else {
            const divY = yMm + mainH;
            doc.line(xMm, divY, xMm + cw, divY);
            doc.setLineDashPattern([], 0);
            doc.setFont('courier', 'bold');
            doc.setFontSize(7.5 * scaleFactor);
            doc.setTextColor(39, 39, 42);
            doc.text(cell.serialText, xMm + cw / 2, divY + (ch - mainH) / 2 + 1, {
              align: 'center',
            });
          }
          doc.setLineDashPattern([], 0);
        }
      } else if (cell.type === 'text') {
        const sizeBase =
          cell.fontSize === 'sm' ? 7 : cell.fontSize === 'md' ? 8.5 : cell.fontSize === 'lg' ? 10.5 : 13;
        const maxTw = Math.max(4, cw - pad * 2);
        const anchorX =
          cell.align === 'center'
            ? xMm + cw / 2
            : cell.align === 'right'
              ? xMm + cw - pad
              : xMm + pad;

        const allLines: Array<{ text: string; isHeader: boolean }> = [];
        if (cell.header) {
          const wrapped = doc.splitTextToSize(cell.header, maxTw) as string[];
          wrapped.forEach((l) => allLines.push({ text: l, isHeader: true }));
        }
        cell.bodyLines.forEach((b) => {
          if (!b) return;
          const wrapped = doc.splitTextToSize(b, maxTw) as string[];
          wrapped.forEach((l) => allLines.push({ text: l, isHeader: false }));
        });

        const lineStep = sizeBase * 0.44 * scaleFactor;
        const totalBlockH = allLines.length * lineStep;
        let ty = yMm + Math.max(pad + lineStep * 0.7, (ch - totalBlockH) / 2 + lineStep * 0.7);

        for (const itemLine of allLines) {
          if (ty > yMm + ch - pad * 0.5) break;
          doc.setFont('helvetica', itemLine.isHeader ? 'bold' : 'normal');
          doc.setFontSize((itemLine.isHeader ? sizeBase + 1.5 : sizeBase) * scaleFactor);
          doc.setTextColor(itemLine.isHeader ? 9 : 63, itemLine.isHeader ? 9 : 63, itemLine.isHeader ? 11 : 70);
          doc.text(itemLine.text, anchorX, ty, { align: cell.align });
          ty += lineStep;
        }
      } else if (cell.type === 'image' || cell.type === 'pdf_page') {
        const graphic = graphicCache.get(cell.id);
        const imgPad = cell.fit === 'cover' ? 0 : pad;
        const capH = cell.caption ? 3.8 * scaleFactor : 0;
        const availW = Math.max(2, cw - imgPad * 2);
        const availH = Math.max(2, ch - imgPad * 2 - capH);

        if (graphic?.dataUrl) {
          const ratio = graphic.width / Math.max(1, graphic.height);
          let drawW = availW;
          let drawH = drawW / ratio;
          if (drawH > availH) {
            drawH = availH;
            drawW = drawH * ratio;
          }
          const ix = xMm + imgPad + (availW - drawW) / 2;
          const iy = yMm + imgPad + (availH - drawH) / 2;
          doc.addImage(graphic.dataUrl, graphic.format, ix, iy, drawW, drawH);
        }

        if (cell.caption) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5 * scaleFactor);
          doc.setTextColor(39, 39, 42);
          doc.text(cell.caption, xMm + cw / 2, yMm + ch - imgPad - 0.8, {
            align: 'center',
            maxWidth: availW,
          });
        }
      }

      doc.restoreGraphicsState();
    }
  }

  const safeName = (spec.name || 'office-grid-sheet')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `${safeName}-${metrics.paperWidthMm}x${metrics.paperHeightMm}mm.pdf`;
  const pdfBlob = doc.output('blob');
  const blobUrl = triggerBrowserDownload(pdfBlob, filename);
  return { blobUrl, filename };
}

/**
 * Generates a self-contained offline printable HTML file.
 */
export async function downloadStandaloneHtml(opts: ExportOptions): Promise<{ blobUrl: string; filename: string }> {
  const { spec, metrics, layout, assetsById, showCutGuides } = opts;
  const w = metrics.paperWidthMm;
  const h = metrics.paperHeightMm;

  const pagesHtml: string[] = [];

  for (let pIdx = 0; pIdx < layout.length; pIdx++) {
    const page = layout[pIdx];
    const cellsHtml: string[] = [];

    for (let slotIdx = 0; slotIdx < spec.rows * spec.cols; slotIdx++) {
      const cell = page[slotIdx];
      if (!cell) continue;

      const row = Math.floor(slotIdx / spec.cols);
      const col = slotIdx % spec.cols;
      const { xMm, yMm } = getCellOriginMm(spec, metrics, row, col);
      const cw = metrics.cellWidthMm;
      const ch = metrics.cellHeightMm;
      const padMm = Math.max(1.2, Math.min(3.5, Math.min(cw, ch) * 0.08));
      const scaleFactor = Math.max(0.55, Math.min(1.4, Math.min(cw, ch) / 28));
      const pt = (v: number) => `${(v * scaleFactor).toFixed(2)}pt`;

      let inner = '';
      if (cell.type === 'custom_design') {
        const d = cell.design;
        const elHtml: string[] = [];
        for (let idx = 0; idx < d.elements.length; idx++) {
          const el = d.elements[idx];
          const box = `position:absolute;left:${el.x}%;top:${el.y}%;width:${el.w}%;height:${el.h}%;overflow:hidden;z-index:${idx + 1};opacity:${el.opacity ?? 1};`;
          if (el.kind === 'text') {
            elHtml.push(
              `<div style="${box}display:flex;flex-direction:column;justify-content:center;color:${el.color};font-weight:${el.fontWeight};font-family:${el.fontFamily === 'mono' ? 'monospace' : 'sans-serif'};font-size:${pt(el.fontSizePt)};text-align:${el.align};white-space:pre-wrap;line-height:1.15;">${escapeHtml(el.text)}</div>`
            );
          } else if (el.kind === 'svg') {
            elHtml.push(`<img src="${getSvgDataUrl(el.svgId, el.color)}" style="${box}object-fit:contain;" />`);
          } else if (el.kind === 'image' && assetsById[el.assetId]) {
            elHtml.push(`<img src="${assetsById[el.assetId].dataUrl}" style="${box}object-fit:${el.fit};" />`);
          } else if (el.kind === 'qr') {
            const qUrl = await generateQrDataUrl(el.payload, 360);
            elHtml.push(`<img src="${qUrl}" style="${box}object-fit:contain;background:#fff;padding:0.5mm;" />`);
          } else if (el.kind === 'barcode') {
            const bRes = generateBarcodeDataUrl(el.payload, el.format, el.showText);
            if (bRes.dataUrl) {
              elHtml.push(`<img src="${bRes.dataUrl}" style="${box}object-fit:contain;background:#fff;padding:0.5mm;" />`);
            }
          } else if (el.kind === 'shape') {
            elHtml.push(
              `<div style="${box}background:${el.fill};border-radius:${el.shape === 'pill' ? '9999px' : '0'};"></div>`
            );
          }
        }
        inner = `<div style="position:relative;width:100%;height:100%;background:${d.backgroundColor};border:${d.borderWidthMm > 0 ? `${d.borderWidthMm}mm solid ${d.borderColor}` : 'none'};box-sizing:border-box;overflow:hidden;">${elHtml.join('')}</div>`;
      } else if (cell.type === 'qr') {
        const g = await resolveItemGraphicDataUrl(cell, assetsById);
        const isWide = cw >= ch * 1.35;
        const hasText = Boolean(cell.line1 || cell.line2 || cell.line3 || cell.showPayload);
        inner = `<div style="width:100%;height:100%;display:flex;flex-direction:${isWide ? 'row' : 'column'};align-items:center;justify-content:center;gap:1.5mm;padding:${padMm}mm;box-sizing:border-box;overflow:hidden;">
          ${g ? `<img src="${g.dataUrl}" style="${isWide ? `height:86%;max-width:${hasText ? '46%' : '86%'};aspect-ratio:1/1;object-fit:contain;` : `height:${hasText ? '60%' : '86%'};max-width:86%;aspect-ratio:1/1;object-fit:contain;`}" />` : ''}
          ${
            hasText
              ? `<div style="min-width:0;flex:1;text-align:${!isWide || cell.align === 'center' ? 'center' : 'left'};">
                  ${cell.line1 ? `<div style="font-weight:700;font-size:${pt(8.5)};line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cell.line1)}</div>` : ''}
                  ${cell.line2 ? `<div style="color:#3f3f46;font-size:${pt(7)};line-height:1.15;margin-top:0.5mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cell.line2)}</div>` : ''}
                  ${cell.line3 ? `<div style="font-family:monospace;color:#52525b;font-size:${pt(6.5)};line-height:1.15;margin-top:0.5mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cell.line3)}</div>` : ''}
                  ${cell.showPayload ? `<div style="font-family:monospace;color:#71717a;font-size:${pt(5.5)};line-height:1.15;margin-top:0.4mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cell.payload)}</div>` : ''}
                </div>`
              : ''
          }
        </div>`;
      } else if (cell.type === 'barcode') {
        const g = await resolveItemGraphicDataUrl(cell, assetsById);
        inner = `<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:${padMm}mm;box-sizing:border-box;overflow:hidden;">
          ${cell.line1 ? `<div style="font-weight:600;font-size:${pt(8)};text-align:center;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cell.line1)}</div>` : ''}
          ${cell.line2 ? `<div style="color:#52525b;font-size:${pt(6.5)};text-align:center;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cell.line2)}</div>` : ''}
          ${g ? `<img src="${g.dataUrl}" style="max-width:100%;flex:1;min-height:0;object-fit:contain;margin-top:0.5mm;" />` : ''}
        </div>`;
      } else if (cell.type === 'ticket') {
        const isWide = cw >= ch * 1.2;
        inner = `<div style="width:100%;height:100%;display:flex;flex-direction:${isWide ? 'row' : 'column'};border:0.2mm solid #a1a1aa;box-sizing:border-box;overflow:hidden;">
          <div style="flex:1;min-width:0;min-height:0;padding:${padMm}mm;display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              <div style="font-weight:700;font-size:${pt(9.5)};line-height:1.15;">${escapeHtml(cell.title || 'Event Pass')}</div>
              ${cell.subtitle ? `<div style="color:#52525b;font-size:${pt(7)};margin-top:0.6mm;">${escapeHtml(cell.subtitle)}</div>` : ''}
            </div>
            <div style="display:flex;justify-content:space-between;align-items:baseline;border-top:0.15mm solid #e4e4e7;padding-top:1mm;">
              <span style="font-size:${pt(6)};color:#71717a;">NO.</span>
              <span style="font-family:monospace;font-weight:700;font-size:${pt(9)};">${escapeHtml(cell.serialText)}</span>
            </div>
          </div>
          ${
            cell.perforation
              ? `<div style="${isWide ? 'width:28%;border-left:0.2mm dashed #71717a;' : 'height:28%;border-top:0.2mm dashed #71717a;'}background:#fafafa;display:flex;flex-direction:${isWide ? 'column' : 'row'};align-items:center;justify-content:center;gap:0.8mm;padding:1mm;box-sizing:border-box;">
                  <span style="font-family:monospace;font-weight:600;font-size:${pt(7.5)};">${escapeHtml(cell.serialText)}</span>
                  ${cell.stubNote ? `<span style="font-size:${pt(5.5)};color:#71717a;text-align:center;">${escapeHtml(cell.stubNote)}</span>` : ''}
                </div>`
              : ''
          }
        </div>`;
      } else if (cell.type === 'text') {
        const sizeBase =
          cell.fontSize === 'sm' ? 7 : cell.fontSize === 'md' ? 8.5 : cell.fontSize === 'lg' ? 10.5 : 13;
        inner = `<div style="width:100%;height:100%;display:flex;flex-direction:column;justify-content:center;text-align:${cell.align};padding:${padMm}mm;box-sizing:border-box;overflow:hidden;">
          ${cell.header ? `<div style="font-weight:700;font-size:${pt(sizeBase + 1.5)};line-height:1.2;">${escapeHtml(cell.header)}</div>` : ''}
          ${cell.bodyLines.map((l) => `<div style="color:#3f3f46;font-size:${pt(sizeBase)};line-height:1.25;margin-top:0.5mm;">${escapeHtml(l)}</div>`).join('')}
        </div>`;
      } else if (cell.type === 'image' || cell.type === 'pdf_page') {
        const g = await resolveItemGraphicDataUrl(cell, assetsById);
        const imgPad = cell.fit === 'cover' ? 0 : padMm;
        inner = `<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:${imgPad}mm;box-sizing:border-box;overflow:hidden;">
          ${g ? `<img src="${g.dataUrl}" style="width:100%;flex:1;min-height:0;object-fit:${cell.fit};" />` : ''}
          ${cell.caption ? `<div style="font-size:${pt(6.5)};text-align:center;margin-top:0.5mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100%;">${escapeHtml(cell.caption)}</div>` : ''}
        </div>`;
      }

      const borderRule = showCutGuides ? 'outline:0.15mm dashed #a1a1aa;' : '';
      cellsHtml.push(
        `<div style="position:absolute;left:${xMm.toFixed(3)}mm;top:${yMm.toFixed(3)}mm;width:${cw.toFixed(3)}mm;height:${ch.toFixed(3)}mm;${borderRule}overflow:hidden;">${inner}</div>`
      );
    }

    pagesHtml.push(`<section class="sheet">${cellsHtml.join('\n')}</section>`);
  }

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(spec.name)} — Printable Sheet</title>
<style>
  @page { size: ${w}mm ${h}mm; margin: 0; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 16px;
    background: #e4e4e7;
    font-family: system-ui, -apple-system, sans-serif;
    color: #09090b;
  }
  .toolbar {
    max-width: 720px;
    margin: 0 auto 16px auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #ffffff;
    border: 1px solid #d4d4d8;
    padding: 10px 14px;
    border-radius: 6px;
  }
  .toolbar button {
    background: #ea580c;
    color: #ffffff;
    border: none;
    padding: 8px 14px;
    border-radius: 4px;
    font-weight: 600;
    cursor: pointer;
  }
  .sheet {
    position: relative;
    width: ${w}mm;
    height: ${h}mm;
    margin: 0 auto 16px auto;
    background: #ffffff;
    box-shadow: 0 2px 10px rgba(0,0,0,0.12);
    overflow: hidden;
    page-break-after: always;
  }
  .sheet:last-child { page-break-after: auto; }
  @media print {
    body { margin: 0; padding: 0; background: #ffffff; }
    .toolbar { display: none !important; }
    .sheet { margin: 0; box-shadow: none; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div>
      <strong>${escapeHtml(spec.name)}</strong>
      <span style="color:#52525b;font-size:13px;margin-left:8px;">${w} × ${h} mm · ${layout.length} page(s) · Print at 100% / Actual Size</span>
    </div>
    <button onclick="window.print()">Print Sheet</button>
  </div>
  ${pagesHtml.join('\n')}
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const safeName = (spec.name || 'office-grid-sheet')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `${safeName}-printable.html`;
  const blobUrl = triggerBrowserDownload(blob, filename);
  return { blobUrl, filename };
}

/**
 * Exports a crisp PNG preview image of the currently viewed page.
 */
export async function downloadPagePng(
  opts: ExportOptions & { pageIndex: number }
): Promise<void> {
  const { spec, metrics, layout, assetsById, showCutGuides, pageIndex } = opts;
  const page = layout[pageIndex] || [];
  const pxPerMm = 6;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(metrics.paperWidthMm * pxPerMm);
  canvas.height = Math.round(metrics.paperHeightMm * pxPerMm);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let slotIdx = 0; slotIdx < spec.rows * spec.cols; slotIdx++) {
    const cell = page[slotIdx];
    if (!cell) continue;
    const row = Math.floor(slotIdx / spec.cols);
    const col = slotIdx % spec.cols;
    const { xMm, yMm } = getCellOriginMm(spec, metrics, row, col);
    const x = xMm * pxPerMm;
    const y = yMm * pxPerMm;
    const cw = metrics.cellWidthMm * pxPerMm;
    const ch = metrics.cellHeightMm * pxPerMm;

    if (showCutGuides) {
      ctx.save();
      ctx.strokeStyle = '#a1a1aa';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(x, y, cw, ch);
      ctx.restore();
    }

    if (cell.type === 'custom_design') {
      const d = cell.design;
      ctx.fillStyle = d.backgroundColor;
      ctx.fillRect(x, y, cw, ch);
      if (d.borderWidthMm > 0) {
        ctx.strokeStyle = d.borderColor;
        ctx.lineWidth = d.borderWidthMm * pxPerMm;
        ctx.strokeRect(x, y, cw, ch);
      }
      for (const el of d.elements) {
        const ex = x + (el.x / 100) * cw;
        const ey = y + (el.y / 100) * ch;
        const ew = (el.w / 100) * cw;
        const eh = (el.h / 100) * ch;
        ctx.save();
        ctx.globalAlpha = el.opacity ?? 1;
        if (el.kind === 'shape' && el.fill !== 'transparent') {
          ctx.fillStyle = el.fill;
          ctx.fillRect(ex, ey, ew, eh);
        } else if (el.kind === 'text') {
          ctx.fillStyle = el.color;
          ctx.textAlign = el.align;
          const ax = el.align === 'center' ? ex + ew / 2 : el.align === 'right' ? ex + ew : ex;
          ctx.font = `${el.fontWeight} ${Math.round(el.fontSizePt * 1.8)}px sans-serif`;
          ctx.fillText(el.text.split('\n')[0] || '', ax, ey + eh / 2, ew);
        } else {
          let src: string | null = null;
          if (el.kind === 'svg') src = getSvgDataUrl(el.svgId, el.color);
          else if (el.kind === 'qr') src = await generateQrDataUrl(el.payload, 320);
          else if (el.kind === 'barcode') src = generateBarcodeDataUrl(el.payload, el.format, el.showText).dataUrl || null;
          else if (el.kind === 'image') src = assetsById[el.assetId]?.dataUrl || null;
          if (src) {
            const img = await new Promise<HTMLImageElement | null>((resolve) => {
              const im = new Image();
              im.onload = () => resolve(im);
              im.onerror = () => resolve(null);
              im.src = src!;
            });
            if (img) ctx.drawImage(img, ex, ey, ew, eh);
          }
        }
        ctx.restore();
      }
      continue;
    }

    const pad = Math.max(6, Math.min(18, Math.min(cw, ch) * 0.08));
    const g = await resolveItemGraphicDataUrl(cell, assetsById);
    if (g) {
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => resolve(null);
        el.src = g.dataUrl;
      });
      if (img) {
        const availW = cw - pad * 2;
        const availH = (cell.type === 'qr' ? ch * 0.58 : ch) - pad * 2;
        const ratio = img.width / Math.max(1, img.height);
        let dw = availW;
        let dh = dw / ratio;
        if (dh > availH) {
          dh = availH;
          dw = dh * ratio;
        }
        ctx.drawImage(img, x + (cw - dw) / 2, y + pad, dw, dh);
      }
    }

    ctx.save();
    ctx.fillStyle = '#09090b';
    ctx.textAlign = 'center';
    if (cell.type === 'qr' && cell.line1) {
      ctx.font = `bold ${Math.round(cw * 0.08)}px sans-serif`;
      ctx.fillText(cell.line1, x + cw / 2, y + ch - pad * 1.4, cw - pad * 2);
    } else if (cell.type === 'ticket') {
      ctx.strokeStyle = '#a1a1aa';
      ctx.strokeRect(x, y, cw, ch);
      ctx.textAlign = 'left';
      ctx.font = `bold ${Math.round(Math.min(cw, ch) * 0.14)}px sans-serif`;
      ctx.fillText(cell.title, x + pad, y + pad + 16, cw - pad * 2);
      ctx.font = `bold ${Math.round(Math.min(cw, ch) * 0.15)}px monospace`;
      ctx.fillText(cell.serialText, x + pad, y + ch - pad, cw - pad * 2);
    } else if (cell.type === 'text') {
      ctx.textAlign = cell.align;
      const ax = cell.align === 'center' ? x + cw / 2 : cell.align === 'right' ? x + cw - pad : x + pad;
      ctx.font = `bold ${Math.round(Math.min(cw, ch) * 0.14)}px sans-serif`;
      ctx.fillText(cell.header || cell.bodyLines[0] || '', ax, y + ch / 2, cw - pad * 2);
    }
    ctx.restore();
  }

  canvas.toBlob((blob) => {
    if (blob) {
      triggerBrowserDownload(blob, `sheet-page-${pageIndex + 1}.png`);
    }
  }, 'image/png');
}
