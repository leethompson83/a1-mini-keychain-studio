import { CheckCircle2, AlertTriangle, Cpu } from 'lucide-react';
import { FONT_MAP } from '../data/fonts';
import { TEMPLATE_MAP } from '../data/templates';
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
  const templateId = useStudioStore((s) => s.templateId);
  const fontId = useStudioStore((s) => s.fontId);
  const workflowMode = useStudioStore((s) => s.workflowMode);

  const tpl = TEMPLATE_MAP[templateId];
  const font = FONT_MAP[fontId];

  const count = layout?.items.length ?? 0;
  const totalGrams = batchMeshes
    ? estimatePlaGrams(batchMeshes.estimatedVolumeMm3.total, count, workflowMode === 'ams_lite')
    : 0;
  const minAutoScale = layout
    ? Math.min(...layout.items.map((i) => i.model.autoFitScale))
    : 1;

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
