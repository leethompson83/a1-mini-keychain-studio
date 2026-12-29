import { useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileCode2,
  FolderOpen,
  Layers,
  Lock,
  Maximize2,
  Repeat,
  RotateCcw,
  Save,
  Sparkles,
  Upload,
  Wifi,
} from 'lucide-react';
import { getAllStudioFonts, registerCustomFont, type FontId } from '../data/fonts';
import { STUDIO_ICONS } from '../data/icons';
import { TEMPLATE_MAP, TEMPLATES } from '../data/templates';
import { estimateAmsSwaps } from '../geometry/amsEstimate';
import type { BatchLayoutResult } from '../geometry/vectorBuilder';
import type { Clicker3mfPlateMode } from '../export/export3mf';
import type { StlPartKind } from '../export/exportStlSvg';
import {
  FILAMENT_SWATCHES,
  parseBatchNames,
  useStudioStore,
  type KeyringSide,
  type SpinnerColorMode,
  type TextStyle,
} from '../store/useStudioStore';
import { BaseShapePanel, IconsAndSvgPanel } from './BaseAndIconsPanel';
import { FreeformCanvasPanel } from './FreeformCanvasPanel';
import { ProfitCalculator } from './ProfitCalculator';
import { TemplateGallery } from './TemplateGallery';
import type { ExtrudedBatchMeshes } from '../geometry/extruder';

interface SidebarProps {
  layout: BatchLayoutResult | null;
  batchMeshes: ExtrudedBatchMeshes | null;
  onExport3mf: (plateMode?: Clicker3mfPlateMode) => void;
  onExportStl: (part: StlPartKind) => void;
  onExportSvg: () => void;
  onNotify: (msg: string) => void;
}

function SectionCard({
  num,
  title,
  badge,
  defaultOpen = true,
  children,
}: {
  num: number;
  title: string;
  badge?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-slate-200/90 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-slate-50/80"
      >
        <div className="flex items-center gap-2">
          <span className="font-mono-nums flex h-5 w-5 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-600">
            {num}
          </span>
          <span className="text-xs font-bold tracking-tight text-slate-800">{title}</span>
        </div>
        <div className="flex items-center gap-2">
          {badge && (
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
              {badge}
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>
      {open && <div className="px-4 pb-4 pt-1">{children}</div>}
    </section>
  );
}

export function Sidebar({
  layout,
  batchMeshes,
  onExport3mf,
  onExportStl,
  onExportSvg,
  onNotify,
}: SidebarProps) {
  const state = useStudioStore();
  const {
    setField,
    applyHardwarePreset,
    setBatchCount,
    exportDesignJson,
    importDesignJson,
    resetDesign,
    bumpCustomFontsVersion,
  } = state;

  const tpl = TEMPLATE_MAP[state.templateId];
  const names = parseBatchNames(state.namesText);
  const maxFitOnPlate = layout?.maxFitOnPlate ?? 12;
  const qrInfo = layout?.items[0]?.model.qrInfo;
  const nfcInfo = layout?.items[0]?.model.nfcPocket;
  const ams = estimateAmsSwaps(batchMeshes, state);
  const allFonts = getAllStudioFonts();

  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const [fontSearch, setFontSearch] = useState('');
  const [activeColorTarget, setActiveColorTarget] = useState<'baseColor' | 'frontTextColor' | 'backTextColor'>(
    'baseColor',
  );

  const handleUploadFont = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const meta = await registerCustomFont(file.name, buf);
      bumpCustomFontsVersion();
      setField('fontId', meta.id);
      onNotify(`Loaded custom font: ${meta.name}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load font file');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveJson = () => {
    const json = exportDesignJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `keychain-design-${state.templateId}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onNotify('Saved design JSON');
  };

  const handleLoadJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importDesignJson(String(reader.result ?? ''));
      onNotify(res.ok ? `Loaded ${file.name}` : `Load failed: ${res.error}`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Dynamic dropdown choices from 1 up to maxFitOnPlate (or current count if user typed more)
  const dropdownMax = Math.max(maxFitOnPlate, names.length);

  return (
    <aside className="flex h-full w-[380px] shrink-0 flex-col border-r border-slate-200 bg-white shadow-sm">
      {/* Studio Brand Header + Pinned Always-Visible Export Bar */}
      <div className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-4 pb-3 pt-3">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#00AE42] text-white shadow-xs">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold tracking-tight text-slate-900">
                A1 Mini Keychain Studio
              </h1>
              <p className="text-[10px] font-semibold text-slate-500">
                Pro Craft-Fair Edition · 180×180 mm CAD
              </p>
            </div>
          </div>
          <button
            id="btn-reset-design"
            type="button"
            onClick={() => {
              resetDesign();
              onNotify('Reset to default studio settings');
            }}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-200/80 hover:text-slate-700"
            title="Reset design to defaults"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Primary Pinned CTA */}
        <button
          id="btn-download-3mf"
          type="button"
          onClick={() => onExport3mf('two_plate')}
          disabled={!batchMeshes}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00AE42] px-3 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-[#009438] active:scale-[0.99] disabled:opacity-50"
          title={
            state.templateId === 'clicker'
              ? 'Opens in Bambu Studio with Plate 1 (Base Housing) + Plate 2 (Face-Down Keycaps) to minimize AMS filament swaps'
              : 'Download multi-part color .3MF for Bambu Studio'
          }
        >
          <Download className="h-4 w-4" />
          <span>
            {state.templateId === 'clicker'
              ? 'Download .3MF (2-Plate Bambu)'
              : 'Download .3MF (Batch Multi-Part)'}
          </span>
        </button>

        {/* Dedicated Plate 1 / Plate 2 .3MF buttons for MX Clicker */}
        {state.templateId === 'clicker' && (
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <button
              id="btn-download-3mf-plate1"
              type="button"
              onClick={() => onExport3mf('plate1_base')}
              disabled={!batchMeshes?.base}
              className="flex items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1.5 text-[11px] font-semibold text-emerald-800 transition-colors hover:border-[#00AE42] hover:bg-emerald-50 disabled:opacity-50"
              title="Download Plate 1 only: Base Housings (+ optional flush Back Text) centered for 180×180 mm A1 Mini"
            >
              <Download className="h-3 w-3" />
              <span>Plate 1: Base .3MF</span>
            </button>
            <button
              id="btn-download-3mf-plate2"
              type="button"
              onClick={() => onExport3mf('plate2_keycaps')}
              disabled={!batchMeshes?.accent}
              className="flex items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1.5 text-[11px] font-semibold text-emerald-800 transition-colors hover:border-[#00AE42] hover:bg-emerald-50 disabled:opacity-50"
              title="Download Plate 2 only: Face-Down Keycaps + Flush Legends centered for 180×180 mm A1 Mini"
            >
              <Download className="h-3 w-3" />
              <span>Plate 2: Keycaps .3MF</span>
            </button>
          </div>
        )}

        {/* Secondary Pinned Actions */}
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          <button
            id="btn-download-stl"
            type="button"
            onClick={() => onExportStl('combined')}
            disabled={!batchMeshes}
            className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
            title="Download Combined Binary STL"
          >
            <Download className="h-3 w-3" />
            <span>.STL</span>
          </button>
          <button
            id="btn-download-svg"
            type="button"
            onClick={onExportSvg}
            disabled={!layout}
            className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
            title="Download Clean Vector SVG"
          >
            <FileCode2 className="h-3 w-3" />
            <span>.SVG</span>
          </button>
          <button
            id="btn-save-json"
            type="button"
            onClick={handleSaveJson}
            className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
            title="Save Design (.JSON)"
          >
            <Save className="h-3 w-3" />
            <span>Save</span>
          </button>
          <button
            id="btn-load-json"
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
            title="Load Design (.JSON)"
          >
            <FolderOpen className="h-3 w-3" />
            <span>Load</span>
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleLoadJson}
            className="hidden"
          />
        </div>

        {/* Live AMS Filament Swap Estimate Pill */}
        {batchMeshes && (
          <div
            id="sidebar-ams-badge"
            className={`mt-2 flex items-center justify-between rounded-lg border px-2.5 py-1 text-[10px] font-semibold ${
              ams.tier === 'eco'
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                : ams.tier === 'fast'
                  ? 'border-amber-200 bg-amber-50/80 text-amber-800'
                  : 'border-rose-200 bg-rose-50/80 text-rose-800'
            }`}
          >
            <span className="flex items-center gap-1">
              <Repeat className="h-3 w-3" />
              <span>
                Est. AMS: <strong>{ams.swaps}</strong> {ams.swaps === 1 ? 'swap' : 'swaps'}
                {ams.plateCount === 2 ? ' (2 plates)' : ''}
              </span>
            </span>
            <span className="font-mono-nums">
              {ams.swaps === 0
                ? '0g purge'
                : `~${ams.purgeGrams.toFixed(1)}g · +${ams.extraMinutes}m`}
            </span>
          </div>
        )}
      </div>

      {/* Scrollable Studio Inspector Sections 1..11 */}
      <div className="studio-scroll flex-1 overflow-y-auto">
        {/* 1. Print Workflow & Craft-Fair Profit Calculator */}
        <SectionCard
          num={1}
          title="Print Workflow & Profit"
          badge={state.workflowMode === 'ams_lite' ? 'AMS Lite' : 'Pause Swap'}
          defaultOpen={true}
        >
          <ProfitCalculator batchMeshes={batchMeshes} />
        </SectionCard>

        {/* 2. 17 Templates + Contextual Mechanical Controls */}
        <SectionCard num={2} title={`Templates (${TEMPLATES.length})`} badge={tpl.shortLabel} defaultOpen={true}>
          <div className="space-y-3">
            <TemplateGallery />

            {/* MX Clicker Contextual Controls */}
            {state.templateId === 'clicker' && (
              <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5">
                <div className="text-[11px] font-bold text-emerald-950">
                  MX Mechanical Clicker Settings
                </div>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-white p-1 border border-slate-200">
                  <button
                    id="clicker-mode-row"
                    type="button"
                    onClick={() => setField('clickerMode', 'row')}
                    className={`rounded-md py-1.5 text-xs font-semibold transition-all ${
                      state.clickerMode === 'row'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Keys in a Row
                  </button>
                  <button
                    id="clicker-mode-picture"
                    type="button"
                    onClick={() => setField('clickerMode', 'picture')}
                    className={`rounded-md py-1.5 text-xs font-semibold transition-all ${
                      state.clickerMode === 'picture'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Picture Clicker
                  </button>
                </div>

                {state.clickerMode === 'row' ? (
                  <p className="text-[10px] leading-snug text-slate-600">
                    One key per letter (e.g. <strong>MIA</strong> → M, I, A) or space-separated
                    words (up to 6 keys). Includes real 14×14 mm MX switch sockets + hollow keycaps
                    with MX cross-stems.
                  </p>
                ) : (
                  <div>
                    <div className="mb-1 text-[10px] font-semibold text-slate-600">
                      Keycap Shape (or upload a custom SVG in Section 8)
                    </div>
                    <div className="grid grid-cols-6 gap-1">
                      {STUDIO_ICONS.filter((ic) => ic.id !== 'none').slice(0, 6).map((ic) => (
                        <button
                          key={ic.id}
                          type="button"
                          onClick={() => setField('clickerPictureIcon', ic.id)}
                          title={ic.label}
                          className={`flex h-8 items-center justify-center rounded-lg border ${
                            state.clickerPictureIcon === ic.id
                              ? 'border-[#00AE42] bg-emerald-100 text-[#00AE42]'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          <svg viewBox="0 0 100 100" className="h-4 w-4" fill="currentColor">
                            {ic.paths.map((d, i) => (
                              <path key={i} d={d} />
                            ))}
                          </svg>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700">
                    <span>Keycap Color</span>
                    <input
                      type="color"
                      value={state.clickerKeycapColor}
                      onChange={(e) => setField('clickerKeycapColor', e.target.value)}
                      className="h-6 w-7 cursor-pointer rounded border border-slate-300"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                    <input
                      id="toggle-clicker-flat"
                      type="checkbox"
                      checked={state.clickerPrintFlat}
                      onChange={(e) => setField('clickerPrintFlat', e.target.checked)}
                      className="accent-[#00AE42]"
                    />
                    <span>Flat Print View</span>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <div className="mb-1 flex justify-between text-[10px]">
                      <span className="font-medium text-slate-600">MX Socket</span>
                      <span className="font-mono-nums font-bold text-slate-900">
                        {state.mxSocketSizeMm.toFixed(2)} mm
                      </span>
                    </div>
                    <input
                      id="slider-mx-socket"
                      type="range"
                      min="13.6"
                      max="14.4"
                      step="0.05"
                      value={state.mxSocketSizeMm}
                      onChange={(e) => setField('mxSocketSizeMm', parseFloat(e.target.value))}
                      className="studio-slider"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[10px]">
                      <span className="font-medium text-slate-600">MX Stem Slot</span>
                      <span className="font-mono-nums font-bold text-slate-900">
                        {state.mxStemSlotMm.toFixed(2)} mm
                      </span>
                    </div>
                    <input
                      id="slider-mx-stem"
                      type="range"
                      min="1.16"
                      max="1.48"
                      step="0.02"
                      value={state.mxStemSlotMm}
                      onChange={(e) => setField('mxStemSlotMm', parseFloat(e.target.value))}
                      className="studio-slider"
                    />
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200/80 bg-white/80 px-2.5 py-1.5 text-[10px] leading-snug text-slate-600">
                  <strong className="text-emerald-800">2-Plate AMS Export:</strong> Plate 1 prints{' '}
                  <strong>Base Housing</strong> (Slot 1{state.backTextEnabled ? ' + Slot 4 Back' : ''});
                  Plate 2 prints <strong>Face-Down Keycaps</strong> (Slot 2 + Slot 3 Legends) — zero
                  supports, zero floating MX stems, and cuts ~35 swaps down to{' '}
                  {state.backTextEnabled ? '6' : '3'}.
                </div>
              </div>
            )}

            {/* Fidget Spinner Contextual Controls */}
            {state.templateId === 'spinner' && (
              <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5">
                <div className="text-[11px] font-bold text-emerald-950">
                  Print-in-Place Coin Fidget Spinner
                </div>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-white p-1 border border-slate-200">
                  <button
                    id="spinner-style-initial"
                    type="button"
                    onClick={() => setField('spinnerStyle', 'initial_name')}
                    className={`rounded-md py-1.5 text-xs font-semibold ${
                      state.spinnerStyle === 'initial_name'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    Initial + Name
                  </button>
                  <button
                    id="spinner-style-name"
                    type="button"
                    onClick={() => setField('spinnerStyle', 'name')}
                    className={`rounded-md py-1.5 text-xs font-semibold ${
                      state.spinnerStyle === 'name'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    Name Only
                  </button>
                </div>

                {state.spinnerStyle === 'initial_name' && (
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold text-slate-600">
                      Overlay Name Font (Script)
                    </label>
                    <select
                      value={state.spinnerNameFontId}
                      onChange={(e) => setField('spinnerNameFontId', e.target.value as FontId)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                    >
                      {allFonts.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.isCustom ? `★ ${f.name}` : f.name} ({f.styleTag})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* AMS Efficiency Color Mode */}
                <div>
                  <div className="mb-1 flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-slate-600">AMS Color Mode</span>
                    <span className="font-mono-nums font-bold text-emerald-700">
                      {state.spinnerColorMode === 'eco_1swap'
                        ? '~1 swap · ~15m'
                        : state.spinnerColorMode === 'fast_3swap'
                          ? '~3 swaps · ~20m'
                          : '~25 swaps (batch 9×)'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-white p-1">
                    {(
                      [
                        { id: 'eco_1swap', label: 'Eco 1-Swap', sub: 'Raised' },
                        { id: 'fast_3swap', label: 'Fast 3-Swap', sub: 'Flush' },
                        { id: 'full_contrast', label: 'Full 2-Col', sub: '25 swaps' },
                      ] as Array<{ id: SpinnerColorMode; label: string; sub: string }>
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        id={`spinner-color-${mode.id}`}
                        type="button"
                        onClick={() => setField('spinnerColorMode', mode.id)}
                        className={`rounded-md px-1 py-1.5 text-center transition-colors ${
                          state.spinnerColorMode === mode.id
                            ? 'bg-[#00AE42] text-white'
                            : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-[10px] font-bold leading-tight">{mode.label}</div>
                        <div
                          className={`text-[9px] leading-tight ${
                            state.spinnerColorMode === mode.id ? 'text-emerald-50' : 'text-slate-400'
                          }`}
                        >
                          {mode.sub}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  {state.spinnerColorMode === 'full_contrast' && (
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700">
                      <span>Inner Coin</span>
                      <input
                        type="color"
                        value={state.spinnerDiscColor}
                        onChange={(e) => setField('spinnerDiscColor', e.target.value)}
                        className="h-6 w-7 cursor-pointer rounded border border-slate-300"
                      />
                    </label>
                  )}
                  <div className="flex-1">
                    <div className="mb-1 flex justify-between text-[10px]">
                      <span className="font-medium text-slate-600">Spin Clearance</span>
                      <span className="font-mono-nums font-bold text-slate-900">
                        {state.spinnerGapMm.toFixed(2)} mm
                      </span>
                    </div>
                    <input
                      id="slider-spinner-gap"
                      type="range"
                      min="0.35"
                      max="0.85"
                      step="0.05"
                      value={state.spinnerGapMm}
                      onChange={(e) => setField('spinnerGapMm', parseFloat(e.target.value))}
                      className="studio-slider"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-emerald-200/80 bg-white/80 px-2.5 py-1.5 text-[10px] leading-snug text-slate-600">
                  {state.spinnerColorMode === 'eco_1swap' ? (
                    <>
                      <strong className="text-emerald-800">Eco 1-Swap:</strong> Ring &amp; coin print
                      together in <strong>Base Color</strong>, then a single swap prints the raised
                      rim trim + text in <strong>Front Color</strong> (works even without AMS!).
                    </>
                  ) : state.spinnerColorMode === 'fast_3swap' ? (
                    <>
                      <strong className="text-emerald-800">Fast 3-Swap:</strong> Smooth flush top
                      face — only the top <strong>0.6 mm</strong> (3 layers) switches to{' '}
                      <strong>Front Color</strong> for the rim cap + text.
                    </>
                  ) : (
                    <>
                      <strong className="text-amber-800">Full Contrast (~25 swaps):</strong> Full-height
                      contrasting ring &amp; coin. Batch <strong>6–9×</strong> on the plate to share
                      those swaps (~1 g purge per keychain).
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Articulated Print-in-Place Info & Hinge Tolerance */}
            {state.templateId === 'articulated' && (
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5 text-[11px] leading-snug text-emerald-950">
                <div>
                  <strong>Print-in-Place Wiggling Letters:</strong> Every letter prints as its own
                  moving piece joined by 3D pin-in-loop clevis hinges (zero supports). Lower half
                  uses <strong>Base Color</strong>, upper cap uses <strong>Front Text Color</strong>.
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[10px]">
                    <span className="font-medium text-slate-700">Hinge Pin Clearance</span>
                    <span className="font-mono-nums font-bold text-slate-900">
                      {state.articulatedGapMm.toFixed(2)} mm
                    </span>
                  </div>
                  <input
                    id="slider-articulated-gap"
                    type="range"
                    min="0.30"
                    max="0.70"
                    step="0.05"
                    value={state.articulatedGapMm}
                    onChange={(e) => setField('articulatedGapMm', parseFloat(e.target.value))}
                    className="studio-slider"
                  />
                </div>
              </div>
            )}

            {/* Logo / QR Code Settings & Live Scannability Diagnostics */}
            {state.templateId === 'logo_qr' && (
              <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5">
                <div className="text-[11px] font-bold text-emerald-950">
                  Scannable QR Code Settings
                </div>

                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-white p-1 border border-slate-200">
                  <button
                    id="qr-shape-circle"
                    type="button"
                    onClick={() => setField('qrShape', 'circle')}
                    className={`rounded-md py-1.5 text-xs font-semibold ${
                      state.qrShape === 'circle'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    Circle Medallion
                  </button>
                  <button
                    id="qr-shape-square"
                    type="button"
                    onClick={() => setField('qrShape', 'square')}
                    className={`rounded-md py-1.5 text-xs font-semibold ${
                      state.qrShape === 'square'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    Rounded Square
                  </button>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium text-slate-600">QR Size</span>
                    <span className="font-mono-nums font-semibold text-slate-900">
                      {state.qrSizePct}%
                    </span>
                  </div>
                  <input
                    id="slider-qr-size"
                    type="range"
                    min="50"
                    max="88"
                    step="1"
                    value={state.qrSizePct}
                    onChange={(e) => setField('qrSizePct', parseInt(e.target.value, 10))}
                    className="studio-slider"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium text-slate-600">Rotate</span>
                    <span className="font-mono-nums font-semibold text-slate-900">
                      {state.qrRotateDeg}°
                    </span>
                  </div>
                  <input
                    id="slider-qr-rotate"
                    type="range"
                    min="-45"
                    max="45"
                    step="1"
                    value={state.qrRotateDeg}
                    onChange={(e) => setField('qrRotateDeg', parseInt(e.target.value, 10))}
                    className="studio-slider"
                  />
                </div>

                {state.qrShape === 'square' && (
                  <label className="flex cursor-pointer items-center justify-between text-[11px] font-semibold text-slate-700">
                    <span>Show Caption Label Below QR</span>
                    <input
                      type="checkbox"
                      checked={state.qrShowCaption}
                      onChange={(e) => setField('qrShowCaption', e.target.checked)}
                      className="accent-[#00AE42]"
                    />
                  </label>
                )}

                {qrInfo && (
                  <div
                    id="qr-scannability-info"
                    className={`rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${
                      qrInfo.moduleMm >= 0.95
                        ? 'border-emerald-300 bg-white text-emerald-900'
                        : qrInfo.moduleMm >= 0.72
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : 'border-red-300 bg-red-50 text-red-900'
                    }`}
                  >
                    <div className="font-mono-nums font-bold">
                      {qrInfo.moduleCount} × {qrInfo.moduleCount} squares ·{' '}
                      {qrInfo.moduleMm.toFixed(2)} mm each (QR {qrInfo.qrSizeMm.toFixed(0)} mm)
                    </div>
                    <div className="mt-0.5 text-[10px]">
                      {qrInfo.moduleMm >= 1.0
                        ? 'Great — prints crisply and scans reliably on a 0.4 mm nozzle.'
                        : qrInfo.moduleMm >= 0.75
                          ? 'Should scan; 1.0 mm+ or a shorter URL is even safer.'
                          : 'Very fine modules — increase QR Size % or shorten the URL.'}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-500">
                      Auto dark-on-light contrast:{' '}
                      <strong>
                        {qrInfo.invertedForContrast
                          ? 'Inverted light squares on dark base'
                          : 'Dark squares on light base'}
                      </strong>
                    </div>
                  </div>
                )}
              </div>
            )}
            {state.templateId === 'freeform' && <FreeformCanvasPanel />}
          </div>
        </SectionCard>

        {/* 3. Text & Fonts */}
        <SectionCard
          num={3}
          title="Text & Fonts"
          badge={`${names.length} ${names.length === 1 ? 'name' : 'names'}`}
          defaultOpen={true}
        >
          <div className="space-y-3">
            <div>
              <label
                htmlFor="input-batch-names"
                className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-600"
              >
                <span>Names (comma or new line for batch)</span>
                <span className="font-mono-nums text-[10px] text-slate-400">
                  e.g. ALEX, MAYA, LIAM
                </span>
              </label>
              <textarea
                id="input-batch-names"
                rows={2}
                value={state.namesText}
                onChange={(e) => setField('namesText', e.target.value)}
                placeholder="ALEX, MAYA, LIAM"
                className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#00AE42] focus:bg-white focus:outline-none"
              />
            </div>

            {tpl.hasSecondaryText && (
              <div>
                <label
                  htmlFor="input-secondary-text"
                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                >
                  {tpl.secondaryLabel ?? 'Secondary Text'}
                </label>
                <input
                  id="input-secondary-text"
                  type="text"
                  value={state.secondaryText}
                  onChange={(e) => setField('secondaryText', e.target.value)}
                  placeholder={tpl.secondaryPlaceholder ?? '10'}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-[#00AE42] focus:bg-white focus:outline-none"
                />
              </div>
            )}

            {tpl.usesQrUrl && (
              <div>
                <label
                  htmlFor="input-qr-url"
                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                >
                  QR Code Link or Text (shorter = bigger squares)
                </label>
                <input
                  id="input-qr-url"
                  type="text"
                  value={state.qrUrl}
                  onChange={(e) => setField('qrUrl', e.target.value)}
                  placeholder="https://example.com"
                  className="font-mono-nums w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-[#00AE42] focus:bg-white focus:outline-none"
                />
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600">
                  Print Fonts ({allFonts.length})
                </span>
                <button
                  id="btn-upload-font"
                  type="button"
                  onClick={() => fontInputRef.current?.click()}
                  className="flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 transition-colors hover:border-[#00AE42] hover:bg-emerald-100"
                  title="Upload your own .ttf or .otf font file (processed locally via opentype.js)"
                >
                  <Upload className="h-3 w-3" />
                  <span>Upload .TTF/.OTF</span>
                </button>
                <input
                  ref={fontInputRef}
                  type="file"
                  accept=".ttf,.otf,font/ttf,font/otf"
                  onChange={handleUploadFont}
                  className="hidden"
                />
              </div>
              <input
                id="input-font-search"
                type="text"
                value={fontSearch}
                onChange={(e) => setFontSearch(e.target.value)}
                placeholder="Search fonts (bubble, varsity, script, stencil...)"
                className="mb-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-800 outline-none focus:border-[#00AE42] focus:bg-white"
              />
              <div className="studio-scroll grid max-h-48 grid-cols-3 gap-1.5 overflow-y-auto pr-0.5">
                {allFonts
                  .filter((f) => {
                    const q = fontSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      f.name.toLowerCase().includes(q) || f.styleTag.toLowerCase().includes(q)
                    );
                  })
                  .map((f) => {
                    const active = state.fontId === f.id;
                    return (
                      <button
                        key={f.id}
                        id={`font-${f.id}`}
                        type="button"
                        onClick={() => setField('fontId', f.id)}
                        className={`rounded-lg border px-1.5 py-1.5 text-center transition-all ${
                          active
                            ? 'border-[#00AE42] bg-emerald-50 text-emerald-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div
                          className="truncate text-sm leading-snug"
                          style={{ fontFamily: `"${f.family}", sans-serif` }}
                        >
                          {f.sample}
                        </div>
                        <div className="truncate text-[9px] font-semibold text-slate-500">
                          {f.isCustom ? `★ ${f.name}` : f.name}
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>
        </SectionCard>

        {/* 4. Text Style & Bevel */}
        <SectionCard
          num={4}
          title="Text Style & Bevel"
          badge={
            state.templateId === 'clicker'
              ? 'Flush Inlay'
              : state.templateId === 'spinner'
                ? state.spinnerColorMode === 'eco_1swap'
                  ? 'Eco 1-Swap'
                  : state.spinnerColorMode === 'fast_3swap'
                    ? 'Fast 3-Swap'
                    : 'Full Contrast'
                : state.templateId === 'articulated'
                  ? 'Two-Tone Raised'
                  : state.textStyle
          }
          defaultOpen={true}
        >
          <div className="space-y-3">
            {(state.templateId === 'clicker' ||
              state.templateId === 'spinner' ||
              state.templateId === 'articulated') && (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-[11px] text-slate-600">
                <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                  <Lock className="h-3.5 w-3.5 text-slate-500" />
                  <span>
                    {state.templateId === 'clicker'
                      ? 'Flush PEI Keycap Inlay'
                      : state.templateId === 'spinner'
                        ? state.spinnerColorMode === 'eco_1swap'
                          ? 'Eco 1-Swap Raised Trim + Text'
                          : state.spinnerColorMode === 'fast_3swap'
                            ? 'Fast 3-Swap Flush Top Cap'
                            : 'Full Contrast Flush Coin Inlay'
                        : 'Two-Tone Raised Cap'}
                  </span>
                </span>
                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                  {tpl.shortLabel}
                </span>
              </div>
            )}

            <div
              className={`grid grid-cols-3 gap-1.5 ${
                state.templateId === 'clicker' ||
                state.templateId === 'spinner' ||
                state.templateId === 'articulated'
                  ? 'pointer-events-none opacity-45'
                  : ''
              }`}
            >
              {(
                [
                  { id: 'raised', label: 'Raised', desc: 'Embossed' },
                  { id: 'inlay', label: 'Inlay', desc: 'Flush' },
                  { id: 'engraved', label: 'Engraved', desc: 'Cut-in' },
                ] as Array<{ id: TextStyle; label: string; desc: string }>
              ).map((st) => {
                const active = state.textStyle === st.id;
                const locked =
                  state.templateId === 'clicker' ||
                  state.templateId === 'spinner' ||
                  state.templateId === 'articulated';
                return (
                  <button
                    key={st.id}
                    id={`text-style-${st.id}`}
                    type="button"
                    disabled={locked}
                    onClick={() => setField('textStyle', st.id)}
                    className={`rounded-xl border px-2 py-2 text-center transition-all ${
                      active && !locked
                        ? 'border-[#00AE42] bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs font-bold">{st.label}</div>
                    <div className="text-[10px] text-slate-500">{st.desc}</div>
                  </button>
                );
              })}
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div>
                <div className="text-xs font-semibold text-slate-800">Top Edge Chamfer / Bevel</div>
                <div className="text-[10px] text-slate-500">
                  Smooth top rim, 100% flat PEI bed side
                </div>
              </div>
              <input
                id="toggle-bevel"
                type="checkbox"
                checked={state.bevelEnabled}
                onChange={(e) => setField('bevelEnabled', e.target.checked)}
                className="h-4 w-4 accent-[#00AE42]"
              />
            </label>
          </div>
        </SectionCard>

        {/* 5. Colors */}
        <SectionCard num={5} title="Filament Colors" defaultOpen={true}>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { key: 'baseColor', label: 'Base', hex: state.baseColor },
                  { key: 'frontTextColor', label: 'Front Text', hex: state.frontTextColor },
                  { key: 'backTextColor', label: 'Back Text', hex: state.backTextColor },
                ] as const
              ).map((c) => {
                const selected = activeColorTarget === c.key;
                return (
                  <div
                    key={c.key}
                    onClick={() => setActiveColorTarget(c.key)}
                    className={`cursor-pointer rounded-xl border p-2 transition-all ${
                      selected
                        ? 'border-[#00AE42] bg-emerald-50/50'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="mb-1 text-[10px] font-semibold text-slate-600">{c.label}</div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={c.hex}
                        onChange={(e) => setField(c.key, e.target.value)}
                        className="h-6 w-7 cursor-pointer rounded border border-slate-300 bg-transparent p-0"
                      />
                      <span className="font-mono-nums text-[10px] font-semibold text-slate-700 uppercase">
                        {c.hex}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <div className="mb-1.5 text-[10px] font-semibold text-slate-500">
                Quick Filament Swatches (applies to{' '}
                <strong className="text-slate-700">
                  {activeColorTarget === 'baseColor'
                    ? 'Base'
                    : activeColorTarget === 'frontTextColor'
                      ? 'Front Text'
                      : 'Back Text'}
                </strong>
                )
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {FILAMENT_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    onClick={() => setField(activeColorTarget, sw.hex)}
                    title={sw.name}
                    className="group relative h-7 rounded-lg border border-slate-300 shadow-2xs transition-transform hover:scale-105"
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
            </div>
          </div>
        </SectionCard>

        {/* 6. Size Controls */}
        <SectionCard
          num={6}
          title="Size Controls"
          badge={state.templateId === 'clicker' ? 'MX Std' : `${state.baseThickness.toFixed(1)} mm`}
          defaultOpen={true}
        >
          <div className="space-y-3">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="font-medium text-slate-600">Text Size</span>
                <span className="font-mono-nums font-semibold text-slate-900">
                  {state.textSize.toFixed(1)} mm
                </span>
              </div>
              <input
                id="slider-text-size"
                type="range"
                min="6"
                max="24"
                step="0.5"
                value={state.textSize}
                onChange={(e) => setField('textSize', parseFloat(e.target.value))}
                className="studio-slider"
              />
            </div>

            {state.templateId === 'clicker' && (
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-[11px] font-medium text-slate-600">
                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>Housing &amp; keycap heights are locked to Cherry MX switch dimensions.</span>
              </div>
            )}

            <div className={state.templateId === 'clicker' ? 'pointer-events-none opacity-45 space-y-3' : 'space-y-3'}>
              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-medium text-slate-600">Base Thickness</span>
                  <span className="font-mono-nums font-semibold text-slate-900">
                    {state.baseThickness.toFixed(1)} mm
                  </span>
                </div>
                <input
                  id="slider-base-thickness"
                  type="range"
                  min="1.6"
                  max="6.0"
                  step="0.2"
                  disabled={state.templateId === 'clicker'}
                  value={state.baseThickness}
                  onChange={(e) => setField('baseThickness', parseFloat(e.target.value))}
                  className="studio-slider"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-medium text-slate-600">Emboss / Cut Depth</span>
                  <span className="font-mono-nums font-semibold text-slate-900">
                    {state.embossDepth.toFixed(1)} mm
                  </span>
                </div>
                <input
                  id="slider-emboss-depth"
                  type="range"
                  min="0.4"
                  max="3.0"
                  step="0.2"
                  disabled={state.templateId === 'clicker'}
                  value={state.embossDepth}
                  onChange={(e) => setField('embossDepth', parseFloat(e.target.value))}
                  className="studio-slider"
                />
              </div>
            </div>
          </div>
        </SectionCard>

        {/* 7. Base & Border */}
        <SectionCard
          num={7}
          title="Base & Border"
          badge={tpl.usesGenericBase ? state.baseShape : 'Template'}
          defaultOpen={true}
        >
          <BaseShapePanel />
        </SectionCard>

        {/* 8. Icons, Charms & Custom SVG Upload */}
        <SectionCard num={8} title="Icons, Charms & SVG" defaultOpen={false}>
          <IconsAndSvgPanel />
        </SectionCard>

        {/* 9. Smart Batch Layout & Dynamic Max-Fit Dropdown */}
        <SectionCard
          num={9}
          title="Batch Layout (A1 Mini)"
          badge={`${names.length} / max ${maxFitOnPlate}×`}
          defaultOpen={true}
        >
          <div className="space-y-3">
            {/* Dynamic Quantity Dropdown (1 up to exact Max Fit on 180x180mm plate!) + Fill Plate button */}
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <div>
                <label
                  htmlFor="select-batch-count"
                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                >
                  Batch Count (Max fit: {maxFitOnPlate}×)
                </label>
                <select
                  id="select-batch-count"
                  value={names.length}
                  onChange={(e) => setBatchCount(parseInt(e.target.value, 10))}
                  className="font-mono-nums w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:border-[#00AE42] focus:outline-none"
                >
                  {Array.from({ length: dropdownMax }, (_, idx) => idx + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}× {n === 1 ? 'Single' : n === maxFitOnPlate ? '(Max A1 Mini Fit)' : n > maxFitOnPlate ? '(Exceeds Bed)' : 'Keychains'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  id="btn-fill-plate"
                  type="button"
                  onClick={() => setBatchCount(maxFitOnPlate)}
                  className="flex items-center gap-1 rounded-lg border border-[#00AE42] bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-900 transition-colors hover:bg-[#00AE42] hover:text-white"
                  title="Automatically fill the 180×180 mm bed with the maximum number that fit"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>Max {maxFitOnPlate}×</span>
                </button>
              </div>
            </div>

            {/* Smart Auto-Pack Optimal Toggle */}
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Smart Auto-Pack (Optimal Rows + 90° Rotate)
                </div>
                <div className="text-[10px] text-slate-500">
                  Tightly packs variable-width names to maximize 180×180 mm bed use
                </div>
              </div>
              <input
                id="toggle-auto-pack"
                type="checkbox"
                checked={state.batchAutoPack}
                onChange={(e) => setField('batchAutoPack', e.target.checked)}
                className="h-4 w-4 accent-[#00AE42]"
              />
            </label>

            <div className={state.batchAutoPack ? 'grid grid-cols-1' : 'grid grid-cols-2 gap-3'}>
              {!state.batchAutoPack && (
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium text-slate-600">Columns</span>
                    <span className="font-mono-nums font-semibold text-slate-900">
                      {state.batchColumns}
                    </span>
                  </div>
                  <input
                    id="slider-batch-cols"
                    type="range"
                    min="1"
                    max="6"
                    step="1"
                    value={state.batchColumns}
                    onChange={(e) => setField('batchColumns', parseInt(e.target.value, 10))}
                    className="studio-slider"
                  />
                </div>
              )}

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-medium text-slate-600">Part Spacing</span>
                  <span className="font-mono-nums font-semibold text-slate-900">
                    {state.batchSpacing} mm
                  </span>
                </div>
                <input
                  id="slider-batch-spacing"
                  type="range"
                  min="2"
                  max="14"
                  step="1"
                  value={state.batchSpacing}
                  onChange={(e) => setField('batchSpacing', parseFloat(e.target.value))}
                  className="studio-slider"
                />
              </div>
            </div>

            {layout && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs ${
                  layout.fitsA1Mini
                    ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>
                    180 × 180 mm Bed Fit
                    {layout.usedRotation90 && (
                      <span className="ml-1.5 rounded bg-emerald-200/80 px-1.5 py-0.5 text-[9px] font-bold text-emerald-950">
                        90° Auto-Rotated
                      </span>
                    )}
                  </span>
                  <span className="font-mono-nums">
                    {layout.totalWidthMm.toFixed(1)} × {layout.totalHeightMm.toFixed(1)} mm
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/80">
                  <div
                    className={`h-full rounded-full transition-all ${
                      layout.fitsA1Mini ? 'bg-[#00AE42]' : 'bg-red-500'
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        (Math.max(layout.totalWidthMm, layout.totalHeightMm) / 180) * 100,
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </SectionCard>

        {/* 10. Key Ring */}
        <SectionCard
          num={10}
          title="Key Ring Eyelet"
          badge={state.keyringEnabled ? `${state.keyringHoleMm} mm` : 'Off'}
          defaultOpen={false}
        >
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-xs font-semibold text-slate-800">
                Enable Key Ring Loop (Off for magnets/signs)
              </span>
              <input
                id="toggle-keyring"
                type="checkbox"
                checked={state.keyringEnabled}
                onChange={(e) => setField('keyringEnabled', e.target.checked)}
                className="h-4 w-4 accent-[#00AE42]"
              />
            </label>

            {state.keyringEnabled && (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyHardwarePreset('split_ring')}
                    className="rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 hover:border-[#00AE42]"
                  >
                    Split Ring
                    <div className="font-mono-nums text-[9px] text-slate-500">4.5 mm</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyHardwarePreset('swivel_clasp')}
                    className="rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 hover:border-[#00AE42]"
                  >
                    Swivel Clasp
                    <div className="font-mono-nums text-[9px] text-slate-500">5.0 mm</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyHardwarePreset('ball_chain')}
                    className="rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 hover:border-[#00AE42]"
                  >
                    Ball Chain
                    <div className="font-mono-nums text-[9px] text-slate-500">3.5 mm</div>
                  </button>
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-semibold text-slate-600">Side</div>
                  <div className="grid grid-cols-4 gap-1">
                    {(['left', 'right', 'top', 'bottom'] as KeyringSide[]).map((side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => setField('keyringSide', side)}
                        className={`rounded-lg border py-1.5 text-xs font-semibold capitalize ${
                          state.keyringSide === side
                            ? 'border-[#00AE42] bg-emerald-50 text-emerald-950'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        {side}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-slate-600">Hole</span>
                      <span className="font-mono-nums font-semibold">
                        {state.keyringHoleMm.toFixed(1)} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min="2.5"
                      max="8.0"
                      step="0.5"
                      value={state.keyringHoleMm}
                      onChange={(e) => setField('keyringHoleMm', parseFloat(e.target.value))}
                      className="studio-slider"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-slate-600">Wall</span>
                      <span className="font-mono-nums font-semibold">
                        {state.keyringWallMm.toFixed(1)} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min="1.6"
                      max="4.5"
                      step="0.2"
                      value={state.keyringWallMm}
                      onChange={(e) => setField('keyringWallMm', parseFloat(e.target.value))}
                      className="studio-slider"
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </SectionCard>

        {/* 11. Back of Keychain (Flush Bed-Side Text or QR Code) */}
        <SectionCard
          num={11}
          title="Back Side (Text or QR Inlay)"
          badge={
            state.templateId === 'articulated'
              ? 'N/A'
              : state.backTextEnabled
                ? state.backMode === 'qr'
                  ? 'QR On'
                  : 'Text On'
                : 'Off'
          }
          defaultOpen={false}
        >
          <div className="space-y-3">
            {state.templateId === 'articulated' ? (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-600">
                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>
                  Back inlay is unavailable on <strong>Articulated</strong> (individual moving
                  letters).
                </span>
              </div>
            ) : (
              <>
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      Enable Flush Bed-Side Back Inlay
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {state.templateId === 'clicker'
                        ? 'Prints flush into the solid bottom of the MX Clicker housing'
                        : state.templateId === 'spinner'
                          ? 'Prints flush on the back of the spinning coin'
                          : 'Add phone #, @shop handle, or a scannable QR code on the back'}
                    </div>
                  </div>
                  <input
                    id="toggle-back-text"
                    type="checkbox"
                    checked={state.backTextEnabled}
                    onChange={(e) => setField('backTextEnabled', e.target.checked)}
                    className="h-4 w-4 accent-[#00AE42]"
                  />
                </label>

                {state.backTextEnabled && (
                  <>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
                      <button
                        id="back-mode-text"
                        type="button"
                        onClick={() => setField('backMode', 'text')}
                        className={`rounded-md py-1 text-xs font-semibold transition-colors ${
                          state.backMode === 'text'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Back Text
                      </button>
                      <button
                        id="back-mode-qr"
                        type="button"
                        onClick={() => setField('backMode', 'qr')}
                        className={`rounded-md py-1 text-xs font-semibold transition-colors ${
                          state.backMode === 'qr'
                            ? 'bg-[#00AE42] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Back QR Code
                      </button>
                    </div>

                    {state.backMode === 'qr' ? (
                      <>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            Back QR Link / Text
                          </label>
                          <input
                            id="input-back-qr-url"
                            type="text"
                            value={state.backQrUrl}
                            onChange={(e) => setField('backQrUrl', e.target.value)}
                            placeholder="https://your-shop.com"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#00AE42] focus:bg-white focus:outline-none"
                          />
                        </div>
                        <div>
                          <div className="mb-1 flex justify-between text-xs">
                            <span className="text-slate-600">Back QR Size</span>
                            <span className="font-mono-nums font-semibold">
                              {state.backQrSizeMm.toFixed(0)} mm
                            </span>
                          </div>
                          <input
                            id="slider-back-qr-size"
                            type="range"
                            min="10"
                            max="30"
                            step="1"
                            value={state.backQrSizeMm}
                            onChange={(e) => setField('backQrSizeMm', parseFloat(e.target.value))}
                            className="studio-slider"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            Back Text (one line per keychain, or single shared line)
                          </label>
                          <textarea
                            id="input-back-text"
                            rows={2}
                            value={state.backTextContent}
                            onChange={(e) => setField('backTextContent', e.target.value)}
                            placeholder="@MYCRAFTSHOP"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#00AE42] focus:bg-white focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            Back Font
                          </label>
                          <select
                            value={state.backFontId}
                            onChange={(e) => setField('backFontId', e.target.value as FontId)}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                          >
                            {allFonts.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.isCustom ? `★ ${f.name}` : f.name} ({f.styleTag})
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      {state.backMode === 'text' ? (
                        <div>
                          <div className="mb-1 flex justify-between text-xs">
                            <span className="text-slate-600">Size</span>
                            <span className="font-mono-nums font-semibold">
                              {state.backTextSize.toFixed(1)} mm
                            </span>
                          </div>
                          <input
                            type="range"
                            min="3.5"
                            max="14"
                            step="0.5"
                            value={state.backTextSize}
                            onChange={(e) => setField('backTextSize', parseFloat(e.target.value))}
                            className="studio-slider"
                          />
                        </div>
                      ) : (
                        <div className="flex items-center text-[10px] text-slate-500">
                          Auto-fits inside base
                        </div>
                      )}
                      <div>
                        <div className="mb-1 flex justify-between text-xs">
                          <span className="text-slate-600">Depth</span>
                          <span className="font-mono-nums font-semibold">
                            {state.backTextDepth.toFixed(1)} mm
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.4"
                          max="1.4"
                          step="0.2"
                          value={state.backTextDepth}
                          onChange={(e) => setField('backTextDepth', parseFloat(e.target.value))}
                          className="studio-slider"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="mb-1 flex justify-between text-xs">
                          <span className="text-slate-600">Pos X</span>
                          <span className="font-mono-nums font-semibold">
                            {state.backOffsetX.toFixed(1)} mm
                          </span>
                        </div>
                        <input
                          type="range"
                          min="-15"
                          max="15"
                          step="0.5"
                          value={state.backOffsetX}
                          onChange={(e) => setField('backOffsetX', parseFloat(e.target.value))}
                          className="studio-slider"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-xs">
                          <span className="text-slate-600">Pos Y</span>
                          <span className="font-mono-nums font-semibold">
                            {state.backOffsetY.toFixed(1)} mm
                          </span>
                        </div>
                        <input
                          type="range"
                          min="-15"
                          max="15"
                          step="0.5"
                          value={state.backOffsetY}
                          onChange={(e) => setField('backOffsetY', parseFloat(e.target.value))}
                          className="studio-slider"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={state.backMirrorX}
                          onChange={(e) => setField('backMirrorX', e.target.checked)}
                          className="accent-[#00AE42]"
                        />
                        <span>Mirror L–R</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={state.backMirrorY}
                          onChange={(e) => setField('backMirrorY', e.target.checked)}
                          className="accent-[#00AE42]"
                        />
                        <span>Mirror T–B</span>
                      </label>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </SectionCard>

        {/* 12. NFC Tag Cavity Pocket */}
        <SectionCard
          num={12}
          title="NFC Tag Cavity Pocket"
          badge={
            state.templateId === 'clicker' ||
            state.templateId === 'spinner' ||
            state.templateId === 'articulated'
              ? 'N/A'
              : state.nfcPocketEnabled
                ? `${state.nfcDiameterMm.toFixed(0)}mm`
                : 'Off'
          }
          defaultOpen={false}
        >
          <div className="space-y-3">
            {state.templateId === 'clicker' ||
            state.templateId === 'spinner' ||
            state.templateId === 'articulated' ? (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-600">
                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>
                  Internal NFC pocket is available on flat-base templates (Business Card, QR Code,
                  Pet Tag, Dog Tag, Names, Freeform, Can Opener, etc.).
                </span>
              </div>
            ) : (
              <>
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Wifi className="h-3.5 w-3.5 text-[#00AE42]" />
                      <span>Embed Internal NFC Tag Slot</span>
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Carves a sealed cylindrical cavity inside the base (pause print to drop in an
                      NTAG215 sticker)
                    </div>
                  </div>
                  <input
                    id="toggle-nfc-pocket"
                    type="checkbox"
                    checked={state.nfcPocketEnabled}
                    onChange={(e) => setField('nfcPocketEnabled', e.target.checked)}
                    className="h-4 w-4 accent-[#00AE42]"
                  />
                </label>

                {state.nfcPocketEnabled && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <div className="mb-1 flex justify-between text-xs">
                          <span className="text-slate-600">Tag Diam</span>
                          <span className="font-mono-nums font-semibold">
                            {state.nfcDiameterMm.toFixed(1)} mm
                          </span>
                        </div>
                        <input
                          id="slider-nfc-diam"
                          type="range"
                          min="15"
                          max="32"
                          step="0.2"
                          value={state.nfcDiameterMm}
                          onChange={(e) => setField('nfcDiameterMm', parseFloat(e.target.value))}
                          className="studio-slider"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-xs">
                          <span className="text-slate-600">Slot Depth</span>
                          <span className="font-mono-nums font-semibold">
                            {state.nfcDepthMm.toFixed(1)} mm
                          </span>
                        </div>
                        <input
                          id="slider-nfc-depth"
                          type="range"
                          min="0.6"
                          max="1.4"
                          step="0.1"
                          value={state.nfcDepthMm}
                          onChange={(e) => setField('nfcDepthMm', parseFloat(e.target.value))}
                          className="studio-slider"
                        />
                      </div>
                    </div>

                    {nfcInfo && (
                      <div
                        id="nfc-pause-info"
                        className={`rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${
                          nfcInfo.fitsBase
                            ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950'
                            : 'border-amber-300 bg-amber-50 text-amber-900'
                        }`}
                      >
                        <div className="font-mono-nums font-bold">
                          Pause at Z = {nfcInfo.zTop.toFixed(2)} mm (Layer{' '}
                          {Math.max(1, Math.round(nfcInfo.zTop / (state.layerHeight || 0.2)))})
                        </div>
                        <div className="mt-0.5 text-[10px]">
                          {nfcInfo.fitsBase
                            ? `Fits cleanly inside base (${nfcInfo.zBottom.toFixed(1)}–${nfcInfo.zTop.toFixed(1)} mm). In Bambu Studio, right-click layer ${Math.max(1, Math.round(nfcInfo.zTop / (state.layerHeight || 0.2)))} → Add Pause, drop in your NFC sticker, and resume.`
                            : 'Base is narrower than this NFC tag — reduce Tag Diam or choose a wider template (e.g. Business Card, QR Code, Freeform).'}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </SectionCard>

        {/* Bottom Section: Separate Aligned STLs */}
        <div className="bg-slate-50 px-4 py-4">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-slate-600 uppercase">
            <Sparkles className="h-3.5 w-3.5 text-[#00AE42]" />
            <span>Separate Aligned STLs (Multi-Extruder)</span>
          </div>
          <div className={batchMeshes?.accent ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-3 gap-1.5'}>
            <button
              id="btn-stl-base"
              type="button"
              onClick={() => onExportStl('base')}
              disabled={!batchMeshes?.base}
              className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-[11px] font-semibold text-slate-700 transition-colors hover:border-[#00AE42] hover:text-[#00AE42] disabled:opacity-40"
            >
              Base STL
            </button>
            <button
              id="btn-stl-front"
              type="button"
              onClick={() => onExportStl('front')}
              disabled={!batchMeshes?.frontText}
              className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-[11px] font-semibold text-slate-700 transition-colors hover:border-[#00AE42] hover:text-[#00AE42] disabled:opacity-40"
            >
              Front Text STL
            </button>
            <button
              id="btn-stl-back"
              type="button"
              onClick={() => onExportStl('back')}
              disabled={!batchMeshes?.backText}
              className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-[11px] font-semibold text-slate-700 transition-colors hover:border-[#00AE42] hover:text-[#00AE42] disabled:opacity-40"
            >
              Back Text STL
            </button>
            {batchMeshes?.accent && (
              <button
                id="btn-stl-accent"
                type="button"
                onClick={() => onExportStl('accent')}
                className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-[11px] font-semibold text-slate-700 transition-colors hover:border-[#00AE42] hover:text-[#00AE42]"
              >
                {state.templateId === 'clicker' ? 'Keycaps STL' : 'Inner Coin STL'}
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
