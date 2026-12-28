import { useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileCode2,
  FolderOpen,
  Layers,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import { STUDIO_FONTS, type FontId } from '../data/fonts';
import { TEMPLATE_MAP } from '../data/templates';
import type { BatchLayoutResult } from '../geometry/vectorBuilder';
import type { StlPartKind } from '../export/exportStlSvg';
import {
  FILAMENT_SWATCHES,
  parseBatchNames,
  useStudioStore,
  type KeyringSide,
  type TextStyle,
} from '../store/useStudioStore';
import { BaseShapePanel, IconsAndSvgPanel } from './BaseAndIconsPanel';
import { ProfitCalculator } from './ProfitCalculator';
import { TemplateGallery } from './TemplateGallery';
import type { ExtrudedBatchMeshes } from '../geometry/extruder';

interface SidebarProps {
  layout: BatchLayoutResult | null;
  batchMeshes: ExtrudedBatchMeshes | null;
  onExport3mf: () => void;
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
  const { setField, applyHardwarePreset, applyBatchPreset, exportDesignJson, importDesignJson, resetDesign } =
    state;

  const tpl = TEMPLATE_MAP[state.templateId];
  const names = parseBatchNames(state.namesText);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const [activeColorTarget, setActiveColorTarget] = useState<'baseColor' | 'frontTextColor' | 'backTextColor'>(
    'baseColor',
  );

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
          onClick={onExport3mf}
          disabled={!batchMeshes}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00AE42] px-3 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-[#009438] active:scale-[0.99] disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          <span>Download .3MF (Batch Multi-Part)</span>
        </button>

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

        {/* 2. 17 Templates */}
        <SectionCard num={2} title="Templates (17)" badge={tpl.shortLabel} defaultOpen={true}>
          <TemplateGallery />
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
                  QR Code URL / Text (Scannable 3D Grid)
                </label>
                <input
                  id="input-qr-url"
                  type="text"
                  value={state.qrUrl}
                  onChange={(e) => setField('qrUrl', e.target.value)}
                  placeholder="https://yourshop.com"
                  className="font-mono-nums w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-[#00AE42] focus:bg-white focus:outline-none"
                />
              </div>
            )}

            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-slate-600">
                Commercial-Free Print Fonts (9)
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {STUDIO_FONTS.map((f) => {
                  const active = state.fontId === f.id;
                  return (
                    <button
                      key={f.id}
                      id={`font-${f.id}`}
                      type="button"
                      onClick={() => setField('fontId', f.id)}
                      className={`rounded-lg border px-2 py-1.5 text-center transition-all ${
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
                        {f.name}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </SectionCard>

        {/* 4. Text Style & Bevel */}
        <SectionCard num={4} title="Text Style & Bevel" badge={state.textStyle} defaultOpen={true}>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'raised', label: 'Raised', desc: 'Embossed' },
                  { id: 'inlay', label: 'Inlay', desc: 'Flush' },
                  { id: 'engraved', label: 'Engraved', desc: 'Cut-in' },
                ] as Array<{ id: TextStyle; label: string; desc: string }>
              ).map((st) => {
                const active = state.textStyle === st.id;
                return (
                  <button
                    key={st.id}
                    id={`text-style-${st.id}`}
                    type="button"
                    onClick={() => setField('textStyle', st.id)}
                    className={`rounded-xl border px-2 py-2 text-center transition-all ${
                      active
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
          badge={`${state.baseThickness.toFixed(1)} mm`}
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
                value={state.embossDepth}
                onChange={(e) => setField('embossDepth', parseFloat(e.target.value))}
                className="studio-slider"
              />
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

        {/* 9. Batch Layout */}
        <SectionCard
          num={9}
          title="Batch Layout (A1 Mini)"
          badge={`${names.length}× Grid`}
          defaultOpen={true}
        >
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: '1x', label: '1× Single' },
                  { id: '6pack', label: '6-Pack' },
                  { id: '12pack', label: '12-Pack' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  id={`batch-preset-${p.id}`}
                  type="button"
                  onClick={() => applyBatchPreset(p.id)}
                  className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#00AE42] hover:bg-emerald-50 hover:text-emerald-900"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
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
                  max="5"
                  step="1"
                  value={state.batchColumns}
                  onChange={(e) => setField('batchColumns', parseInt(e.target.value, 10))}
                  className="studio-slider"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-medium text-slate-600">Spacing</span>
                  <span className="font-mono-nums font-semibold text-slate-900">
                    {state.batchSpacing} mm
                  </span>
                </div>
                <input
                  id="slider-batch-spacing"
                  type="range"
                  min="2"
                  max="16"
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
                <div className="flex justify-between font-semibold">
                  <span>180 × 180 mm Bed Fit</span>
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

        {/* 11. Text on the Back (Flush Bed-Side Inlay) */}
        <SectionCard
          num={11}
          title="Text on the Back (Bed-Side Inlay)"
          badge={state.backTextEnabled ? 'On' : 'Off'}
          defaultOpen={false}
        >
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Enable Flush Bed-Side Back Text
                </div>
                <div className="text-[10px] text-slate-500">
                  Ideal for phone numbers, shop IG, or year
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
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Back Text (one line per keychain, or single shared line)
                  </label>
                  <textarea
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
                    {STUDIO_FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.styleTag})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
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
          </div>
        </SectionCard>

        {/* Bottom Section: Separate Aligned STLs */}
        <div className="bg-slate-50 px-4 py-4">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-slate-600 uppercase">
            <Sparkles className="h-3.5 w-3.5 text-[#00AE42]" />
            <span>Separate Aligned STLs (Multi-Extruder)</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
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
          </div>
        </div>
      </div>
    </aside>
  );
}
