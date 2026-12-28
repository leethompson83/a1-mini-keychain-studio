import { useCallback, useEffect, useRef, useState } from 'react';
import type opentype from 'opentype.js';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { Viewport3D } from './components/Viewport3D';
import { loadStudioFont, preloadAllStudioFonts } from './data/fonts';
import { downloadBatch3mf } from './export/export3mf';
import { downloadBatchStl, downloadBatchSvg, type StlPartKind } from './export/exportStlSvg';
import {
  disposeExtrudedBatch,
  extrudeBatchItems,
  type ExtrudedBatchMeshes,
} from './geometry/extruder';
import { buildBatchModels, type BatchLayoutResult } from './geometry/vectorBuilder';
import { useStudioStore } from './store/useStudioStore';

export function App() {
  const design = useStudioStore();
  const [frontFont, setFrontFont] = useState<opentype.Font | null>(null);
  const [backFont, setBackFont] = useState<opentype.Font | null>(null);
  const [layout, setLayout] = useState<BatchLayoutResult | null>(null);
  const [batchMeshes, setBatchMeshes] = useState<ExtrudedBatchMeshes | null>(null);
  const [isBuilding, setIsBuilding] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [fontError, setFontError] = useState<string | null>(null);

  const prevMeshesRef = useRef<ExtrudedBatchMeshes | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  // Preload all 9 bundled fonts in the background once mounted
  useEffect(() => {
    preloadAllStudioFonts();
  }, []);

  // Load active front & back fonts via opentype.js
  useEffect(() => {
    let cancelled = false;
    setFontError(null);
    Promise.all([loadStudioFont(design.fontId), loadStudioFont(design.backFontId)])
      .then(([ff, bf]) => {
        if (!cancelled) {
          setFrontFont(ff);
          setBackFont(bf);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFontError(err instanceof Error ? err.message : 'Failed to load studio font.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [design.fontId, design.backFontId]);

  // Rebuild vector CAD & 3D meshes whenever geometry-affecting settings change
  useEffect(() => {
    if (!frontFont || !backFont) return;

    setIsBuilding(true);
    const timer = window.setTimeout(() => {
      try {
        const nextLayout = buildBatchModels(design, frontFont, backFont);
        const nextMeshes = extrudeBatchItems(nextLayout.items, design, { forExport: false });

        const old = prevMeshesRef.current;
        prevMeshesRef.current = nextMeshes;
        setLayout(nextLayout);
        setBatchMeshes(nextMeshes);

        if (old) {
          // Dispose previous WebGL buffers on next frame after React swaps geometry refs
          requestAnimationFrame(() => disposeExtrudedBatch(old));
        }
      } catch (err) {
        console.error('CAD build error:', err);
        notify('Geometry update error — check inputs');
      } finally {
        setIsBuilding(false);
      }
    }, 35);

    return () => window.clearTimeout(timer);
    // Geometry-affecting dependencies only (color/pricing/camera changes do NOT trigger re-extrusion!)
  }, [
    frontFont,
    backFont,
    design.templateId,
    design.namesText,
    design.secondaryText,
    design.qrUrl,
    design.fontId,
    design.textStyle,
    design.bevelEnabled,
    design.textSize,
    design.baseThickness,
    design.embossDepth,
    design.baseShape,
    design.borderMm,
    design.leftIcon,
    design.rightIcon,
    design.iconPlacement,
    design.customSvg,
    design.batchColumns,
    design.batchSpacing,
    design.keyringEnabled,
    design.keyringSide,
    design.keyringHoleMm,
    design.keyringWallMm,
    design.backTextEnabled,
    design.backTextContent,
    design.backFontId,
    design.backTextSize,
    design.backTextDepth,
    design.backOffsetX,
    design.backOffsetY,
    design.backMirrorX,
    design.backMirrorY,
    notify,
  ]);

  useEffect(() => {
    return () => {
      disposeExtrudedBatch(prevMeshesRef.current);
    };
  }, []);

  const handleExport3mf = useCallback(() => {
    if (!layout) return;
    const exportBatch = extrudeBatchItems(layout.items, design, { forExport: true });
    try {
      const bytes = downloadBatch3mf(exportBatch, design);
      notify(`Exported .3MF (${(bytes / 1024).toFixed(1)} KB, ${layout.items.length}× parts)`);
    } finally {
      disposeExtrudedBatch(exportBatch);
    }
  }, [layout, design, notify]);

  const handleExportStl = useCallback(
    (part: StlPartKind) => {
      if (!layout) return;
      const exportBatch = extrudeBatchItems(layout.items, design, { forExport: true });
      try {
        const ok = downloadBatchStl(exportBatch, part, design);
        if (ok) {
          notify(`Exported ${part} binary .STL`);
        } else {
          notify(`No ${part} geometry to export`);
        }
      } finally {
        disposeExtrudedBatch(exportBatch);
      }
    },
    [layout, design, notify],
  );

  const handleExportSvg = useCallback(() => {
    if (!layout) return;
    downloadBatchSvg(layout, design);
    notify('Exported 1:1 mm vector .SVG');
  }, [layout, design, notify]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#EEF0F3]">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          layout={layout}
          batchMeshes={batchMeshes}
          onExport3mf={handleExport3mf}
          onExportStl={handleExportStl}
          onExportSvg={handleExportSvg}
          onNotify={notify}
        />

        <main className="relative flex-1 overflow-hidden">
          {fontError ? (
            <div className="flex h-full items-center justify-center p-8 text-center">
              <div className="max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
                <h2 className="text-sm font-bold text-red-700">Font Loading Error</h2>
                <p className="mt-1 text-xs text-slate-600">{fontError}</p>
              </div>
            </div>
          ) : (
            <Viewport3D batchMeshes={batchMeshes} layout={layout} isBuilding={isBuilding} />
          )}
        </main>
      </div>

      <StatusBar layout={layout} batchMeshes={batchMeshes} lastToast={toast} />
    </div>
  );
}

export default App;
