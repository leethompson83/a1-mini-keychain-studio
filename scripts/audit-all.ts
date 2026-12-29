import fs from 'fs';
import { strFromU8, unzipSync } from 'fflate';
import opentype from 'opentype.js';
import type * as THREE from 'three';
import { BASE_SHAPES, TEMPLATES } from '../src/data/templates';
import { buildBatch3mfBytes } from '../src/export/export3mf';
import { estimateAmsSwaps } from '../src/geometry/amsEstimate';
import { disposeExtrudedBatch, extrudeBatchItems } from '../src/geometry/extruder';
import { buildBatchModels } from '../src/geometry/vectorBuilder';
import { DEFAULT_DESIGN_STATE, type StudioDesignState, type TextStyle } from '../src/store/useStudioStore';

function loadFont(file: string): opentype.Font {
  const buf = fs.readFileSync(`public/fonts/${file}`);
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

interface MeshAudit {
  tris: number;
  degen: number;
  boundary: number;
  nonManifold: number;
  signedVol: number;
  minZ: number;
  maxZ: number;
}

function auditGeometry(geo: THREE.BufferGeometry): MeshAudit {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  const pos = nonIdx.attributes.position;
  const key = (i: number) =>
    `${Math.round(pos.getX(i) * 10000) / 10000}|${Math.round(pos.getY(i) * 10000) / 10000}|${Math.round(pos.getZ(i) * 10000) / 10000}`;

  const directed = new Map<string, number>();
  let degen = 0;
  let signedVol = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i + 2 < pos.count; i += 3) {
    const a = key(i);
    const b = key(i + 1);
    const c = key(i + 2);
    const ax = pos.getX(i),
      ay = pos.getY(i),
      az = pos.getZ(i);
    const bx = pos.getX(i + 1),
      by = pos.getY(i + 1),
      bz = pos.getZ(i + 1);
    const cx = pos.getX(i + 2),
      cy = pos.getY(i + 2),
      cz = pos.getZ(i + 2);
    minZ = Math.min(minZ, az, bz, cz);
    maxZ = Math.max(maxZ, az, bz, cz);
    signedVol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;

    if (a === b || b === c || c === a) {
      degen++;
      continue;
    }
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const k = `${u}->${v}`;
      directed.set(k, (directed.get(k) ?? 0) + 1);
    }
  }

  let boundary = 0;
  let nonManifold = 0;
  for (const [k, cnt] of directed) {
    const [u, v] = k.split('->');
    const rev = directed.get(`${v}->${u}`) ?? 0;
    if (cnt > 1) nonManifold++;
    if (rev !== cnt) boundary++;
  }

  if (geo.index) nonIdx.dispose();

  return {
    tris: pos.count / 3,
    degen,
    boundary,
    nonManifold,
    signedVol,
    minZ,
    maxZ,
  };
}

const frontFont = loadFont('Fredoka-Bold.ttf');
const backFont = loadFont('Inter-Bold.ttf');
const scriptFont = loadFont('Pacifico-Regular.ttf');

let totalChecks = 0;
const failures: string[] = [];

function checkCase(
  label: string,
  state: StudioDesignState,
  expect: {
    hasBase?: boolean;
    hasFront?: boolean;
    hasBack?: boolean;
    hasAccent?: boolean;
    expectBackOnBed?: boolean;
    expectFrontOnBed?: boolean;
    validate3mf?: boolean;
  },
) {
  totalChecks++;
  const layout = buildBatchModels(state, frontFont, backFont, scriptFont, true);
  const batch = extrudeBatchItems(layout.items, state, { forExport: true });

  const errs: string[] = [];
  const parts: Array<['base' | 'frontText' | 'backText' | 'accent', THREE.BufferGeometry | null]> = [
    ['base', batch.base],
    ['frontText', batch.frontText],
    ['backText', batch.backText],
    ['accent', batch.accent],
  ];

  if (expect.hasBase !== false && !batch.base) errs.push('missing base mesh');
  if (expect.hasFront === true && !batch.frontText) errs.push('missing frontText mesh');
  if (expect.hasFront === false && batch.frontText) errs.push('unexpected frontText mesh in engraved mode');
  if (expect.hasBack === true && !batch.backText) errs.push('missing backText mesh');
  if (expect.hasAccent === true && !batch.accent) errs.push('missing accent mesh');

  for (const [partName, geo] of parts) {
    if (!geo) continue;
    const a = auditGeometry(geo);
    if (a.degen > 0) errs.push(`${partName}: ${a.degen} degen tris`);
    if (a.boundary > 0) errs.push(`${partName}: ${a.boundary} boundary/rev edges`);
    if (a.nonManifold > 0) errs.push(`${partName}: ${a.nonManifold} non-manifold edges`);
    if (a.signedVol <= 0) errs.push(`${partName}: non-positive volume (${a.signedVol.toFixed(1)})`);
    if (partName === 'base' && Math.abs(a.minZ) > 0.01) errs.push(`base minZ=${a.minZ.toFixed(3)} != 0`);
    if (partName === 'backText' && expect.expectBackOnBed && Math.abs(a.minZ) > 0.01) {
      errs.push(`backText minZ=${a.minZ.toFixed(3)} != 0`);
    }
    if (partName === 'frontText' && expect.expectFrontOnBed && Math.abs(a.minZ) > 0.01) {
      errs.push(`frontText minZ=${a.minZ.toFixed(3)} != 0`);
    }
    if (partName === 'accent' && Math.abs(a.minZ) > 0.01) {
      errs.push(`accent minZ=${a.minZ.toFixed(3)} != 0`);
    }
  }

  if (expect.validate3mf) {
    const zipBytes = buildBatch3mfBytes(batch, state);
    const files = unzipSync(zipBytes);
    const xml = strFromU8(files['3D/3dmodel.model']);
    if (!xml.includes('<basematerials') || !xml.includes('<item ')) {
      errs.push('invalid 3MF XML structure');
    }
    if (state.templateId === 'clicker') {
      const cfgBytes = files['Metadata/model_settings.config'];
      const relsBytes = files['3D/_rels/3dmodel.model.rels'];
      if (!cfgBytes || !relsBytes) {
        errs.push('missing Bambu 2-plate Metadata/model_settings.config or 3D/_rels');
      } else {
        const cfg = strFromU8(cfgBytes);
        if (!cfg.includes('plater_id" value="1"') || !cfg.includes('plater_id" value="2"')) {
          errs.push('2-plate 3MF missing Plate 1 or Plate 2');
        }
        if (!cfg.includes('Base Housing') || !cfg.includes('Keycaps (Face-Down)')) {
          errs.push('2-plate 3MF missing plate names');
        }
        if (!xml.includes('BambuStudio:3mfVersion') || !xml.includes('306 ')) {
          errs.push('2-plate 3MF missing BambuStudio header or Plate 2 X=306 origin');
        }
        const objFiles = Object.keys(files).filter((f) => f.startsWith('3D/Objects/object_') && f.endsWith('.model'));
        if (objFiles.length < batch.items.length * 2) {
          errs.push(`expected >=${batch.items.length * 2} sub-object files, got ${objFiles.length}`);
        }
      }

      // Also validate standalone Plate 1 (Base) and Plate 2 (Keycaps) .3MF exports
      const p1Files = unzipSync(buildBatch3mfBytes(batch, state, 'plate1_base'));
      const p1Xml = strFromU8(p1Files['3D/3dmodel.model']);
      if (!p1Xml.includes('Base Housing') || p1Xml.includes('Keycaps_')) {
        errs.push('plate1_base 3MF malformed');
      }
      const p2Files = unzipSync(buildBatch3mfBytes(batch, state, 'plate2_keycaps'));
      const p2Xml = strFromU8(p2Files['3D/3dmodel.model']);
      if (!p2Xml.includes('Keycap Body') || p2Xml.includes('Housing_')) {
        errs.push('plate2_keycaps 3MF malformed');
      }
    }
  }

  disposeExtrudedBatch(batch);

  if (errs.length > 0) {
    failures.push(`FAIL ${label}: ${errs.join('; ')}`);
    console.log(`FAIL ${label.padEnd(42)} -> ${errs.join('; ')}`);
  } else {
    console.log(`PASS ${label.padEnd(42)} (${layout.totalWidthMm.toFixed(1)}×${layout.totalHeightMm.toFixed(1)} mm, maxFit=${layout.maxFitOnPlate}×)`);
  }
}

console.log('=== 1. Auditing ALL 17 Templates (Default + 3MF Export) ===');
for (const tpl of TEMPLATES) {
  checkCase(
    `Template: ${tpl.id}`,
    {
      ...DEFAULT_DESIGN_STATE,
      templateId: tpl.id,
      namesText: tpl.id === 'clicker' ? 'JACK' : 'ALEX',
      secondaryText: tpl.defaultSecondary ?? '10',
      keyringSide: tpl.defaultKeyringSide,
    },
    {
      hasBase: true,
      hasFront: true,
      hasAccent: tpl.id === 'clicker',
      expectFrontOnBed: tpl.id === 'clicker',
      validate3mf: true,
    },
  );
}

console.log('\n=== 2. Auditing Back Text Inlay on ALL 16 Supported Templates ===');
for (const tpl of TEMPLATES) {
  if (tpl.id === 'articulated') continue;
  checkCase(
    `BackText: ${tpl.id}`,
    {
      ...DEFAULT_DESIGN_STATE,
      templateId: tpl.id,
      namesText: tpl.id === 'clicker' ? 'JACK' : 'ALEX',
      secondaryText: tpl.defaultSecondary ?? '10',
      keyringSide: tpl.defaultKeyringSide,
      backTextEnabled: true,
      backTextContent: 'SHOP',
      backTextSize: 5.5,
      backTextDepth: 0.6,
    },
    {
      hasBase: true,
      hasFront: true,
      hasBack: true,
      expectBackOnBed: true,
      validate3mf: tpl.id === 'clicker' || tpl.id === 'spinner',
    },
  );
}

console.log('\n=== 3. Auditing All 6 Base Shapes on Names ===');
for (const shape of BASE_SHAPES) {
  checkCase(
    `Names Base: ${shape.id}`,
    { ...DEFAULT_DESIGN_STATE, templateId: 'names', baseShape: shape.id, namesText: 'ALEX' },
    { hasBase: true, hasFront: true },
  );
}

console.log('\n=== 4. Auditing Raised / Inlay / Engraved Styles ===');
for (const style of ['raised', 'inlay', 'engraved'] as TextStyle[]) {
  for (const tid of ['names', 'football_jersey', 'pet_tag', 'logo_qr'] as const) {
    checkCase(
      `Style ${style} on ${tid}`,
      {
        ...DEFAULT_DESIGN_STATE,
        templateId: tid,
        textStyle: style,
        namesText: 'ALEX',
        backTextEnabled: true,
        backTextContent: '2026',
      },
      {
        hasBase: true,
        hasFront: style !== 'engraved',
        hasBack: true,
        expectBackOnBed: true,
      },
    );
  }
}

console.log('\n=== 5. Auditing Clicker Picture Mode + Back Text & QR Square Mode ===');
checkCase(
  'Clicker Picture Heart + BackText',
  {
    ...DEFAULT_DESIGN_STATE,
    templateId: 'clicker',
    clickerMode: 'picture',
    clickerPictureIcon: 'heart',
    backTextEnabled: true,
    backTextContent: 'HI',
    backTextSize: 5.0,
  },
  { hasBase: true, hasFront: true, hasAccent: true, hasBack: true, expectBackOnBed: true, expectFrontOnBed: true, validate3mf: true },
);
checkCase(
  'QR Square + Caption + BackText',
  {
    ...DEFAULT_DESIGN_STATE,
    templateId: 'logo_qr',
    qrShape: 'square',
    qrShowCaption: true,
    qrRotateDeg: 15,
    backTextEnabled: true,
    backTextContent: 'SCAN',
  },
  { hasBase: true, hasFront: true, hasBack: true, expectBackOnBed: true, validate3mf: true },
);

checkCase(
  'Clicker 4x Batch (2-Plate + BackText)',
  {
    ...DEFAULT_DESIGN_STATE,
    templateId: 'clicker',
    namesText: 'JACK\nEMMA\nNOAH\nLILY',
    backTextEnabled: true,
    backTextContent: '@SHOP',
  },
  { hasBase: true, hasFront: true, hasAccent: true, hasBack: true, expectBackOnBed: true, expectFrontOnBed: true, validate3mf: true },
);

console.log('\n=== 6. Auditing All 3 Spinner AMS Modes & Live Swap Estimator ===');
for (const [mode, expectSwaps, expectAccent] of [
  ['eco_1swap', 1, false],
  ['fast_3swap', 3, false],
  ['full_contrast', 22, true],
] as const) {
  const st: StudioDesignState = {
    ...DEFAULT_DESIGN_STATE,
    templateId: 'spinner',
    spinnerColorMode: mode,
    namesText: 'Jack',
    backTextEnabled: false,
  };
  checkCase(`Spinner Mode: ${mode}`, st, { hasBase: true, hasFront: true, hasAccent: expectAccent, validate3mf: true });
  // Verify live AMS swap estimator accuracy
  const l = buildBatchModels(st, frontFont, backFont, scriptFont, true);
  const b = extrudeBatchItems(l.items, st, { forExport: true });
  const ams = estimateAmsSwaps(b, st);
  disposeExtrudedBatch(b);
  totalChecks++;
  const ok = mode === 'full_contrast' ? ams.swaps >= expectSwaps : ams.swaps === expectSwaps;
  if (!ok) {
    const msg = `FAIL AMS Estimate (${mode}): expected ${expectSwaps} swaps, got ${ams.swaps}`;
    failures.push(msg);
    console.log(msg);
  } else {
    console.log(`PASS AMS Estimate: ${mode.padEnd(28)} -> ${ams.swaps} swaps (~${ams.purgeGrams.toFixed(1)}g purge, +${ams.extraMinutes}m)`);
  }
}

console.log('\n=== 7. Auditing New Features: Back QR Code, NFC Cavity Pocket, Can Opener & Freeform ===');
checkCase(
  'Back QR on Football Jersey',
  {
    ...DEFAULT_DESIGN_STATE,
    templateId: 'football_jersey',
    namesText: 'ALEX',
    backTextEnabled: true,
    backMode: 'qr',
    backQrUrl: 'https://example.com',
    backQrSizeMm: 18,
  },
  { hasBase: true, hasFront: true, hasBack: true, expectBackOnBed: true, validate3mf: true },
);
checkCase(
  'Back QR on MX Clicker Housing',
  {
    ...DEFAULT_DESIGN_STATE,
    templateId: 'clicker',
    namesText: 'JACK',
    backTextEnabled: true,
    backMode: 'qr',
    backQrUrl: 'https://example.com',
    backQrSizeMm: 16,
  },
  { hasBase: true, hasFront: true, hasAccent: true, hasBack: true, expectBackOnBed: true, expectFrontOnBed: true, validate3mf: true },
);
checkCase(
  'NFC Cavity Pocket on Business Card',
  {
    ...DEFAULT_DESIGN_STATE,
    templateId: 'business_card',
    namesText: 'STUDIO',
    baseThickness: 3.4,
    nfcPocketEnabled: true,
    nfcDiameterMm: 25.4,
    nfcDepthMm: 1.0,
  },
  { hasBase: true, hasFront: true, validate3mf: true },
);
checkCase(
  'NFC Pocket + Back QR on Freeform',
  {
    ...DEFAULT_DESIGN_STATE,
    templateId: 'freeform',
    freeformBaseShape: 'rounded_rect',
    freeformWidthMm: 62,
    freeformHeightMm: 36,
    baseThickness: 3.6,
    nfcPocketEnabled: true,
    nfcDiameterMm: 25.4,
    nfcDepthMm: 1.0,
    backTextEnabled: true,
    backMode: 'qr',
    backQrUrl: 'https://example.com',
    backQrSizeMm: 20,
    freeformItems: [
      { id: 't1', kind: 'text', text: 'LEE', x: -12, y: 4, sizeMm: 12, rotateDeg: -8 },
      { id: 'i1', kind: 'icon', iconId: 'heart', x: 16, y: 4, sizeMm: 12, rotateDeg: 10 },
      { id: 'q1', kind: 'qr', qrUrl: 'https://example.com', x: 0, y: -9, sizeMm: 12, rotateDeg: 0 },
    ],
  },
  { hasBase: true, hasFront: true, hasBack: true, expectBackOnBed: true, validate3mf: true },
);

console.log(`\n========================================`);
console.log(`Audit Summary: ${totalChecks - failures.length}/${totalChecks} PASSED`);
if (failures.length > 0) {
  console.error('\nFailures:');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
