import { useCallback, useEffect, useRef, useState } from 'react';
import type opentype from 'opentype.js';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { Viewport3D } from './components/Viewport3D';
import { loadStudioFont, preloadAllStudioFonts } from './data/fonts';
import { downloadBatch3mf, type Clicker3mfPlateMode } from './export/export3mf';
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
  const [spinnerNameFont, setSpinnerNameFont] = useState<opentype.Font | null>(null);
  const [layout, setLayout] = useState<BatchLayoutResult | null>(null);
  const [batchMeshes, setBatchMeshes] = useState<ExtrudedBatchMeshes | null>(null);
  const [isBuilding, setIsBuilding] = useState(true);
  const [renderMs, setRenderMs] = useState<number>(0);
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

  useEffect(() => {
    preloadAllStudioFonts();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setFontError(null);
    Promise.all([
      loadStudioFont(design.fontId),
      loadStudioFont(design.backFontId),
      loadStudioFont(design.spinnerNameFontId),
    ])
      .then(([ff, bf, sf]) => {
        if (!cancelled) {
          setFrontFont(ff);
          setBackFont(bf);
          setSpinnerNameFont(sf);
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
  }, [design.fontId, design.backFontId, design.spinnerNameFontId, design.customFontsVersion]);

  useEffect(() => {
    if (!frontFont || !backFont || !spinnerNameFont) return;

    setIsBuilding(true);
    const timer = window.setTimeout(() => {
      const t0 = performance.now();
      try {
        const nextLayout = buildBatchModels(design, frontFont, backFont, spinnerNameFont, false);
        const nextMeshes = extrudeBatchItems(nextLayout.items, design, { forExport: false });

        const old = prevMeshesRef.current;
        prevMeshesRef.current = nextMeshes;
        setLayout(nextLayout);
        setBatchMeshes(nextMeshes);
        setRenderMs(Math.max(1, Math.round(performance.now() - t0)));

        if (old) {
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
  }, [
    frontFont,
    backFont,
    spinnerNameFont,
    design.templateId,
    design.clickerMode,
    design.clickerPictureIcon,
    design.clickerPrintFlat,
    design.mxSocketSizeMm,
    design.mxStemSlotMm,
    design.spinnerStyle,
    design.spinnerColorMode,
    design.spinnerNameFontId,
    design.spinnerGapMm,
    design.articulatedGapMm,
    design.qrShape,
    design.qrSizePct,
    design.qrRotateDeg,
    design.qrShowCaption,
    // Re-evaluate QR auto-contrast when colors change while in QR mode
    design.templateId === 'logo_qr' ? design.baseColor : '',
    design.templateId === 'logo_qr' ? design.frontTextColor : '',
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
    design.batchAutoPack,
    design.batchColumns,
    design.batchSpacing,
    design.keyringEnabled,
    design.keyringSide,
    design.keyringHoleMm,
    design.keyringWallMm,
    design.backTextEnabled,
    design.backMode,
    design.backTextContent,
    design.backQrUrl,
    design.backQrSizeMm,
    design.backFontId,
    design.backTextSize,
    design.backTextDepth,
    design.backOffsetX,
    design.backOffsetY,
    design.backMirrorX,
    design.backMirrorY,
    design.nfcPocketEnabled,
    design.nfcDiameterMm,
    design.nfcDepthMm,
    design.nfcFloorMm,
    design.freeformBaseShape,
    design.freeformWidthMm,
    design.freeformHeightMm,
    design.freeformItems,
    notify,
  ]);

  useEffect(() => {
    return () => {
      disposeExtrudedBatch(prevMeshesRef.current);
    };
  }, []);

  const handleExport3mf = useCallback(
    (plateMode: Clicker3mfPlateMode = 'two_plate') => {
      if (!frontFont || !backFont || !spinnerNameFont) return;
      // Always rebuild with forExport = true (lays MX Clicker keycaps flat on Z=0 for clean printing!)
      const exportLayout = buildBatchModels(design, frontFont, backFont, spinnerNameFont, true);
      const exportBatch = extrudeBatchItems(exportLayout.items, design, { forExport: true });
      try {
        const bytes = downloadBatch3mf(exportBatch, design, plateMode);
        const modeLabel =
          design.templateId !== 'clicker'
            ? ''
            : plateMode === 'plate1_base'
              ? ' · Plate 1 (Base Housing)'
              : plateMode === 'plate2_keycaps'
                ? ' · Plate 2 (Face-Down Keycaps)'
                : ' · 2-Plate Bambu Studio';
        notify(
          `Exported .3MF (${(bytes / 1024).toFixed(1)} KB, ${exportLayout.items.length}×${modeLabel})`,
        );
      } finally {
        disposeExtrudedBatch(exportBatch);
      }
    },
    [frontFont, backFont, spinnerNameFont, design, notify],
  );

  const handleExportStl = useCallback(
    (part: StlPartKind) => {
      if (!frontFont || !backFont || !spinnerNameFont) return;
      const exportLayout = buildBatchModels(design, frontFont, backFont, spinnerNameFont, true);
      const exportBatch = extrudeBatchItems(exportLayout.items, design, { forExport: true });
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
    [frontFont, backFont, spinnerNameFont, design, notify],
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
            <Viewport3D batchMeshes={batchMeshes} layout={layout} isBuilding={isBuilding} renderMs={renderMs} />
          )}
        </main>
      </div>

      <StatusBar layout={layout} batchMeshes={batchMeshes} lastToast={toast} />
    </div>
  );
}

export default App;
