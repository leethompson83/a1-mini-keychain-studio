import opentype from 'opentype.js';

export type BuiltinFontId =
  | 'fredoka'
  | 'lilita_one'
  | 'titan_one'
  | 'bubblegum_sans'
  | 'chewy'
  | 'modak'
  | 'luckiest_guy'
  | 'boogaloo'
  | 'paytone_one'
  | 'pacifico'
  | 'lobster_two'
  | 'great_vibes'
  | 'satisfy'
  | 'yellowtail'
  | 'permanent_marker'
  | 'graduate'
  | 'bungee'
  | 'bungee_shade'
  | 'alfa_slab_one'
  | 'ultra'
  | 'patua_one'
  | 'bebas_neue'
  | 'anton'
  | 'staatliches'
  | 'bangers'
  | 'fugaz_one'
  | 'russo_one'
  | 'black_ops_one'
  | 'shrikhand'
  | 'righteous'
  | 'monoton'
  | 'audiowide'
  | 'press_start_2p'
  | 'creepster'
  | 'inter';

/** Built-in font ID or a user-uploaded custom font ID (`custom:...`) */
export type FontId = BuiltinFontId | (string & {});

export interface FontMeta {
  id: FontId;
  name: string;
  family: string;
  file: string;
  styleTag: string;
  sample: string;
  isCustom?: boolean;
}

export const STUDIO_FONTS: FontMeta[] = [
  // Bubble & Playful
  { id: 'fredoka', name: 'Fredoka', family: 'Fredoka', file: 'Fredoka-Bold.ttf', styleTag: 'Chunky Rounded', sample: 'ALEX' },
  { id: 'lilita_one', name: 'Lilita One', family: 'Lilita One', file: 'LilitaOne-Regular.ttf', styleTag: 'Bubble Pop', sample: 'LEE' },
  { id: 'titan_one', name: 'Titan One', family: 'Titan One', file: 'TitanOne-Regular.ttf', styleTag: 'Bold Bubble', sample: 'MAYA' },
  { id: 'bubblegum_sans', name: 'Bubblegum Sans', family: 'Bubblegum Sans', file: 'BubblegumSans-Regular.ttf', styleTag: 'Playful Pop', sample: 'LIAM' },
  { id: 'chewy', name: 'Chewy', family: 'Chewy', file: 'Chewy-Regular.ttf', styleTag: 'Fun Rounded', sample: 'ZOE' },
  { id: 'modak', name: 'Modak', family: 'Modak', file: 'Modak-Regular.ttf', styleTag: 'Ultra Puffy', sample: 'POP' },
  { id: 'luckiest_guy', name: 'Luckiest Guy', family: 'Luckiest Guy', file: 'LuckiestGuy-Regular.ttf', styleTag: 'Comic Chunky', sample: 'MAX' },
  { id: 'boogaloo', name: 'Boogaloo', family: 'Boogaloo', file: 'Boogaloo-Regular.ttf', styleTag: 'Friendly Bold', sample: 'SAM' },
  { id: 'paytone_one', name: 'Paytone One', family: 'Paytone One', file: 'PaytoneOne-Regular.ttf', styleTag: 'Soft Display', sample: 'KAI' },

  // Script & Brush
  { id: 'pacifico', name: 'Pacifico', family: 'Pacifico', file: 'Pacifico-Regular.ttf', styleTag: 'Brush Script', sample: 'Chloe' },
  { id: 'lobster_two', name: 'Lobster Two', family: 'Lobster Two', file: 'LobsterTwo-Bold.ttf', styleTag: 'Retro Script', sample: 'Bella' },
  { id: 'great_vibes', name: 'Great Vibes', family: 'Great Vibes', file: 'GreatVibes-Regular.ttf', styleTag: 'Elegant Script', sample: 'Emma' },
  { id: 'satisfy', name: 'Satisfy', family: 'Satisfy', file: 'Satisfy-Regular.ttf', styleTag: 'Flowing Script', sample: 'Grace' },
  { id: 'yellowtail', name: 'Yellowtail', family: 'Yellowtail', file: 'Yellowtail-Regular.ttf', styleTag: 'Vintage Script', sample: 'Retro' },
  { id: 'permanent_marker', name: 'Permanent Marker', family: 'Permanent Marker', file: 'PermanentMarker-Regular.ttf', styleTag: 'Sharpie Hand', sample: 'SKATE' },

  // Varsity, Slab & Sports
  { id: 'graduate', name: 'Graduate', family: 'Graduate', file: 'Graduate-Regular.ttf', styleTag: 'Varsity College', sample: 'VARSITY' },
  { id: 'bungee', name: 'Bungee', family: 'Bungee', file: 'Bungee-Regular.ttf', styleTag: 'Block Sign', sample: 'HERO' },
  { id: 'bungee_shade', name: 'Bungee Shade', family: 'Bungee Shade', file: 'BungeeShade-Regular.ttf', styleTag: '3D Block', sample: 'PRO' },
  { id: 'alfa_slab_one', name: 'Alfa Slab One', family: 'Alfa Slab One', file: 'AlfaSlabOne-Regular.ttf', styleTag: 'Heavy Slab', sample: 'JACK' },
  { id: 'ultra', name: 'Ultra', family: 'Ultra', file: 'Ultra-Regular.ttf', styleTag: 'Fat Slab', sample: 'BOLD' },
  { id: 'patua_one', name: 'Patua One', family: 'Patua One', file: 'PatuaOne-Regular.ttf', styleTag: 'Warm Slab', sample: 'CRAFT' },
  { id: 'bebas_neue', name: 'Bebas Neue', family: 'Bebas Neue', file: 'BebasNeue-Regular.ttf', styleTag: 'Athletic Tall', sample: 'NOAH' },
  { id: 'anton', name: 'Anton', family: 'Anton', file: 'Anton-Regular.ttf', styleTag: 'Impact Heavy', sample: 'TEAM' },
  { id: 'staatliches', name: 'Staatliches', family: 'Staatliches', file: 'Staatliches-Regular.ttf', styleTag: 'Poster Caps', sample: 'CLUB' },
  { id: 'bangers', name: 'Bangers', family: 'Bangers', file: 'Bangers-Regular.ttf', styleTag: 'Comic Action', sample: 'BOOM' },
  { id: 'fugaz_one', name: 'Fugaz One', family: 'Fugaz One', file: 'FugazOne-Regular.ttf', styleTag: 'Speed Italic', sample: 'TURBO' },
  { id: 'russo_one', name: 'Russo One', family: 'Russo One', file: 'RussoOne-Regular.ttf', styleTag: 'Sport Tech', sample: 'RACE' },

  // Stencil, Retro, Gaming & Clean
  { id: 'black_ops_one', name: 'Black Ops One', family: 'Black Ops One', file: 'BlackOpsOne-Regular.ttf', styleTag: 'Military Stencil', sample: 'TACTIC' },
  { id: 'shrikhand', name: 'Shrikhand', family: 'Shrikhand', file: 'Shrikhand-Regular.ttf', styleTag: 'Groovy Retro', sample: 'Luna' },
  { id: 'righteous', name: 'Righteous', family: 'Righteous', file: 'Righteous-Regular.ttf', styleTag: 'Deco Retro', sample: 'VIBE' },
  { id: 'monoton', name: 'Monoton', family: 'Monoton', file: 'Monoton-Regular.ttf', styleTag: 'Neon Lines', sample: 'DISCO' },
  { id: 'audiowide', name: 'Audiowide', family: 'Audiowide', file: 'Audiowide-Regular.ttf', styleTag: 'Sci-Fi Tech', sample: 'CYBER' },
  { id: 'press_start_2p', name: 'Press Start 2P', family: 'Press Start 2P', file: 'PressStart2P-Regular.ttf', styleTag: '8-Bit Gaming', sample: '1UP' },
  { id: 'creepster', name: 'Creepster', family: 'Creepster', file: 'Creepster-Regular.ttf', styleTag: 'Spooky Drip', sample: 'BOO' },
  { id: 'inter', name: 'Inter', family: 'Inter', file: 'Inter-Bold.ttf', styleTag: 'Clean Sans', sample: 'STUDIO' },
];

export const FONT_MAP: Record<string, FontMeta> = Object.fromEntries(
  STUDIO_FONTS.map((f) => [f.id, f]),
);

const customFontsList: FontMeta[] = [];
const parsedCache = new Map<string, Promise<opentype.Font>>();
const resolvedFonts = new Map<string, opentype.Font>();

function resolveFontUrl(file: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}fonts/${file}`;
}

export function getAllStudioFonts(): FontMeta[] {
  return [...customFontsList, ...STUDIO_FONTS];
}

export function getCustomStudioFonts(): FontMeta[] {
  return [...customFontsList];
}

export function getFontMeta(fontId: FontId): FontMeta {
  return FONT_MAP[fontId] ?? FONT_MAP.fredoka;
}

/**
 * Registers a user-uploaded .ttf or .otf font in-memory using opentype.js + FontFace.
 * Immediately usable across Front Font, Back Font, and Spinner Script Font!
 */
export async function registerCustomFont(
  fileName: string,
  buffer: ArrayBuffer,
): Promise<FontMeta> {
  const parsed = opentype.parse(buffer.slice(0));
  const testPath = parsed.getPath('ABC', 0, 0, 12);
  if (!testPath.commands || testPath.commands.length === 0) {
    throw new Error('This font file has no vector outlines (bitmap/color-only fonts cannot be 3D extruded).');
  }

  const rawName =
    parsed.names?.fullName?.en ||
    parsed.names?.fontFamily?.en ||
    fileName.replace(/\.(ttf|otf|woff)$/i, '');
  const cleanName = rawName.trim().slice(0, 32) || 'Custom Font';
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const id: FontId = `custom_${slug || 'font'}_${Date.now().toString(36).slice(-4)}`;
  const family = `Custom_${id}`;

  const meta: FontMeta = {
    id,
    name: cleanName,
    family,
    file: fileName,
    styleTag: 'Uploaded',
    sample: 'CUSTOM',
    isCustom: true,
  };

  FONT_MAP[id] = meta;
  customFontsList.unshift(meta);
  resolvedFonts.set(id, parsed);
  parsedCache.set(id, Promise.resolve(parsed));

  if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
    try {
      const face = new FontFace(family, buffer.slice(0));
      const loaded = await face.load();
      document.fonts.add(loaded);
    } catch {
      // Non-fatal: CAD still renders exact vector outlines
    }
  }

  return meta;
}

export async function loadStudioFont(fontId: FontId): Promise<opentype.Font> {
  const existing = parsedCache.get(fontId);
  if (existing) return existing;

  const meta = FONT_MAP[fontId] ?? FONT_MAP.fredoka;
  if (meta.isCustom) {
    // Custom font wasn't re-uploaded after page refresh; gracefully fall back to Fredoka
    return loadStudioFont('fredoka');
  }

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
  // Preload top 6 craft-fair favorites for instant switching; remaining 29 load on-demand in <20ms
  const starterIds: BuiltinFontId[] = ['fredoka', 'lilita_one', 'pacifico', 'graduate', 'bebas_neue', 'inter'];
  for (const id of starterIds) {
    void loadStudioFont(id).catch(() => {});
  }
}
