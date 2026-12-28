import { strToU8, zipSync } from 'fflate';
import type * as THREE from 'three';
import type { ExtrudedBatchMeshes } from '../geometry/extruder';
import type { StudioDesignState } from '../store/useStudioStore';

function normalizeHexAlpha(hex: string): string {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toUpperCase()}FF`;
  if (/^[0-9a-fA-F]{8}$/.test(clean)) return `#${clean.toUpperCase()}`;
  return '#1F2937FF';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function geometryTo3mfMeshXml(
  geo: THREE.BufferGeometry,
  objectId: number,
  name: string,
  materialIndex: number,
): string {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  const pos = nonIndexed.attributes.position;
  const vertCount = pos.count;

  const vertMap = new Map<string, number>();
  const vertices: string[] = [];
  const triangles: string[] = [];

  const getIndex = (x: number, y: number, z: number): number => {
    const rx = Math.round(x * 10000) / 10000;
    const ry = Math.round(y * 10000) / 10000;
    const rz = Math.round(z * 10000) / 10000;
    const key = `${rx}|${ry}|${rz}`;
    const existing = vertMap.get(key);
    if (existing !== undefined) return existing;
    const idx = vertices.length;
    vertMap.set(key, idx);
    vertices.push(`          <vertex x="${rx}" y="${ry}" z="${rz}" />`);
    return idx;
  };

  for (let i = 0; i + 2 < vertCount; i += 3) {
    const v1 = getIndex(pos.getX(i), pos.getY(i), pos.getZ(i));
    const v2 = getIndex(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1));
    const v3 = getIndex(pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    if (v1 !== v2 && v2 !== v3 && v3 !== v1) {
      triangles.push(`          <triangle v1="${v1}" v2="${v2}" v3="${v3}" />`);
    }
  }

  if (geo.index) {
    nonIndexed.dispose();
  }

  return [
    `    <object id="${objectId}" name="${escapeXml(name)}" type="model" pid="1" pindex="${materialIndex}">`,
    '      <mesh>',
    '        <vertices>',
    ...vertices,
    '        </vertices>',
    '        <triangles>',
    ...triangles,
    '        </triangles>',
    '      </mesh>',
    '    </object>',
  ].join('\n');
}

export function buildBatch3mfBytes(
  batch: ExtrudedBatchMeshes,
  design: StudioDesignState,
): Uint8Array {
  const baseHex = normalizeHexAlpha(design.baseColor);
  const frontHex = normalizeHexAlpha(design.frontTextColor);
  const backHex = normalizeHexAlpha(design.backTextColor);
  const accentHex = normalizeHexAlpha(
    design.templateId === 'clicker' ? design.clickerKeycapColor : design.spinnerDiscColor,
  );

  const objectBlocks: string[] = [];
  const buildItems: string[] = [];

  let nextId = 2;
  const plateCenterX = 90;
  const plateCenterY = 90;

  for (let i = 0; i < batch.items.length; i++) {
    const item = batch.items[i];
    const safeName = item.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || `Item_${i + 1}`;
    const componentLines: string[] = [];

    if (item.meshes.base && item.meshes.base.attributes.position.count > 0) {
      const id = nextId++;
      objectBlocks.push(geometryTo3mfMeshXml(item.meshes.base, id, `${safeName}_Base`, 0));
      componentLines.push(`        <component objectid="${id}" />`);
    }
    if (item.meshes.frontText && item.meshes.frontText.attributes.position.count > 0) {
      const id = nextId++;
      objectBlocks.push(geometryTo3mfMeshXml(item.meshes.frontText, id, `${safeName}_FrontText`, 1));
      componentLines.push(`        <component objectid="${id}" />`);
    }
    if (item.meshes.backText && item.meshes.backText.attributes.position.count > 0) {
      const id = nextId++;
      objectBlocks.push(geometryTo3mfMeshXml(item.meshes.backText, id, `${safeName}_BackText`, 2));
      componentLines.push(`        <component objectid="${id}" />`);
    }
    if (item.meshes.accent && item.meshes.accent.attributes.position.count > 0) {
      const id = nextId++;
      const accentName = design.templateId === 'clicker' ? 'Keycaps' : 'SpinnerDisc';
      objectBlocks.push(geometryTo3mfMeshXml(item.meshes.accent, id, `${safeName}_${accentName}`, 3));
      componentLines.push(`        <component objectid="${id}" />`);
    }

    if (componentLines.length > 0) {
      const assemblyId = nextId++;
      objectBlocks.push(
        [
          `    <object id="${assemblyId}" name="Keychain_${escapeXml(safeName)}" type="model">`,
          '      <components>',
          ...componentLines,
          '      </components>',
          '    </object>',
        ].join('\n'),
      );
      const tx = Math.round((plateCenterX + item.offsetX) * 1000) / 1000;
      const ty = Math.round((plateCenterY + item.offsetY) * 1000) / 1000;
      // 3MF 3x4 affine matrix: 90° CCW around Z is [0 1 0  -1 0 0  0 0 1  tx ty 0]
      const transform = item.rotated90
        ? `0 1 0 -1 0 0 0 0 1 ${tx} ${ty} 0`
        : `1 0 0 0 1 0 0 0 1 ${tx} ${ty} 0`;
      buildItems.push(`    <item objectid="${assemblyId}" transform="${transform}" />`);
    }
  }

  const modelXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">',
    '  <metadata name="Title">A1 Mini Keychain Studio Batch</metadata>',
    '  <metadata name="Application">A1 Mini Keychain Studio</metadata>',
    `  <metadata name="CreationDate">${new Date().toISOString()}</metadata>`,
    '  <resources>',
    '    <basematerials id="1">',
    `      <base name="Base" displaycolor="${baseHex}" />`,
    `      <base name="Front Text" displaycolor="${frontHex}" />`,
    `      <base name="Back Text" displaycolor="${backHex}" />`,
    `      <base name="Keycap / Disc" displaycolor="${accentHex}" />`,
    '    </basematerials>',
    ...objectBlocks,
    '  </resources>',
    '  <build>',
    ...buildItems,
    '  </build>',
    '</model>',
  ].join('\n');

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />',
    '  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />',
    '</Types>',
  ].join('\n');

  const relsXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />',
    '</Relationships>',
  ].join('\n');

  return zipSync(
    {
      '[Content_Types].xml': strToU8(contentTypesXml),
      '_rels/.rels': strToU8(relsXml),
      '3D/3dmodel.model': strToU8(modelXml),
    },
    { level: 6 },
  );
}

export function triggerBinaryDownload(bytes: Uint8Array | string, filename: string, mime: string): void {
  let blob: Blob;
  if (typeof bytes === 'string') {
    blob = new Blob([bytes], { type: mime });
  } else {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    blob = new Blob([copy], { type: mime });
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadBatch3mf(batch: ExtrudedBatchMeshes, design: StudioDesignState): number {
  const bytes = buildBatch3mfBytes(batch, design);
  const count = batch.items.length;
  const slug =
    count === 1
      ? batch.items[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'keychain'
      : `batch-${count}x-${design.templateId}`;
  triggerBinaryDownload(bytes, `a1-mini-${slug}.3mf`, 'model/3mf');
  return bytes.byteLength;
}
