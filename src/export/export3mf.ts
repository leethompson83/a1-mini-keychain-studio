import { strToU8, zipSync } from 'fflate';
import type * as THREE from 'three';
import type { ExtrudedBatchMeshes } from '../geometry/extruder';
import type { StudioDesignState } from '../store/useStudioStore';

export type Clicker3mfPlateMode = 'two_plate' | 'plate1_base' | 'plate2_keycaps';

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

function makeUuid(prefixHex: number, tagHex: number, seq: number): string {
  const p = (prefixHex >>> 0).toString(16).padStart(8, '0');
  const t = (tagHex & 0xffff).toString(16).padStart(4, '0');
  const s = (seq >>> 0).toString(16).padStart(12, '0');
  return `${p}-${t}-4000-8000-${s}`;
}

interface IndexedMeshXmlResult {
  xml: string;
  faceCount: number;
}

function geometryTo3mfMeshXml(
  geo: THREE.BufferGeometry,
  objectId: number,
  name: string,
  materialIndex: number,
  shiftX = 0,
  shiftY = 0,
  uuid?: string,
): IndexedMeshXmlResult {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  const pos = nonIndexed.attributes.position;
  const vertCount = pos.count;

  const vertMap = new Map<string, number>();
  const vertices: string[] = [];
  const triangles: string[] = [];

  const getIndex = (x: number, y: number, z: number): number => {
    const rx = Math.round((x + shiftX) * 10000) / 10000;
    const ry = Math.round((y + shiftY) * 10000) / 10000;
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

  const uuidAttr = uuid ? ` p:UUID="${uuid}"` : '';
  const xml = [
    `    <object id="${objectId}"${uuidAttr} name="${escapeXml(name)}" type="model" pid="1" pindex="${materialIndex}">`,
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

  return { xml, faceCount: triangles.length };
}

interface SubAssemblyPart {
  name: string;
  geo: THREE.BufferGeometry;
  /** 0-based index into <basematerials id="1"> */
  materialIndex: number;
  /** 1-based Bambu Studio filament slot */
  extruderSlot: number;
}

interface SubAssembly {
  name: string;
  parts: SubAssemblyPart[];
  width: number;
  height: number;
  cx: number;
  cy: number;
}

interface PlacedSubAssembly {
  assembly: SubAssembly;
  offsetX: number;
  offsetY: number;
  rotated90: boolean;
}

function getCombinedXYBounds(geos: THREE.BufferGeometry[]): {
  width: number;
  height: number;
  cx: number;
  cy: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const geo of geos) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { width: 10, height: 10, cx: 0, cy: 0 };
  }
  return {
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

function packSubAssembliesOnPlate(
  assemblies: SubAssembly[],
  spacingMm: number,
  bedUsableMm = 176,
): PlacedSubAssembly[] {
  if (assemblies.length === 0) return [];
  if (assemblies.length === 1) {
    return [{ assembly: assemblies[0], offsetX: 0, offsetY: 0, rotated90: false }];
  }

  const spacing = Math.max(2, spacingMm);

  const tryShelf = (targetW: number, rotated90: boolean) => {
    interface Row {
      items: Array<{ assembly: SubAssembly; w: number; h: number }>;
      width: number;
      height: number;
    }
    const rows: Row[] = [];
    let curr: Row = { items: [], width: 0, height: 0 };

    for (const assembly of assemblies) {
      const w = rotated90 ? assembly.height : assembly.width;
      const h = rotated90 ? assembly.width : assembly.height;
      const nextW = curr.items.length === 0 ? w : curr.width + spacing + w;
      if (curr.items.length > 0 && nextW > targetW) {
        rows.push(curr);
        curr = { items: [{ assembly, w, h }], width: w, height: h };
      } else {
        curr.items.push({ assembly, w, h });
        curr.width = nextW;
        curr.height = Math.max(curr.height, h);
      }
    }
    if (curr.items.length > 0) rows.push(curr);

    const totalW = rows.reduce((a, r) => Math.max(a, r.width), 0);
    const totalH =
      rows.reduce((a, r) => a + r.height, 0) + Math.max(0, rows.length - 1) * spacing;
    const fits = totalW <= bedUsableMm && totalH <= bedUsableMm;

    const placed: PlacedSubAssembly[] = [];
    let cy = totalH / 2;
    for (const r of rows) {
      let cx = -r.width / 2;
      const rowY = cy - r.height / 2;
      for (const entry of r.items) {
        placed.push({
          assembly: entry.assembly,
          offsetX: cx + entry.w / 2,
          offsetY: rowY,
          rotated90,
        });
        cx += entry.w + spacing;
      }
      cy -= r.height + spacing;
    }
    const score =
      (fits ? 0 : 1e9) + totalW * totalH + Math.max(totalW, totalH) * 18 + (rotated90 ? 180 : 0);
    return { placed, score };
  };

  let best: { placed: PlacedSubAssembly[]; score: number } | null = null;
  for (const rot of [false, true]) {
    for (const tw of [bedUsableMm, bedUsableMm * 0.88, bedUsableMm * 0.72]) {
      const cand = tryShelf(tw, rot);
      if (!best || cand.score < best.score) best = cand;
    }
  }
  return best!.placed;
}

function buildClickerSubAssemblies(batch: ExtrudedBatchMeshes): {
  plate1Housings: SubAssembly[];
  plate2Keycaps: SubAssembly[];
} {
  const plate1Housings: SubAssembly[] = [];
  const plate2Keycaps: SubAssembly[] = [];

  for (let i = 0; i < batch.items.length; i++) {
    const item = batch.items[i];
    const safeName = item.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 20) || `Item_${i + 1}`;
    const tag = batch.items.length > 1 ? `${i + 1}_${safeName}` : safeName;

    // Plate 1: Base Housing (Slot 1) + Flush Back Text (Slot 4)
    const housingParts: SubAssemblyPart[] = [];
    if (item.meshes.base && item.meshes.base.attributes.position.count > 0) {
      housingParts.push({
        name: `Housing_${tag}_Base`,
        geo: item.meshes.base,
        materialIndex: 0,
        extruderSlot: 1,
      });
    }
    if (item.meshes.backText && item.meshes.backText.attributes.position.count > 0) {
      housingParts.push({
        name: `Housing_${tag}_BackText`,
        geo: item.meshes.backText,
        materialIndex: 2,
        extruderSlot: 4,
      });
    }
    if (housingParts.length > 0) {
      const b = getCombinedXYBounds(housingParts.map((p) => p.geo));
      plate1Housings.push({
        name: `Housing_${tag}`,
        parts: housingParts,
        ...b,
      });
    }

    // Plate 2: Face-Down Keycaps (Slot 2) + Flush Legends (Slot 3)
    const keycapParts: SubAssemblyPart[] = [];
    if (item.meshes.accent && item.meshes.accent.attributes.position.count > 0) {
      keycapParts.push({
        name: `Keycaps_${tag}_Body`,
        geo: item.meshes.accent,
        materialIndex: 3,
        extruderSlot: 2,
      });
    }
    if (item.meshes.frontText && item.meshes.frontText.attributes.position.count > 0) {
      keycapParts.push({
        name: `Keycaps_${tag}_Legends`,
        geo: item.meshes.frontText,
        materialIndex: 1,
        extruderSlot: 3,
      });
    }
    if (keycapParts.length > 0) {
      const b = getCombinedXYBounds(keycapParts.map((p) => p.geo));
      plate2Keycaps.push({
        name: `Keycaps_${tag}`,
        parts: keycapParts,
        ...b,
      });
    }
  }

  return { plate1Housings, plate2Keycaps };
}

function makeTransformStr(tx: number, ty: number, rotated90: boolean): string {
  const rx = Math.round(tx * 1000) / 1000;
  const ry = Math.round(ty * 1000) / 1000;
  return rotated90
    ? `0 1 0 -1 0 0 0 0 1 ${rx} ${ry} 0`
    : `1 0 0 0 1 0 0 0 1 ${rx} ${ry} 0`;
}

/**
 * Builds a native Bambu Studio 2-Plate 3MF project for MX Clicker:
 * - Plate 1 ("Base Housing", centered at 90, 90): Housings (Slot 1) + optional Flush Back Text (Slot 4)
 * - Plate 2 ("Keycaps (Face-Down)", centered at 306, 90 = 180*1.2 + 90): Keycaps (Slot 2) + Legends (Slot 3)
 *
 * Uses Bambu Studio's 3MF Production extension (3D/Objects/object_N.model + Metadata/model_settings.config)
 * WITHOUT overwriting the user's printer/filament presets (omits project_settings.config), while also
 * embedding <basematerials> hex colors so standard 3MF viewers render every color accurately.
 */
function buildClickerTwoPlateBambu3mf(
  batch: ExtrudedBatchMeshes,
  design: StudioDesignState,
): Uint8Array {
  const baseHex = normalizeHexAlpha(design.baseColor);
  const frontHex = normalizeHexAlpha(design.frontTextColor);
  const backHex = normalizeHexAlpha(design.backTextColor);
  const accentHex = normalizeHexAlpha(design.clickerKeycapColor);

  const { plate1Housings, plate2Keycaps } = buildClickerSubAssemblies(batch);
  const spacing = Math.max(2, design.batchSpacing);
  const placedPlate1 = packSubAssembliesOnPlate(plate1Housings, spacing, 176);
  const placedPlate2 = packSubAssembliesOnPlate(plate2Keycaps, spacing, 176);

  // Exact Bambu Studio A1 Mini (180x180mm) plate origins:
  // Plate 1: origin (0, 0)   -> center (90, 90)
  // Plate 2: origin (216, 0) -> center (306, 90), where 216 = 180 * (1 + 1/5) per PartPlate.cpp
  const PLATE1_CENTER_X = 90;
  const PLATE2_CENTER_X = 306;
  const PLATE_CENTER_Y = 90;

  const baseMaterialsXml = [
    '    <basematerials id="1">',
    `      <base name="Base Housing" displaycolor="${baseHex}" />`,
    `      <base name="Keycap Legends" displaycolor="${frontHex}" />`,
    `      <base name="Back Text" displaycolor="${backHex}" />`,
    `      <base name="Keycap Body" displaycolor="${accentHex}" />`,
    '    </basematerials>',
  ].join('\n');

  const files: Record<string, Uint8Array> = {};
  const modelRelLines: string[] = [];
  const rootObjectBlocks: string[] = [];
  const buildItems: string[] = [];
  const configObjectBlocks: string[] = [];
  const plate1Instances: string[] = [];
  const plate2Instances: string[] = [];
  const assembleItems: string[] = [];

  let nextObjId = 2;
  let nextIdentifyId = 100;

  const emitPlacedGroup = (
    placedList: PlacedSubAssembly[],
    plateIndex: 1 | 2,
    plateCenterX: number,
  ) => {
    for (const placed of placedList) {
      const objId = nextObjId++;
      const identifyId = nextIdentifyId++;
      const objFilePath = `3D/Objects/object_${objId}.model`;
      const objRelPath = `/${objFilePath}`;
      const { assembly } = placed;

      const subModelObjects: string[] = [];
      const componentLines: string[] = [];
      const partConfigBlocks: string[] = [];
      let totalFaces = 0;

      for (let pIdx = 0; pIdx < assembly.parts.length; pIdx++) {
        const part = assembly.parts[pIdx];
        const partId = pIdx + 2;
        const partUuid = makeUuid(objId, 0x1000 + partId, partId);
        const compUuid = makeUuid(objId, 0x2000 + partId, partId);

        const meshRes = geometryTo3mfMeshXml(
          part.geo,
          partId,
          part.name,
          part.materialIndex,
          -assembly.cx,
          -assembly.cy,
          partUuid,
        );
        totalFaces += meshRes.faceCount;
        subModelObjects.push(meshRes.xml);
        componentLines.push(
          `        <component p:path="${objRelPath}" objectid="${partId}" p:UUID="${compUuid}" transform="1 0 0 0 1 0 0 0 1 0 0 0" />`,
        );

        partConfigBlocks.push(
          [
            `    <part id="${partId}" subtype="normal_part">`,
            `      <metadata key="name" value="${escapeXml(part.name)}"/>`,
            `      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>`,
            `      <metadata key="extruder" value="${part.extruderSlot}"/>`,
            `      <mesh_stat face_count="${meshRes.faceCount}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>`,
            '    </part>',
          ].join('\n'),
        );
      }

      const subModelXml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">',
        '  <metadata name="BambuStudio:3mfVersion">1</metadata>',
        '  <resources>',
        baseMaterialsXml,
        ...subModelObjects,
        '  </resources>',
        '  <build />',
        '</model>',
      ].join('\n');

      files[objFilePath] = strToU8(subModelXml);
      modelRelLines.push(
        `  <Relationship Target="${objRelPath}" Id="rel-${objId}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />`,
      );

      const assemblyUuid = makeUuid(objId, 0x3000, objId);
      const itemUuid = makeUuid(objId, 0x4000, objId);
      rootObjectBlocks.push(
        [
          `    <object id="${objId}" p:UUID="${assemblyUuid}" name="${escapeXml(assembly.name)}" type="model">`,
          '      <components>',
          ...componentLines,
          '      </components>',
          '    </object>',
        ].join('\n'),
      );

      const tx = plateCenterX + placed.offsetX;
      const ty = PLATE_CENTER_Y + placed.offsetY;
      const transform = makeTransformStr(tx, ty, placed.rotated90);
      buildItems.push(
        `    <item objectid="${objId}" p:UUID="${itemUuid}" transform="${transform}" printable="1" />`,
      );

      const primaryExtruder = assembly.parts[0]?.extruderSlot ?? 1;
      configObjectBlocks.push(
        [
          `  <object id="${objId}">`,
          `    <metadata key="name" value="${escapeXml(assembly.name)}"/>`,
          `    <metadata key="extruder" value="${primaryExtruder}"/>`,
          `    <metadata face_count="${totalFaces}"/>`,
          ...partConfigBlocks,
          '  </object>',
        ].join('\n'),
      );

      const instanceBlock = [
        '    <model_instance>',
        `      <metadata key="object_id" value="${objId}"/>`,
        '      <metadata key="instance_id" value="0"/>',
        `      <metadata key="identify_id" value="${identifyId}"/>`,
        '    </model_instance>',
      ].join('\n');

      if (plateIndex === 1) {
        plate1Instances.push(instanceBlock);
      } else {
        plate2Instances.push(instanceBlock);
      }

      assembleItems.push(
        `    <assemble_item object_id="${objId}" instance_id="0" transform="${transform}" offset="0 0 0" />`,
      );
    }
  };

  emitPlacedGroup(placedPlate1, 1, PLATE1_CENTER_X);
  emitPlacedGroup(placedPlate2, 2, PLATE2_CENTER_X);

  const dateOnly = new Date().toISOString().slice(0, 10);
  const rootModelXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">',
    '  <metadata name="Application">BambuStudio-01.10.01.50</metadata>',
    '  <metadata name="BambuStudio:3mfVersion">1</metadata>',
    '  <metadata name="Title">A1 Mini Keychain Studio - MX Clicker 2-Plate</metadata>',
    `  <metadata name="CreationDate">${dateOnly}</metadata>`,
    `  <metadata name="ModificationDate">${dateOnly}</metadata>`,
    '  <resources>',
    baseMaterialsXml,
    ...rootObjectBlocks,
    '  </resources>',
    `  <build p:UUID="${makeUuid(0xbeef, 0x0001, 1)}">`,
    ...buildItems,
    '  </build>',
    '</model>',
  ].join('\n');

  const plateBlocks: string[] = [];
  if (plate1Instances.length > 0) {
    plateBlocks.push(
      [
        '  <plate>',
        '    <metadata key="plater_id" value="1"/>',
        '    <metadata key="plater_name" value="Base Housing"/>',
        '    <metadata key="locked" value="false"/>',
        ...plate1Instances,
        '  </plate>',
      ].join('\n'),
    );
  }
  if (plate2Instances.length > 0) {
    plateBlocks.push(
      [
        '  <plate>',
        `    <metadata key="plater_id" value="${plateBlocks.length + 1}"/>`,
        '    <metadata key="plater_name" value="Keycaps (Face-Down)"/>',
        '    <metadata key="locked" value="false"/>',
        ...plate2Instances,
        '  </plate>',
      ].join('\n'),
    );
  }

  const modelSettingsXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<config>',
    ...configObjectBlocks,
    ...plateBlocks,
    '  <assemble>',
    ...assembleItems,
    '  </assemble>',
    '</config>',
  ].join('\n');

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />',
    '  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />',
    '  <Default Extension="config" ContentType="text/xml" />',
    '</Types>',
  ].join('\n');

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />',
    '</Relationships>',
  ].join('\n');

  const modelRelsXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    ...modelRelLines,
    '</Relationships>',
  ].join('\n');

  files['[Content_Types].xml'] = strToU8(contentTypesXml);
  files['_rels/.rels'] = strToU8(rootRelsXml);
  files['3D/_rels/3dmodel.model.rels'] = strToU8(modelRelsXml);
  files['3D/3dmodel.model'] = strToU8(rootModelXml);
  files['Metadata/model_settings.config'] = strToU8(modelSettingsXml);

  return zipSync(files, { level: 6 });
}

/**
 * Builds a clean standalone single-plate .3MF for either Plate 1 (Base Housings)
 * or Plate 2 (Face-Down Keycaps), centered at (90, 90) on the A1 Mini bed.
 */
function buildClickerSinglePlate3mf(
  batch: ExtrudedBatchMeshes,
  design: StudioDesignState,
  mode: 'plate1_base' | 'plate2_keycaps',
): Uint8Array {
  const { plate1Housings, plate2Keycaps } = buildClickerSubAssemblies(batch);
  const assemblies = mode === 'plate1_base' ? plate1Housings : plate2Keycaps;
  const placedList = packSubAssembliesOnPlate(assemblies, Math.max(2, design.batchSpacing), 176);

  const baseHex = normalizeHexAlpha(design.baseColor);
  const frontHex = normalizeHexAlpha(design.frontTextColor);
  const backHex = normalizeHexAlpha(design.backTextColor);
  const accentHex = normalizeHexAlpha(design.clickerKeycapColor);

  const objectBlocks: string[] = [];
  const buildItems: string[] = [];
  let nextId = 2;

  for (const placed of placedList) {
    const { assembly } = placed;
    const componentLines: string[] = [];

    for (const part of assembly.parts) {
      const id = nextId++;
      // Remap material indices to compact 2-color palette on this single plate
      const localMatIdx =
        mode === 'plate1_base'
          ? part.materialIndex === 0
            ? 0
            : 1
          : part.materialIndex === 3
            ? 0
            : 1;
      const meshRes = geometryTo3mfMeshXml(
        part.geo,
        id,
        part.name,
        localMatIdx,
        -assembly.cx,
        -assembly.cy,
      );
      objectBlocks.push(meshRes.xml);
      componentLines.push(`        <component objectid="${id}" />`);
    }

    if (componentLines.length > 0) {
      const assemblyId = nextId++;
      objectBlocks.push(
        [
          `    <object id="${assemblyId}" name="${escapeXml(assembly.name)}" type="model">`,
          '      <components>',
          ...componentLines,
          '      </components>',
          '    </object>',
        ].join('\n'),
      );
      const transform = makeTransformStr(90 + placed.offsetX, 90 + placed.offsetY, placed.rotated90);
      buildItems.push(`    <item objectid="${assemblyId}" transform="${transform}" />`);
    }
  }

  const materialsXml =
    mode === 'plate1_base'
      ? [
          '    <basematerials id="1">',
          `      <base name="Base Housing" displaycolor="${baseHex}" />`,
          `      <base name="Back Text" displaycolor="${backHex}" />`,
          '    </basematerials>',
        ]
      : [
          '    <basematerials id="1">',
          `      <base name="Keycap Body" displaycolor="${accentHex}" />`,
          `      <base name="Keycap Legends" displaycolor="${frontHex}" />`,
          '    </basematerials>',
        ];

  const title =
    mode === 'plate1_base'
      ? 'A1 Mini Keychain Studio - MX Clicker Plate 1 (Base Housing)'
      : 'A1 Mini Keychain Studio - MX Clicker Plate 2 (Keycaps)';

  const modelXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">',
    `  <metadata name="Title">${title}</metadata>`,
    '  <metadata name="Application">A1 Mini Keychain Studio</metadata>',
    `  <metadata name="CreationDate">${new Date().toISOString()}</metadata>`,
    '  <resources>',
    ...materialsXml,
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

export function buildBatch3mfBytes(
  batch: ExtrudedBatchMeshes,
  design: StudioDesignState,
  plateMode: Clicker3mfPlateMode = 'two_plate',
): Uint8Array {
  // MX Clicker exports natively as 2 Bambu Studio plates (or individual Plate 1 / Plate 2 .3MF files)
  if (design.templateId === 'clicker') {
    if (plateMode === 'plate1_base' || plateMode === 'plate2_keycaps') {
      return buildClickerSinglePlate3mf(batch, design, plateMode);
    }
    return buildClickerTwoPlateBambu3mf(batch, design);
  }

  const baseHex = normalizeHexAlpha(design.baseColor);
  const frontHex = normalizeHexAlpha(design.frontTextColor);
  const backHex = normalizeHexAlpha(design.backTextColor);
  const accentHex = normalizeHexAlpha(design.spinnerDiscColor);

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
      objectBlocks.push(geometryTo3mfMeshXml(item.meshes.base, id, `${safeName}_Base`, 0).xml);
      componentLines.push(`        <component objectid="${id}" />`);
    }
    if (item.meshes.frontText && item.meshes.frontText.attributes.position.count > 0) {
      const id = nextId++;
      objectBlocks.push(geometryTo3mfMeshXml(item.meshes.frontText, id, `${safeName}_FrontText`, 1).xml);
      componentLines.push(`        <component objectid="${id}" />`);
    }
    if (item.meshes.backText && item.meshes.backText.attributes.position.count > 0) {
      const id = nextId++;
      objectBlocks.push(geometryTo3mfMeshXml(item.meshes.backText, id, `${safeName}_BackText`, 2).xml);
      componentLines.push(`        <component objectid="${id}" />`);
    }
    if (item.meshes.accent && item.meshes.accent.attributes.position.count > 0) {
      const id = nextId++;
      objectBlocks.push(geometryTo3mfMeshXml(item.meshes.accent, id, `${safeName}_SpinnerDisc`, 3).xml);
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
      const transform = makeTransformStr(plateCenterX + item.offsetX, plateCenterY + item.offsetY, item.rotated90);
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

export function downloadBatch3mf(
  batch: ExtrudedBatchMeshes,
  design: StudioDesignState,
  plateMode: Clicker3mfPlateMode = 'two_plate',
): number {
  const bytes = buildBatch3mfBytes(batch, design, plateMode);
  const count = batch.items.length;
  const slug =
    count === 1
      ? batch.items[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'keychain'
      : `batch-${count}x-${design.templateId}`;

  let suffix = '';
  if (design.templateId === 'clicker') {
    if (plateMode === 'plate1_base') suffix = '-plate1-base';
    else if (plateMode === 'plate2_keycaps') suffix = '-plate2-keycaps';
    else suffix = '-2plate';
  }

  triggerBinaryDownload(bytes, `a1-mini-${slug}${suffix}.3mf`, 'model/3mf');
  return bytes.byteLength;
}
