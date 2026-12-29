import { ContactShadows, Grid, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  Box,
  FlipVertical2,
  Grid2x2,
  Layers,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Sparkles,
} from 'lucide-react';
import type { ExtrudedBatchMeshes } from '../geometry/extruder';
import type { BatchLayoutResult } from '../geometry/vectorBuilder';
import { useStudioStore, type CameraPresetId } from '../store/useStudioStore';

interface Viewport3DProps {
  batchMeshes: ExtrudedBatchMeshes | null;
  layout: BatchLayoutResult | null;
  isBuilding: boolean;
  renderMs: number;
}

/**
 * Generates a crisp procedural textured PEI build plate CanvasTexture for the 180 x 180 mm A1 Mini.
 */
function createA1MiniPlateTexture(fits: boolean): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let i = 0; i < 6500; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const px = Math.abs(x) * size;
    const py = Math.abs(y) * size;
    ctx.fillRect(px, py, 2, 2);
  }

  const step = size / 18;
  for (let i = 0; i <= 18; i++) {
    const p = i * step;
    const isMajor = i % 3 === 0 || i === 9;
    ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.055)';
    ctx.lineWidth = i === 9 ? 2 : isMajor ? 1.5 : 1;

    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  ctx.strokeStyle = fits ? '#00AE42' : '#EF4444';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, size - 12, size - 12);

  ctx.fillStyle = fits ? 'rgba(0, 174, 66, 0.85)' : 'rgba(239, 68, 68, 0.9)';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('BAMBU LAB A1 MINI', 26, size - 24);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.fillText('180 × 180 mm PEI PLATE', size - 26, size - 24);

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.font = '600 16px "JetBrains Mono", monospace';
  ctx.fillText('0,0', 18, 30);
  ctx.textAlign = 'right';
  ctx.fillText('180 mm →', size - 18, 30);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function A1MiniBuildPlate({
  fits,
  visible,
}: {
  fits: boolean;
  visible: boolean;
}) {
  const plateTex = useMemo(() => createA1MiniPlateTexture(fits), [fits]);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);

  useEffect(() => {
    return () => {
      plateTex.dispose();
    };
  }, [plateTex]);

  useFrame(({ camera }) => {
    if (!matRef.current) return;
    const underneath = camera.position.y < -1;
    const targetOpacity = underneath ? 0.14 : 1.0;
    if (Math.abs(matRef.current.opacity - targetOpacity) > 0.01) {
      matRef.current.opacity = targetOpacity;
      matRef.current.transparent = underneath;
      matRef.current.depthWrite = !underneath;
      matRef.current.needsUpdate = true;
    }
  });

  if (!visible) return null;

  return (
    <group position={[0, -0.65, 0]}>
      <mesh receiveShadow position={[0, 0, 0]}>
        <boxGeometry args={[180, 1.2, 180]} />
        <meshStandardMaterial
          ref={matRef}
          map={plateTex}
          roughness={0.78}
          metalness={0.1}
        />
      </mesh>
      <mesh position={[0, -0.1, 95]} receiveShadow>
        <boxGeometry args={[48, 0.9, 10]} />
        <meshStandardMaterial color="#1f2329" roughness={0.6} metalness={0.2} />
      </mesh>
    </group>
  );
}

interface ZoomCommand {
  factor: number;
  seq: number;
}

function CameraRig({
  preset,
  layout,
  zoomCmd,
  onZoomPctChange,
}: {
  preset: { id: CameraPresetId; seq: number };
  layout: BatchLayoutResult | null;
  zoomCmd: ZoomCommand;
  onZoomPctChange: (pct: number) => void;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const baseDistRef = useRef<number>(115);
  const lastReportedPctRef = useRef<number>(100);
  const animRef = useRef<{
    active: boolean;
    targetPos: THREE.Vector3;
    targetLook: THREE.Vector3;
  }>({
    active: false,
    targetPos: new THREE.Vector3(0, 76, 88),
    targetLook: new THREE.Vector3(0, 0, 0),
  });

  useEffect(() => {
    const span = layout
      ? Math.max(layout.totalWidthMm, layout.totalHeightMm, 52)
      : 64;
    const dist = Math.min(240, Math.max(76, span * 1.65));
    baseDistRef.current = Math.hypot(dist * 0.72, dist * 0.82);

    if (preset.id === 'front3d' || preset.id === 'reset') {
      animRef.current = {
        active: true,
        targetPos: new THREE.Vector3(0, dist * 0.72, dist * 0.82),
        targetLook: new THREE.Vector3(0, 0, 0),
      };
    } else if (preset.id === 'back') {
      animRef.current = {
        active: true,
        // Negative Z keeps CAD +Y pointing up on screen so back-side text reads upright left-to-right
        targetPos: new THREE.Vector3(0, -dist * 0.86, -dist * 0.36),
        targetLook: new THREE.Vector3(0, 0, 0),
      };
    } else if (preset.id === 'top2d') {
      animRef.current = {
        active: true,
        targetPos: new THREE.Vector3(0, dist * 1.25, 0.05),
        targetLook: new THREE.Vector3(0, 0, 0),
      };
    }
  }, [preset, layout?.items.length]);

  useEffect(() => {
    if (zoomCmd.seq === 0 || !controlsRef.current) return;
    const target = controlsRef.current.target.clone();
    const offset = camera.position.clone().sub(target);
    const nextLen = Math.max(24, Math.min(380, offset.length() * zoomCmd.factor));
    offset.setLength(nextLen);
    animRef.current = {
      active: true,
      targetPos: target.clone().add(offset),
      targetLook: target,
    };
  }, [zoomCmd, camera]);

  useFrame((_, delta) => {
    if (controlsRef.current) {
      if (animRef.current.active) {
        const alpha = Math.min(1, delta * 9);
        camera.position.lerp(animRef.current.targetPos, alpha);
        controlsRef.current.target.lerp(animRef.current.targetLook, alpha);
        controlsRef.current.update();

        if (
          camera.position.distanceTo(animRef.current.targetPos) < 0.25 &&
          controlsRef.current.target.distanceTo(animRef.current.targetLook) < 0.1
        ) {
          camera.position.copy(animRef.current.targetPos);
          controlsRef.current.target.copy(animRef.current.targetLook);
          controlsRef.current.update();
          animRef.current.active = false;
        }
      }

      const currDist = camera.position.distanceTo(controlsRef.current.target);
      const pct = Math.max(25, Math.min(400, Math.round((baseDistRef.current / Math.max(10, currDist)) * 100)));
      if (Math.abs(pct - lastReportedPctRef.current) >= 2) {
        lastReportedPctRef.current = pct;
        onZoomPctChange(pct);
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={22}
      maxDistance={420}
      onStart={() => {
        animRef.current.active = false;
      }}
    />
  );
}

function KeychainPlateMeshes({
  batchMeshes,
  baseColor,
  frontTextColor,
  backTextColor,
  accentColor,
  wireframe,
  explodeColors,
}: {
  batchMeshes: ExtrudedBatchMeshes | null;
  baseColor: string;
  frontTextColor: string;
  backTextColor: string;
  accentColor: string;
  wireframe: boolean;
  explodeColors: boolean;
}) {
  const accentRef = useRef<THREE.Mesh>(null);
  const frontRef = useRef<THREE.Mesh>(null);
  const backRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    const alpha = Math.min(1, delta * 10);
    const targetAccentZ = explodeColors ? 6.5 : 0;
    const targetFrontZ = explodeColors ? 12.5 : 0;
    const targetBackZ = explodeColors ? -6.5 : 0;

    if (accentRef.current) {
      accentRef.current.position.z = THREE.MathUtils.lerp(accentRef.current.position.z, targetAccentZ, alpha);
    }
    if (frontRef.current) {
      frontRef.current.position.z = THREE.MathUtils.lerp(frontRef.current.position.z, targetFrontZ, alpha);
    }
    if (backRef.current) {
      backRef.current.position.z = THREE.MathUtils.lerp(backRef.current.position.z, targetBackZ, alpha);
    }
  });

  if (!batchMeshes) return null;

  return (
    // Native Z-up CAD geometry rotated -90 deg around X maps printer +Z -> Three.js +Y (up!)
    <group rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
      {batchMeshes.base && (
        <mesh geometry={batchMeshes.base} castShadow receiveShadow>
          <meshStandardMaterial
            color={baseColor}
            roughness={0.68}
            metalness={0.02}
            wireframe={wireframe}
          />
        </mesh>
      )}
      {batchMeshes.accent && (
        <mesh ref={accentRef} geometry={batchMeshes.accent} castShadow receiveShadow>
          <meshStandardMaterial
            color={accentColor}
            roughness={0.62}
            metalness={0.02}
            wireframe={wireframe}
          />
        </mesh>
      )}
      {batchMeshes.frontText && (
        <mesh ref={frontRef} geometry={batchMeshes.frontText} castShadow receiveShadow>
          <meshStandardMaterial
            color={frontTextColor}
            roughness={0.6}
            metalness={0.02}
            wireframe={wireframe}
          />
        </mesh>
      )}
      {batchMeshes.backText && (
        <mesh ref={backRef} geometry={batchMeshes.backText} castShadow receiveShadow>
          <meshStandardMaterial
            color={backTextColor}
            roughness={0.64}
            metalness={0.02}
            wireframe={wireframe}
          />
        </mesh>
      )}
    </group>
  );
}

export function Viewport3D({ batchMeshes, layout, isBuilding, renderMs }: Viewport3DProps) {
  const baseColor = useStudioStore((s) => s.baseColor);
  const frontTextColor = useStudioStore((s) => s.frontTextColor);
  const backTextColor = useStudioStore((s) => s.backTextColor);
  const templateId = useStudioStore((s) => s.templateId);
  const clickerKeycapColor = useStudioStore((s) => s.clickerKeycapColor);
  const spinnerDiscColor = useStudioStore((s) => s.spinnerDiscColor);
  const cameraPreset = useStudioStore((s) => s.cameraPreset);
  const setCameraPreset = useStudioStore((s) => s.setCameraPreset);
  const viewportMode = useStudioStore((s) => s.viewportMode);
  const setViewportMode = useStudioStore((s) => s.setViewportMode);
  const explodeColors = useStudioStore((s) => s.explodeColors);
  const setExplodeColors = useStudioStore((s) => s.setExplodeColors);

  const accentColor = templateId === 'clicker' ? clickerKeycapColor : spinnerDiscColor;

  const [wireframe, setWireframe] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const [zoomCmd, setZoomCmd] = useState<ZoomCommand>({ factor: 1, seq: 0 });

  const fits = layout ? layout.fitsA1Mini : true;
  const showPeiPlate = viewportMode === 'plate';

  const triggerZoom = useCallback((factor: number) => {
    setZoomCmd((prev) => ({ factor, seq: prev.seq + 1 }));
  }, []);

  const presetButtons: Array<{
    id: CameraPresetId;
    label: string;
    icon: typeof Box;
  }> = [
    { id: 'front3d', label: 'Front', icon: Box },
    { id: 'back', label: 'Flip to Back', icon: FlipVertical2 },
    { id: 'top2d', label: 'Top 2D', icon: Grid2x2 },
    { id: 'reset', label: 'Reset', icon: RotateCcw },
  ];

  const renderSecText = renderMs > 0 ? `${(renderMs / 1000).toFixed(2)} s` : '0.01 s';

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#F3F5F8]">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 74, 86], fov: 36, near: 0.5, far: 1400 }}
        gl={{ antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 }}
      >
        <color attach="background" args={[showPeiPlate ? '#E8ECF1' : '#F4F6F9']} />
        {/* Bright Studio Lighting calibrated for realistic matte PLA without crushing dark colors */}
        <ambientLight intensity={0.85} />
        <hemisphereLight args={['#ffffff', '#d8e0ea', 0.85]} />
        <directionalLight
          position={[80, 155, 95]}
          intensity={1.15}
          castShadow
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-camera-left={-120}
          shadow-camera-right={120}
          shadow-camera-top={120}
          shadow-camera-bottom={-120}
          shadow-bias={-0.0004}
        />
        <directionalLight position={[-95, 70, -75]} intensity={0.55} color="#eef6ff" />
        {/* Under-bed fill light so Flip to Back inspection is clearly illuminated */}
        <directionalLight position={[15, -110, -45]} intensity={0.78} color="#f8fafc" />

        {/* Clean studio grid + soft contact shadows in 3D Preview mode */}
        {!showPeiPlate && (
          <>
            <Grid
              position={[0, -0.06, 0]}
              args={[240, 240]}
              cellSize={10}
              cellThickness={0.65}
              cellColor="#dce3ec"
              sectionSize={50}
              sectionThickness={1.0}
              sectionColor="#cbd5e1"
              fadeDistance={240}
              fadeStrength={1.2}
              infiniteGrid
            />
            <ContactShadows
              position={[0, -0.04, 0]}
              opacity={0.28}
              scale={180}
              blur={2.2}
              far={28}
              resolution={512}
              color="#334155"
            />
          </>
        )}

        <A1MiniBuildPlate fits={fits} visible={showPeiPlate} />

        <KeychainPlateMeshes
          batchMeshes={batchMeshes}
          baseColor={baseColor}
          frontTextColor={frontTextColor}
          backTextColor={backTextColor}
          accentColor={accentColor}
          wireframe={wireframe}
          explodeColors={explodeColors}
        />

        <CameraRig
          preset={cameraPreset}
          layout={layout}
          zoomCmd={zoomCmd}
          onZoomPctChange={setZoomPct}
        />
      </Canvas>

      {/* Top Responsive Toolbar: Left Tabs/Camera + Right Render Timer & Bed Fit */}
      <div className="pointer-events-none absolute inset-x-3.5 top-3.5 flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-md">
            <button
              id="tab-viewport-preview"
              type="button"
              onClick={() => setViewportMode('preview')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all ${
                viewportMode === 'preview'
                  ? 'bg-[#00AE42] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
              title="Bright studio 3D preview of the finished keychain"
            >
              <Box className="h-3.5 w-3.5" />
              <span>3D Preview</span>
            </button>
            <button
              id="tab-viewport-plate"
              type="button"
              onClick={() => setViewportMode('plate')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all ${
                viewportMode === 'plate'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
              title="Inspect exact flat print-on-bed layout on the 180×180 mm A1 Mini PEI Plate"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Print Plate</span>
            </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-md">
            {presetButtons.map((btn) => {
              const Icon = btn.icon;
              const active = cameraPreset.id === btn.id;
              return (
                <button
                  key={btn.id}
                  id={`cam-preset-${btn.id}`}
                  type="button"
                  onClick={() => setCameraPreset(btn.id)}
                  className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-all ${
                    active
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{btn.label}</span>
                </button>
              );
            })}
            <button
              id="toggle-wireframe"
              type="button"
              onClick={() => setWireframe((v) => !v)}
              className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                wireframe
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
              }`}
              title="Inspect manifold triangle mesh"
            >
              Mesh
            </button>
          </div>
        </div>

        <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
          <div
            id="render-timer-pill"
            className="flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 font-mono-nums text-[11px] font-semibold text-slate-600 shadow-sm backdrop-blur-md"
          >
            <Sparkles className="h-3 w-3 text-[#00AE42]" />
            <span>{isBuilding ? 'Rendering…' : `Rendered in ${renderSecText}`}</span>
          </div>

          {layout && (
            <div
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold shadow-sm backdrop-blur-md ${
                layout.fitsA1Mini
                  ? 'border-emerald-300/80 bg-white/95 text-emerald-800'
                  : 'border-red-300 bg-red-50/95 text-red-700'
              }`}
            >
              {layout.fitsA1Mini ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#00AE42]" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
              )}
              <span className="font-mono-nums">
                {layout.totalWidthMm.toFixed(1)} × {layout.totalHeightMm.toFixed(1)} mm
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom-Left: Explode Colors Toggle + Orbit Hint */}
      <div className="pointer-events-none absolute bottom-3.5 left-3.5 flex items-center gap-2">
        <label
          htmlFor="toggle-explode-colors"
          className={`pointer-events-auto flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur-md transition-colors ${
            explodeColors
              ? 'border-[#00AE42] bg-emerald-50/95 text-emerald-900'
              : 'border-slate-200/90 bg-white/95 text-slate-700 hover:bg-slate-50'
          }`}
          title="Separate color layers in Z to inspect multi-color filament parts"
        >
          <span>Explode colors</span>
          <input
            id="toggle-explode-colors"
            type="checkbox"
            checked={explodeColors}
            onChange={(e) => setExplodeColors(e.target.checked)}
            className="h-3.5 w-3.5 accent-[#00AE42]"
          />
        </label>
        <div className="hidden rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-medium text-slate-500 backdrop-blur-sm md:block">
          Drag to orbit · Scroll to zoom · Right-drag to pan
        </div>
      </div>

      {/* Bottom-Right: Zoom % & Fit Controls */}
      <div className="pointer-events-auto absolute right-3.5 bottom-3.5 flex items-center gap-0.5 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-md">
        <button
          id="btn-zoom-out"
          type="button"
          onClick={() => triggerZoom(1.22)}
          className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          title="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <span
          id="zoom-pct-readout"
          className="min-w-[44px] text-center font-mono-nums text-[11px] font-bold text-slate-700"
        >
          {zoomPct}%
        </span>
        <button
          id="btn-zoom-in"
          type="button"
          onClick={() => triggerZoom(0.82)}
          className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          title="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <div className="mx-0.5 h-4 w-px bg-slate-200" />
        <button
          id="btn-zoom-fit"
          type="button"
          onClick={() => setCameraPreset('reset')}
          className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          title="Fit model to screen"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
