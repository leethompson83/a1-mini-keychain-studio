import { useRef, useState } from 'react';
import { Plus, Trash2, Type, Sparkles, QrCode, Image as ImageIcon } from 'lucide-react';
import { STUDIO_ICONS, type IconId } from '../data/icons';
import {
  useStudioStore,
  type FreeformBaseShape,
  type FreeformItem,
} from '../store/useStudioStore';

const BASE_SHAPE_OPTIONS: Array<{ id: FreeformBaseShape; label: string }> = [
  { id: 'rounded_rect', label: 'Rect' },
  { id: 'circle', label: 'Circle' },
  { id: 'pill', label: 'Pill' },
  { id: 'heart', label: 'Heart' },
  { id: 'hexagon', label: 'Hex' },
];

export function FreeformCanvasPanel() {
  const freeformBaseShape = useStudioStore((s) => s.freeformBaseShape);
  const freeformWidthMm = useStudioStore((s) => s.freeformWidthMm);
  const freeformHeightMm = useStudioStore((s) => s.freeformHeightMm);
  const freeformItems = useStudioStore((s) => s.freeformItems);
  const customSvg = useStudioStore((s) => s.customSvg);
  const baseColor = useStudioStore((s) => s.baseColor);
  const frontTextColor = useStudioStore((s) => s.frontTextColor);
  const setField = useStudioStore((s) => s.setField);
  const addFreeformItem = useStudioStore((s) => s.addFreeformItem);
  const updateFreeformItem = useStudioStore((s) => s.updateFreeformItem);
  const removeFreeformItem = useStudioStore((s) => s.removeFreeformItem);

  const [selectedId, setSelectedId] = useState<string | null>(freeformItems[0]?.id ?? null);
  const dragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const selected: FreeformItem | undefined =
    freeformItems.find((it) => it.id === selectedId) ?? freeformItems[0];

  const padMm = 6;
  const vbW = freeformWidthMm + padMm * 2;
  const vbH = freeformHeightMm + padMm * 2;

  const handlePointerDown = (e: React.PointerEvent, item: FreeformItem) => {
    e.stopPropagation();
    setSelectedId(item.id);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    dragRef.current = {
      id: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: item.x,
      origY: item.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = vbW / Math.max(1, rect.width);
    const scaleY = vbH / Math.max(1, rect.height);
    const dxMm = (e.clientX - dragRef.current.startClientX) * scaleX;
    // SVG Y grows downward, CAD Y grows upward
    const dyMm = -(e.clientY - dragRef.current.startClientY) * scaleY;
    const nx = Math.round(Math.max(-freeformWidthMm / 2, Math.min(freeformWidthMm / 2, dragRef.current.origX + dxMm)) * 2) / 2;
    const ny = Math.round(Math.max(-freeformHeightMm / 2, Math.min(freeformHeightMm / 2, dragRef.current.origY + dyMm)) * 2) / 2;
    updateFreeformItem(dragRef.current.id, { x: nx, y: ny });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const renderBaseShapePreview = () => {
    const w = freeformWidthMm;
    const h = freeformHeightMm;
    if (freeformBaseShape === 'circle') {
      const r = Math.min(w, h) / 2;
      return <circle cx={0} cy={0} r={r} fill={baseColor} opacity={0.92} />;
    }
    if (freeformBaseShape === 'pill') {
      const r = Math.min(w, h) / 2;
      return <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={r} fill={baseColor} opacity={0.92} />;
    }
    if (freeformBaseShape === 'hexagon') {
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = (i * Math.PI) / 3;
        return `${(Math.cos(a) * w) / 2},${(Math.sin(a) * h) / 2}`;
      }).join(' ');
      return <polygon points={pts} fill={baseColor} opacity={0.92} />;
    }
    if (freeformBaseShape === 'heart') {
      const s = Math.min(w, h) / 2;
      return (
        <path
          d={`M 0 ${s * 0.85} C ${-s * 1.1} ${s * 0.2} ${-s * 1.1} ${-s * 0.85} 0 ${-s * 0.25} C ${s * 1.1} ${-s * 0.85} ${s * 1.1} ${s * 0.2} 0 ${s * 0.85} Z`}
          fill={baseColor}
          opacity={0.92}
        />
      );
    }
    const r = Math.min(6, w * 0.16, h * 0.22);
    return <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={r} fill={baseColor} opacity={0.92} />;
  };

  return (
    <div id="freeform-canvas-panel" className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-emerald-950">Freeform Custom Canvas</span>
        <span className="font-mono-nums text-[10px] font-semibold text-emerald-700">
          {freeformItems.length} {freeformItems.length === 1 ? 'item' : 'items'}
        </span>
      </div>

      {/* Base Shape Selector */}
      <div className="grid grid-cols-5 gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {BASE_SHAPE_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            id={`freeform-shape-${opt.id}`}
            type="button"
            onClick={() => setField('freeformBaseShape', opt.id)}
            className={`rounded-md py-1 text-[10px] font-semibold transition-colors ${
              freeformBaseShape === opt.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Base Dimensions */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className="mb-0.5 flex justify-between text-[10px]">
            <span className="text-slate-600">Width</span>
            <span className="font-mono-nums font-bold text-slate-900">{freeformWidthMm} mm</span>
          </div>
          <input
            type="range"
            min="28"
            max="110"
            step="2"
            value={freeformWidthMm}
            onChange={(e) => setField('freeformWidthMm', parseFloat(e.target.value))}
            className="studio-slider"
          />
        </div>
        <div>
          <div className="mb-0.5 flex justify-between text-[10px]">
            <span className="text-slate-600">Height</span>
            <span className="font-mono-nums font-bold text-slate-900">{freeformHeightMm} mm</span>
          </div>
          <input
            type="range"
            min="22"
            max="80"
            step="2"
            value={freeformHeightMm}
            onChange={(e) => setField('freeformHeightMm', parseFloat(e.target.value))}
            className="studio-slider"
          />
        </div>
      </div>

      {/* Interactive Drag-and-Drop 2D Canvas */}
      <div className="overflow-hidden rounded-lg border border-slate-300/80 bg-white shadow-inner">
        <svg
          ref={svgRef}
          viewBox={`${-vbW / 2} ${-vbH / 2} ${vbW} ${vbH}`}
          className="h-36 w-full cursor-crosshair select-none touch-none"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <defs>
            <pattern id="ff-grid" width="5" height="5" patternUnits="userSpaceOnUse">
              <path d="M 5 0 L 0 0 0 5" fill="none" stroke="#e2e8f0" strokeWidth="0.25" />
            </pattern>
          </defs>
          <rect x={-vbW / 2} y={-vbH / 2} width={vbW} height={vbH} fill="url(#ff-grid)" />
          {renderBaseShapePreview()}

          {freeformItems.map((item) => {
            const isSel = selected?.id === item.id;
            const label =
              item.kind === 'text'
                ? item.text || 'TEXT'
                : item.kind === 'icon'
                  ? `★ ${item.iconId || 'star'}`
                  : item.kind === 'qr'
                    ? 'QR'
                    : 'SVG';
            const boxW =
              item.kind === 'text'
                ? Math.max(item.sizeMm * 0.65 * Math.max(2, label.length), item.sizeMm * 1.4)
                : item.sizeMm;
            const boxH = item.sizeMm;
            return (
              <g
                key={item.id}
                transform={`translate(${item.x}, ${-item.y}) rotate(${-item.rotateDeg})`}
                onPointerDown={(e) => handlePointerDown(e, item)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect
                  x={-boxW / 2}
                  y={-boxH / 2}
                  width={boxW}
                  height={boxH}
                  rx={1.2}
                  fill={isSel ? 'rgba(0, 174, 66, 0.22)' : 'rgba(255,255,255,0.12)'}
                  stroke={isSel ? '#00AE42' : 'rgba(255,255,255,0.55)'}
                  strokeWidth={isSel ? 0.9 : 0.45}
                  strokeDasharray={isSel ? undefined : '1.5 1'}
                />
                <text
                  x={0}
                  y={boxH * 0.14}
                  textAnchor="middle"
                  fontSize={Math.max(3.5, Math.min(8, boxH * 0.48))}
                  fontWeight="800"
                  fill={frontTextColor}
                  style={{ pointerEvents: 'none' }}
                >
                  {label.slice(0, 12)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="text-[10px] text-slate-500">
        Drag items on the canvas above, or add new elements below:
      </div>

      {/* Add Element Buttons */}
      <div className="grid grid-cols-4 gap-1">
        <button
          id="btn-freeform-add-text"
          type="button"
          onClick={() => {
            const id = addFreeformItem({ kind: 'text', text: 'NEW', x: 0, y: 0, sizeMm: 10, rotateDeg: 0 });
            setSelectedId(id);
          }}
          className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-[10px] font-semibold text-slate-700 hover:border-[#00AE42] hover:text-[#00AE42]"
        >
          <Type className="h-3 w-3" />
          <span>+ Text</span>
        </button>
        <button
          id="btn-freeform-add-icon"
          type="button"
          onClick={() => {
            const id = addFreeformItem({ kind: 'icon', iconId: 'heart', x: 0, y: 0, sizeMm: 12, rotateDeg: 0 });
            setSelectedId(id);
          }}
          className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-[10px] font-semibold text-slate-700 hover:border-[#00AE42] hover:text-[#00AE42]"
        >
          <Sparkles className="h-3 w-3" />
          <span>+ Icon</span>
        </button>
        <button
          id="btn-freeform-add-qr"
          type="button"
          onClick={() => {
            const id = addFreeformItem({ kind: 'qr', qrUrl: 'https://example.com', x: 0, y: 0, sizeMm: 18, rotateDeg: 0 });
            setSelectedId(id);
          }}
          className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-[10px] font-semibold text-slate-700 hover:border-[#00AE42] hover:text-[#00AE42]"
        >
          <QrCode className="h-3 w-3" />
          <span>+ QR</span>
        </button>
        <button
          id="btn-freeform-add-svg"
          type="button"
          disabled={!customSvg}
          title={customSvg ? `Place uploaded SVG (${customSvg.name})` : 'Upload an SVG in Section 8 first'}
          onClick={() => {
            const id = addFreeformItem({ kind: 'svg', x: 0, y: 0, sizeMm: 16, rotateDeg: 0 });
            setSelectedId(id);
          }}
          className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-[10px] font-semibold text-slate-700 hover:border-[#00AE42] hover:text-[#00AE42] disabled:opacity-40"
        >
          <ImageIcon className="h-3 w-3" />
          <span>+ SVG</span>
        </button>
      </div>

      {/* Selected Item Inspector */}
      {selected && (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-600">
              <Plus className="h-3 w-3 text-[#00AE42]" />
              Selected {selected.kind}
            </span>
            <button
              id="btn-freeform-delete"
              type="button"
              onClick={() => {
                removeFreeformItem(selected.id);
                setSelectedId(null);
              }}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-red-600 hover:bg-red-50"
            >
              <Trash2 className="h-3 w-3" />
              <span>Remove</span>
            </button>
          </div>

          {selected.kind === 'text' && (
            <input
              type="text"
              value={selected.text ?? ''}
              onChange={(e) => updateFreeformItem(selected.id, { text: e.target.value })}
              placeholder="Enter text..."
              className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-800 outline-none focus:border-[#00AE42]"
            />
          )}

          {selected.kind === 'qr' && (
            <input
              type="text"
              value={selected.qrUrl ?? ''}
              onChange={(e) => updateFreeformItem(selected.id, { qrUrl: e.target.value })}
              placeholder="https://your-shop.com"
              className="w-full rounded-md border border-slate-200 px-2 py-1 font-mono text-[11px] text-slate-800 outline-none focus:border-[#00AE42]"
            />
          )}

          {selected.kind === 'icon' && (
            <select
              value={selected.iconId ?? 'star'}
              onChange={(e) => updateFreeformItem(selected.id, { iconId: e.target.value as IconId })}
              className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
            >
              {STUDIO_ICONS.filter((ic) => ic.id !== 'none').map((ic) => (
                <option key={ic.id} value={ic.id}>
                  {ic.label}
                </option>
              ))}
            </select>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-0.5 flex justify-between text-[10px]">
                <span className="text-slate-600">Size</span>
                <span className="font-mono-nums font-bold">{selected.sizeMm.toFixed(0)} mm</span>
              </div>
              <input
                type="range"
                min="5"
                max="36"
                step="1"
                value={selected.sizeMm}
                onChange={(e) => updateFreeformItem(selected.id, { sizeMm: parseFloat(e.target.value) })}
                className="studio-slider"
              />
            </div>
            <div>
              <div className="mb-0.5 flex justify-between text-[10px]">
                <span className="text-slate-600">Rotate</span>
                <span className="font-mono-nums font-bold">{selected.rotateDeg}°</span>
              </div>
              <input
                type="range"
                min="-180"
                max="180"
                step="5"
                value={selected.rotateDeg}
                onChange={(e) => updateFreeformItem(selected.id, { rotateDeg: parseFloat(e.target.value) })}
                className="studio-slider"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
