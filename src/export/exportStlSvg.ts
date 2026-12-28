import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ExtrudedBatchMeshes } from '../geometry/extruder';
import type { BatchLayoutResult, PolygonRegion } from '../geometry/vectorBuilder';
import type { StudioDesignState } from '../store/useStudioStore';
import { triggerBinaryDownload } from './export3mf';

/**
 * Serializes a Three.js BufferGeometry into a standard binary STL Uint8Array (millimeters, Z-up).
 */
export function geometryToBinaryStl(geo: THREE.BufferGeometry): Uint8Array {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  const pos = nonIndexed.attributes.position;
  const triCount = Math.floor(pos.count / 3);

  const buffer = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const header = 'A1 Mini Keychain Studio - Binary STL (mm)';
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < header.length ? header.charCodeAt(i) : 0x20);
  }
  view.setUint32(80, triCount, true);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  let offset = 84;
  for (let i = 0; i < triCount; i++) {
    const idx = i * 3;
    vA.fromBufferAttribute(pos, idx);
    vB.fromBufferAttribute(pos, idx + 1);
    vC.fromBufferAttribute(pos, idx + 2);

    cb.subVectors(vC, vB);
    ab.subVectors(vA, vB);
    cb.cross(ab).normalize();

    // Facet normal
    view.setFloat32(offset, cb.x, true);
    view.setFloat32(offset + 4, cb.y, true);
    view.setFloat32(offset + 8, cb.z, true);
    offset += 12;

    // 3 vertices
    view.setFloat32(offset, vA.x, true);
    view.setFloat32(offset + 4, vA.y, true);
    view.setFloat32(offset + 8, vA.z, true);
    offset += 12;

    view.setFloat32(offset, vB.x, true);
    view.setFloat32(offset + 4, vB.y, true);
    view.setFloat32(offset + 8, vB.z, true);
    offset += 12;

    view.setFloat32(offset, vC.x, true);
    view.setFloat32(offset + 4, vC.y, true);
    view.setFloat32(offset + 8, vC.z, true);
    offset += 12;

    // Attribute byte count
    view.setUint16(offset, 0, true);
    offset += 2;
  }

  if (geo.index) {
    nonIndexed.dispose();
  }

  return new Uint8Array(buffer);
}

export type StlPartKind = 'combined' | 'base' | 'front' | 'back' | 'accent';

export function downloadBatchStl(
  batch: ExtrudedBatchMeshes,
  part: StlPartKind,
  design: StudioDesignState,
): boolean {
  let target: THREE.BufferGeometry | null = null;
  let shouldDispose = false;

  if (part === 'base') {
    target = batch.base;
  } else if (part === 'front') {
    target = batch.frontText;
  } else if (part === 'back') {
    target = batch.backText;
  } else if (part === 'accent') {
    target = batch.accent;
  } else {
    const parts = [batch.base, batch.frontText, batch.backText, batch.accent].filter(
      (g): g is THREE.BufferGeometry => !!g && g.attributes.position.count > 0,
    );
    if (parts.length === 1) {
      target = parts[0];
    } else if (parts.length > 1) {
      target = mergeGeometries(
        parts.map((p) => p.clone()),
        false,
      );
      shouldDispose = true;
    }
  }

  if (!target || target.attributes.position.count === 0) {
    return false;
  }

  const bytes = geometryToBinaryStl(target);
  if (shouldDispose) target.dispose();

  const count = batch.items.length;
  const suffix = part === 'combined' ? 'combined' : `${part}-only`;
  const slug =
    count === 1
      ? batch.items[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'keychain'
      : `batch-${count}x-${design.templateId}`;

  triggerBinaryDownload(bytes, `a1-mini-${slug}-${suffix}.stl`, 'model/stl');
  return true;
}

// ============================================================================
// Clean Vector .SVG Exporter (1:1 millimeters, separate Base / Front / Back layers)
// ============================================================================

function regionsToSvgPathD(regions: PolygonRegion[], offsetX: number, offsetY: number): string {
  const parts: string[] = [];
  const fmt = (n: number) => (Math.round(n * 1000) / 1000).toString();

  for (const reg of regions) {
    if (reg.outer.length >= 3) {
      parts.push(
        'M ' +
          reg.outer
            .map((p) => `${fmt(p.x + offsetX)} ${fmt(-(p.y + offsetY))}`)
            .join(' L ') +
          ' Z',
      );
    }
    for (const hole of reg.holes) {
      if (hole.length >= 3) {
        parts.push(
          'M ' +
            hole
              .map((p) => `${fmt(p.x + offsetX)} ${fmt(-(p.y + offsetY))}`)
              .join(' L ') +
            ' Z',
        );
      }
    }
  }
  return parts.join(' ');
}

export function buildBatchSvgString(layout: BatchLayoutResult, design: StudioDesignState): string {
  const pad = 6;
  const vbW = Math.max(20, layout.totalWidthMm + pad * 2);
  const vbH = Math.max(20, layout.totalHeightMm + pad * 2);
  const minX = -vbW / 2;
  const minY = -vbH / 2;

  const basePaths: string[] = [];
  const frontPaths: string[] = [];
  const backPaths: string[] = [];

  for (const item of layout.items) {
    const bD = regionsToSvgPathD(item.model.baseRegions, item.offsetX, item.offsetY);
    if (bD) basePaths.push(`    <path d="${bD}" fill="${design.baseColor}" fill-rule="evenodd" />`);

    const fD = regionsToSvgPathD(item.model.frontRegions, item.offsetX, item.offsetY);
    if (fD) frontPaths.push(`    <path d="${fD}" fill="${design.frontTextColor}" fill-rule="evenodd" />`);

    const bkD = regionsToSvgPathD(item.model.backRegions, item.offsetX, item.offsetY);
    if (bkD) {
      backPaths.push(
        `    <path d="${bkD}" fill="${design.backTextColor}" fill-opacity="0.45" fill-rule="evenodd" />`,
      );
    }
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vbW.toFixed(2)}mm" height="${vbH.toFixed(2)}mm" viewBox="${minX.toFixed(2)} ${minY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}">`,
    '  <title>A1 Mini Keychain Studio Vector Export</title>',
    '  <g id="base-layer">',
    ...basePaths,
    '  </g>',
    '  <g id="front-text-layer">',
    ...frontPaths,
    '  </g>',
    ...(backPaths.length > 0 ? ['  <g id="back-text-layer">', ...backPaths, '  </g>'] : []),
    '</svg>',
  ].join('\n');
}

export function downloadBatchSvg(layout: BatchLayoutResult, design: StudioDesignState): void {
  const svg = buildBatchSvgString(layout, design);
  const count = layout.items.length;
  const slug =
    count === 1
      ? layout.items[0].model.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'keychain'
      : `batch-${count}x-${design.templateId}`;
  triggerBinaryDownload(svg, `a1-mini-${slug}.svg`, 'image/svg+xml;charset=utf-8');
}
