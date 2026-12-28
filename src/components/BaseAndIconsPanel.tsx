import { useRef } from 'react';
import { Lock, Upload, X } from 'lucide-react';
import { STUDIO_ICONS, type IconId } from '../data/icons';
import { BASE_SHAPES, TEMPLATE_MAP } from '../data/templates';
import { useStudioStore } from '../store/useStudioStore';

export function BaseShapePanel() {
  const templateId = useStudioStore((s) => s.templateId);
  const baseShape = useStudioStore((s) => s.baseShape);
  const borderMm = useStudioStore((s) => s.borderMm);
  const setField = useStudioStore((s) => s.setField);

  const tpl = TEMPLATE_MAP[templateId];
  const locked = !tpl.usesGenericBase;

  return (
    <div className="space-y-2.5">
      {locked && (
        <div
          id="base-controlled-badge"
          className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-2 text-xs text-slate-600"
        >
          <div className="flex items-center gap-1.5 font-semibold text-slate-700">
            <Lock className="h-3.5 w-3.5 text-slate-500" />
            <span>Controlled by Template</span>
          </div>
          <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
            {tpl.shortLabel}
          </span>
        </div>
      )}

      <div className={locked ? 'pointer-events-none select-none opacity-45' : ''}>
        <div className="grid grid-cols-3 gap-1.5">
          {BASE_SHAPES.map((shape) => {
            const active = baseShape === shape.id;
            return (
              <button
                key={shape.id}
                id={`base-shape-${shape.id}`}
                type="button"
                disabled={locked}
                onClick={() => setField('baseShape', shape.id)}
                className={`rounded-lg border px-2 py-2 text-center text-xs font-semibold transition-all ${
                  active && !locked
                    ? 'border-[#00AE42] bg-emerald-50 text-emerald-950'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
                title={shape.description}
              >
                {shape.name}
              </button>
            );
          })}
        </div>

        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600">Border Padding</span>
            <span className="font-mono-nums font-semibold text-slate-900">
              {borderMm.toFixed(1)} mm
            </span>
          </div>
          <input
            id="slider-border-mm"
            type="range"
            min="1.4"
            max="7.0"
            step="0.2"
            disabled={locked}
            value={borderMm}
            onChange={(e) => setField('borderMm', parseFloat(e.target.value))}
            className="studio-slider"
          />
        </div>
      </div>
    </div>
  );
}

function IconGridPicker({
  label,
  value,
  onChange,
  prefix,
}: {
  label: string;
  value: IconId;
  onChange: (id: IconId) => void;
  prefix: string;
}) {
  return (
    <div>
      <div className="mb-1.5 text-[11px] font-semibold text-slate-600">{label}</div>
      <div className="grid grid-cols-6 gap-1">
        {STUDIO_ICONS.map((ic) => {
          const active = value === ic.id;
          return (
            <button
              key={ic.id}
              id={`${prefix}-icon-${ic.id}`}
              type="button"
              onClick={() => onChange(ic.id)}
              title={ic.label}
              className={`flex h-9 flex-col items-center justify-center rounded-lg border transition-all ${
                active
                  ? 'border-[#00AE42] bg-emerald-50 text-[#00AE42]'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              {ic.id === 'none' ? (
                <span className="text-[10px] font-bold">Off</span>
              ) : (
                <svg viewBox="0 0 100 100" className="h-5 w-5" fill="currentColor">
                  {ic.paths.map((d, i) => (
                    <path key={i} d={d} />
                  ))}
                </svg>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function IconsAndSvgPanel() {
  const templateId = useStudioStore((s) => s.templateId);
  const clickerMode = useStudioStore((s) => s.clickerMode);
  const leftIcon = useStudioStore((s) => s.leftIcon);
  const rightIcon = useStudioStore((s) => s.rightIcon);
  const iconPlacement = useStudioStore((s) => s.iconPlacement);
  const customSvg = useStudioStore((s) => s.customSvg);
  const setField = useStudioStore((s) => s.setField);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const lockedAll =
    templateId === 'spinner' ||
    templateId === 'articulated' ||
    (templateId === 'clicker' && clickerMode === 'row');

  const handleSvgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      if (content.includes('<svg') || content.includes('<path')) {
        setField('customSvg', {
          name: file.name,
          content,
          side: customSvg?.side ?? 'left',
        });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  if (lockedAll) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-600">
        <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        <span>
          {templateId === 'clicker'
            ? 'Switch MX Clicker to Picture Clicker mode to use a custom SVG or icon keycap.'
            : 'Inline icons and charms are controlled by this mechanical template.'}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Inline vs Mini Dangle Charm toggle */}
      <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
        <button
          id="icon-mode-inline"
          type="button"
          onClick={() => setField('iconPlacement', 'inline')}
          className={`rounded-md py-1.5 text-xs font-semibold transition-all ${
            iconPlacement === 'inline'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Inline with Name
        </button>
        <button
          id="icon-mode-charm"
          type="button"
          onClick={() => setField('iconPlacement', 'charm')}
          className={`rounded-md py-1.5 text-xs font-semibold transition-all ${
            iconPlacement === 'charm'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Mini Dangle Charm
        </button>
      </div>

      <IconGridPicker
        label="Left Icon"
        value={leftIcon}
        onChange={(id) => setField('leftIcon', id)}
        prefix="left"
      />
      <IconGridPicker
        label="Right Icon"
        value={rightIcon}
        onChange={(id) => setField('rightIcon', id)}
        prefix="right"
      />

      {/* Custom SVG Upload */}
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-2.5">
        <input
          ref={fileRef}
          type="file"
          accept=".svg,image/svg+xml"
          onChange={handleSvgUpload}
          className="hidden"
        />
        {customSvg ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-semibold text-slate-800">
                SVG: {customSvg.name}
              </span>
              <button
                type="button"
                onClick={() => setField('customSvg', null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                title="Remove custom SVG"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-500">Place on:</span>
              {(['left', 'right'] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => setField('customSvg', { ...customSvg, side })}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                    customSvg.side === side
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {side}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <button
            id="btn-upload-custom-svg"
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-white py-2 text-xs font-semibold text-slate-700 shadow-2xs border border-slate-200 transition-colors hover:border-[#00AE42] hover:text-[#00AE42]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Custom .SVG Vector</span>
          </button>
        )}
      </div>
    </div>
  );
}
