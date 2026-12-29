export interface Point2D {
  x: number;
  y: number;
}

export type BaseShapeId = 'bubble' | 'outline' | 'tag' | 'badge' | 'heart' | 'wave';

export type TemplateId =
  | 'names'
  | 'initial_name'
  | 'initial_name_v2'
  | 'football_jersey'
  | 'pet_tag'
  | 'dog_tag'
  | 'christmas_bauble'
  | 'articulated'
  | 'couple_heart'
  | 'licence_plate'
  | 'music_player'
  | 'logo_qr'
  | 'business_card'
  | 'backpack'
  | 'spinner'
  | 'kimono'
  | 'clicker'
  | 'can_opener'
  | 'freeform';

export interface BaseShapeMeta {
  id: BaseShapeId;
  name: string;
  description: string;
}

export const BASE_SHAPES: BaseShapeMeta[] = [
  { id: 'bubble', name: 'Bubble', description: 'Plush rounded contour around letters' },
  { id: 'outline', name: 'Outline', description: 'Tight sleek silhouette hug' },
  { id: 'tag', name: 'Tag', description: 'Classic rounded luggage tag' },
  { id: 'badge', name: 'Badge', description: 'Crest emblem with beveled points' },
  { id: 'heart', name: 'Heart', description: 'Smooth heart framing your text' },
  { id: 'wave', name: 'Wave', description: 'Playful curved ribbon banner' },
];

export interface TemplateMeta {
  id: TemplateId;
  name: string;
  shortLabel: string;
  category: 'Classic' | 'Sports & Pets' | 'Novelty' | 'Maker & Promo';
  /** True only for Names and Articulated where the user controls Base Shape + Border */
  usesGenericBase: boolean;
  /** Flexible expands horizontally for long names; fixed auto-scales text to stay inside safe box */
  sizingMode: 'flexible' | 'fixed';
  hasSecondaryText?: boolean;
  secondaryLabel?: string;
  secondaryPlaceholder?: string;
  defaultSecondary?: string;
  usesQrUrl?: boolean;
  defaultKeyringSide: 'left' | 'right' | 'top' | 'bottom';
  /** Safe printable interior box in mm for fixed templates (or nominal for flexible) */
  safeWidthMm: number;
  safeHeightMm: number;
}

export const TEMPLATES: TemplateMeta[] = [
  {
    id: 'names',
    name: 'Names',
    shortLabel: 'Names',
    category: 'Classic',
    usesGenericBase: true,
    sizingMode: 'flexible',
    defaultKeyringSide: 'left',
    safeWidthMm: 70,
    safeHeightMm: 18,
  },
  {
    id: 'initial_name',
    name: 'Initial + Name',
    shortLabel: 'Initial+Name',
    category: 'Classic',
    usesGenericBase: false,
    sizingMode: 'fixed',
    defaultKeyringSide: 'top',
    safeWidthMm: 38,
    safeHeightMm: 12,
  },
  {
    id: 'initial_name_v2',
    name: 'Initial + Name v2',
    shortLabel: 'Initial v2',
    category: 'Classic',
    usesGenericBase: false,
    sizingMode: 'fixed',
    defaultKeyringSide: 'top',
    safeWidthMm: 40,
    safeHeightMm: 11,
  },
  {
    id: 'football_jersey',
    name: 'Football Jersey',
    shortLabel: 'Jersey',
    category: 'Sports & Pets',
    usesGenericBase: false,
    sizingMode: 'fixed',
    hasSecondaryText: true,
    secondaryLabel: 'Jersey Number',
    secondaryPlaceholder: '10',
    defaultSecondary: '10',
    defaultKeyringSide: 'top',
    safeWidthMm: 27,
    safeHeightMm: 9,
  },
  {
    id: 'pet_tag',
    name: 'Pet Tag (Bone)',
    shortLabel: 'Pet Bone',
    category: 'Sports & Pets',
    usesGenericBase: false,
    sizingMode: 'flexible',
    defaultKeyringSide: 'top',
    safeWidthMm: 46,
    safeHeightMm: 13,
  },
  {
    id: 'dog_tag',
    name: 'Dog Tag',
    shortLabel: 'Dog Tag',
    category: 'Sports & Pets',
    usesGenericBase: false,
    sizingMode: 'flexible',
    hasSecondaryText: true,
    secondaryLabel: 'Tag Subtitle / Phone',
    secondaryPlaceholder: '555-0199',
    defaultSecondary: '',
    defaultKeyringSide: 'left',
    safeWidthMm: 50,
    safeHeightMm: 18,
  },
  {
    id: 'christmas_bauble',
    name: 'Christmas Bauble',
    shortLabel: 'Bauble',
    category: 'Novelty',
    usesGenericBase: false,
    sizingMode: 'fixed',
    hasSecondaryText: true,
    secondaryLabel: 'Year / Subtitle',
    secondaryPlaceholder: '2026',
    defaultSecondary: '2026',
    defaultKeyringSide: 'top',
    safeWidthMm: 36,
    safeHeightMm: 14,
  },
  {
    id: 'articulated',
    name: 'Articulated',
    shortLabel: 'Articulated',
    category: 'Novelty',
    usesGenericBase: false,
    sizingMode: 'flexible',
    defaultKeyringSide: 'left',
    safeWidthMm: 74,
    safeHeightMm: 20,
  },
  {
    id: 'couple_heart',
    name: 'Couple Heart',
    shortLabel: 'Couple Heart',
    category: 'Novelty',
    usesGenericBase: false,
    sizingMode: 'fixed',
    hasSecondaryText: true,
    secondaryLabel: 'Partner Name / Date',
    secondaryPlaceholder: 'MAYA',
    defaultSecondary: 'MAYA',
    defaultKeyringSide: 'top',
    safeWidthMm: 34,
    safeHeightMm: 11,
  },
  {
    id: 'licence_plate',
    name: 'Licence Plate',
    shortLabel: 'Plate',
    category: 'Sports & Pets',
    usesGenericBase: false,
    sizingMode: 'flexible',
    hasSecondaryText: true,
    secondaryLabel: 'State / Header',
    secondaryPlaceholder: 'USA',
    defaultSecondary: 'CRAFT FAIR',
    defaultKeyringSide: 'left',
    safeWidthMm: 54,
    safeHeightMm: 16,
  },
  {
    id: 'music_player',
    name: 'Music Player',
    shortLabel: 'Music Player',
    category: 'Novelty',
    usesGenericBase: false,
    sizingMode: 'fixed',
    hasSecondaryText: true,
    secondaryLabel: 'Artist Name',
    secondaryPlaceholder: 'THE BAND',
    defaultSecondary: 'FAVORITE MIX',
    defaultKeyringSide: 'top',
    safeWidthMm: 30,
    safeHeightMm: 8,
  },
  {
    id: 'logo_qr',
    name: 'Logo / QR Code',
    shortLabel: 'QR Code',
    category: 'Maker & Promo',
    usesGenericBase: false,
    sizingMode: 'fixed',
    usesQrUrl: true,
    defaultKeyringSide: 'top',
    safeWidthMm: 36,
    safeHeightMm: 7.5,
  },
  {
    id: 'business_card',
    name: 'Business Card',
    shortLabel: 'Biz Card',
    category: 'Maker & Promo',
    usesGenericBase: false,
    sizingMode: 'fixed',
    hasSecondaryText: true,
    secondaryLabel: 'Handle / Tagline',
    secondaryPlaceholder: '@myshop',
    defaultSecondary: '@KEYCHAINSTUDIO',
    defaultKeyringSide: 'left',
    safeWidthMm: 46,
    safeHeightMm: 12,
  },
  {
    id: 'backpack',
    name: 'Backpack',
    shortLabel: 'Backpack',
    category: 'Novelty',
    usesGenericBase: false,
    sizingMode: 'fixed',
    defaultKeyringSide: 'top',
    safeWidthMm: 27,
    safeHeightMm: 11,
  },
  {
    id: 'spinner',
    name: 'Spinner',
    shortLabel: 'Spinner',
    category: 'Novelty',
    usesGenericBase: false,
    sizingMode: 'fixed',
    defaultKeyringSide: 'top',
    safeWidthMm: 30,
    safeHeightMm: 12,
  },
  {
    id: 'kimono',
    name: 'Kimono',
    shortLabel: 'Kimono',
    category: 'Sports & Pets',
    usesGenericBase: false,
    sizingMode: 'fixed',
    hasSecondaryText: true,
    secondaryLabel: 'Belt / Dojo Label',
    secondaryPlaceholder: 'DOJO',
    defaultSecondary: '',
    defaultKeyringSide: 'top',
    safeWidthMm: 25,
    safeHeightMm: 9,
  },
  {
    id: 'clicker',
    name: 'Clicker',
    shortLabel: 'MX Clicker',
    category: 'Maker & Promo',
    usesGenericBase: false,
    sizingMode: 'fixed',
    defaultKeyringSide: 'left',
    safeWidthMm: 26,
    safeHeightMm: 8.5,
  },
  {
    id: 'can_opener',
    name: 'Can Opener',
    shortLabel: 'Can Opener',
    category: 'Maker & Promo',
    usesGenericBase: false,
    sizingMode: 'fixed',
    defaultKeyringSide: 'left',
    safeWidthMm: 34,
    safeHeightMm: 14,
  },
  {
    id: 'freeform',
    name: 'Freeform Canvas',
    shortLabel: 'Freeform',
    category: 'Maker & Promo',
    usesGenericBase: false,
    sizingMode: 'fixed',
    defaultKeyringSide: 'left',
    safeWidthMm: 52,
    safeHeightMm: 28,
  },
];

export const TEMPLATE_MAP: Record<TemplateId, TemplateMeta> = Object.fromEntries(
  TEMPLATES.map((t) => [t.id, t]),
) as Record<TemplateId, TemplateMeta>;

// ============================================================================
// Pure Vector Silhouette Generators (all dimensions in mm, centered at 0,0, Y-up)
// ============================================================================

export function makeRoundedRect(
  w: number,
  h: number,
  r: number,
  cx = 0,
  cy = 0,
  arcSteps = 10,
): Point2D[] {
  const rad = Math.max(0, Math.min(r, w / 2 - 0.05, h / 2 - 0.05));
  const hw = w / 2;
  const hh = h / 2;
  const pts: Point2D[] = [];
  const corners = [
    { x: cx + hw - rad, y: cy + hh - rad, start: 0, end: Math.PI / 2 },
    { x: cx - hw + rad, y: cy + hh - rad, start: Math.PI / 2, end: Math.PI },
    { x: cx - hw + rad, y: cy - hh + rad, start: Math.PI, end: (3 * Math.PI) / 2 },
    { x: cx + hw - rad, y: cy - hh + rad, start: (3 * Math.PI) / 2, end: Math.PI * 2 },
  ];
  for (const c of corners) {
    if (rad <= 0.01) {
      pts.push({ x: c.x, y: c.y });
    } else {
      for (let i = 0; i <= arcSteps; i++) {
        const a = c.start + ((c.end - c.start) * i) / arcSteps;
        pts.push({ x: c.x + Math.cos(a) * rad, y: c.y + Math.sin(a) * rad });
      }
    }
  }
  return pts;
}

export function makeCircle(cx: number, cy: number, radius: number, segments = 48): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return pts;
}

export function makeEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  segments = 56,
): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return pts;
}

export function makeHeartPolygon(width: number, height: number, cy = 0, steps = 96): Point2D[] {
  // Smooth parametric heart normalized to width x height
  const raw: Point2D[] = [];
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y =
      13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    raw.push({ x, y });
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const rx = maxX - minX;
  const ry = maxY - minY;
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  return raw.map((p) => ({
    x: ((p.x - midX) / rx) * width,
    y: cy + ((p.y - midY) / ry) * height,
  }));
}

export function makeBadgePolygon(width: number, height: number): Point2D[] {
  // Crest / emblem shield with smooth chamfered corners and gentle bottom point
  const hw = width / 2;
  const hh = height / 2;
  const notch = Math.min(4.5, width * 0.1, height * 0.22);
  const pts: Point2D[] = [
    { x: -hw + notch, y: hh },
    { x: hw - notch, y: hh },
    { x: hw, y: hh - notch },
    { x: hw, y: -hh * 0.2 },
    { x: hw * 0.82, y: -hh * 0.72 },
    { x: 0, y: -hh },
    { x: -hw * 0.82, y: -hh * 0.72 },
    { x: -hw, y: -hh * 0.2 },
    { x: -hw, y: hh - notch },
  ];
  return smoothPolyline(pts, 2);
}

export function makeWavePolygon(width: number, height: number): Point2D[] {
  const hw = width / 2;
  const hh = height / 2;
  const amp = Math.min(3.2, height * 0.14);
  const steps = 36;
  const pts: Point2D[] = [];
  // Top wave left -> right
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = -hw + u * width;
    const y = hh + Math.sin(u * Math.PI * 2) * amp;
    pts.push({ x, y });
  }
  // Right end cap curve
  const rightTopY = hh;
  const rightBotY = -hh;
  for (let i = 1; i < 10; i++) {
    const a = Math.PI / 2 - (i / 10) * Math.PI;
    pts.push({
      x: hw + Math.cos(a) * Math.min(4, hh * 0.32),
      y: (rightTopY + rightBotY) / 2 + Math.sin(a) * ((rightTopY - rightBotY) / 2),
    });
  }
  // Bottom wave right -> left
  for (let i = steps; i >= 0; i--) {
    const u = i / steps;
    const x = -hw + u * width;
    const y = -hh + Math.sin(u * Math.PI * 2) * amp;
    pts.push({ x, y });
  }
  // Left end cap curve
  for (let i = 1; i < 10; i++) {
    const a = -Math.PI / 2 - (i / 10) * Math.PI;
    pts.push({
      x: -hw + Math.cos(a) * Math.min(4, hh * 0.32),
      y: (rightTopY + rightBotY) / 2 + Math.sin(a) * ((rightTopY - rightBotY) / 2),
    });
  }
  return pts;
}

/** Chaikin corner smoothing for crisp printable corners */
export function smoothPolyline(pts: Point2D[], iterations = 2): Point2D[] {
  let curr = pts;
  for (let iter = 0; iter < iterations; iter++) {
    const next: Point2D[] = [];
    const n = curr.length;
    for (let i = 0; i < n; i++) {
      const p0 = curr[i];
      const p1 = curr[(i + 1) % n];
      next.push({ x: p0.x * 0.75 + p1.x * 0.25, y: p0.y * 0.75 + p1.y * 0.25 });
      next.push({ x: p0.x * 0.25 + p1.x * 0.75, y: p0.y * 0.25 + p1.y * 0.75 });
    }
    curr = next;
  }
  return curr;
}

// ---- Shaped Template Silhouettes ----

export function makeFootballJerseyBase(): Point2D[] {
  // ~44mm wide x 48mm tall athletic jersey with sleeves and notched collar
  const pts: Point2D[] = [
    { x: -6.5, y: 23 },
    { x: -3.2, y: 19.5 },
    { x: 0, y: 18.6 },
    { x: 3.2, y: 19.5 },
    { x: 6.5, y: 23 },
    { x: 14, y: 21.5 },
    { x: 23.5, y: 12 },
    { x: 18.5, y: 2.5 },
    { x: 14.5, y: 6 },
    { x: 14.5, y: -23 },
    { x: -14.5, y: -23 },
    { x: -14.5, y: 6 },
    { x: -18.5, y: 2.5 },
    { x: -23.5, y: 12 },
    { x: -14, y: 21.5 },
  ];
  return smoothPolyline(pts, 2);
}

export function makePetBonePolygons(shaftWidth: number, shaftHeight: number): Point2D[][] {
  // Union of central bar + 4 end knobs (Clipper unions them seamlessly!)
  const hw = Math.max(shaftWidth / 2, 16);
  const hh = Math.max(shaftHeight / 2, 7.2);
  const knobR = Math.max(6.8, hh * 0.92);
  const knobOffsetY = hh * 0.72;
  return [
    makeRoundedRect(hw * 2, hh * 2, 2, 0, 0, 6),
    makeCircle(-hw, knobOffsetY, knobR, 32),
    makeCircle(-hw, -knobOffsetY, knobR, 32),
    makeCircle(hw, knobOffsetY, knobR, 32),
    makeCircle(hw, -knobOffsetY, knobR, 32),
  ];
}

export function makeChristmasBaublePolygons(): Point2D[][] {
  // 44mm diameter round bauble + festive top cap + collar
  return [
    makeCircle(0, -2, 22, 64),
    makeRoundedRect(13, 8, 2.2, 0, 21.5, 8),
    makeRoundedRect(15.5, 3.2, 1.2, 0, 18.2, 6),
  ];
}

export function makeBackpackPolygons(): Point2D[][] {
  // Rounded backpack shell + top carry handle + bottom rounded feet
  return [
    // Main backpack body
    makeRoundedRect(34, 41, 10, 0, -2, 12),
    // Lower wider pouch bulge
    makeRoundedRect(36, 22, 7, 0, -11.5, 10),
    // Top carry handle loop outer (hole punched separately)
    makeRoundedRect(14, 9, 4.2, 0, 21, 8),
  ];
}

export function makeSpinnerPolygons(): Point2D[][] {
  // Scalloped 6-lobe ergonomic fidget medallion
  const polys: Point2D[][] = [makeCircle(0, 0, 21, 64)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    polys.push(makeCircle(Math.cos(a) * 18.5, Math.sin(a) * 18.5, 7.2, 28));
  }
  return polys;
}

export function makeKimonoBase(): Point2D[] {
  // Traditional kimono / martial-arts gi silhouette (~48mm wide across sleeves, 46mm tall)
  const pts: Point2D[] = [
    { x: -6.5, y: 22 },
    { x: 0, y: 17 },
    { x: 6.5, y: 22 },
    { x: 24, y: 19 },
    { x: 24, y: 1 },
    { x: 14, y: 1 },
    { x: 14.5, y: -23 },
    { x: -14.5, y: -23 },
    { x: -14, y: 1 },
    { x: -24, y: 1 },
    { x: -24, y: 19 },
  ];
  return smoothPolyline(pts, 2);
}

export function makeClickerPolygons(): { outer: Point2D[]; mxHole: Point2D[] } {
  // Keycap fidget clicker housing:
  // Upper section holds standard 14.0 x 14.0 mm Cherry MX switch cutout,
  // lower tab carries the custom name cleanly.
  const outer = makeRoundedRect(34, 42, 6, 0, 0, 12);
  // Exact 14.0 x 14.0 mm MX switch cutout centered at y = +6.5
  const mxHole = makeRoundedRect(14.0, 14.0, 0.4, 0, 6.5, 4);
  return { outer, mxHole };
}

export function makeInitialV2Polygons(): Point2D[][] {
  // Circular crest medallion + horizontal banner bar across center
  return [
    makeCircle(0, 0, 22, 64),
    makeRoundedRect(48, 15.5, 4.5, 0, 0, 10),
  ];
}
