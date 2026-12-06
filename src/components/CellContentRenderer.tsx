import React, { useEffect, useMemo, useState } from 'react';
import { getSvgDataUrl } from '../data/labelDesigns';
import { AssetRecord, CanvasBackground, CellItem } from '../types/studio';
import { generateBarcodeDataUrl, generateQrDataUrl } from '../utils/generators';

interface CellContentRendererProps {
  item: CellItem;
  cellWidthMm: number;
  cellHeightMm: number;
  assetsById: Record<string, AssetRecord>;
  /** Scale multiplier from mm to px on screen; for print use css mm directly */
  pxPerMm?: number;
  isPrintMode?: boolean;
  canvasBg?: CanvasBackground;
}

export const CellContentRenderer: React.FC<CellContentRendererProps> = ({
  item,
  cellWidthMm,
  cellHeightMm,
  assetsById,
  pxPerMm = 3.7795,
  isPrintMode = false,
  canvasBg = 'white',
}) => {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [designQrUrls, setDesignQrUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    if (item.type === 'qr') {
      generateQrDataUrl(item.payload, 360)
        .then((url) => {
          if (active) setQrUrl(url);
        })
        .catch(() => {
          if (active) setQrUrl('');
        });
    } else if (item.type === 'custom_design') {
      for (const el of item.design.elements) {
        if (el.kind === 'qr') {
          generateQrDataUrl(el.payload, 320)
            .then((url) => {
              if (active) setDesignQrUrls((prev) => ({ ...prev, [el.id]: url }));
            })
            .catch(() => {});
        }
      }
    }
    return () => {
      active = false;
    };
  }, [item]);

  const barcodeResult = useMemo(() => {
    if (item.type !== 'barcode') return null;
    return generateBarcodeDataUrl(item.payload, item.format, item.showText);
  }, [item]);

  const minDimMm = Math.min(cellWidthMm, cellHeightMm);
  const scaleFactor = Math.max(0.55, Math.min(1.4, minDimMm / 28));
  const unitFactor = isPrintMode ? 1 : pxPerMm / 3.7795;

  const ptToPx = (pt: number) => `${(pt * 1.333 * scaleFactor * unitFactor).toFixed(2)}px`;
  const padMm = Math.max(1.2, Math.min(3.5, minDimMm * 0.08));

  const paddingStyle: React.CSSProperties = isPrintMode
    ? { padding: `${padMm}mm` }
    : { padding: `${padMm * pxPerMm}px` };

  const darkSurface = !isPrintMode && canvasBg === 'dark';
  const surfaceClass = darkSurface ? 'bg-zinc-900 text-zinc-100' : 'bg-white text-zinc-950';
  const primaryTextClass = darkSurface ? 'text-zinc-100' : 'text-zinc-950';
  const secondaryTextClass = darkSurface ? 'text-zinc-300' : 'text-zinc-700';
  const mutedTextClass = darkSurface ? 'text-zinc-400' : 'text-zinc-600';

  if (item.type === 'custom_design') {
    const d = item.design;
    return (
      <div
        className="relative w-full h-full overflow-hidden box-border"
        style={{
          backgroundColor: d.backgroundColor,
          border:
            d.borderWidthMm > 0
              ? isPrintMode
                ? `${d.borderWidthMm}mm solid ${d.borderColor}`
                : `${Math.max(1, d.borderWidthMm * pxPerMm)}px solid ${d.borderColor}`
              : 'none',
        }}
      >
        {d.elements.map((el, idx) => (
          <div
            key={el.id}
            style={{
              position: 'absolute',
              left: `${el.x}%`,
              top: `${el.y}%`,
              width: `${el.w}%`,
              height: `${el.h}%`,
              overflow: 'hidden',
              zIndex: idx + 1,
              opacity: el.opacity ?? 1,
            }}
          >
            {el.kind === 'text' && (
              <div
                className="w-full h-full flex flex-col justify-center whitespace-pre-wrap leading-tight"
                style={{
                  color: el.color,
                  fontWeight: el.fontWeight === 'bold' ? 700 : 400,
                  fontFamily:
                    el.fontFamily === 'mono' ? 'var(--font-mono)' : 'var(--font-sans)',
                  fontSize: ptToPx(el.fontSizePt),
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
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            )}
            {el.kind === 'image' && assetsById[el.assetId] && (
              <img
                src={assetsById[el.assetId].dataUrl}
                alt={el.label}
                referrerPolicy="no-referrer"
                className={`w-full h-full ${el.fit === 'cover' ? 'object-cover' : 'object-contain'}`}
              />
            )}
            {el.kind === 'qr' && designQrUrls[el.id] && (
              <img
                src={designQrUrls[el.id]}
                alt="QR"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain bg-white p-0.5"
              />
            )}
            {el.kind === 'barcode' &&
              (() => {
                const res = generateBarcodeDataUrl(el.payload, el.format, el.showText);
                return res.dataUrl ? (
                  <img
                    src={res.dataUrl}
                    alt="Barcode"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain bg-white p-0.5"
                  />
                ) : null;
              })()}
            {el.kind === 'shape' && (
              <div
                className="w-full h-full"
                style={{
                  backgroundColor: el.fill,
                  border: el.strokeWidth > 0 ? `${el.strokeWidth}px solid ${el.stroke}` : 'none',
                  borderRadius: el.shape === 'pill' ? 9999 : 0,
                }}
              />
            )}
          </div>
        ))}
      </div>
    );
  }

  if (item.type === 'qr') {
    const isWide = cellWidthMm >= cellHeightMm * 1.35;
    const hasText = Boolean(item.line1 || item.line2 || item.line3 || item.showPayload);
    return (
      <div
        className={`w-full h-full flex ${isWide ? 'flex-row items-center gap-2' : 'flex-col items-center justify-center gap-1'} ${surfaceClass} overflow-hidden box-border`}
        style={paddingStyle}
      >
        {qrUrl ? (
          <img
            src={qrUrl}
            alt="QR code"
            referrerPolicy="no-referrer"
            className={`shrink-0 object-contain ${darkSurface ? 'bg-white p-0.5 rounded-xs' : ''}`}
            style={
              isWide
                ? { height: '86%', aspectRatio: '1 / 1', maxWidth: hasText ? '46%' : '86%' }
                : { height: hasText ? '62%' : '86%', aspectRatio: '1 / 1', maxWidth: '86%' }
            }
          />
        ) : (
          <div className="w-8 h-8 border border-zinc-300 bg-zinc-100 shrink-0" />
        )}
        {hasText && (
          <div
            className={`min-w-0 flex-1 flex flex-col justify-center ${
              !isWide || item.align === 'center' ? 'text-center items-center' : 'text-left items-start'
            }`}
          >
            {item.line1 && (
              <div
                className={`font-bold ${primaryTextClass} leading-tight truncate w-full`}
                style={{ fontSize: ptToPx(8.5) }}
              >
                {item.line1}
              </div>
            )}
            {item.line2 && (
              <div
                className={`${secondaryTextClass} leading-tight truncate w-full mt-0.5`}
                style={{ fontSize: ptToPx(7) }}
              >
                {item.line2}
              </div>
            )}
            {item.line3 && (
              <div
                className={`font-mono tabular-nums ${mutedTextClass} leading-tight truncate w-full mt-0.5`}
                style={{ fontSize: ptToPx(6.5) }}
              >
                {item.line3}
              </div>
            )}
            {item.showPayload && (
              <div
                className={`font-mono ${mutedTextClass} leading-tight truncate w-full mt-0.5`}
                style={{ fontSize: ptToPx(5.5) }}
              >
                {item.payload}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (item.type === 'barcode') {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center ${surfaceClass} overflow-hidden box-border`}
        style={paddingStyle}
      >
        {(item.line1 || item.line2) && (
          <div className="w-full text-center mb-0.5 min-w-0">
            {item.line1 && (
              <div
                className={`font-semibold ${primaryTextClass} leading-tight truncate`}
                style={{ fontSize: ptToPx(8) }}
              >
                {item.line1}
              </div>
            )}
            {item.line2 && (
              <div
                className={`${mutedTextClass} leading-tight truncate`}
                style={{ fontSize: ptToPx(6.5) }}
              >
                {item.line2}
              </div>
            )}
          </div>
        )}
        {barcodeResult?.dataUrl ? (
          <img
            src={barcodeResult.dataUrl}
            alt={`Barcode ${item.payload}`}
            referrerPolicy="no-referrer"
            className={`max-w-full flex-1 min-h-0 object-contain ${darkSurface ? 'bg-white px-1 rounded-xs' : ''}`}
          />
        ) : (
          <div
            className="text-red-600 font-mono text-center px-1"
            style={{ fontSize: ptToPx(6.5) }}
          >
            {barcodeResult?.error || 'Invalid barcode'}
          </div>
        )}
      </div>
    );
  }

  if (item.type === 'ticket') {
    const isWide = cellWidthMm >= cellHeightMm * 1.2;
    return (
      <div
        className={`w-full h-full flex ${isWide ? 'flex-row' : 'flex-col'} ${surfaceClass} overflow-hidden box-border border ${
          darkSurface ? 'border-zinc-700' : 'border-zinc-300'
        }`}
      >
        <div
          className="flex-1 min-w-0 min-h-0 flex flex-col justify-between"
          style={paddingStyle}
        >
          <div className="min-w-0">
            <div
              className={`font-bold ${primaryTextClass} leading-tight truncate`}
              style={{ fontSize: ptToPx(9.5) }}
            >
              {item.title || 'Event Pass'}
            </div>
            {item.subtitle && (
              <div
                className={`${mutedTextClass} leading-tight truncate mt-0.5`}
                style={{ fontSize: ptToPx(7) }}
              >
                {item.subtitle}
              </div>
            )}
          </div>
          <div
            className={`flex items-baseline justify-between gap-2 pt-1 border-t ${
              darkSurface ? 'border-zinc-700' : 'border-zinc-200'
            }`}
          >
            <span className={`${mutedTextClass} font-medium`} style={{ fontSize: ptToPx(6) }}>
              NO.
            </span>
            <span
              className={`font-mono font-bold tabular-nums ${primaryTextClass} tracking-tight`}
              style={{ fontSize: ptToPx(9) }}
            >
              {item.serialText}
            </span>
          </div>
        </div>

        {item.perforation && (
          <div
            className={`${
              isWide
                ? 'w-[28%] border-l border-dashed flex-col'
                : 'h-[28%] border-t border-dashed flex-row'
            } flex items-center justify-center shrink-0 px-1.5 py-1 gap-1 ${
              darkSurface
                ? 'border-zinc-600 bg-zinc-800/80'
                : 'border-zinc-400 bg-zinc-50/70'
            }`}
          >
            <span
              className={`font-mono font-semibold tabular-nums ${primaryTextClass} truncate`}
              style={{ fontSize: ptToPx(7.5) }}
            >
              {item.serialText}
            </span>
            {item.stubNote && (
              <span
                className={`${mutedTextClass} truncate text-center`}
                style={{ fontSize: ptToPx(5.5) }}
              >
                {item.stubNote}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  if (item.type === 'text') {
    const sizeBase =
      item.fontSize === 'sm' ? 7 : item.fontSize === 'md' ? 8.5 : item.fontSize === 'lg' ? 10.5 : 13;
    const alignClass =
      item.align === 'center'
        ? 'text-center items-center'
        : item.align === 'right'
          ? 'text-right items-end'
          : 'text-left items-start';

    return (
      <div
        className={`w-full h-full flex flex-col justify-center ${alignClass} ${surfaceClass} overflow-hidden box-border`}
        style={paddingStyle}
      >
        {item.header && (
          <div
            className={`font-bold ${primaryTextClass} leading-tight w-full break-words`}
            style={{ fontSize: ptToPx(sizeBase + 1.5) }}
          >
            {item.header}
          </div>
        )}
        {item.bodyLines.map((line, i) => (
          <div
            key={i}
            className={`${secondaryTextClass} leading-snug w-full break-words mt-0.5`}
            style={{ fontSize: ptToPx(sizeBase) }}
          >
            {line}
          </div>
        ))}
      </div>
    );
  }

  // image or pdf_page
  const asset = assetsById[item.assetId];
  return (
    <div
      className={`w-full h-full flex flex-col items-center justify-center ${surfaceClass} overflow-hidden box-border`}
      style={item.fit === 'cover' ? undefined : paddingStyle}
    >
      {asset ? (
        <img
          src={asset.dataUrl}
          alt={item.type === 'image' ? item.label : `${item.fileName} page ${item.pageNumber}`}
          referrerPolicy="no-referrer"
          className={`w-full flex-1 min-h-0 ${
            item.fit === 'cover' ? 'object-cover' : 'object-contain'
          }`}
        />
      ) : (
        <div
          className="text-zinc-400 font-mono text-center px-1"
          style={{ fontSize: ptToPx(6.5) }}
        >
          Asset missing
        </div>
      )}
      {item.caption && (
        <div
          className={`w-full text-center font-medium ${secondaryTextClass} truncate px-1 pt-0.5 shrink-0`}
          style={{ fontSize: ptToPx(6.5) }}
        >
          {item.caption}
        </div>
      )}
    </div>
  );
};
