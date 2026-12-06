export type Unit = 'mm' | 'in';
export type Orientation = 'portrait' | 'landscape';
export type GridSizingMode = 'byCount' | 'byCellSize';
export type CanvasBackground = 'dark' | 'white';

export type PaperCategory =
  | 'Standard Office'
  | 'North American'
  | 'Envelopes & Cards'
  | 'Tickets & Thermal'
  | 'Custom';

export interface MarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PaperPreset {
  id: string;
  name: string;
  category: PaperCategory;
  description: string;
  widthMm: number;
  heightMm: number;
  defaultUnit: Unit;
  defaultRows: number;
  defaultCols: number;
  defaultMarginsMm: MarginsMm;
  defaultGapXMm: number;
  defaultGapYMm: number;
}

export interface PaperSpec {
  id: string;
  presetId: string;
  name: string;
  unit: Unit;
  widthMm: number;
  heightMm: number;
  orientation: Orientation;
  sizingMode: GridSizingMode;
  margins: MarginsMm;
  rows: number;
  cols: number;
  gapX: number;
  gapY: number;
  cellWidthMm: number;
  cellHeightMm: number;
}

export interface BaseCellItem {
  id: string;
  createdAt?: number;
}

export interface QrCellItem extends BaseCellItem {
  type: 'qr';
  payload: string;
  line1: string;
  line2: string;
  line3: string;
  align: 'left' | 'center';
  showPayload?: boolean;
}

export type BarcodeFormat = 'CODE128' | 'EAN13' | 'CODE39';

export interface BarcodeCellItem extends BaseCellItem {
  type: 'barcode';
  payload: string;
  format: BarcodeFormat;
  line1: string;
  line2: string;
  showText: boolean;
}

export interface TicketCellItem extends BaseCellItem {
  type: 'ticket';
  title: string;
  subtitle: string;
  prefix: string;
  numberValue: number;
  padDigits: number;
  suffix: string;
  serialText: string;
  perforation: boolean;
  stubNote: string;
}

export interface TextCellItem extends BaseCellItem {
  type: 'text';
  header: string;
  bodyLines: string[];
  align: 'left' | 'center' | 'right';
  fontSize: 'sm' | 'md' | 'lg' | 'xl';
}

export interface ImageCellItem extends BaseCellItem {
  type: 'image';
  assetId: string;
  label: string;
  fit: 'contain' | 'cover';
  caption: string;
}

export interface PdfPageCellItem extends BaseCellItem {
  type: 'pdf_page';
  assetId: string;
  fileName: string;
  pageNumber: number;
  totalPages: number;
  fit: 'contain' | 'cover';
  caption: string;
}

// Custom Label Design System Elements (normalized 0..100 percentage coords)
export interface BaseLabelElement {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  opacity?: number; // 0.05 to 1.0 (default 1)
}

export interface TextLabelElement extends BaseLabelElement {
  kind: 'text';
  text: string;
  fontSizePt: number;
  fontWeight: 'normal' | 'bold';
  fontFamily: 'sans' | 'mono';
  color: string;
  align: 'left' | 'center' | 'right';
}

export interface SvgLabelElement extends BaseLabelElement {
  kind: 'svg';
  svgId: string;
  color: string;
}

export interface ImageLabelElement extends BaseLabelElement {
  kind: 'image';
  assetId: string;
  label: string;
  fit: 'contain' | 'cover';
}

export interface QrLabelElement extends BaseLabelElement {
  kind: 'qr';
  payload: string;
}

export interface BarcodeLabelElement extends BaseLabelElement {
  kind: 'barcode';
  payload: string;
  format: BarcodeFormat;
  showText: boolean;
}

export interface ShapeLabelElement extends BaseLabelElement {
  kind: 'shape';
  shape: 'rect' | 'pill' | 'line_h' | 'line_v';
  fill: string;
  stroke: string;
  strokeWidth: number;
}

export type LabelElement =
  | TextLabelElement
  | SvgLabelElement
  | ImageLabelElement
  | QrLabelElement
  | BarcodeLabelElement
  | ShapeLabelElement;

export interface CustomLabelDesign {
  id: string;
  name: string;
  backgroundColor: string;
  borderColor: string;
  borderWidthMm: number;
  elements: LabelElement[];
}

export interface CustomDesignCellItem extends BaseCellItem {
  type: 'custom_design';
  design: CustomLabelDesign;
}

export type CellItem =
  | QrCellItem
  | BarcodeCellItem
  | TicketCellItem
  | TextCellItem
  | ImageCellItem
  | PdfPageCellItem
  | CustomDesignCellItem;

export type SheetPage = Array<CellItem | null>;
export type SheetLayout = SheetPage[];

export interface AssetRecord {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface SavedTemplate {
  id: string;
  name: string;
  savedAt: number;
  spec: PaperSpec;
}

export interface GridMetrics {
  paperWidthMm: number;
  paperHeightMm: number;
  printableWidthMm: number;
  printableHeightMm: number;
  cellWidthMm: number;
  cellHeightMm: number;
  totalGridWidthMm: number;
  totalGridHeightMm: number;
  usedWidthMm: number;
  usedHeightMm: number;
  overflowXMm: number;
  overflowYMm: number;
  fitsPaper: boolean;
  maxFitCols: number;
  maxFitRows: number;
}

export interface StudioPreferences {
  theme: 'light' | 'dark';
  canvasBg: CanvasBackground;
  showCutGuides: boolean;
  showRulers: boolean;
  zoom: number; // 0 = Fit to screen, else 0.5..1.5
}
