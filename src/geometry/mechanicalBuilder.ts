import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type opentype from 'opentype.js';
import {
  makeCircle,
  makeRoundedRect,
  type Point2D,
} from '../data/templates';
import type { StudioDesignState } from '../store/useStudioStore';
import {
  buildQrMatrixPaths,
  customSvgToPaths,
  diffPaths,
  ensureSingleConnectedSolid,
  fitTextPaths,
  fromPaths,
  getPathsBounds,
  iconToPaths,
  inflatePathsRound,
  intersectPaths,
  makeCapsule,
  pathsToRegions,
  scalePaths,
  textToPaths,
  toPaths,
  translatePaths,
  unionPaths,
  type Bounds2D,
  type PolygonRegion,
} from './vectorBuilder';

export interface MechanicalSlab {
  part: 'base' | 'frontText' | 'accent' | 'backText';
  regions: PolygonRegion[];
  zStart: number;
  depth: number;
  bevelMm?: number;
}

export interface TaperedKeycapSpec {
  cx: number;
  cy: number;
  zBottom: number;
  bottomWidth: number;
  bottomHeight: number;
  topWidth: number;
  topHeight: number;
  height: number;
  cornerRadius: number;
  /** True when laid face-down on Z=0 for support-free printing (zero floating MX stem!) */
  faceDown: boolean;
  stemSlotMm: number;
  legendRegions: PolygonRegion[];
}

export interface HousingChamferSpec {
  cx: number;
  cy: number;
  zBottom: number;
  height: number;
  outerW: number;
  outerH: number;
  outerR: number;
  botHoleW: number;
  botHoleH: number;
  topHoleW: number;
  topHoleH: number;
}

export interface MechanicalAssemblyPlan {
  slabs: MechanicalSlab[];
  taperedKeycaps: TaperedKeycapSpec[];
  housingChamfers: HousingChamferSpec[];
  /** Approximate 2D footprint bounds (in mm, centered at 0,0) for batch packing */
  bounds: Bounds2D;
  /** Flat print-on-bed footprint bounds (used when clicker exports flat vs assembled preview) */
  printBounds: Bounds2D;
  /** Optional Plate 1 (Base Housing) bounds when exported as a 2-plate Bambu Studio project */
  plate1Bounds?: Bounds2D;
  /** Optional Plate 2 (Face-Down Keycaps) bounds when exported as a 2-plate Bambu Studio project */
  plate2Bounds?: Bounds2D;
  baseAreaMm2: number;
  frontAreaMm2: number;
  accentAreaMm2: number;
  autoFitScale: number;
}

export interface MechanicalKeychainMeshes {
  base: THREE.BufferGeometry | null;
  frontText: THREE.BufferGeometry | null;
  accent: THREE.BufferGeometry | null;
  backText: THREE.BufferGeometry | null;
}

// ============================================================================
// Manifold Geometry Helpers (0 degenerate tris, 0 non-manifold edges, 0 reversed faces)
// ============================================================================

function normalizeGeo(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const attr of Object.keys(nonIndexed.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      nonIndexed.deleteAttribute(attr);
    }
  }
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function safeMergeGeos(geos: Array<THREE.BufferGeometry | null>): THREE.BufferGeometry | null {
  const valid = geos.filter((g): g is THREE.BufferGeometry => !!g && g.attributes.position.count > 0);
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0];
  const merged = mergeGeometries(valid, false);
  for (const g of valid) g.dispose();
  if (!merged) return null;
  merged.computeVertexNormals();
  return merged;
}

function buildShapeFromRegion(reg: PolygonRegion, cosA: number, sinA: number): THREE.Shape | null {
  if (reg.outer.length < 3) return null;
  const shape = new THREE.Shape();
  for (let i = 0; i < reg.outer.length; i++) {
    const p = reg.outer[i];
    const rx = p.x * cosA - p.y * sinA;
    const ry = p.x * sinA + p.y * cosA;
    if (i === 0) shape.moveTo(rx, ry);
    else shape.lineTo(rx, ry);
  }
  shape.closePath();

  for (const holePts of reg.holes) {
    if (holePts.length < 3) continue;
    const hole = new THREE.Path();
    for (let i = 0; i < holePts.length; i++) {
      const p = holePts[i];
      const rx = p.x * cosA - p.y * sinA;
      const ry = p.x * sinA + p.y * cosA;
      if (i === 0) hole.moveTo(rx, ry);
      else hole.lineTo(rx, ry);
    }
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

/**
 * Picks a rotation angle that avoids aligning any polygon edge horizontally.
 * Three.js's earcut casts strictly horizontal (-X) rays to bridge holes; if two holes
 * or a hole and an outer edge share a horizontal line, earcut's collinear filter can
 * drop bridge endpoints and leave boundary T-junctions on caps. Rotating to a non-edge
 * angle before extrusion and rotating the resulting mesh back eliminates this 100%.
 */
function pickNonParallelAngle(reg: PolygonRegion): number {
  const edgeAngles: number[] = [];
  const collect = (loop: Point2D[]) => {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx * dx + dy * dy < 1e-8) continue;
      let ang = Math.atan2(dy, dx) % Math.PI;
      if (ang < 0) ang += Math.PI;
      edgeAngles.push(ang);
    }
  };
  collect(reg.outer);
  for (const h of reg.holes) collect(h);

  const candidates = [0.41731, 0.56913, 0.71389, 0.96147, 1.18731, 1.33417, 0.21943];
  let bestAngle = candidates[0];
  let bestMinDist = -1;

  for (const cand of candidates) {
    // Rotating the polygon by +cand rotates an edge of angle `a` to `a + cand`.
    // It becomes horizontal when `(a + cand) mod PI == 0`, i.e., `a == (PI - cand) mod PI`.
    const badTarget = (Math.PI - cand) % Math.PI;
    let minDist = Math.PI;
    for (let i = 0; i < edgeAngles.length; i++) {
      let d = Math.abs(edgeAngles[i] - badTarget);
      if (d > Math.PI / 2) d = Math.PI - d;
      if (d < minDist) minDist = d;
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      bestAngle = cand;
    }
  }
  return bestAngle;
}

function extrudeFlatRegions(
  regions: PolygonRegion[],
  zStart: number,
  depth: number,
): THREE.BufferGeometry | null {
  if (regions.length === 0 || depth <= 0.02) return null;

  const noHoleShapes: THREE.Shape[] = [];
  const parts: Array<THREE.BufferGeometry | null> = [];

  for (const reg of regions) {
    if (reg.outer.length < 3) continue;
    if (reg.holes.length === 0) {
      const shape = buildShapeFromRegion(reg, 1, 0);
      if (shape) noHoleShapes.push(shape);
    } else {
      const theta = pickNonParallelAngle(reg);
      const shape = buildShapeFromRegion(reg, Math.cos(theta), Math.sin(theta));
      if (!shape) continue;
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
        curveSegments: 8,
      });
      geo.rotateZ(-theta);
      geo.translate(0, 0, zStart);
      parts.push(normalizeGeo(geo));
      geo.dispose();
    }
  }

  if (noHoleShapes.length > 0) {
    const geo = new THREE.ExtrudeGeometry(noHoleShapes, {
      depth,
      bevelEnabled: false,
      curveSegments: 8,
    });
    geo.translate(0, 0, zStart);
    parts.push(normalizeGeo(geo));
    geo.dispose();
  }

  return safeMergeGeos(parts);
}

/**
 * 100% manifold flat-bottomed extrusion with optional top-only chamfer (NEVER clamps or collapses bevel vertices!).
 */
export function extrudeSlabRegions(
  regions: PolygonRegion[],
  zStart: number,
  depth: number,
  topBevelMm = 0,
): THREE.BufferGeometry | null {
  if (regions.length === 0 || depth <= 0.02) return null;

  const bevel = Math.min(topBevelMm, 0.24);
  const useTopChamfer = bevel >= 0.08 && depth >= bevel * 2.2 + 0.25;

  if (!useTopChamfer) {
    return extrudeFlatRegions(regions, zStart, depth);
  }

  const rawPaths = toPaths(regions.flatMap((r) => [r.outer, ...r.holes]));
  const insetPaths = inflatePathsRound(rawPaths, -bevel * 0.72, 0.025);
  const insetRegions = pathsToRegions(insetPaths);

  if (insetRegions.length === 0) {
    return extrudeFlatRegions(regions, zStart, depth);
  }

  const bodyH = depth - bevel;
  const lower = extrudeFlatRegions(regions, zStart, bodyH);
  const upper = extrudeFlatRegions(insetRegions, zStart + bodyH - 0.03, bevel + 0.03);

  return safeMergeGeos([lower, upper]);
}

/** Deduplicate consecutive identical vertices so lofted shells never create zero-length edges */
function dedupeLoop(pts: Point2D[]): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-4) {
      out.push(p);
    }
  }
  while (out.length > 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= 1e-4) {
    out.pop();
  }
  return out;
}

/**
 * Generates an exact N-point CCW rounded rectangle with ZERO duplicate vertices (ideal for watertight lofts!).
 */
function makeCleanRoundedRectLoop(
  w: number,
  h: number,
  r: number,
  cx: number,
  cy: number,
  arcSteps = 8,
): Point2D[] {
  const rad = Math.max(0.15, Math.min(r, w / 2 - 0.08, h / 2 - 0.08));
  const hw = w / 2;
  const hh = h / 2;
  const corners = [
    { x: cx + hw - rad, y: cy + hh - rad, start: 0, end: Math.PI / 2 },
    { x: cx - hw + rad, y: cy + hh - rad, start: Math.PI / 2, end: Math.PI },
    { x: cx - hw + rad, y: cy - hh + rad, start: Math.PI, end: (3 * Math.PI) / 2 },
    { x: cx + hw - rad, y: cy - hh + rad, start: (3 * Math.PI) / 2, end: Math.PI * 2 },
  ];
  const pts: Point2D[] = [];
  for (const c of corners) {
    for (let i = 0; i <= arcSteps; i++) {
      const a = c.start + ((c.end - c.start) * i) / arcSteps;
      pts.push({ x: c.x + Math.cos(a) * rad, y: c.y + Math.sin(a) * rad });
    }
  }
  return dedupeLoop(pts);
}

/**
 * Builds a 100% watertight, strictly manifold hollow frustum (0 boundary edges, 0 non-manifold edges, positive volume).
 * All 4 input loops MUST have identical length and CCW orientation when viewed from +Z.
 */
function buildWatertightHollowLoft(
  outBot: Point2D[],
  outTop: Point2D[],
  inBot: Point2D[],
  inTop: Point2D[],
  zBottom: number,
  zTop: number,
): THREE.BufferGeometry {
  const n = outBot.length;
  const positions: number[] = [];

  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cxp: number,
    cyp: number,
    czp: number,
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cxp, cyp, czp);
  };

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;

    const ob0 = outBot[i];
    const ob1 = outBot[j];
    const ot0 = outTop[i];
    const ot1 = outTop[j];
    const ib0 = inBot[i];
    const ib1 = inBot[j];
    const it0 = inTop[i];
    const it1 = inTop[j];

    // 1. Outer sloped wall (outward normal)
    pushTri(ob0.x, ob0.y, zBottom, ob1.x, ob1.y, zBottom, ot1.x, ot1.y, zTop);
    pushTri(ob0.x, ob0.y, zBottom, ot1.x, ot1.y, zTop, ot0.x, ot0.y, zTop);

    // 2. Inner cavity sloped wall (inward normal toward cavity center)
    pushTri(ib0.x, ib0.y, zBottom, it1.x, it1.y, zTop, ib1.x, ib1.y, zBottom);
    pushTri(ib0.x, ib0.y, zBottom, it0.x, it0.y, zTop, it1.x, it1.y, zTop);

    // 3. Bottom annular rim (downward -Z normal, exact twin half-edges with walls)
    pushTri(ob0.x, ob0.y, zBottom, ib0.x, ib0.y, zBottom, ib1.x, ib1.y, zBottom);
    pushTri(ob0.x, ob0.y, zBottom, ib1.x, ib1.y, zBottom, ob1.x, ob1.y, zBottom);

    // 4. Top annular rim (upward +Z normal, exact twin half-edges with walls)
    pushTri(ot0.x, ot0.y, zTop, ot1.x, ot1.y, zTop, it1.x, it1.y, zTop);
    pushTri(ot0.x, ot0.y, zTop, it1.x, it1.y, zTop, it0.x, it0.y, zTop);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an authentic, 100% manifold, smooth-walled tapered 3D mechanical MX keycap.
 * - When faceDown === true (Flat Print View & 3MF/STL export):
 *   Top face + flush legend sit FLAT on Z = 0, walls flare smoothly outward at ~14.3° up to Z = 8.2 mm,
 *   and the Cherry MX cross-stem (+) grows STRAIGHT UPWARD from the solid roof (ZERO floating regions, ZERO supports!).
 * - When faceDown === false (Assembled 3D Preview):
 *   Keycap renders right-side-up seated inside the mechanical switch housing bezel.
 */
function buildTaperedMxKeycapGeometry(spec: TaperedKeycapSpec): THREE.BufferGeometry | null {
  const parts: Array<THREE.BufferGeometry | null> = [];
  const wall = 1.45;
  const roofThickness = 1.6;
  const legendRecess = 0.65;
  const cavityH = Math.max(2.5, spec.height - roofThickness);
  const arcSteps = 8;

  const topFacePoly = toPaths([
    makeCleanRoundedRectLoop(
      spec.topWidth,
      spec.topHeight,
      Math.max(1.4, spec.cornerRadius * 0.85),
      spec.cx,
      spec.cy,
      arcSteps,
    ),
  ]);
  const legendPaths = toPaths(spec.legendRegions.flatMap((r) => [r.outer, ...r.holes]));
  const faceWithLegendCut = legendPaths.length > 0 ? diffPaths(topFacePoly, legendPaths) : topFacePoly;

  // MX Cross-Stem (+) profile with user-tunable slot width
  const slotW = Math.max(1.1, Math.min(1.6, spec.stemSlotMm));
  const stemOuter = toPaths([makeCircle(spec.cx, spec.cy, 2.75, 28)]);
  const stemCrossH = makeRoundedRect(4.18, slotW, 0.12, spec.cx, spec.cy, 3);
  const stemCrossV = makeRoundedRect(slotW, 4.18, 0.12, spec.cx, spec.cy, 3);
  const mxStem = diffPaths(stemOuter, unionPaths(toPaths([stemCrossH]), toPaths([stemCrossV])));

  if (spec.faceDown) {
    // ---- FACE-DOWN PRINT ORIENTATION (Zero floating regions, zero supports, textured PEI top!) ----
    // 1. Face layer surrounding the flush legend (Z = 0 .. legendRecess) — zero bevel for crisp flat PEI surface!
    parts.push(
      extrudeSlabRegions(pathsToRegions(faceWithLegendCut), spec.zBottom, legendRecess, 0),
    );
    // 2. Solid backing roof above legend (Z = legendRecess - 0.02 .. roofThickness)
    parts.push(
      extrudeSlabRegions(
        pathsToRegions(topFacePoly),
        spec.zBottom + legendRecess - 0.02,
        roofThickness - legendRecess + 0.02,
        0,
      ),
    );
    // 3. Smooth tapered hollow skirt flaring UPWARD from narrow top (Z = roofThickness) to wide skirt (Z = height)
    const outBot = makeCleanRoundedRectLoop(
      spec.topWidth,
      spec.topHeight,
      Math.max(1.2, spec.cornerRadius * 0.85),
      spec.cx,
      spec.cy,
      arcSteps,
    );
    const outTop = makeCleanRoundedRectLoop(
      spec.bottomWidth,
      spec.bottomHeight,
      spec.cornerRadius,
      spec.cx,
      spec.cy,
      arcSteps,
    );
    const inBot = makeCleanRoundedRectLoop(
      Math.max(4, spec.topWidth - wall * 2),
      Math.max(4, spec.topHeight - wall * 2),
      Math.max(0.7, spec.cornerRadius * 0.85 - wall * 0.55),
      spec.cx,
      spec.cy,
      arcSteps,
    );
    const inTop = makeCleanRoundedRectLoop(
      Math.max(4, spec.bottomWidth - wall * 2),
      Math.max(4, spec.bottomHeight - wall * 2),
      Math.max(0.7, spec.cornerRadius - wall * 0.55),
      spec.cx,
      spec.cy,
      arcSteps,
    );
    parts.push(
      buildWatertightHollowLoft(
        outBot,
        outTop,
        inBot,
        inTop,
        spec.zBottom + roofThickness - 0.04,
        spec.zBottom + spec.height,
      ),
    );
    // 4. Cherry MX Cross-Stem (+) growing STRAIGHT UPWARD from the solid roof (100% bed-supported!)
    parts.push(
      extrudeSlabRegions(
        pathsToRegions(mxStem),
        spec.zBottom + roofThickness - 0.04,
        Math.max(2.0, cavityH - 0.55),
        0,
      ),
    );
  } else {
    // ---- UPRIGHT ASSEMBLED 3D PREVIEW ORIENTATION ----
    const outBot = makeCleanRoundedRectLoop(
      spec.bottomWidth,
      spec.bottomHeight,
      spec.cornerRadius,
      spec.cx,
      spec.cy,
      arcSteps,
    );
    const outTop = makeCleanRoundedRectLoop(
      spec.topWidth,
      spec.topHeight,
      Math.max(1.2, spec.cornerRadius * 0.85),
      spec.cx,
      spec.cy,
      arcSteps,
    );
    const inBot = makeCleanRoundedRectLoop(
      Math.max(4, spec.bottomWidth - wall * 2),
      Math.max(4, spec.bottomHeight - wall * 2),
      Math.max(0.7, spec.cornerRadius - wall * 0.55),
      spec.cx,
      spec.cy,
      arcSteps,
    );
    const inTop = makeCleanRoundedRectLoop(
      Math.max(4, spec.topWidth - wall * 2),
      Math.max(4, spec.topHeight - wall * 2),
      Math.max(0.7, spec.cornerRadius * 0.85 - wall * 0.55),
      spec.cx,
      spec.cy,
      arcSteps,
    );
    parts.push(
      buildWatertightHollowLoft(
        outBot,
        outTop,
        inBot,
        inTop,
        spec.zBottom,
        spec.zBottom + cavityH + 0.04,
      ),
    );
    parts.push(
      extrudeSlabRegions(
        pathsToRegions(topFacePoly),
        spec.zBottom + cavityH - 0.04,
        roofThickness - legendRecess + 0.06,
        0,
      ),
    );
    parts.push(
      extrudeSlabRegions(
        pathsToRegions(faceWithLegendCut),
        spec.zBottom + spec.height - legendRecess,
        legendRecess,
        0,
      ),
    );
    parts.push(
      extrudeSlabRegions(
        pathsToRegions(mxStem),
        spec.zBottom + 0.6,
        Math.max(2.0, cavityH - 0.55),
        0,
      ),
    );
  }

  return safeMergeGeos(parts);
}

/**
 * Builds a 45° chamfered inner switch-plate transition ring inside each MX housing well
 * so there is ZERO unsupported 90° horizontal overhang where the 16.2 mm cavity narrows to the 14.0 mm MX cutout!
 */
function buildHousingChamferGeometry(spec: HousingChamferSpec): THREE.BufferGeometry {
  const arcSteps = 6;
  const outBot = makeCleanRoundedRectLoop(spec.outerW, spec.outerH, spec.outerR, spec.cx, spec.cy, arcSteps);
  const outTop = makeCleanRoundedRectLoop(spec.outerW, spec.outerH, spec.outerR, spec.cx, spec.cy, arcSteps);
  const inBot = makeCleanRoundedRectLoop(spec.botHoleW, spec.botHoleH, 0.8, spec.cx, spec.cy, arcSteps);
  const inTop = makeCleanRoundedRectLoop(spec.topHoleW, spec.topHoleH, 0.3, spec.cx, spec.cy, arcSteps);
  return buildWatertightHollowLoft(
    outBot,
    outTop,
    inBot,
    inTop,
    spec.zBottom,
    spec.zBottom + spec.height,
  );
}

// ============================================================================
// 1. TRUE MECHANICAL KEYBOARD MX CLICKER (Keys in a Row + Picture Clicker)
// ============================================================================

function parseClickerKeyLabels(rawName: string): string[] {
  const cleaned = rawName.trim() || 'MIA';
  if (/[\s/;]+/.test(cleaned)) {
    const parts = cleaned
      .split(/[\s/;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.slice(0, 6);
  }
  const chars = Array.from(cleaned.replace(/\s+/g, ''));
  return chars.slice(0, 6);
}

function attachClickerEyelet(
  outerPath: ReturnType<typeof toPaths>,
  design: StudioDesignState,
): ReturnType<typeof toPaths> {
  if (!design.keyringEnabled) return outerPath;
  const b = getPathsBounds(outerPath);
  const innerR = Math.max(1.2, design.keyringHoleMm / 2);
  const wall = Math.max(1.6, design.keyringWallMm);
  const outerR = innerR + wall;

  let ex = b.minX - innerR - wall * 0.35;
  let ey = b.cy;
  let nx = b.minX + 2.5;
  let ny = b.cy;

  if (design.keyringSide === 'right') {
    ex = b.maxX + innerR + wall * 0.35;
    nx = b.maxX - 2.5;
  } else if (design.keyringSide === 'top') {
    ex = b.cx;
    ey = b.maxY + innerR + wall * 0.35;
    nx = b.cx;
    ny = b.maxY - 2.5;
  } else if (design.keyringSide === 'bottom') {
    ex = b.cx;
    ey = b.minY - innerR - wall * 0.35;
    nx = b.cx;
    ny = b.minY + 2.5;
  }

  const ring = makeCircle(ex, ey, outerR, 40);
  const bridge = makeCapsule({ x: ex, y: ey }, { x: nx, y: ny }, Math.max(wall * 1.1, outerR * 0.65), 10);
  const hole = makeCircle(ex, ey, innerR, 32);
  return diffPaths(unionPaths(outerPath, toPaths([ring, bridge])), toPaths([hole]));
}

/**
 * Builds flush bed-side back text paths clipped safely inside a target bottom zone.
 */
function buildMechanicalBackTextPaths(
  design: StudioDesignState,
  backText: string,
  backFont: opentype.Font,
  safeZonePaths: ReturnType<typeof toPaths>,
  centerX: number,
  centerY: number,
): ReturnType<typeof toPaths> {
  if (!design.backTextEnabled) return [];
  const insetZone = inflatePathsRound(safeZonePaths, -1.0, 0.025);
  const targetZone = insetZone.length > 0 ? insetZone : safeZonePaths;
  const zb = getPathsBounds(targetZone);

  if (design.backMode === 'qr') {
    const maxQr = Math.max(8, Math.min(zb.width, zb.height) - 1.4);
    const qrSize = Math.min(Math.max(10, design.backQrSizeMm || 16), maxQr);
    const rawQr = buildQrMatrixPaths(design.backQrUrl || design.qrUrl, qrSize);
    if (rawQr.length === 0) return [];
    const sx = design.backMirrorX ? 1 : -1;
    const sy = design.backMirrorY ? -1 : 1;
    let transformed = scalePaths(rawQr, sx, sy);
    transformed = translatePaths(
      transformed,
      centerX + design.backOffsetX,
      centerY + design.backOffsetY,
    );
    return intersectPaths(transformed, targetZone);
  }

  if (!backText.trim()) return [];
  const rawBack = textToPaths(backFont, backText.trim(), design.backTextSize);
  if (rawBack.length === 0) return [];
  const sx = design.backMirrorX ? 1 : -1;
  const sy = design.backMirrorY ? -1 : 1;
  let transformed = scalePaths(rawBack, sx, sy);
  const tb = getPathsBounds(transformed);
  transformed = translatePaths(
    transformed,
    centerX - tb.cx + design.backOffsetX,
    centerY - tb.cy + design.backOffsetY,
  );
  return intersectPaths(transformed, targetZone);
}

export function buildClickerMechanical(
  design: StudioDesignState,
  name: string,
  backText: string,
  frontFont: opentype.Font,
  backFont: opentype.Font,
  forExport: boolean,
): MechanicalAssemblyPlan {
  const slabs: MechanicalSlab[] = [];
  const taperedKeycaps: TaperedKeycapSpec[] = [];
  const housingChamfers: HousingChamferSpec[] = [];
  const printFlat = forExport || design.clickerPrintFlat;

  const PITCH = 19.05;
  const socketMm = Math.max(13.5, Math.min(14.6, design.mxSocketSizeMm));
  const stemSlotMm = Math.max(1.1, Math.min(1.6, design.mxStemSlotMm));
  const hasBackInput =
    design.backTextEnabled && (design.backMode === 'qr' || backText.trim().length > 0);
  const backD = hasBackInput ? Math.min(Math.max(0.4, design.backTextDepth), 1.0) : 0;
  const FLOOR_H = Math.max(1.4, backD + 0.8);
  const PIN_PIT_TOP_Z = FLOOR_H + 3.4; // 3.4 mm deep pin/center-peg relief pit
  const FLANGE_SHELF_Z = PIN_PIT_TOP_Z + 5.0; // 5.0 mm deep MX switch body socket
  const BEZEL_TOP_Z = FLANGE_SHELF_Z + 4.2;
  const previewBackEps = forExport ? 0 : 0.025;

  if (design.clickerMode === 'row') {
    const keys = parseClickerKeyLabels(name);
    const numKeys = Math.max(1, keys.length);

    const caseW = numKeys * PITCH + 5.6;
    const caseH = 24.4;
    const outerWall = toPaths([makeRoundedRect(caseW, caseH, 4.0, 0, 0, 10)]);
    const outerWithEyelet = attachClickerEyelet(outerWall, design);
    const caseBounds = getPathsBounds(outerWithEyelet);
    const shiftX = -caseBounds.cx;
    const shiftY = -caseBounds.cy;

    const centeredOuter = translatePaths(outerWall, shiftX, shiftY);
    const centeredOuterEyelet = translatePaths(outerWithEyelet, shiftX, shiftY);

    const keyCentersX: number[] = [];
    const pinReliefPits: Point2D[][] = [];
    const mxSwitchWells: Point2D[][] = [];

    for (let i = 0; i < numKeys; i++) {
      const kx = (i - (numKeys - 1) / 2) * PITCH + shiftX;
      keyCentersX.push(kx);
      pinReliefPits.push(makeRoundedRect(11.2, 11.2, 1.0, kx, shiftY, 4));
      mxSwitchWells.push(makeRoundedRect(socketMm, socketMm, 0.35, kx, shiftY, 3));
    }

    // Optional Flush Bed-Side Back Text inlaid right into the solid bottom floor of the housing!
    const backPaths = buildMechanicalBackTextPaths(
      design,
      backText,
      backFont,
      centeredOuter,
      shiftX,
      shiftY,
    );

    if (backPaths.length > 0 && backD > 0) {
      // Bottom floor collar surrounding flush back text (Z = 0 .. backD)
      slabs.push({
        part: 'base',
        regions: pathsToRegions(diffPaths(centeredOuterEyelet, backPaths)),
        zStart: 0,
        depth: backD,
      });
      // Solid floor roof sealing above back text (Z = backD - 0.02 .. FLOOR_H)
      slabs.push({
        part: 'base',
        regions: pathsToRegions(centeredOuterEyelet),
        zStart: backD - 0.02,
        depth: FLOOR_H - backD + 0.02,
      });
      // Flush bed-side Back Text inlay (Z = 0 .. backD)
      slabs.push({
        part: 'backText',
        regions: pathsToRegions(backPaths),
        zStart: -previewBackEps,
        depth: backD + previewBackEps,
      });
    } else {
      // 1. SOLID CLOSED BOTTOM FLOOR + fused keyring eyelet (Z = 0.0 .. FLOOR_H)
      slabs.push({
        part: 'base',
        regions: pathsToRegions(centeredOuterEyelet),
        zStart: 0,
        depth: FLOOR_H,
      });
    }

    // 2. Pin-relief pit & internal MX switch-body support ledges + eyelet wall
    slabs.push({
      part: 'base',
      regions: pathsToRegions(diffPaths(centeredOuterEyelet, toPaths(pinReliefPits))),
      zStart: FLOOR_H - 0.02,
      depth: PIN_PIT_TOP_Z - FLOOR_H + 0.02,
    });

    // 3. Precision MX switch socket walls (flange rests solidly on Z = FLANGE_SHELF_Z)
    slabs.push({
      part: 'base',
      regions: pathsToRegions(diffPaths(centeredOuter, toPaths(mxSwitchWells))),
      zStart: PIN_PIT_TOP_Z - 0.02,
      depth: FLANGE_SHELF_Z - PIN_PIT_TOP_Z + 0.02,
    });

    // 4. Outer protective bezel collar rim around the keycaps
    const bezelInner = toPaths([
      makeRoundedRect(numKeys * PITCH + 0.6, 19.6, 2.2, shiftX, shiftY, 8),
    ]);
    slabs.push({
      part: 'base',
      regions: pathsToRegions(diffPaths(centeredOuter, bezelInner)),
      zStart: FLANGE_SHELF_Z - 0.02,
      depth: BEZEL_TOP_Z - FLANGE_SHELF_Z + 0.02,
      bevelMm: design.bevelEnabled ? 0.22 : 0,
    });

    // 5. Smooth-Walled Tapered 3D MX Keycaps + Multi-Color Legends!
    const capH = 8.2;
    const capYOffset = printFlat ? -(caseH / 2 + 14.5) : 0;
    const capZBottom = printFlat ? 0 : FLANGE_SHELF_Z + 1.0;

    let minX = getPathsBounds(centeredOuterEyelet).minX;
    let maxX = getPathsBounds(centeredOuterEyelet).maxX;
    let minY = getPathsBounds(centeredOuterEyelet).minY;
    let maxY = getPathsBounds(centeredOuterEyelet).maxY;

    let minAuto = 1.0;
    for (let i = 0; i < numKeys; i++) {
      const kx = keyCentersX[i];
      const ky = shiftY + capYOffset;
      const label = keys[i];

      const fit = fitTextPaths(frontFont, label, label.length === 1 ? 10.2 : 6.8, 10.6, 9.6);
      minAuto = Math.min(minAuto, fit.scaleRatio);
      const orientedLegend = printFlat ? scalePaths(fit.paths, -1, 1) : fit.paths;
      const placedLegend = translatePaths(orientedLegend, kx, ky);
      const legendRegions = pathsToRegions(placedLegend);

      taperedKeycaps.push({
        cx: kx,
        cy: ky,
        zBottom: capZBottom,
        bottomWidth: 18.0,
        bottomHeight: 18.0,
        topWidth: 13.8,
        topHeight: 13.8,
        height: capH,
        cornerRadius: 2.0,
        faceDown: printFlat,
        stemSlotMm,
        legendRegions,
      });

      if (legendRegions.length > 0) {
        if (printFlat) {
          slabs.push({
            part: 'frontText',
            regions: legendRegions,
            zStart: 0,
            depth: 0.65,
          });
        } else {
          slabs.push({
            part: 'frontText',
            regions: legendRegions,
            zStart: capZBottom + capH - 0.65,
            depth: 0.72,
          });
        }
      }

      minX = Math.min(minX, kx - 9.2);
      maxX = Math.max(maxX, kx + 9.2);
      minY = Math.min(minY, ky - 9.2);
      maxY = Math.max(maxY, ky + 9.2);
    }

    const assembledBounds = getPathsBounds(centeredOuterEyelet);
    const keycapMinX = keyCentersX[0] - 9.0;
    const keycapMaxX = keyCentersX[numKeys - 1] + 9.0;
    const keycapMinY = shiftY + capYOffset - 9.0;
    const keycapMaxY = shiftY + capYOffset + 9.0;
    const keycapBounds: Bounds2D = {
      minX: keycapMinX,
      maxX: keycapMaxX,
      minY: keycapMinY,
      maxY: keycapMaxY,
      width: keycapMaxX - keycapMinX,
      height: keycapMaxY - keycapMinY,
      cx: (keycapMinX + keycapMaxX) / 2,
      cy: (keycapMinY + keycapMaxY) / 2,
    };
    const fullPrintBounds: Bounds2D = {
      minX,
      maxX,
      minY: Math.min(assembledBounds.minY, shiftY - caseH / 2 - 23.8),
      maxY: assembledBounds.maxY,
      width: maxX - minX,
      height: assembledBounds.maxY - Math.min(assembledBounds.minY, shiftY - caseH / 2 - 23.8),
      cx: (minX + maxX) / 2,
      cy: (assembledBounds.maxY + Math.min(assembledBounds.minY, shiftY - caseH / 2 - 23.8)) / 2,
    };

    return {
      slabs,
      taperedKeycaps,
      housingChamfers,
      bounds: printFlat ? fullPrintBounds : assembledBounds,
      printBounds: fullPrintBounds,
      plate1Bounds: assembledBounds,
      plate2Bounds: keycapBounds,
      baseAreaMm2: caseW * caseH * 0.72,
      frontAreaMm2: numKeys * 35,
      accentAreaMm2: numKeys * 220,
      autoFitScale: minAuto,
    };
  }

  // ---- Mode B: Picture / Shape Clicker (Closed-Bottom MX Housing + Face-Down Shaped Keycap!) ----
  const shapeIcon = design.clickerPictureIcon === 'none' ? 'heart' : design.clickerPictureIcon;
  const rawIcon =
    design.customSvg && design.customSvg.content
      ? customSvgToPaths(design.customSvg.content, 20.5)
      : iconToPaths(shapeIcon, 20.5);
  const iconClean = ensureSingleConnectedSolid(
    rawIcon.length > 0 ? rawIcon : iconToPaths('heart', 20.5),
    1.8,
  );
  const iconB = getPathsBounds(iconClean);
  const iconCentered = translatePaths(iconClean, -iconB.cx, -iconB.cy);

  const capOuter = inflatePathsRound(iconCentered, 1.8, 0.025);
  const bezelOpening = inflatePathsRound(capOuter, 0.55, 0.025);
  const housingOuter = unionPaths(
    inflatePathsRound(capOuter, 2.8, 0.025),
    toPaths([makeRoundedRect(21.5, 21.5, 4.0, 0, 0, 8)]),
  );
  const housingEyelet = attachClickerEyelet(housingOuter, design);
  const hb = getPathsBounds(housingEyelet);
  const sx = -hb.cx;
  const sy = -hb.cy;

  const cHousing = translatePaths(housingOuter, sx, sy);
  const cHousingEyelet = translatePaths(housingEyelet, sx, sy);
  const cBezelOpen = translatePaths(bezelOpening, sx, sy);

  const pinReliefPit = toPaths([makeRoundedRect(11.2, 11.2, 1.0, sx, sy, 4)]);
  const mxSwitchWell = toPaths([makeRoundedRect(socketMm, socketMm, 0.35, sx, sy, 3)]);

  const backPaths = buildMechanicalBackTextPaths(design, backText, backFont, cHousing, sx, sy);
  if (backPaths.length > 0 && backD > 0) {
    slabs.push({
      part: 'base',
      regions: pathsToRegions(diffPaths(cHousingEyelet, backPaths)),
      zStart: 0,
      depth: backD,
    });
    slabs.push({
      part: 'base',
      regions: pathsToRegions(cHousingEyelet),
      zStart: backD - 0.02,
      depth: FLOOR_H - backD + 0.02,
    });
    slabs.push({
      part: 'backText',
      regions: pathsToRegions(backPaths),
      zStart: -previewBackEps,
      depth: backD + previewBackEps,
    });
  } else {
    slabs.push({
      part: 'base',
      regions: pathsToRegions(cHousingEyelet),
      zStart: 0,
      depth: FLOOR_H,
    });
  }

  slabs.push({
    part: 'base',
    regions: pathsToRegions(diffPaths(cHousingEyelet, pinReliefPit)),
    zStart: FLOOR_H - 0.02,
    depth: PIN_PIT_TOP_Z - FLOOR_H + 0.02,
  });
  slabs.push({
    part: 'base',
    regions: pathsToRegions(diffPaths(cHousing, mxSwitchWell)),
    zStart: PIN_PIT_TOP_Z - 0.02,
    depth: FLANGE_SHELF_Z - PIN_PIT_TOP_Z + 0.02,
  });
  slabs.push({
    part: 'base',
    regions: pathsToRegions(diffPaths(cHousing, cBezelOpen)),
    zStart: FLANGE_SHELF_Z - 0.02,
    depth: BEZEL_TOP_Z - FLANGE_SHELF_Z + 0.02,
    bevelMm: design.bevelEnabled ? 0.22 : 0,
  });

  const capH = 7.4;
  const capShiftX = sx + (printFlat ? hb.width / 2 + 16 : 0);
  const capShiftY = sy;
  const capZ0 = printFlat ? 0 : FLANGE_SHELF_Z + 1.0;

  const orientedOuter = printFlat ? scalePaths(capOuter, -1, 1) : capOuter;
  const orientedIcon = printFlat ? scalePaths(iconCentered, -1, 1) : iconCentered;
  const placedCapOuter = translatePaths(orientedOuter, capShiftX, capShiftY);
  const placedCapHollow = diffPaths(
    placedCapOuter,
    toPaths([makeRoundedRect(14.4, 14.4, 2.0, capShiftX, capShiftY, 6)]),
  );
  const placedIcon = translatePaths(orientedIcon, capShiftX, capShiftY);
  const capTopRim = diffPaths(placedCapOuter, placedIcon);

  const stemOut = toPaths([makeCircle(capShiftX, capShiftY, 2.75, 28)]);
  const stemX = unionPaths(
    toPaths([makeRoundedRect(4.18, stemSlotMm, 0.12, capShiftX, capShiftY, 3)]),
    toPaths([makeRoundedRect(stemSlotMm, 4.18, 0.12, capShiftX, capShiftY, 3)]),
  );
  const mxStemRegions = pathsToRegions(diffPaths(stemOut, stemX));

  if (printFlat) {
    slabs.push({ part: 'accent', regions: pathsToRegions(capTopRim), zStart: 0, depth: 0.65 });
    slabs.push({ part: 'frontText', regions: pathsToRegions(placedIcon), zStart: 0, depth: 0.65 });
    slabs.push({ part: 'accent', regions: pathsToRegions(placedCapOuter), zStart: 0.63, depth: 0.97 });
    slabs.push({ part: 'accent', regions: pathsToRegions(placedCapHollow), zStart: 1.56, depth: capH - 1.56 });
    slabs.push({ part: 'accent', regions: mxStemRegions, zStart: 1.56, depth: capH - 2.1 });
  } else {
    slabs.push({ part: 'accent', regions: pathsToRegions(placedCapHollow), zStart: capZ0, depth: capH - 1.5 });
    slabs.push({ part: 'accent', regions: pathsToRegions(placedCapOuter), zStart: capZ0 + capH - 1.55, depth: 0.95 });
    slabs.push({ part: 'accent', regions: pathsToRegions(capTopRim), zStart: capZ0 + capH - 0.65, depth: 0.65 });
    slabs.push({ part: 'accent', regions: mxStemRegions, zStart: capZ0 + 0.5, depth: capH - 2.0 });
    slabs.push({ part: 'frontText', regions: pathsToRegions(placedIcon), zStart: capZ0 + capH - 0.65, depth: 0.72 });
  }

  const assembledBounds = getPathsBounds(cHousingEyelet);
  const capBounds = getPathsBounds(placedCapOuter);
  const printBounds: Bounds2D = {
    minX: Math.min(assembledBounds.minX, capBounds.minX),
    maxX: Math.max(assembledBounds.maxX, capBounds.maxX),
    minY: Math.min(assembledBounds.minY, capBounds.minY),
    maxY: Math.max(assembledBounds.maxY, capBounds.maxY),
    width: Math.max(assembledBounds.maxX, capBounds.maxX) - Math.min(assembledBounds.minX, capBounds.minX),
    height: Math.max(assembledBounds.maxY, capBounds.maxY) - Math.min(assembledBounds.minY, capBounds.minY),
    cx: (Math.min(assembledBounds.minX, capBounds.minX) + Math.max(assembledBounds.maxX, capBounds.maxX)) / 2,
    cy: (Math.min(assembledBounds.minY, capBounds.minY) + Math.max(assembledBounds.maxY, capBounds.maxY)) / 2,
  };

  return {
    slabs,
    taperedKeycaps,
    housingChamfers,
    bounds: printFlat ? printBounds : assembledBounds,
    printBounds,
    plate1Bounds: assembledBounds,
    plate2Bounds: capBounds,
    baseAreaMm2: 520,
    frontAreaMm2: 260,
    accentAreaMm2: 320,
    autoFitScale: 1.0,
  };
}

// ============================================================================
// 2. TRUE PRINT-IN-PLACE COIN / GIMBAL FIDGET SPINNER (Supports Double-Sided Back Text!)
// ============================================================================

export function buildSpinnerMechanical(
  design: StudioDesignState,
  name: string,
  backText: string,
  frontFont: opentype.Font,
  scriptFont: opentype.Font,
  backFont: opentype.Font,
  forExport: boolean,
): MechanicalAssemblyPlan {
  const slabs: MechanicalSlab[] = [];
  const H = Math.max(4.6, design.baseThickness);
  const R_OUT = 23.0;
  const R_IN = 18.2;
  const CLEARANCE = Math.max(0.35, Math.min(0.85, design.spinnerGapMm));
  const R_DISC = R_IN - CLEARANCE;
  const previewBackEps = forExport ? 0 : 0.025;

  const ringOuter = toPaths([makeCircle(0, 0, R_OUT, 72)]);
  const ringInner = toPaths([makeCircle(0, 0, R_IN, 64)]);
  let outerFrame = diffPaths(ringOuter, ringInner);

  if (design.keyringEnabled) {
    const innerR = Math.max(1.2, design.keyringHoleMm / 2);
    const wall = Math.max(1.6, design.keyringWallMm);
    const outerR = innerR + wall;
    const dist = R_OUT + innerR + wall * 0.35;
    const dir =
      design.keyringSide === 'left'
        ? { x: -1, y: 0 }
        : design.keyringSide === 'right'
          ? { x: 1, y: 0 }
          : design.keyringSide === 'bottom'
            ? { x: 0, y: -1 }
            : { x: 0, y: 1 };
    const ex = dir.x * dist;
    const ey = dir.y * dist;
    const ring = makeCircle(ex, ey, outerR, 44);
    const bridge = makeCapsule(
      { x: ex, y: ey },
      { x: dir.x * (R_OUT - 2.2), y: dir.y * (R_OUT - 2.2) },
      Math.max(wall * 1.15, outerR * 0.65),
      10,
    );
    const hole = makeCircle(ex, ey, innerR, 36);
    outerFrame = diffPaths(unionPaths(outerFrame, toPaths([ring, bridge])), toPaths([hole]));
  }

  const fb = getPathsBounds(outerFrame);
  const cx = -fb.cx;
  const cy = -fb.cy;
  const cOuterFrame = translatePaths(outerFrame, cx, cy);

  const colorMode = design.spinnerColorMode ?? 'eco_1swap';
  const bodyPart: 'base' | 'accent' = colorMode === 'full_contrast' ? 'accent' : 'base';

  const pinLen = 2.0;
  const pinZ0 = H * 0.34;
  const pinH = H * 0.32;
  const leftPin = makeCapsule({ x: cx - R_IN - 1.2, y: cy }, { x: cx - (R_IN - pinLen), y: cy }, 1.15, 10);
  const rightPin = makeCapsule({ x: cx + R_IN + 1.2, y: cy }, { x: cx + (R_IN - pinLen), y: cy }, 1.15, 10);

  const primaryText = name.trim() || 'Noah';
  let graphicPaths = toPaths([]);
  let autoFitScale = 1.0;

  if (design.spinnerStyle === 'initial_name') {
    const initialChar = primaryText.charAt(0).toUpperCase();
    const bigInitial = fitTextPaths(frontFont, initialChar, 27, 23, 25).paths;
    const nameFit = fitTextPaths(scriptFont, primaryText, Math.min(design.textSize, 11.5), 27.5, 11.5);
    autoFitScale = nameFit.scaleRatio;

    const nameHalo = inflatePathsRound(nameFit.paths, 1.05, 0.025);
    const trimmedInitial = diffPaths(bigInitial, nameHalo);
    graphicPaths = unionPaths(trimmedInitial, nameFit.paths);
  } else {
    const nameFit = fitTextPaths(frontFont, primaryText, Math.min(design.textSize, 12), 28, 13);
    autoFitScale = nameFit.scaleRatio;
    graphicPaths = nameFit.paths;
  }

  const placedGraphic = translatePaths(graphicPaths, cx, cy);
  const discCircle = toPaths([makeCircle(cx, cy, R_DISC, 72)]);
  const safeGraphicZone = toPaths([makeCircle(cx, cy, R_DISC - 1.2, 60)]);
  const clippedGraphic = intersectPaths(placedGraphic, safeGraphicZone);

  // Outer Frame + Pivot Pins
  const flushD = 0.6; // Exactly 3 layers at 0.20mm for Fast 3-Swap mode
  if (colorMode === 'fast_3swap') {
    // Lower body of outer ring in Color 1 (0 swaps for bottom ~85% of print!)
    slabs.push({
      part: 'base',
      regions: pathsToRegions(cOuterFrame),
      zStart: 0,
      depth: H - flushD,
    });
    // Top 0.6mm cap of outer ring in Color 2 (Front Text Color) -> flush two-tone rim!
    slabs.push({
      part: 'frontText',
      regions: pathsToRegions(cOuterFrame),
      zStart: H - flushD,
      depth: flushD,
      bevelMm: design.bevelEnabled ? 0.2 : 0,
    });
  } else {
    slabs.push({
      part: 'base',
      regions: pathsToRegions(cOuterFrame),
      zStart: 0,
      depth: H,
      bevelMm: design.bevelEnabled && colorMode === 'full_contrast' ? 0.24 : 0,
    });
  }

  slabs.push({
    part: 'base',
    regions: pathsToRegions(toPaths([leftPin, rightPin])),
    zStart: pinZ0,
    depth: pinH,
  });

  // Bottom slab of spinning coin (supports Flush Bed-Side Back Text in all 3 color modes!)
  const botH = H * 0.27;
  const backPaths = buildMechanicalBackTextPaths(design, backText, backFont, discCircle, cx, cy);
  const backD = backPaths.length > 0 ? Math.min(Math.max(0.4, design.backTextDepth), botH - 0.35) : 0;

  if (backPaths.length > 0 && backD > 0) {
    slabs.push({
      part: bodyPart,
      regions: pathsToRegions(diffPaths(discCircle, backPaths)),
      zStart: 0,
      depth: backD,
    });
    slabs.push({
      part: bodyPart,
      regions: pathsToRegions(discCircle),
      zStart: backD - 0.02,
      depth: botH - backD + 0.02,
    });
    slabs.push({
      part: 'backText',
      regions: pathsToRegions(backPaths),
      zStart: -previewBackEps,
      depth: backD + previewBackEps,
    });
  } else {
    slabs.push({
      part: bodyPart,
      regions: pathsToRegions(discCircle),
      zStart: 0,
      depth: botH,
    });
  }

  // Mid coin with opposing pivot pin sockets
  const socketClearance = Math.max(0.35, CLEARANCE * 0.85);
  const leftSocket = makeCapsule(
    { x: cx - (R_DISC + 1.0), y: cy },
    { x: cx - (R_IN - pinLen - socketClearance), y: cy },
    1.15 + socketClearance,
    10,
  );
  const rightSocket = makeCapsule(
    { x: cx + (R_DISC + 1.0), y: cy },
    { x: cx + (R_IN - pinLen - socketClearance), y: cy },
    1.15 + socketClearance,
    10,
  );
  const midDisc = diffPaths(discCircle, toPaths([leftSocket, rightSocket]));
  slabs.push({
    part: bodyPart,
    regions: pathsToRegions(midDisc),
    zStart: botH - 0.02,
    depth: H * 0.73 - botH + 0.04,
  });

  if (colorMode === 'eco_1swap') {
    // Solid coin top up to exact Z = H (0 swaps from Z = 0..H!)
    slabs.push({
      part: 'base',
      regions: pathsToRegions(discCircle),
      zStart: H * 0.73 - 0.02,
      depth: H - H * 0.73 + 0.02,
    });

    // Raised Color-2 layer starts cleanly at Z = H -> STRICTLY 1 SINGLE FILAMENT SWAP!
    const topAccentH = Math.max(0.6, Math.min(1.2, design.embossDepth));
    const trimRing = inflatePathsRound(cOuterFrame, -0.48, 0.025);
    const raisedOuter = trimRing.length > 0 ? trimRing : cOuterFrame;
    slabs.push({
      part: 'frontText',
      regions: pathsToRegions(raisedOuter),
      zStart: H,
      depth: topAccentH,
      bevelMm: design.bevelEnabled ? 0.16 : 0,
    });
    if (clippedGraphic.length > 0) {
      slabs.push({
        part: 'frontText',
        regions: pathsToRegions(clippedGraphic),
        zStart: H,
        depth: topAccentH,
        bevelMm: design.bevelEnabled ? 0.12 : 0,
      });
    }
  } else {
    // Fast 3-Swap (0.6mm flush) or Full Contrast (0.8mm flush)
    const inlayDepth = colorMode === 'fast_3swap' ? flushD : Math.min(0.8, H * 0.22);
    const topSolidEnd = H - inlayDepth;
    if (topSolidEnd > H * 0.73 + 0.05) {
      slabs.push({
        part: bodyPart,
        regions: pathsToRegions(discCircle),
        zStart: H * 0.73 - 0.02,
        depth: topSolidEnd - H * 0.73 + 0.04,
      });
    }
    const graphicZ0 = Math.max(H * 0.73, topSolidEnd);
    const discTopAroundGraphic = diffPaths(discCircle, clippedGraphic);
    slabs.push({
      part: bodyPart,
      regions: pathsToRegions(discTopAroundGraphic),
      zStart: graphicZ0 - 0.02,
      depth: H - graphicZ0 + 0.02,
      bevelMm: 0,
    });

    if (clippedGraphic.length > 0) {
      slabs.push({
        part: 'frontText',
        regions: pathsToRegions(clippedGraphic),
        zStart: graphicZ0,
        depth: H - graphicZ0 + (forExport ? 0 : 0.04),
      });
    }
  }

  const finalBounds = getPathsBounds(cOuterFrame);
  return {
    slabs,
    taperedKeycaps: [],
    housingChamfers: [],
    bounds: finalBounds,
    printBounds: finalBounds,
    baseAreaMm2: Math.PI * (R_OUT * R_OUT - R_IN * R_IN) + (colorMode === 'full_contrast' ? 60 : Math.PI * R_DISC * R_DISC),
    frontAreaMm2: 240,
    accentAreaMm2: colorMode === 'full_contrast' ? Math.PI * R_DISC * R_DISC : 0,
    autoFitScale,
  };
}

// ============================================================================
// 3. TRUE PRINT-IN-PLACE ARTICULATED WIGGLING LETTERS
// ============================================================================

export function buildArticulatedMechanical(
  design: StudioDesignState,
  name: string,
  frontFont: opentype.Font,
  forExport: boolean,
): MechanicalAssemblyPlan {
  const slabs: MechanicalSlab[] = [];
  const rawChars = Array.from((name.trim() || 'JACK').replace(/\s+/g, ''));
  const chars = rawChars.length > 0 ? rawChars : ['J', 'A', 'C', 'K'];

  const H = Math.max(3.8, design.baseThickness);
  const topD = Math.max(1.0, design.embossDepth);
  const letterFontSize = Math.max(17, design.textSize * 1.45);
  const hingeGap = Math.max(0.3, Math.min(0.7, design.articulatedGapMm));
  const JOINT_GAP = 3.0;

  interface LetterPiece {
    paths: ReturnType<typeof toPaths>;
    bounds: Bounds2D;
    xOffset: number;
  }

  const pieces: LetterPiece[] = [];
  let cursorX = 0;

  for (let i = 0; i < chars.length; i++) {
    const rawGlyph = textToPaths(frontFont, chars[i], letterFontSize);
    if (rawGlyph.length === 0) continue;
    const sturdy = ensureSingleConnectedSolid(inflatePathsRound(rawGlyph, 0.25, 0.025), 1.6);
    const b = getPathsBounds(sturdy);
    const shifted = translatePaths(sturdy, cursorX - b.minX, -b.cy);
    const sb = getPathsBounds(shifted);
    pieces.push({ paths: shifted, bounds: sb, xOffset: cursorX });
    cursorX = sb.maxX + JOINT_GAP;
  }

  if (pieces.length === 0) {
    const fallback = { minX: -10, maxX: 10, minY: -8, maxY: 8, width: 20, height: 16, cx: 0, cy: 0 };
    return {
      slabs: [],
      taperedKeycaps: [],
      housingChamfers: [],
      bounds: fallback,
      printBounds: fallback,
      baseAreaMm2: 0,
      frontAreaMm2: 0,
      accentAreaMm2: 0,
      autoFitScale: 1,
    };
  }

  const findEdgeAnchor = (
    letterPaths: ReturnType<typeof toPaths>,
    side: 'left' | 'right',
    targetY: number,
  ): Point2D => {
    const polys = fromPaths(letterPaths);
    const b = getPathsBounds(letterPaths);
    let best: Point2D = { x: side === 'left' ? b.minX : b.maxX, y: b.cy };
    let bestScore = -Infinity;
    for (const poly of polys) {
      for (const p of poly) {
        const yPenalty = Math.abs(p.y - targetY) * 0.45;
        const score = (side === 'right' ? p.x : -p.x) - yPenalty;
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
    }
    return best;
  };

  let allLowerBase = toPaths([]);
  let allUpperText = toPaths([]);
  let bottomEars = toPaths([]);
  let topEars = toPaths([]);
  let hingePins = toPaths([]);
  let middleLoops = toPaths([]);

  for (let i = 0; i < pieces.length; i++) {
    allLowerBase = unionPaths(allLowerBase, pieces[i].paths);
    allUpperText = unionPaths(allUpperText, pieces[i].paths);
  }

  for (let i = 0; i < pieces.length - 1; i++) {
    const leftP = pieces[i];
    const rightP = pieces[i + 1];
    const targetY = -Math.min(leftP.bounds.height, rightP.bounds.height) * 0.16;
    const anchorL = findEdgeAnchor(leftP.paths, 'right', targetY);
    const anchorR = findEdgeAnchor(rightP.paths, 'left', targetY);

    const jx = (anchorL.x + anchorR.x) / 2;
    const jy = (anchorL.y + anchorR.y) / 2;

    const pinR = 1.35;
    const loopInnerR = pinR + hingeGap;
    const loopOuterR = loopInnerR + 1.35;

    const earArm = makeCapsule(
      { x: anchorL.x - 1.6, y: anchorL.y },
      { x: jx, y: jy },
      1.9,
      10,
    );
    bottomEars = unionPaths(bottomEars, toPaths([earArm]));
    topEars = unionPaths(topEars, toPaths([earArm]));
    hingePins = unionPaths(hingePins, toPaths([makeCircle(jx, jy, pinR, 24)]));

    const loopRing = makeCircle(jx, jy, loopOuterR, 28);
    const loopNeck = makeCapsule(
      { x: anchorR.x + 1.6, y: anchorR.y },
      { x: jx, y: jy },
      1.85,
      10,
    );
    const loopBore = makeCircle(jx, jy, loopInnerR, 24);
    const leftKeepout = inflatePathsRound(leftP.paths, hingeGap, 0.025);
    const rawLoop = diffPaths(
      unionPaths(toPaths([loopRing, loopNeck])),
      unionPaths(toPaths([loopBore]), leftKeepout),
    );
    middleLoops = unionPaths(middleLoops, rawLoop);
  }

  if (design.keyringEnabled) {
    const first = pieces[0];
    const innerR = Math.max(1.2, design.keyringHoleMm / 2);
    const wall = Math.max(1.6, design.keyringWallMm);
    const outerR = innerR + wall;
    const anchor = findEdgeAnchor(first.paths, 'left', first.bounds.cy);
    const ex = anchor.x - innerR - wall * 0.4;
    const ey = anchor.y;
    const ring = makeCircle(ex, ey, outerR, 40);
    const bridge = makeCapsule(
      { x: ex, y: ey },
      { x: anchor.x + 1.8, y: anchor.y },
      Math.max(wall * 0.95, outerR * 0.6),
      10,
    );
    const hole = makeCircle(ex, ey, innerR, 32);
    allLowerBase = diffPaths(unionPaths(allLowerBase, toPaths([ring, bridge])), toPaths([hole]));
  }

  const fullUnion = unionPaths(unionPaths(allLowerBase, middleLoops), bottomEars);
  const fb = getPathsBounds(fullUnion);
  const sx = -fb.cx;
  const sy = -fb.cy;

  const cLower = translatePaths(allLowerBase, sx, sy);
  const cUpper = translatePaths(allUpperText, sx, sy);
  const cBotEars = translatePaths(bottomEars, sx, sy);
  const cTopEars = translatePaths(topEars, sx, sy);
  const cPins = translatePaths(hingePins, sx, sy);
  const cLoops = translatePaths(middleLoops, sx, sy);

  const earH = H * 0.28;
  const loopZ0 = H * 0.35;
  const loopH = H * 0.30;
  const topEarZ0 = H * 0.72;

  slabs.push({ part: 'base', regions: pathsToRegions(cLower), zStart: 0, depth: H });
  if (cBotEars.length > 0) {
    slabs.push({ part: 'base', regions: pathsToRegions(cBotEars), zStart: 0, depth: earH });
  }
  if (cPins.length > 0) {
    slabs.push({ part: 'base', regions: pathsToRegions(cPins), zStart: 0, depth: H });
  }
  if (cTopEars.length > 0) {
    slabs.push({ part: 'base', regions: pathsToRegions(cTopEars), zStart: topEarZ0, depth: H - topEarZ0 });
  }
  if (cLoops.length > 0) {
    slabs.push({ part: 'base', regions: pathsToRegions(cLoops), zStart: loopZ0, depth: loopH });
  }

  const overlap = forExport ? 0.04 : 0;
  slabs.push({
    part: 'frontText',
    regions: pathsToRegions(cUpper),
    zStart: H - overlap,
    depth: topD + overlap,
    bevelMm: design.bevelEnabled ? 0.2 : 0,
  });

  const finalBounds = getPathsBounds(translatePaths(fullUnion, sx, sy));
  const area = finalBounds.width * finalBounds.height * 0.45;
  return {
    slabs,
    taperedKeycaps: [],
    housingChamfers: [],
    bounds: finalBounds,
    printBounds: finalBounds,
    baseAreaMm2: area,
    frontAreaMm2: area * 0.85,
    accentAreaMm2: 0,
    autoFitScale: 1.0,
  };
}

// ============================================================================
// Extrude a MechanicalAssemblyPlan into 100% manifold Three.js meshes
// ============================================================================

export function extrudeMechanicalPlan(plan: MechanicalAssemblyPlan): MechanicalKeychainMeshes {
  const baseGeos: Array<THREE.BufferGeometry | null> = [];
  const frontGeos: Array<THREE.BufferGeometry | null> = [];
  const accentGeos: Array<THREE.BufferGeometry | null> = [];
  const backGeos: Array<THREE.BufferGeometry | null> = [];

  for (const slab of plan.slabs) {
    const geo = extrudeSlabRegions(slab.regions, slab.zStart, slab.depth, slab.bevelMm ?? 0);
    if (!geo) continue;
    if (slab.part === 'base') baseGeos.push(geo);
    else if (slab.part === 'frontText') frontGeos.push(geo);
    else if (slab.part === 'backText') backGeos.push(geo);
    else accentGeos.push(geo);
  }

  for (const ch of plan.housingChamfers) {
    baseGeos.push(buildHousingChamferGeometry(ch));
  }

  for (const cap of plan.taperedKeycaps) {
    const capGeo = buildTaperedMxKeycapGeometry(cap);
    if (capGeo) accentGeos.push(capGeo);
  }

  return {
    base: safeMergeGeos(baseGeos),
    frontText: safeMergeGeos(frontGeos),
    accent: safeMergeGeos(accentGeos),
    backText: safeMergeGeos(backGeos),
  };
}
