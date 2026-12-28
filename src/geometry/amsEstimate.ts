import type * as THREE from 'three';
import type { ExtrudedBatchMeshes } from './extruder';
import type { StudioDesignState } from '../store/useStudioStore';

export interface AmsSwapEstimate {
  /** Total estimated filament changes across the plate(s) */
  swaps: number;
  /** Estimated purge + prime tower filament waste in grams (~0.36 g per swap on A1 Mini) */
  purgeGrams: number;
  /** Estimated added swap time in minutes (~1.5 min per swap on A1 Mini AMS Lite) */
  extraMinutes: number;
  /** Number of active filament colors used */
  activeColors: number;
  /** Number of print plates (2 for MX Clicker, 1 for all other templates) */
  plateCount: 1 | 2;
  /** Efficiency tier for UI color-coding */
  tier: 'eco' | 'fast' | 'heavy';
}

interface ZInterval {
  color: string;
  minZ: number;
  maxZ: number;
}

function getGeoZRange(geo: THREE.BufferGeometry | null): { minZ: number; maxZ: number } | null {
  if (!geo || !geo.attributes.position || geo.attributes.position.count === 0) return null;
  const pos = geo.attributes.position;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minZ) || maxZ - minZ < 0.01) return null;
  return { minZ: Math.max(0, minZ), maxZ };
}

function simulatePlateSwaps(intervals: ZInterval[], layerHeightMm: number): number {
  if (intervals.length <= 1) return 0;

  // Group intervals by normalized color so identical colors merge into one slot
  const byColor = new Map<string, Array<{ minZ: number; maxZ: number }>>();
  let globalMaxZ = 0;
  for (const iv of intervals) {
    const c = iv.color.trim().toUpperCase();
    const list = byColor.get(c) ?? [];
    list.push({ minZ: iv.minZ, maxZ: iv.maxZ });
    byColor.set(c, list);
    if (iv.maxZ > globalMaxZ) globalMaxZ = iv.maxZ;
  }
  if (byColor.size <= 1) return 0;

  const lh = Math.max(0.08, layerHeightMm || 0.2);
  const numLayers = Math.max(1, Math.ceil(globalMaxZ / lh - 1e-4));

  let swaps = 0;
  let currentColor: string | null = null;

  for (let k = 0; k < numLayers; k++) {
    const zMid = (k + 0.5) * lh;
    const active: string[] = [];
    for (const [color, ranges] of byColor) {
      if (ranges.some((r) => zMid > r.minZ + 0.01 && zMid < r.maxZ - 0.01)) {
        active.push(color);
      }
    }
    if (active.length === 0) continue;

    if (currentColor === null) {
      // First printed layer starts on active[0] without a swap, then swaps for any additional colors
      swaps += active.length - 1;
      currentColor = active[active.length - 1];
    } else if (active.includes(currentColor)) {
      // Bambu Studio keeps currentColor first on this layer to avoid an unnecessary swap
      swaps += active.length - 1;
      if (active.length > 1) {
        currentColor = active.find((c) => c !== currentColor) ?? currentColor;
      }
    } else {
      // Must swap into this layer's first color, then swap for any remaining colors
      swaps += active.length;
      currentColor = active[active.length - 1];
    }
  }

  return swaps;
}

export function estimateAmsSwaps(
  batchMeshes: ExtrudedBatchMeshes | null,
  design: StudioDesignState,
): AmsSwapEstimate {
  if (!batchMeshes) {
    return { swaps: 0, purgeGrams: 0, extraMinutes: 0, activeColors: 1, plateCount: 1, tier: 'eco' };
  }

  const lh = design.layerHeight || 0.2;
  const baseColor = design.baseColor.toUpperCase();
  const frontColor = design.frontTextColor.toUpperCase();
  const backColor = design.backTextColor.toUpperCase();
  const accentColor = (
    design.templateId === 'clicker' ? design.clickerKeycapColor : design.spinnerDiscColor
  ).toUpperCase();

  // MX Clicker always exports as 2 independent plates:
  // Plate 1: Base Housing (+ optional flush back text 0..backTextDepth)
  // Plate 2: Face-Down Keycaps (+ flush legends 0..0.65mm)
  if (design.templateId === 'clicker') {
    const p1: ZInterval[] = [];
    const baseRange = getGeoZRange(batchMeshes.base);
    if (baseRange) p1.push({ color: baseColor, ...baseRange });
    const backRange = getGeoZRange(batchMeshes.backText);
    if (backRange) p1.push({ color: backColor, ...backRange });

    const p2: ZInterval[] = [];
    const capH = design.clickerMode === 'picture' ? 7.4 : 8.2;
    if (batchMeshes.accent) p2.push({ color: accentColor, minZ: 0, maxZ: capH });
    if (batchMeshes.frontText) p2.push({ color: frontColor, minZ: 0, maxZ: 0.65 });

    const swaps = simulatePlateSwaps(p1, lh) + simulatePlateSwaps(p2, lh);
    const uniqueColors = new Set([...p1, ...p2].map((i) => i.color)).size;
    return {
      swaps,
      purgeGrams: Math.round(swaps * 0.36 * 10) / 10,
      extraMinutes: Math.round(swaps * 1.5),
      activeColors: Math.max(1, uniqueColors),
      plateCount: 2,
      tier: swaps <= 3 ? 'eco' : swaps <= 10 ? 'fast' : 'heavy',
    };
  }

  const intervals: ZInterval[] = [];
  const baseRange = getGeoZRange(batchMeshes.base);
  if (baseRange) intervals.push({ color: baseColor, ...baseRange });
  const frontRange = getGeoZRange(batchMeshes.frontText);
  if (frontRange) intervals.push({ color: frontColor, ...frontRange });
  const backRange = getGeoZRange(batchMeshes.backText);
  if (backRange) intervals.push({ color: backColor, ...backRange });
  const accentRange = getGeoZRange(batchMeshes.accent);
  if (accentRange) intervals.push({ color: accentColor, ...accentRange });

  const swaps = simulatePlateSwaps(intervals, lh);
  const uniqueColors = new Set(intervals.map((i) => i.color)).size;

  return {
    swaps,
    purgeGrams: Math.round(swaps * 0.36 * 10) / 10,
    extraMinutes: Math.round(swaps * 1.5),
    activeColors: Math.max(1, uniqueColors),
    plateCount: 1,
    tier: swaps <= 3 ? 'eco' : swaps <= 10 ? 'fast' : 'heavy',
  };
}
