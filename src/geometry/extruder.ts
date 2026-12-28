import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { StudioDesignState } from '../store/useStudioStore';
import type { KeychainVectorModel, PlacedBatchItem, PolygonRegion } from './vectorBuilder';

export interface ExtrudedKeychainMeshes {
  base: THREE.BufferGeometry | null;
  frontText: THREE.BufferGeometry | null;
  backText: THREE.BufferGeometry | null;
}

export interface ExtrudedBatchMeshes {
  base: THREE.BufferGeometry | null;
  frontText: THREE.BufferGeometry | null;
  backText: THREE.BufferGeometry | null;
  /** Per-item geometries for crisp preview or inspection */
  items: Array<{
    name: string;
    offsetX: number;
    offsetY: number;
    meshes: ExtrudedKeychainMeshes;
  }>;
  estimatedVolumeMm3: {
    base: number;
    frontText: number;
    backText: number;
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
  // Keep only position + normal so mergeGeometries never fails on mismatched attributes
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

/**
 * Extrude 2D polygon regions from zStart to zStart + depth.
 * When topBevel > 0, adds a smooth chamfer on the top face only (leaving the bottom bed-side flat!).
 */
function extrudeRegions(
  regions: PolygonRegion[],
  zStart: number,
  depth: number,
  topBevelMm = 0,
): THREE.BufferGeometry | null {
  if (regions.length === 0 || depth <= 0.02) return null;
  const shapes = regionsToShapes(regions);
  if (shapes.length === 0) return null;

  const bevel = Math.min(topBevelMm, depth * 0.35, 0.35);
  const useBevel = bevel >= 0.04;

  // ExtrudeGeometry applies bevel symmetrically to both Z ends; to keep the bottom bed face 100% flat,
  // we extrude core height = depth - bevel, then clamp vertices below z=0 up to z=0!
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
    // Flatten bottom bevel back to exact z = 0 so the keychain sits 100% flush on the PEI plate
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) < 0) {
        pos.setZ(i, 0);
      }
    }
    pos.needsUpdate = true;
  }

  geo.translate(0, 0, zStart);
  const clean = normalizeGeometry(geo);
  geo.dispose();
  return clean;
}

/**
 * Convert a single KeychainVectorModel into separate manifold Base, Front Text, and Back Text geometries.
 */
export function extrudeKeychainModel(
  model: KeychainVectorModel,
  design: StudioDesignState,
  options?: { forExport?: boolean },
): ExtrudedKeychainMeshes {
  const H = Math.max(1.2, design.baseThickness);
  const D =
    design.textStyle === 'raised'
      ? Math.max(0.2, design.embossDepth)
      : Math.min(Math.max(0.2, design.embossDepth), Math.max(0.4, H - 0.6));

  const hasBack = design.backTextEnabled && model.backRegions.length > 0;
  const backD = hasBack ? Math.min(Math.max(0.2, design.backTextDepth), Math.max(0.4, H - 0.8)) : 0;

  // Tiny Z offset ONLY for Three.js viewport rendering so flush Inlay / Back Inlay have zero Z-fighting.
  // Exported STL / 3MF meshes use exact 0.000mm flush Z coordinates.
  const previewEpsilon = options?.forExport ? 0 : 0.025;

  const baseParts: Array<THREE.BufferGeometry | null> = [];
  const baseBevel = design.bevelEnabled ? 0.28 : 0;
  const textBevel = design.bevelEnabled && design.textStyle === 'raised' ? 0.16 : 0;

  if (design.textStyle === 'raised') {
    if (hasBack && backD > 0) {
      baseParts.push(extrudeRegions(model.baseMinusBackRegions, 0, backD, 0));
      baseParts.push(extrudeRegions(model.baseRegions, backD, H - backD, baseBevel));
    } else {
      baseParts.push(extrudeRegions(model.baseRegions, 0, H, baseBevel));
    }
  } else {
    // Inlay or Engraved: recess front text from (H - D) to H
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
    // Sink front text 0.05mm into base top when exporting so Bambu Studio bonds them cleanly with zero gap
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
    backText = extrudeRegions(
      model.backRegions,
      -previewEpsilon,
      backD + previewEpsilon,
      0,
    );
  }

  return { base, frontText, backText };
}

/**
 * Extrude an entire packed batch grid into both per-item meshes and combined multi-part plate meshes.
 */
export function extrudeBatchItems(
  items: PlacedBatchItem[],
  design: StudioDesignState,
  options?: { forExport?: boolean },
): ExtrudedBatchMeshes {
  const baseGeos: Array<THREE.BufferGeometry | null> = [];
  const frontGeos: Array<THREE.BufferGeometry | null> = [];
  const backGeos: Array<THREE.BufferGeometry | null> = [];

  const H = Math.max(1.2, design.baseThickness);
  const D =
    design.textStyle === 'raised'
      ? Math.max(0.2, design.embossDepth)
      : Math.min(Math.max(0.2, design.embossDepth), Math.max(0.4, H - 0.6));
  const backD = design.backTextEnabled ? Math.min(Math.max(0.2, design.backTextDepth), H - 0.8) : 0;

  let baseVol = 0;
  let frontVol = 0;
  let backVol = 0;

  const extrudedItems = items.map((item) => {
    const meshes = extrudeKeychainModel(item.model, design, options);

    if (meshes.base) {
      const placed = meshes.base.clone();
      placed.translate(item.offsetX, item.offsetY, 0);
      baseGeos.push(placed);
    }
    if (meshes.frontText) {
      const placed = meshes.frontText.clone();
      placed.translate(item.offsetX, item.offsetY, 0);
      frontGeos.push(placed);
    }
    if (meshes.backText) {
      const placed = meshes.backText.clone();
      placed.translate(item.offsetX, item.offsetY, 0);
      backGeos.push(placed);
    }

    const effectiveBaseVol =
      item.model.baseAreaMm2 * H -
      (design.textStyle !== 'raised' ? item.model.frontAreaMm2 * D : 0) -
      (design.backTextEnabled ? item.model.backAreaMm2 * backD : 0);
    baseVol += Math.max(0, effectiveBaseVol);
    frontVol += design.textStyle !== 'engraved' ? item.model.frontAreaMm2 * D : 0;
    backVol += design.backTextEnabled ? item.model.backAreaMm2 * backD : 0;

    return {
      name: item.model.name,
      offsetX: item.offsetX,
      offsetY: item.offsetY,
      meshes,
    };
  });

  return {
    base: safeMerge(baseGeos),
    frontText: safeMerge(frontGeos),
    backText: safeMerge(backGeos),
    items: extrudedItems,
    estimatedVolumeMm3: {
      base: baseVol,
      frontText: frontVol,
      backText: backVol,
      total: baseVol + frontVol + backVol,
    },
  };
}

export function disposeExtrudedBatch(batch: ExtrudedBatchMeshes | null): void {
  if (!batch) return;
  batch.base?.dispose();
  batch.frontText?.dispose();
  batch.backText?.dispose();
  for (const item of batch.items) {
    item.meshes.base?.dispose();
    item.meshes.frontText?.dispose();
    item.meshes.backText?.dispose();
  }
}
