import opentype from 'opentype.js';

export type FontId =
  | 'fredoka'
  | 'titan_one'
  | 'bubblegum_sans'
  | 'pacifico'
  | 'lobster_two'
  | 'alfa_slab_one'
  | 'bebas_neue'
  | 'shrikhand'
  | 'inter';

export interface FontMeta {
  id: FontId;
  name: string;
  family: string;
  file: string;
  styleTag: string;
  sample: string;
}

export const STUDIO_FONTS: FontMeta[] = [
  {
    id: 'fredoka',
    name: 'Fredoka',
    family: 'Fredoka',
    file: 'Fredoka-Bold.ttf',
    styleTag: 'Chunky Rounded',
    sample: 'ALEX',
  },
  {
    id: 'titan_one',
    name: 'Titan One',
    family: 'Titan One',
    file: 'TitanOne-Regular.ttf',
    styleTag: 'Bold Bubble',
    sample: 'MAYA',
  },
  {
    id: 'bubblegum_sans',
    name: 'Bubblegum Sans',
    family: 'Bubblegum Sans',
    file: 'BubblegumSans-Regular.ttf',
    styleTag: 'Playful Pop',
    sample: 'LIAM',
  },
  {
    id: 'pacifico',
    name: 'Pacifico',
    family: 'Pacifico',
    file: 'Pacifico-Regular.ttf',
    styleTag: 'Brush Script',
    sample: 'Chloe',
  },
  {
    id: 'lobster_two',
    name: 'Lobster Two',
    family: 'Lobster Two',
    file: 'LobsterTwo-Bold.ttf',
    styleTag: 'Retro Script',
    sample: 'Bella',
  },
  {
    id: 'alfa_slab_one',
    name: 'Alfa Slab One',
    family: 'Alfa Slab One',
    file: 'AlfaSlabOne-Regular.ttf',
    styleTag: 'Heavy Slab',
    sample: 'JACK',
  },
  {
    id: 'bebas_neue',
    name: 'Bebas Neue',
    family: 'Bebas Neue',
    file: 'BebasNeue-Regular.ttf',
    styleTag: 'Athletic Tall',
    sample: 'NOAH',
  },
  {
    id: 'shrikhand',
    name: 'Shrikhand',
    family: 'Shrikhand',
    file: 'Shrikhand-Regular.ttf',
    styleTag: 'Groovy Display',
    sample: 'Luna',
  },
  {
    id: 'inter',
    name: 'Inter',
    family: 'Inter',
    file: 'Inter-Bold.ttf',
    styleTag: 'Clean Sans',
    sample: 'STUDIO',
  },
];

export const FONT_MAP: Record<FontId, FontMeta> = Object.fromEntries(
  STUDIO_FONTS.map((f) => [f.id, f]),
) as Record<FontId, FontMeta>;

const parsedCache = new Map<FontId, Promise<opentype.Font>>();
const resolvedFonts = new Map<FontId, opentype.Font>();

function resolveFontUrl(file: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}fonts/${file}`;
}

export async function loadStudioFont(fontId: FontId): Promise<opentype.Font> {
  const existing = parsedCache.get(fontId);
  if (existing) return existing;

  const meta = FONT_MAP[fontId] ?? FONT_MAP.fredoka;
  const url = resolveFontUrl(meta.file);

  const promise = (async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch font ${meta.name} (${response.status}) from ${url}`);
    }
    const buffer = await response.arrayBuffer();
    const font = opentype.parse(buffer);
    resolvedFonts.set(fontId, font);

    // Register with document.fonts so UI previews render with the exact bundled font
    if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
      try {
        const face = new FontFace(meta.family, buffer.slice(0));
        const loaded = await face.load();
        document.fonts.add(loaded);
      } catch {
        // Non-fatal: CSS fallback still renders cleanly
      }
    }

    return font;
  })();

  parsedCache.set(fontId, promise);
  return promise;
}

export function getCachedStudioFont(fontId: FontId): opentype.Font | undefined {
  return resolvedFonts.get(fontId);
}

export function preloadAllStudioFonts(): void {
  for (const font of STUDIO_FONTS) {
    void loadStudioFont(font.id).catch(() => {
      // Ignore background preload failures; active font will retry
    });
  }
}
