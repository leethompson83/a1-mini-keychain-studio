import ClipperLib, { type IntPoint, type Paths, type PolyNode, type PolyTree } from 'clipper-lib';
import type opentype from 'opentype.js';
import QRCode from 'qrcode';
import { ICON_MAP, type IconId } from '../data/icons';
import {
  makeBackpackPolygons,
  makeBadgePolygon,
  makeChristmasBaublePolygons,
  makeCircle,
  makeFootballJerseyBase,
  makeHeartPolygon,
  makeInitialV2Polygons,
  makeKimonoBase,
  makePetBonePolygons,
  makeRoundedRect,
  makeWavePolygon,
  TEMPLATE_MAP,
  type Point2D,
} from '../data/templates';
import { parseBackTexts, parseBatchNames, type StudioDesignState } from '../store/useStudioStore';
import {
  buildArticulatedMechanical,
  buildClickerMechanical,
  buildSpinnerMechanical,
  type MechanicalAssemblyPlan,
} from './mechanicalBuilder';

/** Clipper integer precision: 1000 units = 1 mm (1 micrometer resolution) */
const SCALE = 1000;

export interface PolygonRegion {
  outer: Point2D[];
  holes: Point2D[][];
}

export interface Bounds2D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface QrDiagnosticInfo {
  moduleCount: number;
  moduleMm: number;
  qrSizeMm: number;
  invertedForContrast: boolean;
}

export interface NfcPocketInfo {
  zBottom: number;
  zTop: number;
  diameterMm: number;
  fitsBase: boolean;
}

export interface KeychainVectorModel {
  name: string;
  backText: string;
  /** Full base silhouette (already unioned with eyelet & subtracted cutouts) */
  baseRegions: PolygonRegion[];
  /** Base silhouette minus frontText (used for top collar in Inlay & Engraved modes) */
  baseMinusFrontRegions: PolygonRegion[];
  /** Base silhouette minus backText (used for bed-side layer when back text is enabled) */
  baseMinusBackRegions: PolygonRegion[];
  /** Optional base silhouette minus internal NFC tag cavity pocket */
  baseMinusNfcRegions?: PolygonRegion[];
  /** Front raised/inlay decorative + text + icon polygons */
  frontRegions: PolygonRegion[];
  /** Optional recessed/flush back bed-side inlay text or QR polygons */
  backRegions: PolygonRegion[];
  /** Present for true 3D mechanical templates (Clicker, Spinner, Articulated) */
  mechanicalPlan?: MechanicalAssemblyPlan;
  /** Live QR code scannability diagnostics when Logo / QR Code template is active */
  qrInfo?: QrDiagnosticInfo;
  /** Embedded NFC cavity pocket geometry info when enabled */
  nfcPocket?: NfcPocketInfo;
  /** Bounding box of the complete keychain in mm */
  bounds: Bounds2D;
  /** Approximate 2D surface areas in mm^2 for accurate PLA mass estimation */
  baseAreaMm2: number;
  frontAreaMm2: number;
  backAreaMm2: number;
  accentAreaMm2: number;
  /** Applied auto-fit scale ratio (1.0 = no shrink needed) */
  autoFitScale: number;
}

export interface PlacedBatchItem {
  index: number;
  model: KeychainVectorModel;
  /** Center offset in mm on the 180 x 180 mm A1 Mini build plate (origin = plate center) */
  offsetX: number;
  offsetY: number;
  /** True when the optimal packer rotated this item 90 degrees CCW on the plate */
  rotated90: boolean;
}

export interface BatchLayoutResult {
  items: PlacedBatchItem[];
  totalWidthMm: number;
  totalHeightMm: number;
  fitsA1Mini: boolean;
  bedLimitMm: number;
  /** Maximum number of items of the current keychain size that fit cleanly on the 180x180mm A1 Mini plate */
  maxFitOnPlate: number;
  /** True if the smart auto-packer rotated items 90° to fit more cleanly */
  usedRotation90: boolean;
}

// ============================================================================
// Low-level Clipper helpers (exported for mechanicalBuilder.ts)
// ============================================================================

type FillType = number;
const FILL_NONZERO = ClipperLib.PolyFillType.pftNonZero;
const FILL_EVENODD = ClipperLib.PolyFillType.pftEvenOdd;

export function toPath(pts: Point2D[]): IntPoint[] {
  const path: IntPoint[] = [];
  for (let i = 0; i < pts.length; i++) {
    path.push({ X: Math.round(pts[i].x * SCALE), Y: Math.round(pts[i].y * SCALE) });
  }
  return path;
}

export function toPaths(polys: Point2D[][]): Paths {
  const paths: Paths = [];
  for (const poly of polys) {
    if (poly.length >= 3) {
      paths.push(toPath(poly));
    }
  }
  return paths;
}

export function fromPath(path: IntPoint[]): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < path.length; i++) {
    pts.push({ x: path[i].X / SCALE, y: path[i].Y / SCALE });
  }
  return pts;
}

export function fromPaths(paths: Paths): Point2D[][] {
  const result: Point2D[][] = [];
  for (let i = 0; i < paths.length; i++) {
    if (paths[i].length >= 3) {
      result.push(fromPath(paths[i]));
    }
  }
  return result;
}

export function translatePaths(paths: Paths, dxMm: number, dyMm: number): Paths {
  const dx = Math.round(dxMm * SCALE);
  const dy = Math.round(dyMm * SCALE);
  return paths.map((p) => p.map((pt) => ({ X: pt.X + dx, Y: pt.Y + dy })));
}

export function scalePaths(paths: Paths, sx: number, sy: number = sx): Paths {
  const flippedWinding = sx * sy < 0;
  return paths.map((p) => {
    const mapped = p.map((pt) => ({ X: Math.round(pt.X * sx), Y: Math.round(pt.Y * sy) }));
    return flippedWinding ? mapped.reverse() : mapped;
  });
}

export function rotatePaths(paths: Paths, angleDeg: number): Paths {
  if (Math.abs(angleDeg) < 0.01) return paths;
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return paths.map((p) =>
    p.map((pt) => ({
      X: Math.round(pt.X * c - pt.Y * s),
      Y: Math.round(pt.X * s + pt.Y * c),
    })),
  );
}

function execClip(
  clipType: number,
  subject: Paths,
  clip: Paths | undefined,
  fillType: FillType = FILL_NONZERO,
): Paths {
  const c = new ClipperLib.Clipper();
  if (subject.length > 0) {
    c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  }
  if (clip && clip.length > 0) {
    c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  }
  const sol: Paths = [];
  c.Execute(clipType, sol, fillType, fillType);
  return sol;
}

export function unionPaths(a: Paths, b?: Paths, fillType: FillType = FILL_NONZERO): Paths {
  const hasA = a.length > 0;
  const hasB = !!b && b.length > 0;
  if (!hasA && !hasB) return [];
  if (!hasA && b) return execClip(ClipperLib.ClipType.ctUnion, b, undefined, fillType);
  if (hasA && !hasB) return execClip(ClipperLib.ClipType.ctUnion, a, undefined, fillType);
  return execClip(ClipperLib.ClipType.ctUnion, a, b, fillType);
}

export function diffPaths(subject: Paths, clip: Paths, fillType: FillType = FILL_NONZERO): Paths {
  if (subject.length === 0) return [];
  if (clip.length === 0) return unionPaths(subject, undefined, fillType);
  return execClip(ClipperLib.ClipType.ctDifference, subject, clip, fillType);
}

export function intersectPaths(subject: Paths, clip: Paths, fillType: FillType = FILL_NONZERO): Paths {
  if (subject.length === 0 || clip.length === 0) return [];
  return execClip(ClipperLib.ClipType.ctIntersection, subject, clip, fillType);
}

export function inflatePathsRound(paths: Paths, deltaMm: number, arcTolMm = 0.025): Paths {
  if (paths.length === 0) return [];
  const clean = unionPaths(paths, undefined, FILL_NONZERO);
  if (clean.length === 0) return [];
  if (Math.abs(deltaMm) < 1e-4) return clean;
  const co = new ClipperLib.ClipperOffset(2.0, arcTolMm * SCALE);
  co.AddPaths(clean, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const sol: Paths = [];
  co.Execute(sol, deltaMm * SCALE);
  return sol;
}

function pathsToPolyTree(paths: Paths, fillType: FillType = FILL_NONZERO): PolyTree {
  const tree = new ClipperLib.PolyTree();
  if (paths.length === 0) return tree;
  const c = new ClipperLib.Clipper();
  c.StrictlySimple = true;
  c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  c.Execute(ClipperLib.ClipType.ctUnion, tree, fillType, fillType);
  return tree;
}

/**
 * Removes consecutive duplicate vertices and collinear intermediate points along straight
 * edges so Three.js's earcut cap triangulator and ExtrudeGeometry side walls share the
 * exact same vertex loop with zero T-junction boundary edges.
 */
function stripCollinearLoop(pts: Point2D[]): Point2D[] {
  let curr = pts;
  for (let pass = 0; pass < 4; pass++) {
    const dedup: Point2D[] = [];
    for (let i = 0; i < curr.length; i++) {
      const p = curr[i];
      const prev = dedup.length > 0 ? dedup[dedup.length - 1] : null;
      if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.002) {
        dedup.push(p);
      }
    }
    if (dedup.length > 1) {
      const first = dedup[0];
      const last = dedup[dedup.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) <= 0.002) {
        dedup.pop();
      }
    }
    if (dedup.length < 3) return [];

    const next: Point2D[] = [];
    const n = dedup.length;
    for (let i = 0; i < n; i++) {
      const a = dedup[(i - 1 + n) % n];
      const b = dedup[i];
      const c = dedup[(i + 1) % n];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const bcx = c.x - b.x;
      const bcy = c.y - b.y;
      const acx = c.x - a.x;
      const acy = c.y - a.y;
      const acLen = Math.hypot(acx, acy);
      const cross = Math.abs(abx * bcy - aby * bcx);
      // Perpendicular distance of b from line a->c, or 180-degree spike reversal
      const perpDist = acLen > 1e-6 ? cross / acLen : Math.hypot(abx, aby);
      if (perpDist < 0.0025) {
        continue;
      }
      next.push(b);
    }
    if (next.length === curr.length) return next;
    curr = next;
    if (curr.length < 3) return [];
  }
  return curr;
}

function cleanContourToPoints(contour: IntPoint[]): Point2D[] {
  if (!contour || contour.length < 3) return [];
  const cleaned = ClipperLib.Clipper.CleanPolygon(contour, 0.005 * SCALE);
  const pts = fromPath(cleaned.length >= 3 ? cleaned : contour);
  return stripCollinearLoop(pts);
}

function polyTreeToRegions(tree: PolyTree): PolygonRegion[] {
  const regions: PolygonRegion[] = [];

  const visitSolid = (node: PolyNode) => {
    const outer = cleanContourToPoints(node.Contour());
    if (outer.length < 3) return;
    const holes: Point2D[][] = [];
    for (const child of node.Childs()) {
      const hPts = cleanContourToPoints(child.Contour());
      if (hPts.length >= 3) {
        holes.push(hPts);
      }
      for (const grandChild of child.Childs()) {
        visitSolid(grandChild);
      }
    }
    regions.push({ outer, holes });
  };

  for (const child of tree.Childs()) {
    visitSolid(child);
  }
  return regions;
}

export function pathsToRegions(paths: Paths, fillType: FillType = FILL_NONZERO): PolygonRegion[] {
  if (paths.length === 0) return [];
  const cleaned = ClipperLib.Clipper.CleanPolygons(paths, 0.005 * SCALE);
  const tree = pathsToPolyTree(cleaned.length > 0 ? cleaned : paths, fillType);
  return polyTreeToRegions(tree);
}

export function getPathsBounds(paths: Paths): Bounds2D {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (const path of paths) {
    for (const pt of path) {
      if (pt.X < minX) minX = pt.X;
      if (pt.X > maxX) maxX = pt.X;
      if (pt.Y < minY) minY = pt.Y;
      if (pt.Y > maxY) maxY = pt.Y;
      count++;
    }
  }

  if (count === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0 };
  }

  const x0 = minX / SCALE;
  const x1 = maxX / SCALE;
  const y0 = minY / SCALE;
  const y1 = maxY / SCALE;
  return {
    minX: x0,
    maxX: x1,
    minY: y0,
    maxY: y1,
    width: Math.max(0, x1 - x0),
    height: Math.max(0, y1 - y0),
    cx: (x0 + x1) / 2,
    cy: (y0 + y1) / 2,
  };
}

function signedPolygonArea(pts: Point2D[]): number {
  let sum = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

function getRegionsAreaMm2(regions: PolygonRegion[]): number {
  let area = 0;
  for (const reg of regions) {
    area += Math.abs(signedPolygonArea(reg.outer));
    for (const h of reg.holes) {
      area -= Math.abs(signedPolygonArea(h));
    }
  }
  return Math.max(0, area);
}

export function makeCapsule(a: Point2D, b: Point2D, radius: number, capSteps = 14): Point2D[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return makeCircle(a.x, a.y, radius, capSteps * 2);
  const ang = Math.atan2(dy, dx);
  const pts: Point2D[] = [];
  for (let i = 0; i <= capSteps; i++) {
    const t = ang - Math.PI / 2 + (i / capSteps) * Math.PI;
    pts.push({ x: b.x + Math.cos(t) * radius, y: b.y + Math.sin(t) * radius });
  }
  for (let i = 0; i <= capSteps; i++) {
    const t = ang + Math.PI / 2 + (i / capSteps) * Math.PI;
    pts.push({ x: a.x + Math.cos(t) * radius, y: a.y + Math.sin(t) * radius });
  }
  return pts;
}

// ============================================================================
// Bezier Flattening + opentype.js Text -> Exact Clipper Paths
// ============================================================================

function flattenQuadratic(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  out: Point2D[],
  tol = 0.035,
): void {
  const chord = Math.hypot(p2.x - p0.x, p2.y - p0.y);
  const ctrl = Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const steps = Math.max(4, Math.min(28, Math.ceil(Math.sqrt(Math.max(0, ctrl - chord) / tol) * 3.2)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
}

function flattenCubic(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  out: Point2D[],
  tol = 0.035,
): void {
  const chord = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const ctrl =
    Math.hypot(p1.x - p0.x, p1.y - p0.y) +
    Math.hypot(p2.x - p1.x, p2.y - p1.y) +
    Math.hypot(p3.x - p2.x, p3.y - p2.y);
  const steps = Math.max(5, Math.min(32, Math.ceil(Math.sqrt(Math.max(0, ctrl - chord) / tol) * 3.6)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    out.push({
      x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
      y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
    });
  }
}

export function textToPaths(font: opentype.Font, text: string, fontSizeMm: number): Paths {
  const cleaned = text.trim();
  if (!cleaned || fontSizeMm <= 0.2) return [];

  const glyphPath = font.getPath(cleaned, 0, 0, fontSizeMm, { kerning: true });
  const contours: Point2D[][] = [];
  let current: Point2D[] = [];
  let pen: Point2D = { x: 0, y: 0 };

  for (const cmd of glyphPath.commands) {
    if (cmd.type === 'M') {
      if (current.length >= 3) contours.push(current);
      pen = { x: cmd.x, y: -cmd.y };
      current = [pen];
    } else if (cmd.type === 'L') {
      pen = { x: cmd.x, y: -cmd.y };
      current.push(pen);
    } else if (cmd.type === 'Q') {
      const ctrl = { x: cmd.x1, y: -cmd.y1 };
      const end = { x: cmd.x, y: -cmd.y };
      flattenQuadratic(pen, ctrl, end, current);
      pen = end;
    } else if (cmd.type === 'C') {
      const c1 = { x: cmd.x1, y: -cmd.y1 };
      const c2 = { x: cmd.x2, y: -cmd.y2 };
      const end = { x: cmd.x, y: -cmd.y };
      flattenCubic(pen, c1, c2, end, current);
      pen = end;
    } else if (cmd.type === 'Z') {
      if (current.length >= 3) contours.push(current);
      current = [];
    }
  }
  if (current.length >= 3) contours.push(current);

  const raw = toPaths(contours);
  if (raw.length === 0) return [];

  const unified = unionPaths(raw, undefined, FILL_NONZERO);
  const b = getPathsBounds(unified);
  return translatePaths(unified, -b.cx, -b.cy);
}

/** Measure and auto-fit text cleanly inside a target box (maxW x maxH mm) */
export function fitTextPaths(
  font: opentype.Font,
  text: string,
  desiredSizeMm: number,
  maxWidthMm: number,
  maxHeightMm: number,
): { paths: Paths; scaleRatio: number; bounds: Bounds2D } {
  const raw = textToPaths(font, text, desiredSizeMm);
  if (raw.length === 0) {
    return { paths: [], scaleRatio: 1, bounds: getPathsBounds([]) };
  }
  const b = getPathsBounds(raw);
  let ratio = 1;
  if (b.width > maxWidthMm && maxWidthMm > 0) {
    ratio = Math.min(ratio, maxWidthMm / b.width);
  }
  if (b.height > maxHeightMm && maxHeightMm > 0) {
    ratio = Math.min(ratio, maxHeightMm / b.height);
  }
  if (ratio < 0.999) {
    const scaled = scalePaths(raw, ratio, ratio);
    const sb = getPathsBounds(scaled);
    const centered = translatePaths(scaled, -sb.cx, -sb.cy);
    return { paths: centered, scaleRatio: ratio, bounds: getPathsBounds(centered) };
  }
  return { paths: raw, scaleRatio: 1, bounds: b };
}

// ============================================================================
// Full SVG Path & Custom SVG File Vector Parser
// ============================================================================

function flattenArc(
  p0: Point2D,
  rxIn: number,
  ryIn: number,
  xAxisRotationDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  p1: Point2D,
  out: Point2D[],
): void {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6 || (Math.abs(p0.x - p1.x) < 1e-6 && Math.abs(p0.y - p1.y) < 1e-6)) {
    out.push(p1);
    return;
  }
  const phi = (xAxisRotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx2 = (p0.x - p1.x) / 2;
  const dy2 = (p0.y - p1.y) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const rxSq = rx * rx;
  const rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;

  const lam = x1pSq / rxSq + y1pSq / rySq;
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s;
    ry *= s;
  }

  const num = Math.max(0, rx * rx * ry * ry - rx * rx * y1pSq - ry * ry * x1pSq);
  const den = rx * rx * y1pSq + ry * ry * x1pSq;
  const coef = (largeArcFlag === sweepFlag ? -1 : 1) * Math.sqrt(den > 1e-9 ? num / den : 0);
  const cxp = (coef * (rx * y1p)) / ry;
  const cyp = (coef * -(ry * x1p)) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (p0.x + p1.x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (p0.y + p1.y) / 2;

  const angleBetween = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const val = Math.max(-1, Math.min(1, len > 1e-9 ? dot / len : 1));
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    return sign * Math.acos(val);
  };

  const theta1 = angleBetween(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = angleBetween(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry,
  );
  if (sweepFlag === 0 && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweepFlag === 1 && dTheta < 0) dTheta += Math.PI * 2;

  const segs = Math.max(6, Math.ceil((Math.abs(dTheta) / (Math.PI / 2)) * 8));
  for (let i = 1; i <= segs; i++) {
    const a = theta1 + (dTheta * i) / segs;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push({
      x: cx + cosPhi * rx * ca - sinPhi * ry * sa,
      y: cy + sinPhi * rx * ca + cosPhi * ry * sa,
    });
  }
}

export function parseSvgPathData(d: string): Point2D[][] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];

  const polys: Point2D[][] = [];
  let current: Point2D[] = [];
  let pen: Point2D = { x: 0, y: 0 };
  let start: Point2D = { x: 0, y: 0 };
  let lastCtrl: Point2D | null = null;
  let lastCmd = '';
  let idx = 0;

  const nextNum = () => parseFloat(tokens[idx++] ?? '0');
  const isCmd = (t: string | undefined) => !!t && /^[a-zA-Z]$/.test(t);

  let cmd = '';
  while (idx < tokens.length) {
    if (isCmd(tokens[idx])) {
      cmd = tokens[idx++];
    } else if (!cmd) {
      break;
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      if (current.length >= 3) polys.push(current);
      const x = nextNum() + (rel ? pen.x : 0);
      const y = nextNum() + (rel ? pen.y : 0);
      pen = { x, y };
      start = { x, y };
      current = [pen];
      lastCtrl = null;
      lastCmd = upper;
      cmd = rel ? 'l' : 'L';
    } else if (upper === 'L') {
      const x = nextNum() + (rel ? pen.x : 0);
      const y = nextNum() + (rel ? pen.y : 0);
      pen = { x, y };
      current.push(pen);
      lastCtrl = null;
      lastCmd = upper;
    } else if (upper === 'H') {
      const x = nextNum() + (rel ? pen.x : 0);
      pen = { x, y: pen.y };
      current.push(pen);
      lastCtrl = null;
      lastCmd = upper;
    } else if (upper === 'V') {
      const y = nextNum() + (rel ? pen.y : 0);
      pen = { x: pen.x, y };
      current.push(pen);
      lastCtrl = null;
      lastCmd = upper;
    } else if (upper === 'C') {
      const x1 = nextNum() + (rel ? pen.x : 0);
      const y1 = nextNum() + (rel ? pen.y : 0);
      const x2 = nextNum() + (rel ? pen.x : 0);
      const y2 = nextNum() + (rel ? pen.y : 0);
      const x = nextNum() + (rel ? pen.x : 0);
      const y = nextNum() + (rel ? pen.y : 0);
      const end = { x, y };
      flattenCubic(pen, { x: x1, y: y1 }, { x: x2, y: y2 }, end, current, 0.25);
      lastCtrl = { x: x2, y: y2 };
      pen = end;
      lastCmd = upper;
    } else if (upper === 'S') {
      const c1: Point2D =
        lastCtrl && (lastCmd === 'C' || lastCmd === 'S')
          ? { x: 2 * pen.x - lastCtrl.x, y: 2 * pen.y - lastCtrl.y }
          : { ...pen };
      const x2 = nextNum() + (rel ? pen.x : 0);
      const y2 = nextNum() + (rel ? pen.y : 0);
      const x = nextNum() + (rel ? pen.x : 0);
      const y = nextNum() + (rel ? pen.y : 0);
      const end = { x, y };
      flattenCubic(pen, c1, { x: x2, y: y2 }, end, current, 0.25);
      lastCtrl = { x: x2, y: y2 };
      pen = end;
      lastCmd = upper;
    } else if (upper === 'Q') {
      const x1 = nextNum() + (rel ? pen.x : 0);
      const y1 = nextNum() + (rel ? pen.y : 0);
      const x = nextNum() + (rel ? pen.x : 0);
      const y = nextNum() + (rel ? pen.y : 0);
      const end = { x, y };
      flattenQuadratic(pen, { x: x1, y: y1 }, end, current, 0.25);
      lastCtrl = { x: x1, y: y1 };
      pen = end;
      lastCmd = upper;
    } else if (upper === 'T') {
      const c1: Point2D =
        lastCtrl && (lastCmd === 'Q' || lastCmd === 'T')
          ? { x: 2 * pen.x - lastCtrl.x, y: 2 * pen.y - lastCtrl.y }
          : { ...pen };
      const x = nextNum() + (rel ? pen.x : 0);
      const y = nextNum() + (rel ? pen.y : 0);
      const end = { x, y };
      flattenQuadratic(pen, c1, end, current, 0.25);
      lastCtrl = c1;
      pen = end;
      lastCmd = upper;
    } else if (upper === 'A') {
      const rx = nextNum();
      const ry = nextNum();
      const rot = nextNum();
      const largeArc = nextNum();
      const sweep = nextNum();
      const x = nextNum() + (rel ? pen.x : 0);
      const y = nextNum() + (rel ? pen.y : 0);
      const end = { x, y };
      flattenArc(pen, rx, ry, rot, largeArc, sweep, end, current);
      pen = end;
      lastCtrl = null;
      lastCmd = upper;
    } else if (upper === 'Z') {
      if (current.length >= 3) polys.push(current);
      current = [];
      pen = { ...start };
      lastCtrl = null;
      lastCmd = upper;
      cmd = '';
    } else {
      break;
    }
  }
  if (current.length >= 3) polys.push(current);
  return polys;
}

function normalizePolygonsToHeight(rawPolys: Point2D[][], targetHeightMm: number): Paths {
  if (rawPolys.length === 0) return [];
  const flipped = rawPolys.map((poly) => poly.map((p) => ({ x: p.x, y: -p.y })));
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const poly of flipped) {
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const h = Math.max(1e-4, maxY - minY);
  const w = Math.max(1e-4, maxX - minX);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const scale = targetHeightMm / Math.max(h, w * 0.72);

  const scaled = flipped.map((poly) =>
    poly.map((p) => ({ x: (p.x - cx) * scale, y: (p.y - cy) * scale })),
  );
  return unionPaths(toPaths(scaled), undefined, FILL_EVENODD);
}

export function iconToPaths(iconId: IconId, heightMm: number): Paths {
  if (iconId === 'none') return [];
  const meta = ICON_MAP[iconId];
  if (!meta || meta.paths.length === 0) return [];
  const polys: Point2D[][] = [];
  for (const d of meta.paths) {
    polys.push(...parseSvgPathData(d));
  }
  return normalizePolygonsToHeight(polys, heightMm);
}

export function customSvgToPaths(svgContent: string, heightMm: number): Paths {
  const polys: Point2D[][] = [];
  try {
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(svgContent, 'image/svg+xml');
      doc.querySelectorAll('path').forEach((el) => {
        const d = el.getAttribute('d');
        if (d) polys.push(...parseSvgPathData(d));
      });
      doc.querySelectorAll('circle').forEach((el) => {
        const cx = parseFloat(el.getAttribute('cx') ?? '0');
        const cy = parseFloat(el.getAttribute('cy') ?? '0');
        const r = parseFloat(el.getAttribute('r') ?? '0');
        if (r > 0) polys.push(makeCircle(cx, cy, r, 32));
      });
      doc.querySelectorAll('ellipse').forEach((el) => {
        const cx = parseFloat(el.getAttribute('cx') ?? '0');
        const cy = parseFloat(el.getAttribute('cy') ?? '0');
        const rx = parseFloat(el.getAttribute('rx') ?? '0');
        const ry = parseFloat(el.getAttribute('ry') ?? '0');
        if (rx > 0 && ry > 0) {
          const pts: Point2D[] = [];
          for (let i = 0; i < 36; i++) {
            const a = (i / 36) * Math.PI * 2;
            pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
          }
          polys.push(pts);
        }
      });
      doc.querySelectorAll('rect').forEach((el) => {
        const x = parseFloat(el.getAttribute('x') ?? '0');
        const y = parseFloat(el.getAttribute('y') ?? '0');
        const w = parseFloat(el.getAttribute('width') ?? '0');
        const h = parseFloat(el.getAttribute('height') ?? '0');
        const rx = parseFloat(el.getAttribute('rx') ?? '0');
        if (w > 0 && h > 0) {
          polys.push(makeRoundedRect(w, h, rx, x + w / 2, y + h / 2, 6));
        }
      });
      doc.querySelectorAll('polygon, polyline').forEach((el) => {
        const raw = (el.getAttribute('points') ?? '').trim();
        const nums = raw.match(/[-+]?(?:\d+\.?\d*|\.\d+)/g);
        if (nums && nums.length >= 6) {
          const pts: Point2D[] = [];
          for (let i = 0; i + 1 < nums.length; i += 2) {
            pts.push({ x: parseFloat(nums[i]), y: parseFloat(nums[i + 1]) });
          }
          if (pts.length >= 3) polys.push(pts);
        }
      });
    } else {
      const regex = /\bd="([^"]+)"/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(svgContent)) !== null) {
        polys.push(...parseSvgPathData(match[1]));
      }
    }
  } catch {
    return [];
  }
  return normalizePolygonsToHeight(polys, heightMm);
}

// ============================================================================
// Connectivity Bridge & Eyelet Fusion
// ============================================================================

export function ensureSingleConnectedSolid(paths: Paths, bridgeRadiusMm: number): Paths {
  const tree = pathsToPolyTree(paths, FILL_NONZERO);
  const topNodes = tree.Childs();
  if (topNodes.length <= 1) return paths;

  const comps = topNodes
    .map((c) => fromPath(c.Contour()))
    .filter((pts) => pts.length >= 3);

  if (comps.length <= 1) return paths;

  const connected = new Set<number>([0]);
  const bridges: Point2D[][] = [];

  while (connected.size < comps.length) {
    let bestDistSq = Infinity;
    let bestU = -1;
    let bestA: Point2D = { x: 0, y: 0 };
    let bestB: Point2D = { x: 0, y: 0 };

    for (const cIdx of connected) {
      const ptsA = comps[cIdx];
      const stepA = Math.max(1, Math.floor(ptsA.length / 40));
      for (let u = 0; u < comps.length; u++) {
        if (connected.has(u)) continue;
        const ptsB = comps[u];
        const stepB = Math.max(1, Math.floor(ptsB.length / 40));
        for (let i = 0; i < ptsA.length; i += stepA) {
          for (let j = 0; j < ptsB.length; j += stepB) {
            const dx = ptsA[i].x - ptsB[j].x;
            const dy = ptsA[i].y - ptsB[j].y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestDistSq) {
              bestDistSq = d2;
              bestU = u;
              bestA = ptsA[i];
              bestB = ptsB[j];
            }
          }
        }
      }
    }

    if (bestU === -1) break;
    connected.add(bestU);
    bridges.push(makeCapsule(bestA, bestB, Math.max(bridgeRadiusMm, 1.35), 10));
  }

  return unionPaths(paths, toPaths(bridges), FILL_NONZERO);
}

function removeSmallHoles(paths: Paths, minHoleAreaMm2: number): Paths {
  const tree = pathsToPolyTree(paths, FILL_NONZERO);
  const kept: Paths = [];
  for (const solid of tree.Childs()) {
    const outer = solid.Contour();
    if (!outer || outer.length < 3) continue;
    kept.push(outer);
    for (const hole of solid.Childs()) {
      const h = hole.Contour();
      if (!h || h.length < 3) continue;
      if (Math.abs(ClipperLib.Clipper.Area(h)) / (SCALE * SCALE) >= minHoleAreaMm2) {
        kept.push(h);
      }
    }
  }
  return kept;
}

function findRayAnchorOnBoundary(
  polys: Point2D[][],
  side: 'left' | 'right' | 'top' | 'bottom',
  lineCoord: number,
): Point2D | null {
  let bestVal = side === 'left' || side === 'bottom' ? Infinity : -Infinity;
  let found = false;

  for (const poly of polys) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];

      if (side === 'left' || side === 'right') {
        if ((a.y <= lineCoord && b.y >= lineCoord) || (b.y <= lineCoord && a.y >= lineCoord)) {
          const dy = b.y - a.y;
          const x = Math.abs(dy) < 1e-6 ? (a.x + b.x) / 2 : a.x + ((lineCoord - a.y) / dy) * (b.x - a.x);
          if ((side === 'left' && x < bestVal) || (side === 'right' && x > bestVal)) {
            bestVal = x;
            found = true;
          }
        }
      } else {
        if ((a.x <= lineCoord && b.x >= lineCoord) || (b.x <= lineCoord && a.x >= lineCoord)) {
          const dx = b.x - a.x;
          const y = Math.abs(dx) < 1e-6 ? (a.y + b.y) / 2 : a.y + ((lineCoord - a.x) / dx) * (b.y - a.y);
          if ((side === 'bottom' && y < bestVal) || (side === 'top' && y > bestVal)) {
            bestVal = y;
            found = true;
          }
        }
      }
    }
  }

  if (!found) return null;
  return side === 'left' || side === 'right'
    ? { x: bestVal, y: lineCoord }
    : { x: lineCoord, y: bestVal };
}

function attachFusedKeyringEyelet(
  basePaths: Paths,
  side: 'left' | 'right' | 'top' | 'bottom',
  holeDiameterMm: number,
  wallMm: number,
): Paths {
  if (basePaths.length === 0) return basePaths;

  const innerR = Math.max(1.2, holeDiameterMm / 2);
  const wall = Math.max(1.4, wallMm);
  const outerR = innerR + wall;

  const bounds = getPathsBounds(basePaths);
  const polys = fromPaths(basePaths);

  let anchor = findRayAnchorOnBoundary(
    polys,
    side,
    side === 'left' || side === 'right' ? bounds.cy : bounds.cx,
  );

  if (!anchor) {
    let bestPt: Point2D = { x: bounds.cx, y: bounds.cy };
    let bestScore = -Infinity;
    for (const poly of polys) {
      for (const p of poly) {
        let score = 0;
        if (side === 'left') score = -p.x - Math.abs(p.y - bounds.cy) * 0.15;
        else if (side === 'right') score = p.x - Math.abs(p.y - bounds.cy) * 0.15;
        else if (side === 'top') score = p.y - Math.abs(p.x - bounds.cx) * 0.15;
        else score = -p.y - Math.abs(p.x - bounds.cx) * 0.15;
        if (score > bestScore) {
          bestScore = score;
          bestPt = p;
        }
      }
    }
    anchor = bestPt;
  }

  const dir: Point2D =
    side === 'left'
      ? { x: -1, y: 0 }
      : side === 'right'
        ? { x: 1, y: 0 }
        : side === 'top'
          ? { x: 0, y: 1 }
          : { x: 0, y: -1 };

  const centerDist = innerR + wall * 0.45;
  const eyeletCenter: Point2D = {
    x: anchor.x + dir.x * centerDist,
    y: anchor.y + dir.y * centerDist,
  };

  const inwardDepth = Math.min(outerR * 0.85, Math.max(2.6, wall * 1.15));
  const neckEnd: Point2D = {
    x: anchor.x - dir.x * inwardDepth,
    y: anchor.y - dir.y * inwardDepth,
  };

  const outerRing = makeCircle(eyeletCenter.x, eyeletCenter.y, outerR, 48);
  const neckRadius = Math.max(wall * 0.95, outerR * 0.65);
  const neckBridge = makeCapsule(eyeletCenter, neckEnd, neckRadius, 14);
  const innerHole = makeCircle(eyeletCenter.x, eyeletCenter.y, innerR, 40);

  const fused = unionPaths(basePaths, toPaths([outerRing, neckBridge]), FILL_NONZERO);
  const punched = diffPaths(fused, toPaths([innerHole]), FILL_NONZERO);

  return ensureSingleConnectedSolid(punched, Math.max(1.8, wall * 0.7));
}

// ============================================================================
// Auto-Contrast Scannable QR Code Matrix Generator (Dark-on-Light Guarantee!)
// ============================================================================

function hexLuminance(hex: string): number {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0.5;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rotatePoint(p: Point2D, deg: number): Point2D {
  if (Math.abs(deg) < 0.5) return p;
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/**
 * Generates clean, 100% manifold horizontal-run QR module rectangles (zero pinch vertices)
 * centered at (0, 0) for use on Back QR Code and Freeform Custom Canvas QR items.
 */
export function buildQrMatrixPaths(url: string, sizeMm: number): Paths {
  const safeUrl = (url || 'https://example.com').trim() || 'https://example.com';
  const qr = QRCode.create(safeUrl, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const count = modules.size;
  const cell = Math.max(0.35, sizeMm / count);
  const half = (count * cell) / 2;
  const eps = Math.min(0.012, cell * 0.02);

  const rects: Point2D[][] = [];
  for (let row = 0; row < count; row++) {
    let col = 0;
    while (col < count) {
      if (!modules.get(row, col)) {
        col++;
        continue;
      }
      const startCol = col;
      while (col < count && modules.get(row, col)) col++;
      const x0 = -half + startCol * cell + eps;
      const x1 = -half + col * cell - eps;
      const yTop = half - row * cell - eps;
      const yBot = half - (row + 1) * cell + eps;
      if (x1 > x0 + 0.05 && yTop > yBot + 0.05) {
        rects.push([
          { x: x0, y: yBot },
          { x: x1, y: yBot },
          { x: x1, y: yTop },
          { x: x0, y: yTop },
        ]);
      }
    }
  }
  return toPaths(rects);
}

function buildSmartQrCodeGeometry(
  url: string,
  targetSizeMm: number,
  baseColor: string,
  frontColor: string,
  rotateDeg: number,
): { paths: Paths; manifoldRegions: PolygonRegion[]; info: QrDiagnosticInfo } {
  const safeUrl = url.trim() || 'https://example.com';
  const qr = QRCode.create(safeUrl, { errorCorrectionLevel: 'M' });
  const count = qr.modules.size;

  const invertedForContrast = hexLuminance(baseColor) < hexLuminance(frontColor);
  const quietModules = invertedForContrast ? 1.5 : 0;
  const totalGridModules = count + quietModules * 2;
  const cell = targetSizeMm / totalGridModules;
  const dataSpan = count * cell;
  const origin = -dataSpan / 2;

  const manifoldRegions: PolygonRegion[] = [];
  const rawRects: Point2D[][] = [];

  const pushBox = (x0: number, y0: number, x1: number, y1: number) => {
    const pts = [
      rotatePoint({ x: x0, y: y0 }, rotateDeg),
      rotatePoint({ x: x1, y: y0 }, rotateDeg),
      rotatePoint({ x: x1, y: y1 }, rotateDeg),
      rotatePoint({ x: x0, y: y1 }, rotateDeg),
    ];
    manifoldRegions.push({ outer: pts, holes: [] });
    rawRects.push(pts);
  };

  // Merge consecutive printed squares per row into clean 4-vertex rectangles (0 holes, 0 pinch vertices!)
  // Slight alternating micro-offset ensures adjacent rows overlap cleanly in slicers without sharing identical edges.
  for (let r = 0; r < count; r++) {
    const rowPadY = cell * 0.03 + (r % 2 === 0 ? 0.006 : 0.002);
    const y1 = -origin - r * cell + rowPadY;
    const y0 = -origin - (r + 1) * cell - rowPadY;

    let c = 0;
    while (c < count) {
      const isDark = Boolean(qr.modules.get(r, c));
      const shouldPrint = invertedForContrast ? !isDark : isDark;
      if (!shouldPrint) {
        c++;
        continue;
      }
      const cStart = c;
      while (c < count) {
        const d = Boolean(qr.modules.get(r, c));
        if ((invertedForContrast ? !d : d) !== true) break;
        c++;
      }
      const x0 = origin + cStart * cell - 0.012;
      const x1 = origin + c * cell + 0.012;
      pushBox(x0, y0, x1, y1);
    }
  }

  if (invertedForContrast) {
    // 4 clean standalone quiet-zone border bars (overlapping slightly with distinct edges -> 0 non-manifold edges!)
    const ph = targetSizeMm / 2;
    const dh = dataSpan / 2;
    pushBox(-ph, dh - 0.04, ph, ph); // Top quiet border
    pushBox(-ph, -ph, ph, -dh + 0.04); // Bottom quiet border
    pushBox(-ph, -dh - 0.02, -dh + 0.04, dh + 0.02); // Left quiet border
    pushBox(dh - 0.04, -dh - 0.02, ph, dh + 0.02); // Right quiet border
  }

  return {
    paths: unionPaths(toPaths(rawRects), undefined, FILL_NONZERO),
    manifoldRegions,
    info: {
      moduleCount: count,
      moduleMm: cell,
      qrSizeMm: targetSizeMm,
      invertedForContrast,
    },
  };
}

// ============================================================================
// Main Keychain CAD Builder
// ============================================================================

export function buildSingleKeychain(
  design: StudioDesignState,
  name: string,
  backText: string,
  frontFont: opentype.Font,
  backFont: opentype.Font,
  spinnerNameFont: opentype.Font = frontFont,
  forExport = false,
): KeychainVectorModel {
  const tpl = TEMPLATE_MAP[design.templateId];
  const primaryText = name.trim() || 'ALEX';
  const secondary = (design.secondaryText || tpl.defaultSecondary || '').trim();

  // ---- True 3D Mechanical Templates (Clicker, Spinner, Articulated) ----
  if (
    design.templateId === 'clicker' ||
    design.templateId === 'spinner' ||
    design.templateId === 'articulated'
  ) {
    const plan =
      design.templateId === 'clicker'
        ? buildClickerMechanical(design, primaryText, backText, frontFont, backFont, forExport)
        : design.templateId === 'spinner'
          ? buildSpinnerMechanical(
              design,
              primaryText,
              backText,
              frontFont,
              spinnerNameFont,
              backFont,
              forExport,
            )
          : buildArticulatedMechanical(design, primaryText, frontFont, forExport);

    const baseRegs = plan.slabs.filter((s) => s.part === 'base').flatMap((s) => s.regions);
    const frontRegs = plan.slabs.filter((s) => s.part === 'frontText').flatMap((s) => s.regions);
    const backRegs = plan.slabs.filter((s) => s.part === 'backText').flatMap((s) => s.regions);

    return {
      name: primaryText,
      backText,
      baseRegions: baseRegs,
      baseMinusFrontRegions: baseRegs,
      baseMinusBackRegions: baseRegs,
      frontRegions: frontRegs,
      backRegions: backRegs,
      mechanicalPlan: plan,
      bounds: plan.bounds,
      baseAreaMm2: plan.baseAreaMm2,
      frontAreaMm2: plan.frontAreaMm2,
      backAreaMm2: getRegionsAreaMm2(backRegs),
      accentAreaMm2: plan.accentAreaMm2,
      autoFitScale: plan.autoFitScale,
    };
  }

  let basePaths: Paths = [];
  let frontPaths: Paths = [];
  let baseCutouts: Paths = [];
  let autoFitScale = 1.0;
  let qrInfo: QrDiagnosticInfo | undefined;

  const iconHeight = Math.max(6, design.textSize * 0.85);
  let leftIconPaths: Paths = [];
  let rightIconPaths: Paths = [];

  if (design.leftIcon !== 'none') {
    leftIconPaths = iconToPaths(design.leftIcon, iconHeight);
  }
  if (design.rightIcon !== 'none') {
    rightIconPaths = iconToPaths(design.rightIcon, iconHeight);
  }
  if (design.customSvg && design.customSvg.content) {
    const customPaths = customSvgToPaths(design.customSvg.content, iconHeight);
    if (customPaths.length > 0) {
      if (design.customSvg.side === 'left') leftIconPaths = customPaths;
      else rightIconPaths = customPaths;
    }
  }

  const composeInlineRow = (textPaths: Paths, gapMm = 2.6): Paths => {
    if (design.iconPlacement !== 'inline') return textPaths;
    const tb = getPathsBounds(textPaths);
    let combined = textPaths;

    if (leftIconPaths.length > 0) {
      const lb = getPathsBounds(leftIconPaths);
      const shiftX = tb.minX - gapMm - lb.width / 2;
      combined = unionPaths(combined, translatePaths(leftIconPaths, shiftX - lb.cx, tb.cy - lb.cy));
    }
    if (rightIconPaths.length > 0) {
      const rb = getPathsBounds(rightIconPaths);
      const shiftX = tb.maxX + gapMm + rb.width / 2;
      combined = unionPaths(combined, translatePaths(rightIconPaths, shiftX - rb.cx, tb.cy - rb.cy));
    }
    const cb = getPathsBounds(combined);
    return translatePaths(combined, -cb.cx, -cb.cy);
  };

  let qrManifoldRegions: PolygonRegion[] | null = null;
  let qrYShift = 0;

  if (design.templateId === 'names') {
    const rawText = textToPaths(frontFont, primaryText, design.textSize);
    frontPaths = composeInlineRow(rawText, Math.max(2.0, design.textSize * 0.2));
    const fb = getPathsBounds(frontPaths);
    const pad = Math.max(1.4, design.borderMm);

    if (design.baseShape === 'bubble') {
      const inflated = inflatePathsRound(frontPaths, Math.max(pad, 2.2), 0.025);
      const filled = removeSmallHoles(inflated, 14);
      basePaths = ensureSingleConnectedSolid(filled, Math.max(2.0, pad * 0.65));
    } else if (design.baseShape === 'outline') {
      const tightDelta = Math.max(pad * 0.52, 1.35);
      const inflated = inflatePathsRound(frontPaths, tightDelta, 0.02);
      basePaths = ensureSingleConnectedSolid(inflated, Math.max(1.5, tightDelta * 0.85));
    } else if (design.baseShape === 'tag') {
      const w = fb.width + pad * 2 + 5;
      const h = Math.max(fb.height + pad * 2 + 2.5, 16);
      basePaths = toPaths([makeRoundedRect(w, h, Math.min(h * 0.42, 7.5))]);
    } else if (design.baseShape === 'badge') {
      const w = fb.width + pad * 2 + 8;
      const h = Math.max(fb.height + pad * 2 + 7, 22);
      basePaths = toPaths([makeBadgePolygon(w, h)]);
    } else if (design.baseShape === 'heart') {
      const w = Math.max(fb.width * 1.42 + pad * 2, 36);
      const h = Math.max(w * 0.88, fb.height * 2.1 + pad * 2);
      basePaths = toPaths([makeHeartPolygon(w, h, -h * 0.06)]);
    } else {
      const w = fb.width + pad * 2 + 6;
      const h = Math.max(fb.height + pad * 2 + 3.5, 17);
      basePaths = toPaths([makeWavePolygon(w, h)]);
    }
  } else if (design.templateId === 'initial_name') {
    const initialChar = primaryText.charAt(0).toUpperCase();
    const bigInitial = fitTextPaths(frontFont, initialChar, 36, 36, 36).paths;
    const bannerFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 12), 40, 11.5);
    autoFitScale = bannerFit.scaleRatio;

    const initialContour = inflatePathsRound(bigInitial, 4.2, 0.025);
    const bannerBox = toPaths([makeRoundedRect(46, 14.5, 4.5, 0, -2, 8)]);
    basePaths = ensureSingleConnectedSolid(
      removeSmallHoles(unionPaths(initialContour, bannerBox), 18),
      2.5,
    );

    const bannerHalo = toPaths([makeRoundedRect(44, 13, 3.8, 0, -2, 8)]);
    const trimmedInitial = diffPaths(bigInitial, bannerHalo);
    const placedName = translatePaths(bannerFit.paths, 0, -2);
    frontPaths = unionPaths(trimmedInitial, placedName);
  } else if (design.templateId === 'initial_name_v2') {
    const initialChar = primaryText.charAt(0).toUpperCase();
    basePaths = unionPaths(toPaths(makeInitialV2Polygons()));

    const bigInitial = fitTextPaths(frontFont, initialChar, 29, 30, 30).paths;
    const bannerFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 10.5), 40, 10);
    autoFitScale = bannerFit.scaleRatio;

    const ringOuter = toPaths([makeCircle(0, 0, 20, 56)]);
    const ringInner = toPaths([makeCircle(0, 0, 18.2, 56)]);
    const crestRing = diffPaths(ringOuter, ringInner);
    const bandMask = toPaths([makeRoundedRect(47, 13.5, 3.2, 0, 0, 8)]);
    const upperLower = diffPaths(unionPaths(crestRing, bigInitial), bandMask);

    const topBar = toPaths([makeRoundedRect(42, 1.1, 0.4, 0, 6.4, 4)]);
    const botBar = toPaths([makeRoundedRect(42, 1.1, 0.4, 0, -6.4, 4)]);

    frontPaths = unionPaths(unionPaths(upperLower, unionPaths(topBar, botBar)), bannerFit.paths);
  } else if (design.templateId === 'football_jersey') {
    basePaths = toPaths([makeFootballJerseyBase()]);

    const nameFit = fitTextPaths(frontFont, primaryText.toUpperCase(), Math.min(design.textSize, 8.5), 25.5, 8.0);
    autoFitScale = nameFit.scaleRatio;
    const placedName = translatePaths(nameFit.paths, 0, 10.5);

    const jerseyNum = secondary || '10';
    const numFit = fitTextPaths(frontFont, jerseyNum, 19, 23, 18.5);
    const placedNum = translatePaths(numFit.paths, 0, -5.5);

    const leftStripe = toPaths([makeRoundedRect(4.5, 1.4, 0.5, -17.5, 9.5, 4)]);
    const rightStripe = toPaths([makeRoundedRect(4.5, 1.4, 0.5, 17.5, 9.5, 4)]);

    frontPaths = unionPaths(unionPaths(placedName, placedNum), unionPaths(leftStripe, rightStripe));
  } else if (design.templateId === 'pet_tag') {
    const rawText = textToPaths(frontFont, primaryText, Math.min(design.textSize, 13));
    const row = composeInlineRow(rawText, 2.2);
    const rb = getPathsBounds(row);
    const shaftW = Math.max(36, rb.width + 10);
    const shaftH = Math.max(15.5, rb.height + 6.5);
    basePaths = unionPaths(toPaths(makePetBonePolygons(shaftW, shaftH)));
    frontPaths = row;
  } else if (design.templateId === 'dog_tag') {
    const mainText = textToPaths(frontFont, primaryText, Math.min(design.textSize, 12.5));
    const subText = secondary ? textToPaths(backFont, secondary, Math.min(design.textSize * 0.52, 6.2)) : [];
    const mb = getPathsBounds(mainText);
    const sb = getPathsBounds(subText);

    const contentW = Math.max(mb.width, sb.width, 34);
    const w = contentW + 16;
    const h = secondary ? Math.max(28, mb.height + sb.height + 14) : Math.max(24, mb.height + 13);

    basePaths = toPaths([makeRoundedRect(w, h, h * 0.44, 0, 0, 12)]);

    const rimOuter = toPaths([makeRoundedRect(w - 2.6, h - 2.6, Math.max(2, h * 0.44 - 1.3), 0, 0, 12)]);
    const rimInner = toPaths([makeRoundedRect(w - 5.2, h - 5.2, Math.max(1.5, h * 0.44 - 2.6), 0, 0, 12)]);
    const rim = diffPaths(rimOuter, rimInner);

    const placedMain = secondary ? translatePaths(mainText, 0, sb.height * 0.5 + 1.6) : mainText;
    const placedSub = secondary ? translatePaths(subText, 0, -(mb.height * 0.5 + 1.6)) : [];
    frontPaths = unionPaths(rim, unionPaths(placedMain, placedSub));
  } else if (design.templateId === 'christmas_bauble') {
    basePaths = unionPaths(toPaths(makeChristmasBaublePolygons()));

    const nameFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 11.5), 34, 11.5);
    autoFitScale = nameFit.scaleRatio;
    const placedName = translatePaths(nameFit.paths, 0, secondary ? 0.5 : -2);

    const subFit = secondary ? fitTextPaths(backFont, secondary, 5.5, 22, 6.5) : null;
    const placedSub = subFit ? translatePaths(subFit.paths, 0, -10.5) : [];

    const topBand = toPaths([makeRoundedRect(26, 1.4, 0.6, 0, 10.5, 4)]);
    const botBand = toPaths([makeRoundedRect(24, 1.4, 0.6, 0, -16.5, 4)]);
    const starAccent = translatePaths(iconToPaths('star', 5.2), 0, 14.5);

    frontPaths = unionPaths(
      unionPaths(placedName, placedSub),
      unionPaths(unionPaths(topBand, botBand), starAccent),
    );
  } else if (design.templateId === 'couple_heart') {
    basePaths = toPaths([makeHeartPolygon(48, 44, -2)]);

    const topFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 11), 32, 9.5);
    autoFitScale = topFit.scaleRatio;
    const placedTop = translatePaths(topFit.paths, 0, secondary ? 5.2 : 1.5);

    const miniHeart = translatePaths(iconToPaths('heart', 5.4), 0, -1.5);
    const botFit = secondary
      ? fitTextPaths(frontFont, secondary, Math.min(design.textSize, 10), 26, 8.5)
      : null;
    const placedBot = botFit ? translatePaths(botFit.paths, 0, -9.2) : [];

    frontPaths = unionPaths(placedTop, secondary ? unionPaths(miniHeart, placedBot) : []);
  } else if (design.templateId === 'licence_plate') {
    const plateText = textToPaths(frontFont, primaryText.toUpperCase(), Math.min(design.textSize, 13.5));
    const pb = getPathsBounds(plateText);
    const w = Math.max(58, pb.width + 14);
    const h = Math.max(30, pb.height + 16);

    basePaths = toPaths([makeRoundedRect(w, h, 3.8, 0, 0, 8)]);

    const frameOut = toPaths([makeRoundedRect(w - 2.4, h - 2.4, 2.8, 0, 0, 8)]);
    const frameIn = toPaths([makeRoundedRect(w - 4.8, h - 4.8, 1.8, 0, 0, 8)]);
    const frame = diffPaths(frameOut, frameIn);

    const boltSpots = [
      makeCircle(-w / 2 + 5.5, h / 2 - 4.2, 1.15, 16),
      makeCircle(w / 2 - 5.5, h / 2 - 4.2, 1.15, 16),
      makeCircle(-w / 2 + 5.5, -h / 2 + 4.2, 1.15, 16),
      makeCircle(w / 2 - 5.5, -h / 2 + 4.2, 1.15, 16),
    ];
    baseCutouts = unionPaths(baseCutouts, toPaths(boltSpots));

    const headerFit = secondary ? fitTextPaths(backFont, secondary.toUpperCase(), 4.8, w - 22, 4.8) : null;
    const placedHeader = headerFit ? translatePaths(headerFit.paths, 0, h / 2 - 5.2) : [];
    const placedPlate = translatePaths(plateText, 0, secondary ? -2.2 : 0);

    frontPaths = unionPaths(frame, unionPaths(placedHeader, placedPlate));
  } else if (design.templateId === 'music_player') {
    const w = 36;
    const h = 52;
    basePaths = toPaths([makeRoundedRect(w, h, 4.5, 0, 0, 10)]);

    const artOut = toPaths([makeRoundedRect(28, 22, 2.5, 0, 11, 6)]);
    const artIn = toPaths([makeRoundedRect(25.4, 19.4, 1.5, 0, 11, 6)]);
    const artFrame = diffPaths(artOut, artIn);
    const artIcon = translatePaths(
      iconToPaths(design.leftIcon !== 'none' ? design.leftIcon : 'heart', 11),
      0,
      11,
    );

    const titleFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 7.2), 29, 6.2);
    autoFitScale = titleFit.scaleRatio;
    const placedTitle = translatePaths(titleFit.paths, 0, -4.5);

    const artistFit = secondary ? fitTextPaths(backFont, secondary, 4.4, 28, 4.2) : null;
    const placedArtist = artistFit ? translatePaths(artistFit.paths, 0, -10.2) : [];

    const scrubberBar = toPaths([
      makeRoundedRect(27, 1.3, 0.6, 0, -15.2, 4),
      makeCircle(-3.5, -15.2, 1.9, 18),
    ]);

    const playTri: Point2D[] = [
      { x: -2.2, y: -18.5 },
      { x: 3.4, y: -21.2 },
      { x: -2.2, y: -23.9 },
    ];
    const prevTri: Point2D[] = [
      { x: -7.5, y: -19.2 },
      { x: -11.2, y: -21.2 },
      { x: -7.5, y: -23.2 },
    ];
    const nextTri: Point2D[] = [
      { x: 7.5, y: -19.2 },
      { x: 11.2, y: -21.2 },
      { x: 7.5, y: -23.2 },
    ];
    const controls = toPaths([
      playTri,
      prevTri,
      nextTri,
      makeRoundedRect(1.1, 3.8, 0.3, -11.8, -21.2, 3),
      makeRoundedRect(1.1, 3.8, 0.3, 11.8, -21.2, 3),
    ]);

    frontPaths = unionPaths(
      unionPaths(artFrame, artIcon),
      unionPaths(unionPaths(placedTitle, placedArtist), unionPaths(scrubberBar, controls)),
    );
  } else if (design.templateId === 'logo_qr') {
    const pct = Math.max(45, Math.min(88, design.qrSizePct)) / 100;
    if (design.qrShape === 'circle') {
      const diam = 46;
      basePaths = toPaths([makeCircle(0, 0, diam / 2, 72)]);
      const maxInscribedSquare = diam * 0.707;
      const qrSizeMm = Math.max(18, Math.min(maxInscribedSquare - 1.2, diam * pct * 0.84));
      const qrBuilt = buildSmartQrCodeGeometry(
        design.qrUrl,
        qrSizeMm,
        design.baseColor,
        design.frontTextColor,
        design.qrRotateDeg,
      );
      qrInfo = qrBuilt.info;
      frontPaths = qrBuilt.paths;
      qrManifoldRegions = qrBuilt.manifoldRegions;
      qrYShift = 0;
    } else {
      const w = 44;
      const h = design.qrShowCaption ? 52 : 44;
      basePaths = toPaths([makeRoundedRect(w, h, 4.5, 0, 0, 10)]);
      const qrSizeMm = Math.max(20, Math.min(38, w * pct));
      const qrBuilt = buildSmartQrCodeGeometry(
        design.qrUrl,
        qrSizeMm,
        design.baseColor,
        design.frontTextColor,
        design.qrRotateDeg,
      );
      qrInfo = qrBuilt.info;
      qrYShift = design.qrShowCaption ? 4.2 : 0;
      const placedQr = translatePaths(qrBuilt.paths, 0, qrYShift);
      qrManifoldRegions = qrBuilt.manifoldRegions.map((reg) => ({
        outer: reg.outer.map((p) => ({ x: p.x, y: p.y + qrYShift })),
        holes: [],
      }));

      if (design.qrShowCaption) {
        const labelFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 7.0), 36, 6.4);
        autoFitScale = labelFit.scaleRatio;
        const placedLabel = translatePaths(labelFit.paths, 0, -19.2);
        frontPaths = unionPaths(placedQr, placedLabel);
        qrManifoldRegions.push(...pathsToRegions(placedLabel));
      } else {
        frontPaths = placedQr;
      }
    }
  } else if (design.templateId === 'business_card') {
    const w = 54;
    const h = 32;
    basePaths = toPaths([makeRoundedRect(w, h, 3.5, 0, 0, 8)]);

    const rimOut = toPaths([makeRoundedRect(w - 2.6, h - 2.6, 2.5, 0, 0, 8)]);
    const rimIn = toPaths([makeRoundedRect(w - 4.8, h - 4.8, 1.6, 0, 0, 8)]);
    const rim = diffPaths(rimOut, rimIn);

    const nameFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 10.5), 44, 10.5);
    autoFitScale = nameFit.scaleRatio;
    const placedName = translatePaths(nameFit.paths, 0, secondary ? 4.2 : 0);

    const divider = secondary ? toPaths([makeRoundedRect(34, 1.0, 0.4, 0, -2.2, 4)]) : [];
    const subFit = secondary ? fitTextPaths(backFont, secondary, 5.2, 44, 5.5) : null;
    const placedSub = subFit ? translatePaths(subFit.paths, 0, -7.8) : [];

    frontPaths = unionPaths(rim, unionPaths(placedName, unionPaths(divider, placedSub)));
  } else if (design.templateId === 'backpack') {
    basePaths = unionPaths(toPaths(makeBackpackPolygons()));
    baseCutouts = unionPaths(baseCutouts, toPaths([makeRoundedRect(7.4, 3.6, 1.6, 0, 21.2, 6)]));

    const pocketOut = toPaths([makeRoundedRect(27, 15, 4.2, 0, -11.5, 8)]);
    const pocketIn = toPaths([makeRoundedRect(24.4, 12.4, 3.0, 0, -11.5, 8)]);
    const pocketFrame = diffPaths(pocketOut, pocketIn);
    const topZip = toPaths([makeRoundedRect(22, 1.4, 0.6, 0, 12.5, 4)]);

    const nameFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 9.5), 25, 9.5);
    autoFitScale = nameFit.scaleRatio;
    const placedName = translatePaths(nameFit.paths, 0, 3.2);

    const pocketIcon =
      design.leftIcon !== 'none'
        ? translatePaths(iconToPaths(design.leftIcon, 7.5), 0, -11.5)
        : translatePaths(iconToPaths('star', 6.8), 0, -11.5);

    frontPaths = unionPaths(unionPaths(pocketFrame, topZip), unionPaths(placedName, pocketIcon));
  } else if (design.templateId === 'kimono') {
    basePaths = toPaths([makeKimonoBase()]);

    const leftLapel: Point2D[] = [
      { x: -6.2, y: 20.5 },
      { x: -8.2, y: 19.5 },
      { x: -0.8, y: 1.5 },
      { x: 1.5, y: 2.5 },
    ];
    const rightLapel: Point2D[] = [
      { x: 6.2, y: 20.5 },
      { x: -1.5, y: 2.5 },
      { x: 0.8, y: 1.5 },
      { x: 8.2, y: 19.5 },
    ];
    const obiBelt = makeRoundedRect(27, 5.2, 1.2, 0, -1.5, 4);
    const trim = toPaths([leftLapel, rightLapel, obiBelt]);

    const nameFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 8.8), 24, 9.5);
    autoFitScale = nameFit.scaleRatio;
    const placedName = translatePaths(nameFit.paths, 0, -12.5);

    frontPaths = unionPaths(trim, placedName);
  } else if (design.templateId === 'can_opener') {
    // Ergonomic soda/beverage can pull-tab opener keychain (66 x 26 mm)
    const bodyW = 66;
    const bodyH = 26;
    basePaths = toPaths([makeRoundedRect(bodyW, bodyH, 10.5, 0, 0, 14)]);
    // Tab-lift window + catch lip on the right end (fits standard aluminum beverage can tabs cleanly)
    const tabSlot = makeRoundedRect(13.5, 11.5, 3.0, bodyW / 2 - 11.2, 0, 8);
    baseCutouts = toPaths([tabSlot]);

    const nameFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 11.5), 35, 14.5);
    autoFitScale = nameFit.scaleRatio;
    const placedName = translatePaths(nameFit.paths, -9.0, 0);
    const frameAccent = diffPaths(
      toPaths([makeRoundedRect(40, 19.5, 6.5, -9.0, 0, 10)]),
      toPaths([makeRoundedRect(37.6, 17.1, 5.4, -9.0, 0, 10)]),
    );
    frontPaths = unionPaths(placedName, frameAccent);
  } else if (design.templateId === 'freeform') {
    const fw = Math.max(24, Math.min(120, design.freeformWidthMm || 58));
    const fh = Math.max(20, Math.min(90, design.freeformHeightMm || 32));
    const shape = design.freeformBaseShape ?? 'rounded_rect';

    if (shape === 'circle') {
      const r = Math.min(fw, fh) / 2;
      basePaths = toPaths([makeCircle(0, 0, r, 72)]);
    } else if (shape === 'pill') {
      basePaths = toPaths([makeRoundedRect(fw, fh, Math.min(fw, fh) / 2 - 0.1, 0, 0, 16)]);
    } else if (shape === 'heart') {
      basePaths = toPaths([makeHeartPolygon(fw, fh, -fh * 0.06)]);
    } else if (shape === 'hexagon') {
      const rx = fw / 2;
      const ry = fh / 2;
      const hex: Point2D[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        hex.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
      }
      basePaths = toPaths([hex]);
    } else {
      basePaths = toPaths([makeRoundedRect(fw, fh, Math.min(6, fw * 0.16, fh * 0.22), 0, 0, 10)]);
    }

    let ffFront: Paths = [];
    const items = design.freeformItems ?? [];
    for (const item of items) {
      let itemPaths: Paths = [];
      const sz = Math.max(4, Math.min(48, item.sizeMm || 10));
      if (item.kind === 'text') {
        const label = (item.text ?? '').trim() || primaryText;
        const raw = textToPaths(frontFont, label, sz);
        if (raw.length > 0) {
          const b = getPathsBounds(raw);
          itemPaths = translatePaths(raw, -b.cx, -b.cy);
        }
      } else if (item.kind === 'icon') {
        itemPaths = iconToPaths(item.iconId ?? 'star', sz);
      } else if (item.kind === 'qr') {
        itemPaths = buildQrMatrixPaths(item.qrUrl || design.qrUrl, sz);
      } else if (item.kind === 'svg' && design.customSvg?.content) {
        itemPaths = customSvgToPaths(design.customSvg.content, sz);
      }
      if (itemPaths.length > 0) {
        if (item.rotateDeg && Math.abs(item.rotateDeg) > 0.05) {
          itemPaths = rotatePaths(itemPaths, item.rotateDeg);
        }
        itemPaths = translatePaths(itemPaths, item.x || 0, item.y || 0);
        ffFront = unionPaths(ffFront, itemPaths);
      }
    }
    frontPaths = ffFront;
  }

  basePaths = unionPaths(basePaths, undefined, FILL_NONZERO);
  frontPaths = unionPaths(frontPaths, undefined, FILL_NONZERO);

  if (!tpl.usesGenericBase && basePaths.length > 0 && frontPaths.length > 0) {
    const safeInterior = inflatePathsRound(basePaths, -0.4, 0.025);
    if (safeInterior.length > 0) {
      frontPaths = intersectPaths(frontPaths, safeInterior);
    }
  }

  if (baseCutouts.length > 0) {
    basePaths = diffPaths(basePaths, baseCutouts);
    frontPaths = diffPaths(frontPaths, baseCutouts);
  }

  if (design.keyringEnabled) {
    basePaths = attachFusedKeyringEyelet(
      basePaths,
      design.keyringSide,
      design.keyringHoleMm,
      design.keyringWallMm,
    );
  }

  if (design.iconPlacement === 'charm') {
    const charmIcons: Array<{ paths: Paths; side: 'left' | 'right' }> = [];
    if (leftIconPaths.length > 0) charmIcons.push({ paths: leftIconPaths, side: 'left' });
    if (rightIconPaths.length > 0) charmIcons.push({ paths: rightIconPaths, side: 'right' });

    const bb = getPathsBounds(basePaths);
    for (const item of charmIcons) {
      const scaledIcon = scalePaths(item.paths, 0.85, 0.85);
      const charmBaseRaw = ensureSingleConnectedSolid(
        removeSmallHoles(inflatePathsRound(scaledIcon, 2.2, 0.025), 10),
        1.6,
      );
      const charmBaseWithLoop = attachFusedKeyringEyelet(charmBaseRaw, 'top', 3.0, 1.8);
      const cb = getPathsBounds(charmBaseWithLoop);
      const shiftX =
        item.side === 'left'
          ? bb.minX - 3.5 - cb.width / 2 - cb.cx
          : bb.maxX + 3.5 + cb.width / 2 - cb.cx;
      const shiftY = bb.cy - cb.cy;

      basePaths = unionPaths(basePaths, translatePaths(charmBaseWithLoop, shiftX, shiftY));
      frontPaths = unionPaths(frontPaths, translatePaths(scaledIcon, shiftX, shiftY));
    }
  }

  let backPaths: Paths = [];
  if (design.backTextEnabled) {
    const safeBackZone = inflatePathsRound(basePaths, -0.8, 0.025);
    const targetZone = safeBackZone.length > 0 ? safeBackZone : basePaths;
    const zoneBounds = getPathsBounds(targetZone);

    if (design.backMode === 'qr') {
      const maxQr = Math.max(8, Math.min(zoneBounds.width, zoneBounds.height) - 1.6);
      const qrSize = Math.min(Math.max(10, design.backQrSizeMm || 16), maxQr);
      const rawQr = buildQrMatrixPaths(design.backQrUrl || design.qrUrl, qrSize);
      if (rawQr.length > 0) {
        const sx = design.backMirrorX ? 1 : -1;
        const sy = design.backMirrorY ? -1 : 1;
        let transformed = scalePaths(rawQr, sx, sy);
        transformed = translatePaths(
          transformed,
          zoneBounds.cx + design.backOffsetX,
          zoneBounds.cy + design.backOffsetY,
        );
        backPaths = intersectPaths(transformed, targetZone);
      }
    } else if (backText.trim().length > 0) {
      const rawBack = textToPaths(backFont, backText.trim(), design.backTextSize);
      if (rawBack.length > 0) {
        const sx = design.backMirrorX ? 1 : -1;
        const sy = design.backMirrorY ? -1 : 1;
        let transformed = scalePaths(rawBack, sx, sy);
        const tb = getPathsBounds(transformed);
        transformed = translatePaths(
          transformed,
          -tb.cx + design.backOffsetX,
          -tb.cy + design.backOffsetY,
        );
        backPaths = intersectPaths(transformed, targetZone);
      }
    }
  }

  const totalBounds = getPathsBounds(basePaths);
  basePaths = translatePaths(basePaths, -totalBounds.cx, -totalBounds.cy);
  frontPaths = translatePaths(frontPaths, -totalBounds.cx, -totalBounds.cy);
  backPaths = translatePaths(backPaths, -totalBounds.cx, -totalBounds.cy);

  const finalBounds = getPathsBounds(basePaths);

  // Optional embedded NFC Tag Cavity Pocket (internal sealed cylinder with pause-to-insert Z height)
  let baseMinusNfcRegions: PolygonRegion[] | undefined;
  let nfcPocket: NfcPocketInfo | undefined;
  if (design.nfcPocketEnabled) {
    const H = Math.max(2.6, design.baseThickness);
    const backD = backPaths.length > 0 ? Math.min(Math.max(0.2, design.backTextDepth), H - 0.8) : 0;
    const minFloor = Math.max(0.6, design.nfcFloorMm || 0.8, backD + 0.4);
    const pocketD = Math.max(0.6, Math.min(1.6, design.nfcDepthMm || 1.0));
    const maxTop = H - (design.textStyle === 'raised' ? 0.6 : Math.min(design.embossDepth, 0.8) + 0.4);
    const zBottom = minFloor;
    const zTop = Math.min(zBottom + pocketD, maxTop);
    const reqDiam = Math.max(12, Math.min(34, design.nfcDiameterMm || 25.4));

    const safeNfcZone = inflatePathsRound(basePaths, -1.6, 0.025);
    const nfcCircle = toPaths([makeCircle(0, 0, reqDiam / 2, 56)]);
    const clippedPocket = safeNfcZone.length > 0 ? intersectPaths(nfcCircle, safeNfcZone) : [];
    const pocketArea = getRegionsAreaMm2(pathsToRegions(clippedPocket));
    const targetArea = Math.PI * (reqDiam / 2) * (reqDiam / 2);
    const fitsBase = zTop - zBottom >= 0.4 && pocketArea >= targetArea * 0.72;

    if (clippedPocket.length > 0 && zTop - zBottom >= 0.4) {
      baseMinusNfcRegions = pathsToRegions(diffPaths(basePaths, clippedPocket));
      nfcPocket = { zBottom, zTop, diameterMm: reqDiam, fitsBase };
    } else {
      nfcPocket = { zBottom, zTop: zBottom + pocketD, diameterMm: reqDiam, fitsBase: false };
    }
  }

  const baseMinusFrontPaths =
    design.textStyle === 'inlay' || design.textStyle === 'engraved'
      ? diffPaths(basePaths, frontPaths)
      : basePaths;

  const baseMinusBackPaths = backPaths.length > 0 ? diffPaths(basePaths, backPaths) : basePaths;

  const baseRegions = pathsToRegions(basePaths);
  const baseMinusFrontRegions = pathsToRegions(baseMinusFrontPaths);
  const baseMinusBackRegions = pathsToRegions(baseMinusBackPaths);
  const translatedQrRegions = qrManifoldRegions
    ? qrManifoldRegions.map((reg) => ({
        outer: reg.outer.map((p) => ({ x: p.x - totalBounds.cx, y: p.y - totalBounds.cy })),
        holes: reg.holes.map((h) => h.map((p) => ({ x: p.x - totalBounds.cx, y: p.y - totalBounds.cy }))),
      }))
    : null;
  const frontRegions =
    design.textStyle === 'engraved'
      ? []
      : translatedQrRegions ?? pathsToRegions(frontPaths);
  const backRegions = pathsToRegions(backPaths);

  return {
    name: primaryText,
    backText,
    baseRegions,
    baseMinusFrontRegions,
    baseMinusBackRegions,
    baseMinusNfcRegions,
    frontRegions,
    backRegions,
    qrInfo,
    nfcPocket,
    bounds: finalBounds,
    baseAreaMm2: getRegionsAreaMm2(baseRegions),
    frontAreaMm2: getRegionsAreaMm2(frontRegions),
    backAreaMm2: getRegionsAreaMm2(backRegions),
    accentAreaMm2: 0,
    autoFitScale,
  };
}

// ============================================================================
// Smart Optimal 2D Shelf / Bin Packer for 180 x 180 mm Bambu Lab A1 Mini Bed
// ============================================================================

interface PackCandidate {
  items: PlacedBatchItem[];
  totalWidthMm: number;
  totalHeightMm: number;
  fits: boolean;
  rotated90: boolean;
}

function packShelfLayout(
  models: KeychainVectorModel[],
  maxRowWidthMm: number,
  spacing: number,
  rotated90: boolean,
  bedUsableMm: number,
): PackCandidate {
  const getDim = (m: KeychainVectorModel) => {
    const b = m.mechanicalPlan ? m.mechanicalPlan.bounds : m.bounds;
    return rotated90 ? { w: b.height, h: b.width } : { w: b.width, h: b.height };
  };

  interface ShelfRow {
    entries: Array<{ index: number; model: KeychainVectorModel; w: number; h: number }>;
    width: number;
    height: number;
  }

  const rows: ShelfRow[] = [];
  let current: ShelfRow = { entries: [], width: 0, height: 0 };

  for (let i = 0; i < models.length; i++) {
    const m = models[i];
    const { w, h } = getDim(m);
    const nextWidth = current.entries.length === 0 ? w : current.width + spacing + w;

    if (current.entries.length > 0 && nextWidth > maxRowWidthMm) {
      rows.push(current);
      current = { entries: [{ index: i, model: m, w, h }], width: w, height: h };
    } else {
      current.entries.push({ index: i, model: m, w, h });
      current.width = nextWidth;
      current.height = Math.max(current.height, h);
    }
  }
  if (current.entries.length > 0) rows.push(current);

  const totalWidthMm = rows.reduce((acc, r) => Math.max(acc, r.width), 0);
  const totalHeightMm =
    rows.reduce((acc, r) => acc + r.height, 0) + Math.max(0, rows.length - 1) * spacing;

  const placed: PlacedBatchItem[] = [];
  let cursorY = totalHeightMm / 2;

  for (const row of rows) {
    // Center each row horizontally on the A1 Mini build plate for balanced bed heating & looks
    let cursorX = -row.width / 2;
    const rowCenterY = cursorY - row.height / 2;
    for (const entry of row.entries) {
      placed.push({
        index: entry.index,
        model: entry.model,
        offsetX: cursorX + entry.w / 2,
        offsetY: rowCenterY,
        rotated90,
      });
      cursorX += entry.w + spacing;
    }
    cursorY -= row.height + spacing;
  }

  return {
    items: placed,
    totalWidthMm,
    totalHeightMm,
    fits: totalWidthMm <= bedUsableMm && totalHeightMm <= bedUsableMm,
    rotated90,
  };
}

function packFixedColumnsLayout(
  models: KeychainVectorModel[],
  cols: number,
  spacing: number,
  bedUsableMm: number,
): PackCandidate {
  const safeCols = Math.max(1, Math.min(6, Math.round(cols)));
  const rows = Math.ceil(models.length / safeCols);
  const colWidths = Array<number>(safeCols).fill(0);
  const rowHeights = Array<number>(rows).fill(0);

  models.forEach((m, idx) => {
    const r = Math.floor(idx / safeCols);
    const c = idx % safeCols;
    colWidths[c] = Math.max(colWidths[c], m.bounds.width);
    rowHeights[r] = Math.max(rowHeights[r], m.bounds.height);
  });

  const totalWidthMm =
    colWidths.reduce((acc, w) => acc + w, 0) + Math.max(0, safeCols - 1) * spacing;
  const totalHeightMm =
    rowHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, rows - 1) * spacing;

  const colCenters: number[] = [];
  let cx = -totalWidthMm / 2;
  for (let c = 0; c < safeCols; c++) {
    colCenters.push(cx + colWidths[c] / 2);
    cx += colWidths[c] + spacing;
  }
  const rowCenters: number[] = [];
  let cy = totalHeightMm / 2;
  for (let r = 0; r < rows; r++) {
    rowCenters.push(cy - rowHeights[r] / 2);
    cy -= rowHeights[r] + spacing;
  }

  const items: PlacedBatchItem[] = models.map((model, index) => ({
    index,
    model,
    offsetX: colCenters[index % safeCols],
    offsetY: rowCenters[Math.floor(index / safeCols)],
    rotated90: false,
  }));

  return {
    items,
    totalWidthMm,
    totalHeightMm,
    fits: totalWidthMm <= bedUsableMm && totalHeightMm <= bedUsableMm,
    rotated90: false,
  };
}

export function computeMaxPlateCapacity(
  itemWidthMm: number,
  itemHeightMm: number,
  spacingMm: number,
  bedUsableMm = 176,
): number {
  const w = Math.max(5, itemWidthMm);
  const h = Math.max(5, itemHeightMm);
  const s = Math.max(1, spacingMm);

  const cols0 = Math.max(0, Math.floor((bedUsableMm + s) / (w + s)));
  const rows0 = Math.max(0, Math.floor((bedUsableMm + s) / (h + s)));
  const cap0 = cols0 * rows0;

  const cols90 = Math.max(0, Math.floor((bedUsableMm + s) / (h + s)));
  const rows90 = Math.max(0, Math.floor((bedUsableMm + s) / (w + s)));
  const cap90 = cols90 * rows90;

  return Math.max(1, Math.min(24, Math.max(cap0, cap90)));
}

export function buildBatchModels(
  design: StudioDesignState,
  frontFont: opentype.Font,
  backFont: opentype.Font,
  spinnerNameFont: opentype.Font = frontFont,
  forExport = false,
): BatchLayoutResult {
  const names = parseBatchNames(design.namesText);
  const backTexts = parseBackTexts(design.backTextContent, names.length);

  const models = names.map((name, i) =>
    buildSingleKeychain(
      design,
      name,
      design.backTextEnabled ? backTexts[i] : '',
      frontFont,
      backFont,
      spinnerNameFont,
      forExport,
    ),
  );

  const spacing = Math.max(1.5, design.batchSpacing);
  const bedLimitMm = 180;
  const bedUsableMm = 176;

  // Estimate max capacity on the 180x180mm A1 Mini plate.
  // For 2-plate assemblies (MX Clicker: Plate 1 Housing, Plate 2 Keycaps), each plate packs independently!
  const hasTwoPlates = models.length > 0 && models.every((m) => !!m.mechanicalPlan?.plate1Bounds && !!m.mechanicalPlan?.plate2Bounds);
  let maxFitOnPlate: number;
  if (hasTwoPlates) {
    const p1W = models.reduce((acc, m) => acc + m.mechanicalPlan!.plate1Bounds!.width, 0) / models.length;
    const p1H = models.reduce((acc, m) => acc + m.mechanicalPlan!.plate1Bounds!.height, 0) / models.length;
    const p2W = models.reduce((acc, m) => acc + m.mechanicalPlan!.plate2Bounds!.width, 0) / models.length;
    const p2H = models.reduce((acc, m) => acc + m.mechanicalPlan!.plate2Bounds!.height, 0) / models.length;
    maxFitOnPlate = Math.min(
      computeMaxPlateCapacity(p1W, p1H, spacing, bedUsableMm),
      computeMaxPlateCapacity(p2W, p2H, spacing, bedUsableMm),
    );
  } else {
    const avgW =
      models.reduce((acc, m) => acc + (m.mechanicalPlan ? m.mechanicalPlan.printBounds.width : m.bounds.width), 0) /
      Math.max(1, models.length);
    const avgH =
      models.reduce((acc, m) => acc + (m.mechanicalPlan ? m.mechanicalPlan.printBounds.height : m.bounds.height), 0) /
      Math.max(1, models.length);
    maxFitOnPlate = computeMaxPlateCapacity(avgW, avgH, spacing, bedUsableMm);
  }

  let chosen: PackCandidate;

  if (!design.batchAutoPack || models.length === 1) {
    chosen = packFixedColumnsLayout(models, design.batchColumns, spacing, bedUsableMm);
  } else {
    // Test smart variable-width shelf packing across both 0° and 90° orientations and balanced target widths!
    const candidates: PackCandidate[] = [];
    const targetWidths = [bedUsableMm, bedUsableMm * 0.88, bedUsableMm * 0.72, bedUsableMm * 0.56];
    for (const rot of [false, true]) {
      for (const tw of targetWidths) {
        candidates.push(packShelfLayout(models, tw, spacing, rot, bedUsableMm));
      }
    }
    // Score candidates: strongly prefer fitsA1Mini, then prefer 0° if both fit equally well, then minimize bounding box!
    candidates.sort((a, b) => {
      if (a.fits !== b.fits) return a.fits ? -1 : 1;
      const maxA = Math.max(a.totalWidthMm, a.totalHeightMm);
      const maxB = Math.max(b.totalWidthMm, b.totalHeightMm);
      const areaA = a.totalWidthMm * a.totalHeightMm;
      const areaB = b.totalWidthMm * b.totalHeightMm;
      // Slight preference for unrotated (0°) when both comfortably fit within 6% of each other
      const scoreA = areaA + maxA * 18 + (a.rotated90 ? 180 : 0);
      const scoreB = areaB + maxB * 18 + (b.rotated90 ? 180 : 0);
      return scoreA - scoreB;
    });
    chosen = candidates[0];
  }

  return {
    items: chosen.items,
    totalWidthMm: chosen.totalWidthMm,
    totalHeightMm: chosen.totalHeightMm,
    fitsA1Mini: chosen.fits,
    bedLimitMm,
    maxFitOnPlate,
    usedRotation90: chosen.rotated90,
  };
}
