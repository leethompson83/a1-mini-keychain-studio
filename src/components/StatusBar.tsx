import { CheckCircle2, AlertTriangle, Cpu, Repeat } from 'lucide-react';
import { getFontMeta } from '../data/fonts';
import { TEMPLATE_MAP } from '../data/templates';
import { estimateAmsSwaps } from '../geometry/amsEstimate';
import type { ExtrudedBatchMeshes } from '../geometry/extruder';
import type { BatchLayoutResult } from '../geometry/vectorBuilder';
import { useStudioStore } from '../store/useStudioStore';
import { estimatePlaGrams } from './ProfitCalculator';

interface StatusBarProps {
  layout: BatchLayoutResult | null;
  batchMeshes: ExtrudedBatchMeshes | null;
  lastToast: string | null;
}

export function StatusBar({ layout, batchMeshes, lastToast }: StatusBarProps) {
  const state = useStudioStore();
  const tpl = TEMPLATE_MAP[state.templateId];
  const font = getFontMeta(state.fontId);

  const count = layout?.items.length ?? 0;
  const totalGrams = batchMeshes
    ? estimatePlaGrams(batchMeshes.estimatedVolumeMm3.total, count, state.workflowMode === 'ams_lite')
    : 0;
  const ams = estimateAmsSwaps(batchMeshes, state);
  const minAutoScale = layout
    ? Math.min(...layout.items.map((i) => i.model.autoFitScale))
    : 1;

  const amsBadgeClass =
    ams.tier === 'eco'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : ams.tier === 'fast'
        ? 'border-amber-200 bg-amber-50 text-amber-800'
        : 'border-rose-200 bg-rose-50 text-rose-700';

  const amsTooltip =
    ams.swaps === 0
      ? 'Single-color print — zero filament swaps!'
      : `Est. ${ams.swaps} filament change${ams.swaps === 1 ? '' : 's'} at ${state.layerHeight}mm layers${
          ams.plateCount === 2 ? ' across 2 plates' : ''
        } (~${ams.purgeGrams.toFixed(1)} g purge + ~${ams.extraMinutes} min swap time).${
          ams.swaps > 10 && count === 1
            ? ' Tip: batch multiple keychains on the plate to share these swaps!'
            : ''
        }`;

  return (
    <footer className="flex h-8 shrink-0 items-center justify-between border-t border-slate-200 bg-white px-4 text-[11px] text-slate-600">
      <div className="flex items-center gap-3 overflow-hidden">
        <span className="flex items-center gap-1.5 font-semibold text-slate-800">
          <Cpu className="h-3.5 w-3.5 text-[#00AE42]" />
          <span>Vector CAD Manifold</span>
        </span>
        <span className="text-slate-300">|</span>
        <span className="truncate">
          <strong className="text-slate-700">{tpl.name}</strong> · {font.name}
        </span>
        {minAutoScale < 0.98 && (
          <>
            <span className="text-slate-300">|</span>
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono-nums text-[10px] font-semibold text-emerald-700">
              Auto-fit {Math.round(minAutoScale * 100)}%
            </span>
          </>
        )}
        {lastToast && (
          <>
            <span className="text-slate-300">|</span>
            <span className="truncate font-semibold text-[#00AE42]">{lastToast}</span>
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3 font-mono-nums">
        {batchMeshes && (
          <span
            id="status-ams-swaps"
            title={amsTooltip}
            className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${amsBadgeClass}`}
          >
            <Repeat className="h-3 w-3" />
            <span>
              Est. AMS: {ams.swaps} {ams.swaps === 1 ? 'swap' : 'swaps'}
              {ams.swaps > 0 ? ` (~${ams.purgeGrams.toFixed(1)}g)` : ''}
            </span>
          </span>
        )}
        <span>
          Batch: <strong className="text-slate-800">{count}×</strong>
        </span>
        <span>
          Est. PLA: <strong className="text-slate-800">{totalGrams.toFixed(1)} g</strong>
        </span>
        {layout && (
          <span
            className={`flex items-center gap-1 font-semibold ${
              layout.fitsA1Mini ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {layout.fitsA1Mini ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-[#00AE42]" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
            )}
            <span>
              {layout.totalWidthMm.toFixed(1)}×{layout.totalHeightMm.toFixed(1)} / 180 mm
            </span>
          </span>
        )}
      </div>
    </footer>
  );
}
