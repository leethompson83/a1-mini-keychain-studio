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
  part: 'base' | 'frontText' | 'accent';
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
  baseAreaMm2: number;
  frontAreaMm2: number;
  accentAreaMm2: number;
  autoFitScale: number;
}

export interface MechanicalKeychainMeshes {
  base: THREE.BufferGeometry | null;
  frontText: THREE.BufferGeometry | null;
  accent: THREE.BufferGeometry | null;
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

function regionsToShapes(regions: PolygonRegion[]): THREE.Shape[] {
  const shapes: THREE.Shape[] = [];
  for (const reg of regions) {
    if (reg.outer.length < 3) continue;
    const shape = new THREE.Shape();
    shape.moveTo(reg.outer[0].x, reg.outer[0].y);
    for (let i = 1; i < reg.outer.length; i++) {
      shape.lineTo(reg.outer[i].x, reg.outer[i].y);
    }
    shape.closePath();

    for (const holePts of reg.holes) {
      if (holePts.length < 3) continue;
      const hole = new THREE.Path();
      hole.moveTo(holePts[0].x, holePts[0].y);
      for (let i = 1; i < holePts.length; i++) {
        hole.lineTo(holePts[i].x, holePts[i].y);
      }
      hole.closePath();
      shape.holes.push(hole);
    }
    shapes.push(shape);
  }
  return shapes;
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
  const shapes = regionsToShapes(regions);
  if (shapes.length === 0) return null;

  const bevel = Math.min(topBevelMm, 0.28);
  // Only add a separate clean top bevel cap when slab is tall enough to bury the cap's bottom bevel cleanly inside
  const useTopBevelCap = bevel >= 0.06 && depth >= bevel * 2.4 + 0.2;

  if (!useTopBevelCap) {
    const geo = new THREE.ExtrudeGeometry(shapes, {
      depth,
      bevelEnabled: false,
      curveSegments: 8,
    });
    geo.translate(0, 0, zStart);
    const clean = normalizeGeo(geo);
    geo.dispose();
    return clean;
  }

  // Lower flat-bottomed prism (100% flush on zStart; extends slightly past cap base so zero perimeter edges coincide!)
  const coreHeight = depth - bevel + 0.03;
  const lower = new THREE.ExtrudeGeometry(shapes, {
    depth: coreHeight,
    bevelEnabled: false,
    curveSegments: 8,
  });
  lower.translate(0, 0, zStart);

  // Upper watertight beveled cap whose bottom bevel sits cleanly inside `lower` (zero shared vertices/edges!)
  const capCore = 0.06;
  const cap = new THREE.ExtrudeGeometry(shapes, {
    depth: capCore,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.65,
    bevelOffset: -bevel * 0.65,
    bevelSegments: 2,
    curveSegments: 8,
  });
  cap.translate(0, 0, zStart + depth - bevel - capCore);

  const merged = safeMergeGeos([normalizeGeo(lower), normalizeGeo(cap)]);
  lower.dispose();
  cap.dispose();
  return merged;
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

  // MX Cross-Stem (+) profile
  const stemOuter = toPaths([makeCircle(spec.cx, spec.cy, 2.75, 28)]);
  const stemCrossH = makeRoundedRect(4.18, 1.28, 0.12, spec.cx, spec.cy, 3);
  const stemCrossV = makeRoundedRect(1.28, 4.18, 0.12, spec.cx, spec.cy, 3);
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

export function buildClickerMechanical(
  design: StudioDesignState,
  name: string,
  frontFont: opentype.Font,
  forExport: boolean,
): MechanicalAssemblyPlan {
  const slabs: MechanicalSlab[] = [];
  const taperedKeycaps: TaperedKeycapSpec[] = [];
  const housingChamfers: HousingChamferSpec[] = [];
  const printFlat = forExport || design.clickerPrintFlat;

  const PITCH = 19.05; // Standard 1U Cherry MX switch spacing (mm)
  const HOUSING_H = 12.2;
  const PLATE_THICK = 1.5; // Exact 1.5 mm MX switch snap-in clip plate thickness
  const CHAMFER_H = 1.25; // 45-degree inner transition chamfer (eliminates 90° overhang!)
  const BEZEL_LIP_H = 2.6;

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
    const cavityHoles: Point2D[][] = [];
    const mxPlateHoles: Point2D[][] = [];

    for (let i = 0; i < numKeys; i++) {
      const kx = (i - (numKeys - 1) / 2) * PITCH + shiftX;
      keyCentersX.push(kx);
      cavityHoles.push(makeRoundedRect(16.2, 16.4, 0.8, kx, shiftY, 4));
      mxPlateHoles.push(makeRoundedRect(14.0, 14.0, 0.3, kx, shiftY, 3));

      // 45° self-supporting inner chamfer leading smoothly into the 14.0x14.0 mm MX clip plate!
      housingChamfers.push({
        cx: kx,
        cy: shiftY,
        zBottom: HOUSING_H - PLATE_THICK - CHAMFER_H - 0.02,
        height: CHAMFER_H + 0.06,
        outerW: 18.4,
        outerH: 18.8,
        outerR: 1.0,
        botHoleW: 16.2,
        botHoleH: 16.4,
        topHoleW: 14.0,
        topHoleH: 14.0,
      });
    }

    // 1. Lower housing walls + fused keyring eyelet (Z = 0 .. 4.4 mm)
    slabs.push({
      part: 'base',
      regions: pathsToRegions(diffPaths(centeredOuterEyelet, toPaths(cavityHoles))),
      zStart: 0,
      depth: 4.4,
    });

    // 2. Upper housing walls below chamfered ledge (Z = 4.38 .. HOUSING_H - PLATE_THICK)
    slabs.push({
      part: 'base',
      regions: pathsToRegions(diffPaths(centeredOuter, toPaths(cavityHoles))),
      zStart: 4.38,
      depth: HOUSING_H - PLATE_THICK - 4.38,
    });

    // 3. Exact 1.5 mm MX switch snap-in plate (Z = HOUSING_H - PLATE_THICK .. HOUSING_H)
    slabs.push({
      part: 'base',
      regions: pathsToRegions(diffPaths(centeredOuter, toPaths(mxPlateHoles))),
      zStart: HOUSING_H - PLATE_THICK - 0.02,
      depth: PLATE_THICK + 0.02,
    });

    // 4. Raised outer bezel rim framing the keycaps (Z = HOUSING_H .. HOUSING_H + BEZEL_LIP_H)
    const bezelInner = toPaths([
      makeRoundedRect(numKeys * PITCH + 0.8, 19.6, 2.2, shiftX, shiftY, 8),
    ]);
    slabs.push({
      part: 'base',
      regions: pathsToRegions(diffPaths(centeredOuter, bezelInner)),
      zStart: HOUSING_H - 0.02,
      depth: BEZEL_LIP_H + 0.02,
      bevelMm: 0.22,
    });

    // 5. Smooth-Walled Tapered 3D MX Keycaps + Multi-Color Legends!
    const capH = 8.2;
    const capYOffset = printFlat ? -(caseH / 2 + 14.5) : 0;
    const capZBottom = printFlat ? 0 : HOUSING_H - 0.4;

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
      // When printing face-down on Z=0, mirror Y so flipping the keycap upright makes the letter read right-side-up!
      const orientedLegend = printFlat ? scalePaths(fit.paths, 1, -1) : fit.paths;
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
        legendRegions,
      });

      if (legendRegions.length > 0) {
        if (printFlat) {
          // Sits 100% FLAT on PEI plate (Z = 0 .. 0.65 mm) -> ZERO floating regions + minimal AMS swaps!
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
      baseAreaMm2: caseW * caseH * 0.55,
      frontAreaMm2: numKeys * 35,
      accentAreaMm2: numKeys * 220,
      autoFitScale: minAuto,
    };
  }

  // ---- Mode B: Picture / Shape Clicker (Single MX Housing + Shaped Keycap, Face-Down on Export!) ----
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

  const cavity = toPaths([makeRoundedRect(16.2, 16.2, 0.8, sx, sy, 4)]);
  const mxHole = toPaths([makeRoundedRect(14.0, 14.0, 0.3, sx, sy, 3)]);

  // Self-supporting 45° chamfer inside single-key housing
  housingChamfers.push({
    cx: sx,
    cy: sy,
    zBottom: HOUSING_H - PLATE_THICK - CHAMFER_H - 0.02,
    height: CHAMFER_H + 0.06,
    outerW: 18.6,
    outerH: 18.6,
    outerR: 1.0,
    botHoleW: 16.2,
    botHoleH: 16.2,
    topHoleW: 14.0,
    topHoleH: 14.0,
  });

  slabs.push({
    part: 'base',
    regions: pathsToRegions(diffPaths(cHousingEyelet, cavity)),
    zStart: 0,
    depth: 4.4,
  });
  slabs.push({
    part: 'base',
    regions: pathsToRegions(diffPaths(cHousing, cavity)),
    zStart: 4.38,
    depth: HOUSING_H - PLATE_THICK - 4.38,
  });
  slabs.push({
    part: 'base',
    regions: pathsToRegions(diffPaths(cHousing, mxHole)),
    zStart: HOUSING_H - PLATE_THICK - 0.02,
    depth: PLATE_THICK + 0.02,
  });
  slabs.push({
    part: 'base',
    regions: pathsToRegions(diffPaths(cHousing, cBezelOpen)),
    zStart: HOUSING_H - 0.02,
    depth: BEZEL_LIP_H + 0.02,
    bevelMm: 0.22,
  });

  // Shaped Picture Keycap: flips FACE-DOWN on Z = 0 when printing flat so MX cross-stem grows UPWARD with ZERO floating regions!
  const capH = 7.4;
  const capShiftX = sx + (printFlat ? hb.width / 2 + 16 : 0);
  const capShiftY = sy;
  const capZ0 = printFlat ? 0 : HOUSING_H - 0.3;

  const orientedOuter = printFlat ? scalePaths(capOuter, 1, -1) : capOuter;
  const orientedIcon = printFlat ? scalePaths(iconCentered, 1, -1) : iconCentered;
  const placedCapOuter = translatePaths(orientedOuter, capShiftX, capShiftY);
  const placedCapHollow = diffPaths(
    placedCapOuter,
    toPaths([makeRoundedRect(14.4, 14.4, 2.0, capShiftX, capShiftY, 6)]),
  );
  const placedIcon = translatePaths(orientedIcon, capShiftX, capShiftY);
  const capTopRim = diffPaths(placedCapOuter, placedIcon);

  const stemOut = toPaths([makeCircle(capShiftX, capShiftY, 2.75, 28)]);
  const stemX = unionPaths(
    toPaths([makeRoundedRect(4.18, 1.28, 0.12, capShiftX, capShiftY, 3)]),
    toPaths([makeRoundedRect(1.28, 4.18, 0.12, capShiftX, capShiftY, 3)]),
  );
  const mxStemRegions = pathsToRegions(diffPaths(stemOut, stemX));

  if (printFlat) {
    // Face-down on PEI plate: colored picture + white rim sit flat at Z = 0 .. 0.65 mm!
    slabs.push({
      part: 'accent',
      regions: pathsToRegions(capTopRim),
      zStart: 0,
      depth: 0.65,
    });
    slabs.push({
      part: 'frontText',
      regions: pathsToRegions(placedIcon),
      zStart: 0,
      depth: 0.65,
    });
    // Solid backing roof above graphic (Z = 0.63 .. 1.60 mm)
    slabs.push({
      part: 'accent',
      regions: pathsToRegions(placedCapOuter),
      zStart: 0.63,
      depth: 0.97,
    });
    // Hollow skirt walls growing UPWARD from solid roof (Z = 1.56 .. capH)
    slabs.push({
      part: 'accent',
      regions: pathsToRegions(placedCapHollow),
      zStart: 1.56,
      depth: capH - 1.56,
    });
    // MX Cross-Stem (+) growing STRAIGHT UPWARD from solid roof (ZERO floating regions!)
    slabs.push({
      part: 'accent',
      regions: mxStemRegions,
      zStart: 1.56,
      depth: capH - 2.1,
    });
  } else {
    slabs.push({
      part: 'accent',
      regions: pathsToRegions(placedCapHollow),
      zStart: capZ0,
      depth: capH - 1.5,
    });
    slabs.push({
      part: 'accent',
      regions: pathsToRegions(placedCapOuter),
      zStart: capZ0 + capH - 1.55,
      depth: 0.95,
    });
    slabs.push({
      part: 'accent',
      regions: pathsToRegions(capTopRim),
      zStart: capZ0 + capH - 0.65,
      depth: 0.65,
    });
    slabs.push({
      part: 'accent',
      regions: mxStemRegions,
      zStart: capZ0 + 0.5,
      depth: capH - 2.0,
    });
    slabs.push({
      part: 'frontText',
      regions: pathsToRegions(placedIcon),
      zStart: capZ0 + capH - 0.65,
      depth: 0.72,
    });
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
    baseAreaMm2: 450,
    frontAreaMm2: 260,
    accentAreaMm2: 320,
    autoFitScale: 1.0,
  };
}

// ============================================================================
// 2. TRUE PRINT-IN-PLACE COIN / GIMBAL FIDGET SPINNER
// ============================================================================

export function buildSpinnerMechanical(
  design: StudioDesignState,
  name: string,
  frontFont: opentype.Font,
  scriptFont: opentype.Font,
  forExport: boolean,
): MechanicalAssemblyPlan {
  const slabs: MechanicalSlab[] = [];
  const H = Math.max(4.4, design.baseThickness);
  const R_OUT = 23.0;
  const R_IN = 18.2;
  const CLEARANCE = 0.55;
  const R_DISC = R_IN - CLEARANCE;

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

  slabs.push({
    part: 'base',
    regions: pathsToRegions(cOuterFrame),
    zStart: 0,
    depth: H,
    bevelMm: design.bevelEnabled ? 0.24 : 0,
  });

  const pinLen = 2.0;
  const pinZ0 = H * 0.33;
  const pinH = H * 0.34;
  const leftPin = makeCapsule({ x: cx - R_IN - 1.2, y: cy }, { x: cx - (R_IN - pinLen), y: cy }, 1.15, 10);
  const rightPin = makeCapsule({ x: cx + R_IN + 1.2, y: cy }, { x: cx + (R_IN - pinLen), y: cy }, 1.15, 10);
  slabs.push({
    part: 'base',
    regions: pathsToRegions(toPaths([leftPin, rightPin])),
    zStart: pinZ0,
    depth: pinH,
  });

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

  const botH = H * 0.26;
  slabs.push({
    part: 'accent',
    regions: pathsToRegions(discCircle),
    zStart: 0,
    depth: botH,
  });

  const leftSocket = makeCapsule(
    { x: cx - (R_DISC + 1.0), y: cy },
    { x: cx - (R_IN - pinLen - 0.55), y: cy },
    1.62,
    10,
  );
  const rightSocket = makeCapsule(
    { x: cx + (R_DISC + 1.0), y: cy },
    { x: cx + (R_IN - pinLen - 0.55), y: cy },
    1.62,
    10,
  );
  const midDisc = diffPaths(discCircle, toPaths([leftSocket, rightSocket]));
  slabs.push({
    part: 'accent',
    regions: pathsToRegions(midDisc),
    zStart: botH - 0.02,
    depth: H * 0.74 - botH + 0.04,
  });

  const inlayDepth = Math.min(0.8, H * 0.22);
  const topSolidEnd = H - inlayDepth;
  if (topSolidEnd > H * 0.74 + 0.05) {
    slabs.push({
      part: 'accent',
      regions: pathsToRegions(discCircle),
      zStart: H * 0.74 - 0.02,
      depth: topSolidEnd - H * 0.74 + 0.04,
    });
  }
  const discTopAroundGraphic = diffPaths(discCircle, clippedGraphic);
  // Zero bevel on recessed flush inlay face -> 0 boundary/non-manifold edges & razor-sharp text!
  slabs.push({
    part: 'accent',
    regions: pathsToRegions(discTopAroundGraphic),
    zStart: Math.max(H * 0.74, topSolidEnd) - 0.02,
    depth: H - Math.max(H * 0.74, topSolidEnd) + 0.02,
    bevelMm: 0,
  });

  if (clippedGraphic.length > 0) {
    const graphicZ0 = Math.max(H * 0.74, topSolidEnd);
    slabs.push({
      part: 'frontText',
      regions: pathsToRegions(clippedGraphic),
      zStart: graphicZ0,
      depth: H - graphicZ0 + (forExport ? 0 : 0.04),
    });
  }

  const finalBounds = getPathsBounds(cOuterFrame);
  return {
    slabs,
    taperedKeycaps: [],
    housingChamfers: [],
    bounds: finalBounds,
    printBounds: finalBounds,
    baseAreaMm2: Math.PI * (R_OUT * R_OUT - R_IN * R_IN) + 60,
    frontAreaMm2: 240,
    accentAreaMm2: Math.PI * R_DISC * R_DISC,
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
    const loopInnerR = 1.82;
    const loopOuterR = 3.15;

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
    const leftKeepout = inflatePathsRound(leftP.paths, 0.45, 0.025);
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

  for (const slab of plan.slabs) {
    const geo = extrudeSlabRegions(slab.regions, slab.zStart, slab.depth, slab.bevelMm ?? 0);
    if (!geo) continue;
    if (slab.part === 'base') baseGeos.push(geo);
    else if (slab.part === 'frontText') frontGeos.push(geo);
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
  };
}
