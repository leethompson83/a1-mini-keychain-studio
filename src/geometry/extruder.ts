import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { StudioDesignState } from '../store/useStudioStore';
import { extrudeMechanicalPlan } from './mechanicalBuilder';
import type { KeychainVectorModel, PlacedBatchItem, PolygonRegion } from './vectorBuilder';

export interface ExtrudedKeychainMeshes {
  base: THREE.BufferGeometry | null;
  frontText: THREE.BufferGeometry | null;
  backText: THREE.BufferGeometry | null;
  /** 3rd filament part for Clicker Keycaps or Spinner Inner Coin */
  accent: THREE.BufferGeometry | null;
}

export interface ExtrudedBatchMeshes {
  base: THREE.BufferGeometry | null;
  frontText: THREE.BufferGeometry | null;
  backText: THREE.BufferGeometry | null;
  accent: THREE.BufferGeometry | null;
  items: Array<{
    name: string;
    offsetX: number;
    offsetY: number;
    rotated90: boolean;
    meshes: ExtrudedKeychainMeshes;
  }>;
  estimatedVolumeMm3: {
    base: number;
    frontText: number;
    backText: number;
    accent: number;
    total: number;
  };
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

function normalizeGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const attr of Object.keys(nonIndexed.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      nonIndexed.deleteAttribute(attr);
    }
  }
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function safeMerge(geos: Array<THREE.BufferGeometry | null>): THREE.BufferGeometry | null {
  const valid = geos.filter((g): g is THREE.BufferGeometry => !!g && g.attributes.position.count > 0);
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0];
  const merged = mergeGeometries(valid, false);
  for (const g of valid) g.dispose();
  if (!merged) return null;
  merged.computeVertexNormals();
  return merged;
}

function extrudeRegions(
  regions: PolygonRegion[],
  zStart: number,
  depth: number,
  topBevelMm = 0,
): THREE.BufferGeometry | null {
  if (regions.length === 0 || depth <= 0.02) return null;
  const shapes = regionsToShapes(regions);
  if (shapes.length === 0) return null;

  const bevel = Math.min(topBevelMm, 0.26);
  const useTopBevelCap = bevel >= 0.06 && depth >= bevel * 2.4 + 0.2;

  if (!useTopBevelCap) {
    const geo = new THREE.ExtrudeGeometry(shapes, {
      depth,
      bevelEnabled: false,
      curveSegments: 8,
    });
    geo.translate(0, 0, zStart);
    const clean = normalizeGeometry(geo);
    geo.dispose();
    return clean;
  }

  const lower = new THREE.ExtrudeGeometry(shapes, {
    depth: depth - bevel + 0.03,
    bevelEnabled: false,
    curveSegments: 8,
  });
  lower.translate(0, 0, zStart);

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

  const merged = safeMerge([normalizeGeometry(lower), normalizeGeometry(cap)]);
  lower.dispose();
  cap.dispose();
  return merged;
}

export function extrudeKeychainModel(
  model: KeychainVectorModel,
  design: StudioDesignState,
  options?: { forExport?: boolean },
): ExtrudedKeychainMeshes {
  // True 3D Mechanical Assembly path (MX Clicker, Coin Spinner, Articulated Wiggling Letters)
  if (model.mechanicalPlan) {
    const mech = extrudeMechanicalPlan(model.mechanicalPlan);
    return {
      base: mech.base,
      frontText: mech.frontText,
      backText: null,
      accent: mech.accent,
    };
  }

  const H = Math.max(1.2, design.baseThickness);
  const D =
    design.textStyle === 'raised'
      ? Math.max(0.2, design.embossDepth)
      : Math.min(Math.max(0.2, design.embossDepth), Math.max(0.4, H - 0.6));

  const hasBack = design.backTextEnabled && model.backRegions.length > 0;
  const backD = hasBack ? Math.min(Math.max(0.2, design.backTextDepth), Math.max(0.4, H - 0.8)) : 0;

  const previewEpsilon = options?.forExport ? 0 : 0.025;

  const baseParts: Array<THREE.BufferGeometry | null> = [];
  const baseBevel = design.bevelEnabled ? 0.24 : 0;
  // Never bevel 1mm QR code squares so every module stays razor-sharp and 100% manifold for scanning
  const textBevel =
    design.bevelEnabled && design.textStyle === 'raised' && design.templateId !== 'logo_qr'
      ? 0.14
      : 0;

  if (design.textStyle === 'raised') {
    if (hasBack && backD > 0) {
      baseParts.push(extrudeRegions(model.baseMinusBackRegions, 0, backD, 0));
      baseParts.push(extrudeRegions(model.baseRegions, backD, H - backD, baseBevel));
    } else {
      baseParts.push(extrudeRegions(model.baseRegions, 0, H, baseBevel));
    }
  } else {
    const topRecessStart = Math.max(backD + 0.2, H - D);
    if (hasBack && backD > 0) {
      baseParts.push(extrudeRegions(model.baseMinusBackRegions, 0, backD, 0));
      if (topRecessStart > backD + 0.05) {
        baseParts.push(extrudeRegions(model.baseRegions, backD, topRecessStart - backD, 0));
      }
      baseParts.push(
        extrudeRegions(model.baseMinusFrontRegions, topRecessStart, H - topRecessStart, baseBevel),
      );
    } else {
      baseParts.push(extrudeRegions(model.baseRegions, 0, topRecessStart, 0));
      baseParts.push(
        extrudeRegions(model.baseMinusFrontRegions, topRecessStart, H - topRecessStart, baseBevel),
      );
    }
  }

  const base = safeMerge(baseParts);

  let frontText: THREE.BufferGeometry | null = null;
  if (design.textStyle === 'raised' && model.frontRegions.length > 0) {
    const overlap = options?.forExport ? 0.04 : 0;
    frontText = extrudeRegions(model.frontRegions, H - overlap, D + overlap, textBevel);
  } else if (design.textStyle === 'inlay' && model.frontRegions.length > 0) {
    const topRecessStart = Math.max(backD + 0.2, H - D);
    frontText = extrudeRegions(
      model.frontRegions,
      topRecessStart,
      H - topRecessStart + previewEpsilon,
      0,
    );
  }

  let backText: THREE.BufferGeometry | null = null;
  if (hasBack && backD > 0) {
    backText = extrudeRegions(model.backRegions, -previewEpsilon, backD + previewEpsilon, 0);
  }

  return { base, frontText, backText, accent: null };
}

export function extrudeBatchItems(
  items: PlacedBatchItem[],
  design: StudioDesignState,
  options?: { forExport?: boolean },
): ExtrudedBatchMeshes {
  const baseGeos: Array<THREE.BufferGeometry | null> = [];
  const frontGeos: Array<THREE.BufferGeometry | null> = [];
  const backGeos: Array<THREE.BufferGeometry | null> = [];
  const accentGeos: Array<THREE.BufferGeometry | null> = [];

  const H = Math.max(1.2, design.baseThickness);
  const D =
    design.textStyle === 'raised'
      ? Math.max(0.2, design.embossDepth)
      : Math.min(Math.max(0.2, design.embossDepth), Math.max(0.4, H - 0.6));
  const backD = design.backTextEnabled ? Math.min(Math.max(0.2, design.backTextDepth), H - 0.8) : 0;

  let baseVol = 0;
  let frontVol = 0;
  let backVol = 0;
  let accentVol = 0;

  const transformForPlate = (
    geo: THREE.BufferGeometry,
    offsetX: number,
    offsetY: number,
    rotated90: boolean,
  ): THREE.BufferGeometry => {
    const placed = geo.clone();
    if (rotated90) placed.rotateZ(Math.PI / 2);
    placed.translate(offsetX, offsetY, 0);
    return placed;
  };

  const extrudedItems = items.map((item) => {
    const meshes = extrudeKeychainModel(item.model, design, options);

    if (meshes.base) {
      baseGeos.push(transformForPlate(meshes.base, item.offsetX, item.offsetY, item.rotated90));
    }
    if (meshes.frontText) {
      frontGeos.push(transformForPlate(meshes.frontText, item.offsetX, item.offsetY, item.rotated90));
    }
    if (meshes.backText) {
      backGeos.push(transformForPlate(meshes.backText, item.offsetX, item.offsetY, item.rotated90));
    }
    if (meshes.accent) {
      accentGeos.push(transformForPlate(meshes.accent, item.offsetX, item.offsetY, item.rotated90));
    }

    const heightMult = design.templateId === 'clicker' ? 9.5 : H;
    const effectiveBaseVol =
      item.model.baseAreaMm2 * heightMult -
      (design.textStyle !== 'raised' && !item.model.mechanicalPlan ? item.model.frontAreaMm2 * D : 0) -
      (design.backTextEnabled ? item.model.backAreaMm2 * backD : 0);
    baseVol += Math.max(0, effectiveBaseVol);
    frontVol += design.textStyle !== 'engraved' ? item.model.frontAreaMm2 * D : 0;
    backVol += design.backTextEnabled ? item.model.backAreaMm2 * backD : 0;
    accentVol += item.model.accentAreaMm2 * (design.templateId === 'clicker' ? 4.2 : H);

    return {
      name: item.model.name,
      offsetX: item.offsetX,
      offsetY: item.offsetY,
      rotated90: item.rotated90,
      meshes,
    };
  });

  return {
    base: safeMerge(baseGeos),
    frontText: safeMerge(frontGeos),
    backText: safeMerge(backGeos),
    accent: safeMerge(accentGeos),
    items: extrudedItems,
    estimatedVolumeMm3: {
      base: baseVol,
      frontText: frontVol,
      backText: backVol,
      accent: accentVol,
      total: baseVol + frontVol + backVol + accentVol,
    },
  };
}

export function disposeExtrudedBatch(batch: ExtrudedBatchMeshes | null): void {
  if (!batch) return;
  batch.base?.dispose();
  batch.frontText?.dispose();
  batch.backText?.dispose();
  batch.accent?.dispose();
  for (const item of batch.items) {
    item.meshes.base?.dispose();
    item.meshes.frontText?.dispose();
    item.meshes.backText?.dispose();
    item.meshes.accent?.dispose();
  }
}
