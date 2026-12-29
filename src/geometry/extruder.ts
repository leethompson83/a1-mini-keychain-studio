import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { StudioDesignState } from '../store/useStudioStore';
import { extrudeMechanicalPlan, extrudeSlabRegions } from './mechanicalBuilder';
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
 * 100% mathematically manifold extrusion with optional top-edge chamfer.
 * Delegates to extrudeSlabRegions (Clipper exact inset chamfer + non-horizontal earcut rotation).
 */
export function extrudeRegions(
  regions: PolygonRegion[],
  zStart: number,
  depth: number,
  topBevelMm = 0,
): THREE.BufferGeometry | null {
  return extrudeSlabRegions(regions, zStart, depth, topBevelMm);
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
      backText: mech.backText,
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
  const baseBevel = design.bevelEnabled && design.textStyle === 'raised' ? 0.22 : 0;
  const textBevel =
    design.bevelEnabled && design.textStyle === 'raised' && design.templateId !== 'logo_qr'
      ? 0.14
      : 0;

  const hasNfcCavity =
    !!model.nfcPocket &&
    !!model.baseMinusNfcRegions &&
    model.baseMinusNfcRegions.length > 0 &&
    model.nfcPocket.zTop - model.nfcPocket.zBottom >= 0.35;

  // Note: stacked base slabs intentionally overlap by 0.02 mm in Z so zero outer perimeter edges coincide!
  const emitSolidOrCavitySpan = (z0: number, z1: number, topBevel: number) => {
    if (z1 - z0 <= 0.03) return;
    if (!hasNfcCavity || !model.nfcPocket || !model.baseMinusNfcRegions) {
      baseParts.push(extrudeRegions(model.baseRegions, z0, z1 - z0, topBevel));
      return;
    }
    const nz0 = Math.max(z0 + 0.08, model.nfcPocket.zBottom);
    const nz1 = Math.min(z1 - 0.08, model.nfcPocket.zTop);
    if (nz1 - nz0 < 0.3) {
      baseParts.push(extrudeRegions(model.baseRegions, z0, z1 - z0, topBevel));
      return;
    }
    // Lower solid floor below NFC tag
    baseParts.push(extrudeRegions(model.baseRegions, z0, nz0 - z0 + 0.02, 0));
    // Mid hollow cavity ring around NFC tag (overlaps slightly into floor & roof -> 0 shared Z-plane edges!)
    baseParts.push(extrudeRegions(model.baseMinusNfcRegions, nz0, nz1 - nz0, 0));
    // Upper solid roof sealing NFC tag inside
    baseParts.push(extrudeRegions(model.baseRegions, nz1 - 0.02, z1 - nz1 + 0.02, topBevel));
  };

  if (design.textStyle === 'raised') {
    if (hasBack && backD > 0) {
      baseParts.push(extrudeRegions(model.baseMinusBackRegions, 0, backD, 0));
      emitSolidOrCavitySpan(backD - 0.02, H, baseBevel);
    } else {
      emitSolidOrCavitySpan(0, H, baseBevel);
    }
  } else {
    const topRecessStart = Math.max(backD + 0.25, H - D);
    if (hasBack && backD > 0) {
      baseParts.push(extrudeRegions(model.baseMinusBackRegions, 0, backD, 0));
      if (topRecessStart > backD + 0.06) {
        emitSolidOrCavitySpan(backD - 0.02, topRecessStart + 0.02, 0);
      }
      baseParts.push(
        extrudeRegions(
          model.baseMinusFrontRegions,
          topRecessStart,
          H - topRecessStart,
          0,
        ),
      );
    } else {
      emitSolidOrCavitySpan(0, topRecessStart + 0.02, 0);
      baseParts.push(
        extrudeRegions(
          model.baseMinusFrontRegions,
          topRecessStart,
          H - topRecessStart,
          0,
        ),
      );
    }
  }

  const base = safeMerge(baseParts);

  let frontText: THREE.BufferGeometry | null = null;
  if (design.textStyle === 'raised' && model.frontRegions.length > 0) {
    const overlap = options?.forExport ? 0.04 : 0;
    frontText = extrudeRegions(model.frontRegions, H - overlap, D + overlap, textBevel);
  } else if (design.textStyle === 'inlay' && model.frontRegions.length > 0) {
    const topRecessStart = Math.max(backD + 0.25, H - D);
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
