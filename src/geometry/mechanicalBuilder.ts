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
  legendRegions: PolygonRegion[];
}

export interface MechanicalAssemblyPlan {
  slabs: MechanicalSlab[];
  taperedKeycaps: TaperedKeycapSpec[];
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
// Helper: Build a real hollow, tapered 3D Cherry MX Keycap with + Cross-Stem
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

export function extrudeSlabRegions(
  regions: PolygonRegion[],
  zStart: number,
  depth: number,
  topBevelMm = 0,
): THREE.BufferGeometry | null {
  if (regions.length === 0 || depth <= 0.02) return null;
  const shapes = regionsToShapes(regions);
  if (shapes.length === 0) return null;

  const bevel = Math.min(topBevelMm, depth * 0.3, 0.35);
  const useBevel = bevel >= 0.04;
  const rawDepth = useBevel ? Math.max(0.05, depth - bevel) : depth;

  const geo = new THREE.ExtrudeGeometry(shapes, {
    depth: rawDepth,
    bevelEnabled: useBevel,
    bevelThickness: useBevel ? bevel : 0,
    bevelSize: useBevel ? bevel * 0.78 : 0,
    bevelOffset: useBevel ? -bevel * 0.78 : 0,
    bevelSegments: useBevel ? 3 : 1,
    curveSegments: 8,
  });

  if (useBevel) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) < 0) pos.setZ(i, 0);
    }
    pos.needsUpdate = true;
  }

  geo.translate(0, 0, zStart);
  const clean = normalizeGeo(geo);
  geo.dispose();
  return clean;
}

/**
 * Builds a 100% watertight, smooth-walled tapered hollow frustum (outer sloped wall + inner hollow cavity wall + bottom rim)
 * connecting two matching rounded-rectangle contours with zero stair-stepping!
 */
function buildSmoothHollowFrustum(
  cx: number,
  cy: number,
  zBottom: number,
  height: number,
  botW: number,
  botH: number,
  topW: number,
  topH: number,
  cornerR: number,
  wallThickness: number,
): THREE.BufferGeometry {
  const arcSteps = 8;
  const outBot = makeRoundedRect(botW, botH, cornerR, cx, cy, arcSteps);
  const outTop = makeRoundedRect(topW, topH, Math.max(1.2, cornerR * 0.85), cx, cy, arcSteps);
  const inBot = makeRoundedRect(
    Math.max(4, botW - wallThickness * 2),
    Math.max(4, botH - wallThickness * 2),
    Math.max(0.7, cornerR - wallThickness * 0.55),
    cx,
    cy,
    arcSteps,
  );
  const inTop = makeRoundedRect(
    Math.max(4, topW - wallThickness * 2),
    Math.max(4, topH - wallThickness * 2),
    Math.max(0.7, cornerR * 0.85 - wallThickness * 0.55),
    cx,
    cy,
    arcSteps,
  );

  const n = outBot.length;
  const zTop = zBottom + height;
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

    // 1. Outer sloped wall (CCW outward)
    const ob0 = outBot[i];
    const ob1 = outBot[j];
    const ot0 = outTop[i];
    const ot1 = outTop[j];
    pushTri(ob0.x, ob0.y, zBottom, ob1.x, ob1.y, zBottom, ot1.x, ot1.y, zTop);
    pushTri(ob0.x, ob0.y, zBottom, ot1.x, ot1.y, zTop, ot0.x, ot0.y, zTop);

    // 2. Inner sloped cavity wall (inward-facing normals)
    const ib0 = inBot[i];
    const ib1 = inBot[j];
    const it0 = inTop[i];
    const it1 = inTop[j];
    pushTri(ib0.x, ib0.y, zBottom, it1.x, it1.y, zTop, ib1.x, ib1.y, zBottom);
    pushTri(ib0.x, ib0.y, zBottom, it0.x, it0.y, zTop, it1.x, it1.y, zTop);

    // 3. Flat bottom skirt rim (normal -Z)
    pushTri(ob0.x, ob0.y, zBottom, ib1.x, ib1.y, zBottom, ob1.x, ob1.y, zBottom);
    pushTri(ob0.x, ob0.y, zBottom, ib0.x, ib0.y, zBottom, ib1.x, ib1.y, zBottom);

    // 4. Top sealing rim connecting outer & inner walls under the roof (normal +Z)
    pushTri(ot0.x, ot0.y, zTop, ot1.x, ot1.y, zTop, it1.x, it1.y, zTop);
    pushTri(ot0.x, ot0.y, zTop, it1.x, it1.y, zTop, it0.x, it0.y, zTop);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an authentic glass-smooth, sculpted, tapered 3D mechanical MX keycap
 * (hollow underside + MX cross-stem socket + recessed multi-color legend) so it snaps onto a real Cherry MX switch!
 */
function buildTaperedMxKeycapGeometry(spec: TaperedKeycapSpec): THREE.BufferGeometry | null {
  const parts: Array<THREE.BufferGeometry | null> = [];
  const wall = 1.45;
  const topRoofThickness = 1.6;
  const cavityH = Math.max(2.5, spec.height - topRoofThickness);

  // 1. Glass-smooth tapered outer + inner hollow skirt frustum
  parts.push(
    buildSmoothHollowFrustum(
      spec.cx,
      spec.cy,
      spec.zBottom,
      cavityH + 0.04,
      spec.bottomWidth,
      spec.bottomHeight,
      spec.topWidth,
      spec.topHeight,
      spec.cornerRadius,
      wall,
    ),
  );

  // 2. Solid beveled top roof of keycap (recessed by legend for flush two-color top face)
  const topPoly = toPaths([
    makeRoundedRect(
      spec.topWidth,
      spec.topHeight,
      Math.max(1.4, spec.cornerRadius * 0.85),
      spec.cx,
      spec.cy,
      10,
    ),
  ]);
  const roofBottomZ = spec.zBottom + cavityH;
  const legendRecess = 0.65;
  parts.push(
    extrudeSlabRegions(
      pathsToRegions(topPoly),
      roofBottomZ - 0.04,
      Math.max(0.5, topRoofThickness - legendRecess + 0.04),
      0,
    ),
  );

  // 3. Topmost flush collar around the legend (Z = roofTop - legendRecess .. roofTop)
  const legendPaths = toPaths(spec.legendRegions.flatMap((r) => [r.outer, ...r.holes]));
  const topWithCut = legendPaths.length > 0 ? diffPaths(topPoly, legendPaths) : topPoly;
  parts.push(
    extrudeSlabRegions(
      pathsToRegions(topWithCut),
      spec.zBottom + spec.height - legendRecess,
      legendRecess,
      0.24,
    ),
  );

  // 4. Real Cherry MX Cross-Stem (+) socket hanging from the underside of the keycap roof!
  const stemOuter = toPaths([makeCircle(spec.cx, spec.cy, 2.75, 28)]);
  const stemCrossH = makeRoundedRect(4.18, 1.28, 0.12, spec.cx, spec.cy, 3);
  const stemCrossV = makeRoundedRect(1.28, 4.18, 0.12, spec.cx, spec.cy, 3);
  const stemCross = unionPaths(toPaths([stemCrossH]), toPaths([stemCrossV]));
  const mxStem = diffPaths(stemOuter, stemCross);
  parts.push(
    extrudeSlabRegions(
      pathsToRegions(mxStem),
      spec.zBottom + 0.6,
      Math.max(2.0, cavityH - 0.55),
      0,
    ),
  );

  return safeMergeGeos(parts);
}

// ============================================================================
// 1. TRUE MECHANICAL KEYBOARD MX CLICKER (Keys in a Row + Picture Clicker)
// ============================================================================

function parseClickerKeyLabels(rawName: string): string[] {
  const cleaned = rawName.trim() || 'MIA';
  // Support explicit multi-word keys via space/slash/semicolon, otherwise 1 character per key (MIA -> M, I, A)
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
  const printFlat = forExport || design.clickerPrintFlat;

  const PITCH = 19.05; // Standard 1U Cherry MX switch spacing (mm)
  const HOUSING_H = 12.2;
  const PLATE_THICK = 1.5; // Exact 1.5 mm MX switch snap-in clip plate thickness
  const BEZEL_LIP_H = 2.6; // Sleek collar rim hugging the keycap skirts (matches reference!)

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

    // Build individual switch cavity wells (16.4 x 16.4 mm underneath) and exact 14.0 x 14.0 mm MX snap holes
    const keyCentersX: number[] = [];
    const cavityHoles: Point2D[][] = [];
    const mxPlateHoles: Point2D[][] = [];

    for (let i = 0; i < numKeys; i++) {
      const kx = (i - (numKeys - 1) / 2) * PITCH + shiftX;
      keyCentersX.push(kx);
      cavityHoles.push(makeRoundedRect(16.2, 16.4, 1.0, kx, shiftY, 4));
      mxPlateHoles.push(makeRoundedRect(14.0, 14.0, 0.3, kx, shiftY, 3));
    }

    // 1. Lower housing walls with fused eyelet loop (Z = 0 .. 4.4 mm)
    const lowerWithEyelet = diffPaths(centeredOuterEyelet, toPaths(cavityHoles));
    slabs.push({
      part: 'base',
      regions: pathsToRegions(lowerWithEyelet),
      zStart: 0,
      depth: 4.4,
      bevelMm: 0,
    });

    // 2. Upper housing walls below MX switch plate (Z = 4.4 .. HOUSING_H - PLATE_THICK)
    const upperWall = diffPaths(centeredOuter, toPaths(cavityHoles));
    slabs.push({
      part: 'base',
      regions: pathsToRegions(upperWall),
      zStart: 4.38,
      depth: HOUSING_H - PLATE_THICK - 4.38,
      bevelMm: 0,
    });

    // 3. Exact 1.5 mm MX switch snap-in plate (Z = HOUSING_H - PLATE_THICK .. HOUSING_H)
    const switchPlate = diffPaths(centeredOuter, toPaths(mxPlateHoles));
    slabs.push({
      part: 'base',
      regions: pathsToRegions(switchPlate),
      zStart: HOUSING_H - PLATE_THICK - 0.02,
      depth: PLATE_THICK + 0.02,
      bevelMm: 0,
    });

    // 4. Sleek raised outer bezel rim around keycaps (Z = HOUSING_H .. HOUSING_H + BEZEL_LIP_H)
    const bezelInner = toPaths([
      makeRoundedRect(numKeys * PITCH + 0.8, 19.6, 2.2, shiftX, shiftY, 8),
    ]);
    const bezelRim = diffPaths(centeredOuter, bezelInner);
    slabs.push({
      part: 'base',
      regions: pathsToRegions(bezelRim),
      zStart: HOUSING_H - 0.02,
      depth: BEZEL_LIP_H + 0.02,
      bevelMm: 0.25,
    });

    // 5. Sculpted Tapered 3D MX Keycaps + Multi-Color Legends!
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
      const placedLegend = translatePaths(fit.paths, kx, ky);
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
        legendRegions,
      });

      // Flush inlaid legend at top of keycap!
      if (legendRegions.length > 0) {
        slabs.push({
          part: 'frontText',
          regions: legendRegions,
          zStart: capZBottom + capH - 0.65,
          depth: forExport ? 0.65 : 0.72,
          bevelMm: 0,
        });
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

    const activeBounds = printFlat ? fullPrintBounds : assembledBounds;
    return {
      slabs,
      taperedKeycaps,
      bounds: activeBounds,
      printBounds: fullPrintBounds,
      baseAreaMm2: caseW * caseH * 0.55,
      frontAreaMm2: numKeys * 35,
      accentAreaMm2: numKeys * 220,
      autoFitScale: minAuto,
    };
  }

  // ---- Mode B: Picture / Shape Clicker (Screenshot 2: Heart / Icon Keycap on MX Housing!) ----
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

  // Keycap outer body = icon inflated by 1.8 mm white rim; housing = inflated further by 2.4 mm black bezel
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

  const cavity = toPaths([makeRoundedRect(16.2, 16.2, 1.0, sx, sy, 4)]);
  const mxHole = toPaths([makeRoundedRect(14.0, 14.0, 0.3, sx, sy, 3)]);

  // Housing slabs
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
    bevelMm: 0.25,
  });

  // Shaped Picture Keycap (hollow shell + MX cross-stem + flush colored icon top!)
  const capH = 7.4;
  const capShiftX = sx + (printFlat ? hb.width / 2 + 16 : 0);
  const capShiftY = sy;
  const capZ0 = printFlat ? 0 : HOUSING_H - 0.3;

  const placedCapOuter = translatePaths(capOuter, capShiftX, capShiftY);
  const placedCapHollow = diffPaths(
    placedCapOuter,
    toPaths([makeRoundedRect(14.4, 14.4, 2.0, capShiftX, capShiftY, 6)]),
  );
  const placedIcon = translatePaths(iconCentered, capShiftX, capShiftY);
  const capTopRim = diffPaths(placedCapOuter, placedIcon);

  // Keycap skirt walls
  slabs.push({
    part: 'accent',
    regions: pathsToRegions(placedCapHollow),
    zStart: capZ0,
    depth: capH - 1.5,
  });
  // Solid roof underside
  slabs.push({
    part: 'accent',
    regions: pathsToRegions(placedCapOuter),
    zStart: capZ0 + capH - 1.55,
    depth: 0.95,
  });
  // Flush rim framing the colored icon on top
  slabs.push({
    part: 'accent',
    regions: pathsToRegions(capTopRim),
    zStart: capZ0 + capH - 0.65,
    depth: 0.65,
    bevelMm: 0.2,
  });
  // MX Cross-Stem (+) inside the picture keycap!
  const stemOut = toPaths([makeCircle(capShiftX, capShiftY, 2.75, 28)]);
  const stemX = unionPaths(
    toPaths([makeRoundedRect(4.18, 1.28, 0.12, capShiftX, capShiftY, 3)]),
    toPaths([makeRoundedRect(1.28, 4.18, 0.12, capShiftX, capShiftY, 3)]),
  );
  slabs.push({
    part: 'accent',
    regions: pathsToRegions(diffPaths(stemOut, stemX)),
    zStart: capZ0 + 0.5,
    depth: capH - 2.0,
  });
  // Colored Picture Graphic inlaid flush on top of the white keycap!
  slabs.push({
    part: 'frontText',
    regions: pathsToRegions(placedIcon),
    zStart: capZ0 + capH - 0.65,
    depth: forExport ? 0.65 : 0.72,
  });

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
    bounds: printFlat ? printBounds : assembledBounds,
    printBounds,
    baseAreaMm2: 450,
    frontAreaMm2: 260,
    accentAreaMm2: 320,
    autoFitScale: 1.0,
  };
}

// ============================================================================
// 2. TRUE PRINT-IN-PLACE COIN / GIMBAL FIDGET SPINNER (Screenshot 3!)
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
  const R_OUT = 23.0; // 46 mm outer diameter
  const R_IN = 18.2; // 36.4 mm inner bore
  const CLEARANCE = 0.55; // Print-in-place radial gap so the coin spins freely off the bed!
  const R_DISC = R_IN - CLEARANCE; // 17.65 mm inner spinning disc radius

  // Outer Frame Ring + Fused Key Ring Eyelet (base color)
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

  // Re-center whole spinner assembly around (0,0)
  const fb = getPathsBounds(outerFrame);
  const cx = -fb.cx;
  const cy = -fb.cy;
  const cOuterFrame = translatePaths(outerFrame, cx, cy);

  // 1. Main Outer Frame Ring (Z = 0 .. H)
  slabs.push({
    part: 'base',
    regions: pathsToRegions(cOuterFrame),
    zStart: 0,
    depth: H,
    bevelMm: design.bevelEnabled ? 0.28 : 0,
  });

  // 2. Two Opposing Inward Pivot Trunnion Pins (9 o'clock & 3 o'clock, mid-height Z)
  // They extend 1.9 mm inward into the spinning disc's pivot channel so the coin flips 360 deg and NEVER falls out!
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

  // 3. Inner Spinning Coin Graphic (Initial + Script Name like Screenshot 3, or Name)
  const primaryText = name.trim() || 'Noah';
  let graphicPaths = toPaths([]);
  let autoFitScale = 1.0;

  if (design.spinnerStyle === 'initial_name') {
    const initialChar = primaryText.charAt(0).toUpperCase();
    const bigInitial = fitTextPaths(frontFont, initialChar, 27, 23, 25).paths;
    const nameFit = fitTextPaths(scriptFont, primaryText, Math.min(design.textSize, 11.5), 27.5, 11.5);
    autoFitScale = nameFit.scaleRatio;

    // Halo knock-out behind the overlapping script name so it reads razor-sharp like "N + Noah"!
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

  // 4. Inner Spinning Coin (accent color — white/silver disc in Screenshot 3!)
  // Bottom solid disc below pivot pins (Z = 0 .. H * 0.26)
  const botH = H * 0.26;
  slabs.push({
    part: 'accent',
    regions: pathsToRegions(discCircle),
    zStart: 0,
    depth: botH,
  });

  // Middle pivot-pocket disc (Z = H * 0.26 .. H * 0.74): has left/right sockets with 0.42 mm print-in-place clearance around pins!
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

  // Top disc collar recessed around flush front graphic (Z = H * 0.74 .. H)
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
  slabs.push({
    part: 'accent',
    regions: pathsToRegions(discTopAroundGraphic),
    zStart: Math.max(H * 0.74, topSolidEnd) - 0.02,
    depth: H - Math.max(H * 0.74, topSolidEnd) + 0.02,
    bevelMm: design.bevelEnabled ? 0.16 : 0,
  });

  // 5. Flush Multi-Color Front Graphic inlaid on top of the spinning coin!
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
    bounds: finalBounds,
    printBounds: finalBounds,
    baseAreaMm2: Math.PI * (R_OUT * R_OUT - R_IN * R_IN) + 60,
    frontAreaMm2: 240,
    accentAreaMm2: Math.PI * R_DISC * R_DISC,
    autoFitScale,
  };
}

// ============================================================================
// 3. TRUE PRINT-IN-PLACE ARTICULATED WIGGLING LETTERS (Screenshot 4!)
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
  // Chunky letter height so every stroke is wide enough to hold real 3D print-in-place hinge joints
  const letterFontSize = Math.max(17, design.textSize * 1.45);
  const JOINT_GAP = 3.0; // Clear air gap between adjacent moving letters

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
    // Slight 0.35 mm bolster on thin fonts + bridge floating dots (i/j) so every letter is 1 sturdy piece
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
      bounds: fallback,
      printBounds: fallback,
      baseAreaMm2: 0,
      frontAreaMm2: 0,
      accentAreaMm2: 0,
      autoFitScale: 1,
    };
  }

  // Helper: find solid anchor point on left or right edge of a letter near targetY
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

  // Build lower base letters, upper colored letter tops, and real 3D print-in-place hinge joints!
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

  // Real Print-in-Place Pin-in-Loop Clevis Hinge Joints between pieces[i] and pieces[i + 1]
  // Pin side (left letter): Bottom ear (0..0.28H) + Full-height Pin (r=1.35mm, 0..H) + Top ear (0.72H..H)
  // Loop side (right letter): Middle rotating collar (0.34H..0.66H, rOut=3.1mm, rIn=1.80mm -> 0.45mm clearance!)
  for (let i = 0; i < pieces.length - 1; i++) {
    const leftP = pieces[i];
    const rightP = pieces[i + 1];
    // Position joint along lower-middle third (just like JACK in image_4.png!)
    const targetY = -Math.min(leftP.bounds.height, rightP.bounds.height) * 0.16;
    const anchorL = findEdgeAnchor(leftP.paths, 'right', targetY);
    const anchorR = findEdgeAnchor(rightP.paths, 'left', targetY);

    const jx = (anchorL.x + anchorR.x) / 2;
    const jy = (anchorL.y + anchorR.y) / 2;

    const pinR = 1.35;
    const loopInnerR = 1.82; // 0.47 mm radial print-in-place clearance around pin!
    const loopOuterR = 3.15;

    // Pin clevis arm extending from left letter to (jx, jy)
    const earArm = makeCapsule(
      { x: anchorL.x - 1.6, y: anchorL.y },
      { x: jx, y: jy },
      1.9,
      10,
    );
    bottomEars = unionPaths(bottomEars, toPaths([earArm]));
    topEars = unionPaths(topEars, toPaths([earArm]));
    hingePins = unionPaths(hingePins, toPaths([makeCircle(jx, jy, pinR, 24)]));

    // Rotating loop extending from right letter around (jx, jy)
    const loopRing = makeCircle(jx, jy, loopOuterR, 28);
    const loopNeck = makeCapsule(
      { x: anchorR.x + 1.6, y: anchorR.y },
      { x: jx, y: jy },
      1.85,
      10,
    );
    const loopBore = makeCircle(jx, jy, loopInnerR, 24);
    // Trim any accidental overlap with left letter (keep 0.45mm clearance from left letter!)
    const leftKeepout = inflatePathsRound(leftP.paths, 0.45, 0.025);
    const rawLoop = diffPaths(unionPaths(toPaths([loopRing, loopNeck])), unionPaths(toPaths([loopBore]), leftKeepout));
    middleLoops = unionPaths(middleLoops, rawLoop);
  }

  // Key Ring Eyelet fused onto left side of the first letter (just like the blue loop on J in image_4.png!)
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

  // Re-center entire articulated word cleanly around (0, 0)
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

  // Assemble Z-layers cleanly so pin, ears, and loop NEVER fuse together!
  const earH = H * 0.28;
  const loopZ0 = H * 0.35; // ~0.30 mm vertical clearance above bottom ear
  const loopH = H * 0.30; // ~0.30 mm vertical clearance below top ear
  const topEarZ0 = H * 0.72;

  // 1. Lower base letters (Z = 0 .. H)
  slabs.push({
    part: 'base',
    regions: pathsToRegions(cLower),
    zStart: 0,
    depth: H,
  });
  // 2. Bottom hinge clevis ears (Z = 0 .. earH)
  if (cBotEars.length > 0) {
    slabs.push({
      part: 'base',
      regions: pathsToRegions(cBotEars),
      zStart: 0,
      depth: earH,
    });
  }
  // 3. Vertical hinge pins (Z = 0 .. H)
  if (cPins.length > 0) {
    slabs.push({
      part: 'base',
      regions: pathsToRegions(cPins),
      zStart: 0,
      depth: H,
    });
  }
  // 4. Top hinge clevis ears (Z = topEarZ0 .. H)
  if (cTopEars.length > 0) {
    slabs.push({
      part: 'base',
      regions: pathsToRegions(cTopEars),
      zStart: topEarZ0,
      depth: H - topEarZ0,
    });
  }
  // 5. Middle rotating hinge loops (Z = loopZ0 .. loopZ0 + loopH)
  if (cLoops.length > 0) {
    slabs.push({
      part: 'base',
      regions: pathsToRegions(cLoops),
      zStart: loopZ0,
      depth: loopH,
    });
  }
  // 6. Upper multi-color letter caps (Z = H .. H + topD)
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
    bounds: finalBounds,
    printBounds: finalBounds,
    baseAreaMm2: area,
    frontAreaMm2: area * 0.85,
    accentAreaMm2: 0,
    autoFitScale: 1.0,
  };
}

// ============================================================================
// Extrude a MechanicalAssemblyPlan into clean manifold Three.js meshes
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
