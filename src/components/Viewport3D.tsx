import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import type { ExtrudedBatchMeshes } from '../geometry/extruder';
import type { BatchLayoutResult } from '../geometry/vectorBuilder';
import { useStudioStore, type CameraPresetId } from '../store/useStudioStore';

interface Viewport3DProps {
  batchMeshes: ExtrudedBatchMeshes | null;
  layout: BatchLayoutResult | null;
  isBuilding: boolean;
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

  // Matte dark slate textured PEI base
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, size, size);

  // Subtle PEI micro-grain speckles
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let i = 0; i < 6500; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const px = Math.abs(x) * size;
    const py = Math.abs(y) * size;
    ctx.fillRect(px, py, 2, 2);
  }

  // 180mm grid: 18 divisions of 10mm each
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

  // Outer perimeter safe-zone border
  ctx.strokeStyle = fits ? '#00AE42' : '#EF4444';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, size - 12, size - 12);

  // Corner L-markers
  ctx.fillStyle = fits ? 'rgba(0, 174, 66, 0.85)' : 'rgba(239, 68, 68, 0.9)';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('BAMBU LAB A1 MINI', 26, size - 24);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.fillText('180 × 180 mm PEI PLATE', size - 26, size - 24);

  // Axis indicators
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

  // Make build plate translucent when viewing from underneath (Flip to Back) so back text is crystal clear!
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
      {/* Main 180 x 180 mm magnetic PEI sheet */}
      <mesh receiveShadow position={[0, 0, 0]}>
        <boxGeometry args={[180, 1.2, 180]} />
        <meshStandardMaterial
          ref={matRef}
          map={plateTex}
          roughness={0.75}
          metalness={0.12}
        />
      </mesh>

      {/* Front PEI pull tab */}
      <mesh position={[0, -0.1, 95]} receiveShadow>
        <boxGeometry args={[48, 0.9, 10]} />
        <meshStandardMaterial color="#1f2329" roughness={0.6} metalness={0.2} />
      </mesh>
    </group>
  );
}

function CameraRig({
  preset,
  layout,
}: {
  preset: { id: CameraPresetId; seq: number };
  layout: BatchLayoutResult | null;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const animRef = useRef<{
    active: boolean;
    targetPos: THREE.Vector3;
    targetLook: THREE.Vector3;
  }>({
    active: false,
    targetPos: new THREE.Vector3(0, 92, 108),
    targetLook: new THREE.Vector3(0, 0, 0),
  });

  useEffect(() => {
    const span = layout
      ? Math.max(layout.totalWidthMm, layout.totalHeightMm, 52)
      : 64;
    const dist = Math.min(240, Math.max(76, span * 1.65));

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

  useFrame((_, delta) => {
    if (!animRef.current.active || !controlsRef.current) return;
    const alpha = Math.min(1, delta * 8);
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
}: {
  batchMeshes: ExtrudedBatchMeshes | null;
  baseColor: string;
  frontTextColor: string;
  backTextColor: string;
  accentColor: string;
  wireframe: boolean;
}) {
  if (!batchMeshes) return null;

  return (
    // Native Z-up CAD geometry rotated -90 deg around X maps printer +Z -> Three.js +Y (up!)
    <group rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
      {batchMeshes.base && (
        <mesh geometry={batchMeshes.base} castShadow receiveShadow>
          <meshStandardMaterial
            color={baseColor}
            roughness={0.44}
            metalness={0.04}
            wireframe={wireframe}
          />
        </mesh>
      )}
      {batchMeshes.accent && (
        <mesh geometry={batchMeshes.accent} castShadow receiveShadow>
          <meshStandardMaterial
            color={accentColor}
            roughness={0.36}
            metalness={0.04}
            wireframe={wireframe}
          />
        </mesh>
      )}
      {batchMeshes.frontText && (
        <mesh geometry={batchMeshes.frontText} castShadow receiveShadow>
          <meshStandardMaterial
            color={frontTextColor}
            roughness={0.38}
            metalness={0.04}
            wireframe={wireframe}
          />
        </mesh>
      )}
      {batchMeshes.backText && (
        <mesh geometry={batchMeshes.backText} castShadow receiveShadow>
          <meshStandardMaterial
            color={backTextColor}
            roughness={0.42}
            metalness={0.04}
            wireframe={wireframe}
          />
        </mesh>
      )}
    </group>
  );
}

export function Viewport3D({ batchMeshes, layout, isBuilding }: Viewport3DProps) {
  const baseColor = useStudioStore((s) => s.baseColor);
  const frontTextColor = useStudioStore((s) => s.frontTextColor);
  const backTextColor = useStudioStore((s) => s.backTextColor);
  const templateId = useStudioStore((s) => s.templateId);
  const clickerKeycapColor = useStudioStore((s) => s.clickerKeycapColor);
  const spinnerDiscColor = useStudioStore((s) => s.spinnerDiscColor);
  const cameraPreset = useStudioStore((s) => s.cameraPreset);
  const setCameraPreset = useStudioStore((s) => s.setCameraPreset);

  const accentColor = templateId === 'clicker' ? clickerKeycapColor : spinnerDiscColor;

  const [wireframe, setWireframe] = useState(false);
  const [showPlate, setShowPlate] = useState(true);

  const fits = layout ? layout.fitsA1Mini : true;

  const presetButtons: Array<{
    id: CameraPresetId;
    label: string;
    icon: typeof Box;
  }> = [
    { id: 'front3d', label: 'Front 3D', icon: Box },
    { id: 'back', label: 'Flip to Back', icon: FlipVertical2 },
    { id: 'top2d', label: 'Top 2D Blueprint', icon: Grid2x2 },
    { id: 'reset', label: 'Reset View', icon: RotateCcw },
  ];

  return (
    <div className="relative h-full w-full overflow-hidden bg-gradient-to-b from-[#E7EBF0] via-[#EEF1F5] to-[#DCE2EA]">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 74, 86], fov: 36, near: 0.5, far: 1400 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
      >
        <color attach="background" args={['#E9EDF2']} />
        <ambientLight intensity={0.72} />
        <hemisphereLight args={['#ffffff', '#cbd5e1', 0.65]} />
        <directionalLight
          position={[85, 160, 95]}
          intensity={1.25}
          castShadow
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-camera-left={-120}
          shadow-camera-right={120}
          shadow-camera-top={120}
          shadow-camera-bottom={-120}
          shadow-bias={-0.0004}
        />
        <directionalLight position={[-90, 65, -80]} intensity={0.45} color="#dbeafe" />
        {/* Under-bed fill light so Flip to Back inspection is clearly illuminated */}
        <directionalLight position={[20, -110, 45]} intensity={0.7} color="#f8fafc" />

        <A1MiniBuildPlate fits={fits} visible={showPlate} />
        <KeychainPlateMeshes
          batchMeshes={batchMeshes}
          baseColor={baseColor}
          frontTextColor={frontTextColor}
          backTextColor={backTextColor}
          accentColor={accentColor}
          wireframe={wireframe}
        />
        <CameraRig preset={cameraPreset} layout={layout} />
      </Canvas>

      {/* Top-Left Camera Presets Toolbar */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 flex flex-wrap items-center gap-1.5">
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-300/80 bg-white/92 p-1 shadow-sm backdrop-blur-md">
          {presetButtons.map((btn) => {
            const Icon = btn.icon;
            const active = cameraPreset.id === btn.id;
            return (
              <button
                key={btn.id}
                id={`cam-preset-${btn.id}`}
                type="button"
                onClick={() => setCameraPreset(btn.id)}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all ${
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
        </div>

        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-300/80 bg-white/92 p-1 shadow-sm backdrop-blur-md">
          <button
            id="toggle-build-plate"
            type="button"
            onClick={() => setShowPlate((v) => !v)}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              showPlate
                ? 'bg-emerald-50 text-emerald-800'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
            }`}
            title="Toggle 180×180 mm A1 Mini PEI Build Plate"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>A1 Mini Bed</span>
          </button>
          <button
            id="toggle-wireframe"
            type="button"
            onClick={() => setWireframe((v) => !v)}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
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

      {/* Top-Right Bed Fit & Rebuilding Indicator */}
      <div className="pointer-events-none absolute top-3.5 right-3.5 flex flex-col items-end gap-2">
        {layout && (
          <div
            className={`pointer-events-auto flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur-md ${
              layout.fitsA1Mini
                ? 'border-emerald-300/80 bg-white/92 text-emerald-800'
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
            <span className="text-slate-400">/</span>
            <span className="text-slate-600">
              {layout.fitsA1Mini ? 'Fits A1 Mini' : 'Exceeds 180 mm Bed'}
            </span>
          </div>
        )}

        {isBuilding && (
          <div className="rounded-lg border border-slate-200 bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-600 shadow-xs">
            Updating vector CAD...
          </div>
        )}
      </div>

      {/* Subtle Bottom-Left Orbit Hint */}
      <div className="pointer-events-none absolute bottom-3 left-3.5 rounded-lg bg-white/75 px-2.5 py-1 text-[11px] font-medium text-slate-500 backdrop-blur-sm">
        Drag to orbit · Scroll to zoom · Right-drag to pan
      </div>
    </div>
  );
}
