import { useState } from 'react';
import { AlertTriangle, Check, Copy, DollarSign, PauseCircle, Sparkles } from 'lucide-react';
import { TEMPLATE_MAP } from '../data/templates';
import type { ExtrudedBatchMeshes } from '../geometry/extruder';
import {
  parseBatchNames,
  useStudioStore,
  type LayerHeight,
} from '../store/useStudioStore';

interface ProfitCalculatorProps {
  batchMeshes: ExtrudedBatchMeshes | null;
}

const LAYER_HEIGHTS: LayerHeight[] = [0.12, 0.16, 0.2, 0.24];

export function estimatePlaGrams(
  totalVolumeMm3: number,
  itemCount: number,
  amsMode: boolean,
): number {
  // PLA density = 1.24 g/cm^3 = 0.00124 g/mm^3.
  // Typical Bambu A1 Mini profile (3 walls, 15% gyroid infill, 4 top/bottom shells) uses ~62% of solid volume.
  const solidGrams = totalVolumeMm3 * 0.00124 * 0.62;
  const purgeOverhead = amsMode ? Math.max(1.8, itemCount * 0.35) : 0.25;
  return Math.max(0.5, solidGrams + purgeOverhead);
}

export function ProfitCalculator({ batchMeshes }: ProfitCalculatorProps) {
  const workflowMode = useStudioStore((s) => s.workflowMode);
  const layerHeight = useStudioStore((s) => s.layerHeight);
  const baseThickness = useStudioStore((s) => s.baseThickness);
  const textStyle = useStudioStore((s) => s.textStyle);
  const pricing = useStudioStore((s) => s.pricing);
  const namesText = useStudioStore((s) => s.namesText);
  const templateId = useStudioStore((s) => s.templateId);
  const baseColor = useStudioStore((s) => s.baseColor);
  const frontTextColor = useStudioStore((s) => s.frontTextColor);

  const setField = useStudioStore((s) => s.setField);
  const setPricingField = useStudioStore((s) => s.setPricingField);

  const [copied, setCopied] = useState(false);

  const names = parseBatchNames(namesText);
  const qty = names.length;

  // Pause-Swap calculation for Bambu Studio
  const baseLayers = Math.max(1, Math.round(baseThickness / layerHeight));
  const pauseLayerNumber = baseLayers + 1;
  const pauseZHeightMm = baseLayers * layerHeight;

  // Mass & profit math
  const totalVolumeMm3 = batchMeshes?.estimatedVolumeMm3.total ?? qty * 2800;
  const batchGrams = estimatePlaGrams(totalVolumeMm3, qty, workflowMode === 'ams_lite');
  const unitGrams = batchGrams / Math.max(1, qty);

  const unitPlaCost = (unitGrams / 1000) * pricing.spoolPricePerKg;
  const unitCost = unitPlaCost + pricing.hardwareCost + pricing.packagingCost;
  const unitProfit = pricing.sellPrice - unitCost;
  const batchProfit = unitProfit * qty;
  const batchRevenue = pricing.sellPrice * qty;
  const marginPct = pricing.sellPrice > 0 ? (unitProfit / pricing.sellPrice) * 100 : 0;

  const handleCopySummary = async () => {
    const tpl = TEMPLATE_MAP[templateId];
    const summary = [
      `A1 Mini Keychain Studio — Order Summary`,
      `Template: ${tpl.name} (${textStyle})`,
      `Workflow: ${workflowMode === 'ams_lite' ? 'AMS Lite Multi-Color' : `No AMS (Pause at Layer ${pauseLayerNumber} / ${pauseZHeightMm.toFixed(2)} mm @ ${layerHeight} mm)`}`,
      `Colors: Base ${baseColor} | Text ${frontTextColor}`,
      `Batch (${qty}): ${names.join(', ')}`,
      `Est. PLA: ${unitGrams.toFixed(1)} g/ea (${batchGrams.toFixed(1)} g total)`,
      `Unit Cost: $${unitCost.toFixed(2)} | Sell Price: $${pricing.sellPrice.toFixed(2)}`,
      `Unit Profit: $${unitProfit.toFixed(2)} (${marginPct.toFixed(1)}% margin)`,
      `Batch Total: $${batchRevenue.toFixed(2)} revenue / $${batchProfit.toFixed(2)} profit`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = summary;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Printer Workflow Toggle */}
      <div>
        <div className="mb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
          Bambu A1 Mini Print Mode
        </div>
        <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
          <button
            id="workflow-no-ams"
            type="button"
            onClick={() => setField('workflowMode', 'no_ams')}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-all ${
              workflowMode === 'no_ams'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <PauseCircle className="h-3.5 w-3.5 text-amber-600" />
            <span>No AMS (Pause)</span>
          </button>
          <button
            id="workflow-ams-lite"
            type="button"
            onClick={() => setField('workflowMode', 'ams_lite')}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-all ${
              workflowMode === 'ams_lite'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[#00AE42]" />
            <span>AMS Lite</span>
          </button>
        </div>
      </div>

      {/* Live Pause-Swap Helper */}
      {workflowMode === 'no_ams' && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-700">
              Pause-Swap Helper (Bambu Studio)
            </span>
            <span className="text-[10px] font-medium text-slate-500">Layer Height</span>
          </div>
          <div className="mb-2.5 grid grid-cols-4 gap-1">
            {LAYER_HEIGHTS.map((lh) => (
              <button
                key={lh}
                type="button"
                onClick={() => setField('layerHeight', lh)}
                className={`font-mono-nums rounded-md border py-1 text-[11px] font-semibold transition-colors ${
                  layerHeight === lh
                    ? 'border-[#00AE42] bg-[#00AE42]/10 text-[#047857]'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                }`}
              >
                {lh.toFixed(2)}
              </button>
            ))}
          </div>

          {textStyle === 'inlay' ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] leading-snug text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <strong>Flush Inlay needs AMS Lite:</strong> Both colors share the same top layers,
                so a single manual pause won&apos;t separate them. Switch to{' '}
                <button
                  type="button"
                  onClick={() => setField('textStyle', 'raised')}
                  className="font-bold underline decoration-amber-600 underline-offset-2"
                >
                  Raised
                </button>{' '}
                or enable{' '}
                <button
                  type="button"
                  onClick={() => setField('workflowMode', 'ams_lite')}
                  className="font-bold underline decoration-amber-600 underline-offset-2"
                >
                  AMS Lite
                </button>
                .
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-white px-2.5 py-2">
              <div>
                <div className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                  Insert Pause At
                </div>
                <div className="font-mono-nums text-sm font-bold text-slate-900">
                  Layer #{pauseLayerNumber}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                  Z-Height
                </div>
                <div className="font-mono-nums text-sm font-bold text-[#00AE42]">
                  {pauseZHeightMm.toFixed(2)} mm
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Craft-Fair Profit Calculator */}
      <div className="rounded-xl border border-slate-200 bg-white p-2.5 shadow-2xs">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <DollarSign className="h-3.5 w-3.5 text-[#00AE42]" />
            <span>Craft-Fair Profit Calculator</span>
          </div>
          <span className="font-mono-nums rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
            {qty} {qty === 1 ? 'unit' : 'units'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] font-medium text-slate-500">PLA Spool ($/kg)</span>
            <input
              id="input-spool-price"
              type="number"
              step="0.50"
              min="0"
              value={pricing.spoolPricePerKg}
              onChange={(e) => setPricingField('spoolPricePerKg', parseFloat(e.target.value) || 0)}
              className="font-mono-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-[#00AE42] focus:bg-white focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-medium text-slate-500">Sell Price ($)</span>
            <input
              id="input-sell-price"
              type="number"
              step="0.50"
              min="0"
              value={pricing.sellPrice}
              onChange={(e) => setPricingField('sellPrice', parseFloat(e.target.value) || 0)}
              className="font-mono-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-[#00AE42] focus:bg-white focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-medium text-slate-500">Clasp / Ring ($)</span>
            <input
              id="input-hardware-cost"
              type="number"
              step="0.02"
              min="0"
              value={pricing.hardwareCost}
              onChange={(e) => setPricingField('hardwareCost', parseFloat(e.target.value) || 0)}
              className="font-mono-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-[#00AE42] focus:bg-white focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-medium text-slate-500">Card / Bag ($)</span>
            <input
              id="input-packaging-cost"
              type="number"
              step="0.02"
              min="0"
              value={pricing.packagingCost}
              onChange={(e) => setPricingField('packagingCost', parseFloat(e.target.value) || 0)}
              className="font-mono-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-[#00AE42] focus:bg-white focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-50 p-2 text-center">
          <div>
            <div className="text-[10px] font-medium text-slate-500">PLA / Unit</div>
            <div className="font-mono-nums text-xs font-bold text-slate-800">
              {unitGrams.toFixed(1)} g
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium text-slate-500">Unit Cost</div>
            <div className="font-mono-nums text-xs font-bold text-slate-800">
              ${unitCost.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium text-slate-500">Margin</div>
            <div
              className={`font-mono-nums text-xs font-bold ${
                marginPct >= 60 ? 'text-[#00AE42]' : marginPct >= 30 ? 'text-amber-600' : 'text-red-600'
              }`}
            >
              {marginPct.toFixed(0)}%
            </div>
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between rounded-lg bg-emerald-50/80 px-2.5 py-1.5">
          <div>
            <div className="text-[10px] font-semibold text-emerald-800">
              Unit Profit: <span className="font-mono-nums">${unitProfit.toFixed(2)}</span>
            </div>
            <div className="text-[11px] font-bold text-emerald-950">
              Batch Profit ({qty}×):{' '}
              <span className="font-mono-nums text-[#00AE42]">${batchProfit.toFixed(2)}</span>
            </div>
          </div>
          <button
            id="btn-copy-order-summary"
            type="button"
            onClick={handleCopySummary}
            className="flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Order'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
