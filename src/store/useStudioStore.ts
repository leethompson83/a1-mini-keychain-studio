import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { FontId } from '../data/fonts';
import type { IconId } from '../data/icons';
import { TEMPLATE_MAP, type BaseShapeId, type TemplateId } from '../data/templates';

export type WorkflowMode = 'no_ams' | 'ams_lite';
export type LayerHeight = 0.12 | 0.16 | 0.2 | 0.24;
export type TextStyle = 'raised' | 'inlay' | 'engraved';
export type KeyringSide = 'left' | 'right' | 'top' | 'bottom';
export type IconPlacement = 'inline' | 'charm';
export type CameraPresetId = 'front3d' | 'back' | 'top2d' | 'reset';
export type ClickerMode = 'row' | 'picture';
export type SpinnerStyle = 'initial_name' | 'name';
export type SpinnerColorMode = 'eco_1swap' | 'fast_3swap' | 'full_contrast';
export type QrBadgeShape = 'circle' | 'square';

export interface CustomSvgAsset {
  name: string;
  content: string;
  side: 'left' | 'right';
}

export interface CraftFairPricing {
  spoolPricePerKg: number;
  sellPrice: number;
  hardwareCost: number;
  packagingCost: number;
}

export interface FilamentSwatch {
  name: string;
  hex: string;
}

export const FILAMENT_SWATCHES: FilamentSwatch[] = [
  { name: 'Matte Charcoal', hex: '#1F2937' },
  { name: 'Jade White', hex: '#F9FAFB' },
  { name: 'Bambu Green', hex: '#00AE42' },
  { name: 'Crimson Red', hex: '#DC2626' },
  { name: 'Cobalt Blue', hex: '#2563EB' },
  { name: 'Sunflower Yellow', hex: '#FACC15' },
  { name: 'Sakura Pink', hex: '#F472B6' },
  { name: 'Tangerine Orange', hex: '#F97316' },
  { name: 'Sky Cyan', hex: '#06B6D4' },
  { name: 'Lavender Lilac', hex: '#A78BFA' },
  { name: 'Silk Gold', hex: '#D97706' },
  { name: 'Mint Pastel', hex: '#34D399' },
];

const SAMPLE_CRAFT_FAIR_NAMES = [
  'ALEX',
  'MAYA',
  'LIAM',
  'CHLOE',
  'NOAH',
  'EMMA',
  'LUCAS',
  'SOPHIA',
  'ETHAN',
  'OLIVIA',
  'MASON',
  'AVA',
  'LOGAN',
  'MIA',
  'JACK',
  'LUNA',
  'OWEN',
  'ARIA',
  'LEVI',
  'ZOE',
  'EZRA',
  'RUBY',
  'FINN',
  'LILY',
];

export interface StudioDesignState {
  // 1. Workflow & Pricing
  workflowMode: WorkflowMode;
  layerHeight: LayerHeight;
  pricing: CraftFairPricing;

  // 2. Template & Template-Specific Mechanical Options
  templateId: TemplateId;
  clickerMode: ClickerMode;
  clickerPictureIcon: IconId;
  clickerKeycapColor: string;
  clickerPrintFlat: boolean;
  mxSocketSizeMm: number;
  mxStemSlotMm: number;
  spinnerStyle: SpinnerStyle;
  spinnerColorMode: SpinnerColorMode;
  spinnerNameFontId: FontId;
  spinnerDiscColor: string;
  spinnerGapMm: number;
  articulatedGapMm: number;
  qrShape: QrBadgeShape;
  qrSizePct: number;
  qrRotateDeg: number;
  qrShowCaption: boolean;

  // 3. Text & Fonts
  namesText: string;
  secondaryText: string;
  qrUrl: string;
  fontId: FontId;

  // 4. Text Style & Bevel
  textStyle: TextStyle;
  bevelEnabled: boolean;

  // 5. Colors
  baseColor: string;
  frontTextColor: string;
  backTextColor: string;

  // 6. Size Controls
  textSize: number;
  baseThickness: number;
  embossDepth: number;

  // 7. Base & Border
  baseShape: BaseShapeId;
  borderMm: number;

  // 8. Icons, Charms & Custom SVG
  leftIcon: IconId;
  rightIcon: IconId;
  iconPlacement: IconPlacement;
  customSvg: CustomSvgAsset | null;

  // 9. Batch Layout
  batchAutoPack: boolean;
  batchColumns: number;
  batchSpacing: number;

  // 10. Key Ring
  keyringEnabled: boolean;
  keyringSide: KeyringSide;
  keyringHoleMm: number;
  keyringWallMm: number;

  // 11. Text on the Back (Flush Bed-Side Inlay)
  backTextEnabled: boolean;
  backTextContent: string;
  backFontId: FontId;
  backTextSize: number;
  backTextDepth: number;
  backOffsetX: number;
  backOffsetY: number;
  backMirrorX: boolean;
  backMirrorY: boolean;
}

export interface StudioStore extends StudioDesignState {
  cameraPreset: { id: CameraPresetId; seq: number };
  setField: <K extends keyof StudioDesignState>(key: K, value: StudioDesignState[K]) => void;
  setTemplate: (templateId: TemplateId) => void;
  setPricingField: <K extends keyof CraftFairPricing>(key: K, value: number) => void;
  setCameraPreset: (id: CameraPresetId) => void;
  applyHardwarePreset: (preset: 'split_ring' | 'swivel_clasp' | 'ball_chain') => void;
  setBatchCount: (targetCount: number, repeatCurrentName?: boolean) => void;
  exportDesignJson: () => string;
  importDesignJson: (raw: string) => { ok: boolean; error?: string };
  resetDesign: () => void;
}

export const DEFAULT_DESIGN_STATE: StudioDesignState = {
  workflowMode: 'no_ams',
  layerHeight: 0.2,
  pricing: {
    spoolPricePerKg: 14.99,
    sellPrice: 6.0,
    hardwareCost: 0.18,
    packagingCost: 0.12,
  },

  templateId: 'names',
  clickerMode: 'row',
  clickerPictureIcon: 'heart',
  clickerKeycapColor: '#F3F4F6',
  clickerPrintFlat: false,
  mxSocketSizeMm: 14.0,
  mxStemSlotMm: 1.3,
  spinnerStyle: 'initial_name',
  spinnerColorMode: 'eco_1swap',
  spinnerNameFontId: 'pacifico',
  spinnerDiscColor: '#E5E7EB',
  spinnerGapMm: 0.55,
  articulatedGapMm: 0.45,
  qrShape: 'circle',
  qrSizePct: 75,
  qrRotateDeg: 0,
  qrShowCaption: false,

  namesText: 'ALEX',
  secondaryText: '10',
  qrUrl: 'https://example.com',
  fontId: 'fredoka',

  textStyle: 'raised',
  bevelEnabled: true,

  baseColor: '#1F2937',
  frontTextColor: '#F9FAFB',
  backTextColor: '#00AE42',

  textSize: 13,
  baseThickness: 3.2,
  embossDepth: 1.2,

  baseShape: 'bubble',
  borderMm: 3.2,

  leftIcon: 'none',
  rightIcon: 'none',
  iconPlacement: 'inline',
  customSvg: null,

  batchAutoPack: true,
  batchColumns: 2,
  batchSpacing: 5,

  keyringEnabled: true,
  keyringSide: 'left',
  keyringHoleMm: 4.5,
  keyringWallMm: 2.6,

  backTextEnabled: false,
  backTextContent: '',
  backFontId: 'inter',
  backTextSize: 6.5,
  backTextDepth: 0.6,
  backOffsetX: 0,
  backOffsetY: 0,
  backMirrorX: false,
  backMirrorY: false,
};

export function parseBatchNames(raw: string): string[] {
  const items = raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return items.length > 0 ? items : ['ALEX'];
}

export function parseBackTexts(raw: string, count: number): string[] {
  const lines = raw
    .split(/\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (lines.length === 0) return Array(count).fill('');
  if (lines.length === 1) return Array(count).fill(lines[0]);
  return Array.from({ length: count }, (_, idx) => lines[idx] ?? lines[lines.length - 1]);
}

function extractDesignState(s: StudioStore): StudioDesignState {
  return {
    workflowMode: s.workflowMode,
    layerHeight: s.layerHeight,
    pricing: { ...s.pricing },
    templateId: s.templateId,
    clickerMode: s.clickerMode,
    clickerPictureIcon: s.clickerPictureIcon,
    clickerKeycapColor: s.clickerKeycapColor,
    clickerPrintFlat: s.clickerPrintFlat,
    mxSocketSizeMm: s.mxSocketSizeMm,
    mxStemSlotMm: s.mxStemSlotMm,
    spinnerStyle: s.spinnerStyle,
    spinnerColorMode: s.spinnerColorMode,
    spinnerNameFontId: s.spinnerNameFontId,
    spinnerDiscColor: s.spinnerDiscColor,
    spinnerGapMm: s.spinnerGapMm,
    articulatedGapMm: s.articulatedGapMm,
    qrShape: s.qrShape,
    qrSizePct: s.qrSizePct,
    qrRotateDeg: s.qrRotateDeg,
    qrShowCaption: s.qrShowCaption,
    namesText: s.namesText,
    secondaryText: s.secondaryText,
    qrUrl: s.qrUrl,
    fontId: s.fontId,
    textStyle: s.textStyle,
    bevelEnabled: s.bevelEnabled,
    baseColor: s.baseColor,
    frontTextColor: s.frontTextColor,
    backTextColor: s.backTextColor,
    textSize: s.textSize,
    baseThickness: s.baseThickness,
    embossDepth: s.embossDepth,
    baseShape: s.baseShape,
    borderMm: s.borderMm,
    leftIcon: s.leftIcon,
    rightIcon: s.rightIcon,
    iconPlacement: s.iconPlacement,
    customSvg: s.customSvg ? { ...s.customSvg } : null,
    batchAutoPack: s.batchAutoPack,
    batchColumns: s.batchColumns,
    batchSpacing: s.batchSpacing,
    keyringEnabled: s.keyringEnabled,
    keyringSide: s.keyringSide,
    keyringHoleMm: s.keyringHoleMm,
    keyringWallMm: s.keyringWallMm,
    backTextEnabled: s.backTextEnabled,
    backTextContent: s.backTextContent,
    backFontId: s.backFontId,
    backTextSize: s.backTextSize,
    backTextDepth: s.backTextDepth,
    backOffsetX: s.backOffsetX,
    backOffsetY: s.backOffsetY,
    backMirrorX: s.backMirrorX,
    backMirrorY: s.backMirrorY,
  };
}

export const useStudioStore = create<StudioStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_DESIGN_STATE,
      cameraPreset: { id: 'front3d', seq: 0 },

      setField: (key, value) => set({ [key]: value } as Partial<StudioStore>),

      setTemplate: (templateId) => {
        const meta = TEMPLATE_MAP[templateId];
        set((state) => {
          const updates: Partial<StudioDesignState> = {
            templateId,
            keyringSide: meta.defaultKeyringSide,
          };
          if (meta.hasSecondaryText && meta.defaultSecondary !== undefined && !state.secondaryText.trim()) {
            updates.secondaryText = meta.defaultSecondary;
          }
          // Sensible defaults for mechanical templates so joints have room and legends have crisp contrast
          if (templateId === 'articulated' && state.baseThickness < 3.6) {
            updates.baseThickness = 4.2;
          } else if (templateId === 'spinner') {
            if (state.baseThickness < 4.2) updates.baseThickness = 5.0;
            if (state.frontTextColor.toUpperCase() === '#F9FAFB' || state.frontTextColor.toUpperCase() === '#FFFFFF') {
              updates.frontTextColor = '#DB2777';
            }
          } else if (templateId === 'clicker') {
            if (state.frontTextColor.toUpperCase() === '#F9FAFB' || state.frontTextColor.toUpperCase() === '#FFFFFF') {
              updates.frontTextColor = '#E11D48';
            }
          }
          return updates;
        });
      },

      setPricingField: (key, value) =>
        set((state) => ({
          pricing: {
            ...state.pricing,
            [key]: Number.isFinite(value) ? Math.max(0, value) : 0,
          },
        })),

      setCameraPreset: (id) =>
        set((state) => ({
          cameraPreset: { id, seq: state.cameraPreset.seq + 1 },
        })),

      applyHardwarePreset: (preset) => {
        if (preset === 'split_ring') {
          set({ keyringEnabled: true, keyringHoleMm: 4.5, keyringWallMm: 2.6 });
        } else if (preset === 'swivel_clasp') {
          set({ keyringEnabled: true, keyringHoleMm: 5.0, keyringWallMm: 2.8 });
        } else {
          set({ keyringEnabled: true, keyringHoleMm: 3.5, keyringWallMm: 2.2 });
        }
      },

      setBatchCount: (targetCount, repeatCurrentName = false) => {
        const clamped = Math.max(1, Math.min(24, Math.round(targetCount)));
        const current = parseBatchNames(get().namesText);
        let next: string[];
        if (clamped <= current.length) {
          next = current.slice(0, clamped);
        } else if (repeatCurrentName) {
          const baseName = current[0] || 'ALEX';
          next = Array.from({ length: clamped }, (_, i) => current[i] ?? baseName);
        } else {
          next = [...current];
          let idx = 0;
          while (next.length < clamped) {
            const candidate = SAMPLE_CRAFT_FAIR_NAMES[idx % SAMPLE_CRAFT_FAIR_NAMES.length];
            idx++;
            if (!next.includes(candidate) || idx > SAMPLE_CRAFT_FAIR_NAMES.length) {
              next.push(candidate);
            }
          }
        }
        set({
          namesText: next.join(', '),
          batchAutoPack: true,
        });
      },

      exportDesignJson: () => {
        const design = extractDesignState(get());
        return JSON.stringify(
          {
            app: 'A1 Mini Keychain Studio',
            version: 2,
            exportedAt: new Date().toISOString(),
            design,
          },
          null,
          2,
        );
      },

      importDesignJson: (raw) => {
        try {
          const parsed = JSON.parse(raw);
          const candidate = parsed?.design ?? parsed;
          if (!candidate || typeof candidate !== 'object') {
            return { ok: false, error: 'Invalid JSON design structure.' };
          }
          const merged: Partial<StudioDesignState> = {};
          for (const key of Object.keys(DEFAULT_DESIGN_STATE) as Array<keyof StudioDesignState>) {
            if (key in candidate && candidate[key] !== undefined) {
              if (key === 'pricing' && typeof candidate.pricing === 'object') {
                merged.pricing = { ...DEFAULT_DESIGN_STATE.pricing, ...candidate.pricing };
              } else {
                (merged as Record<string, unknown>)[key] = candidate[key];
              }
            }
          }
          set(merged);
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to parse JSON file.',
          };
        }
      },

      resetDesign: () => set({ ...DEFAULT_DESIGN_STATE }),
    }),
    {
      name: 'a1-mini-keychain-studio-v2',
      partialize: (state) => extractDesignState(state),
    },
  ),
);
