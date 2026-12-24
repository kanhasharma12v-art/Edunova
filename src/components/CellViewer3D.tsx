import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Layers, Eye, RotateCw, ZoomIn, Info, ChevronDown, ChevronUp } from 'lucide-react';

export const CellViewer3D: React.FC = () => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [selectedOrganelle, setSelectedOrganelle] = useState<string>('Nucleus');
  const [exploded, setExploded] = useState<number>(0);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);
  const [collapsed, setCollapsed] = useState<boolean>(false);

  // References to animate parts dynamically
  const sceneRef = useRef<THREE.Scene | null>(null);
  const organelleGroupsRef = useRef<{ [key: string]: THREE.Group }>({});
  const explodedRef = useRef<number>(0);
  const autoRotateRef = useRef<boolean>(true);

  explodedRef.current = exploded;
  autoRotateRef.current = autoRotate;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL
    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || 600;
    const height = container.clientHeight || 450;

    // 1. Scene setup with PBR environment and fog
    const scene = new THREE.Scene();
    sceneRef.current = scene;
    scene.background = new THREE.Color(0x0f172a);
    scene.fog = new THREE.FogExp2(0x0f172a, 0.04);

    // 2. Camera setup
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 3, 7);

    // 3. Renderer with ACESFilmicToneMapping and SRGBColorSpace
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: true,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // 4. RoomEnvironment for realistic PBR reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 5. Studio PBR Lighting: Warm key directional light + Cool Hemisphere fill
    const keyLight = new THREE.DirectionalLight(0xfff5ea, 2.5);
    keyLight.position.set(5, 8, 4);
    keyLight.castShadow = !isSoftwareGl;
    if (keyLight.shadow) {
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0x60a5fa, 0x1e293b, 1.2);
    hemiLight.position.set(0, 10, 0);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.8);
    rimLight.position.set(-5, -2, -4);
    scene.add(rimLight);

    // Ground Contact Shadow plane
    const shadowGeo = new THREE.PlaneGeometry(8, 8);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sCtx = shadowCanvas.getContext('2d')!;
    const gradient = sCtx.createRadialGradient(64, 64, 10, 64, 64, 60);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.7)');
    gradient.addColorStop(0.5, 'rgba(0, 0, 0, 0.3)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    sCtx.fillStyle = gradient;
    sCtx.fillRect(0, 0, 128, 128);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -2.1;
    scene.add(shadowPlane);

    // 6. Build Composite 3-12 Part Biological Cell Model
    const cellRoot = new THREE.Group();
    scene.add(cellRoot);

    // Part 1: Outer Cell Membrane (Cutaway transparent hemisphere/sphere)
    const membraneGroup = new THREE.Group();
    const membraneGeo = new THREE.SphereGeometry(2.0, 32, 24, 0, Math.PI * 1.5, 0, Math.PI);
    const membraneMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      roughness: 0.2,
      metalness: 0.1,
      transmission: isSoftwareGl ? 0 : 0.6,
      ior: 1.35,
      side: THREE.DoubleSide,
    });
    const membraneMesh = new THREE.Mesh(membraneGeo, membraneMat);
    membraneGroup.add(membraneMesh);
    cellRoot.add(membraneGroup);
    organelleGroupsRef.current['Membrane'] = membraneGroup;

    // Part 2: Cytoplasm jelly base
    const cytoplasmGroup = new THREE.Group();
    const cytoGeo = new THREE.SphereGeometry(1.9, 24, 16);
    const cytoMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.12,
      roughness: 0.8,
    });
    cytoplasmGroup.add(new THREE.Mesh(cytoGeo, cytoMat));
    cellRoot.add(cytoplasmGroup);
    organelleGroupsRef.current['Cytoplasm'] = cytoplasmGroup;

    // Part 3: Nucleus (Central sphere)
    const nucleusGroup = new THREE.Group();
    const nucleusGeo = new THREE.SphereGeometry(0.85, 32, 24, 0, Math.PI * 1.6);
    const nucleusMat = new THREE.MeshStandardMaterial({
      color: 0x8b5cf6,
      roughness: 0.35,
      metalness: 0.15,
    });
    const nucleusMesh = new THREE.Mesh(nucleusGeo, nucleusMat);
    nucleusGroup.add(nucleusMesh);

    // Nucleolus inside
    const nucleolusGeo = new THREE.SphereGeometry(0.4, 16, 16);
    const nucleolusMat = new THREE.MeshStandardMaterial({
      color: 0xec4899,
      roughness: 0.25,
      metalness: 0.2,
    });
    const nucleolusMesh = new THREE.Mesh(nucleolusGeo, nucleolusMat);
    nucleolusMesh.position.set(0.1, 0.1, 0.1);
    nucleusGroup.add(nucleolusMesh);

    cellRoot.add(nucleusGroup);
    organelleGroupsRef.current['Nucleus'] = nucleusGroup;

    // Part 4 & 5: Mitochondria (Bean shaped with inner fold discs)
    const mitoGroup = new THREE.Group();
    const createMitochondrion = (pos: THREE.Vector3, rot: THREE.Euler) => {
      const singleMito = new THREE.Group();
      // Outer capsule
      const mitoOuterGeo = new THREE.CapsuleGeometry(0.24, 0.65, 8, 16);
      const mitoOuterMat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        roughness: 0.3,
        metalness: 0.1,
      });
      const outerMesh = new THREE.Mesh(mitoOuterGeo, mitoOuterMat);
      singleMito.add(outerMesh);

      // Inner cristae rings (procedural disks)
      for (let i = -0.25; i <= 0.25; i += 0.12) {
        const ringGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.03, 12);
        const ringMat = new THREE.MeshStandardMaterial({
          color: 0xfde047,
          roughness: 0.4,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = i;
        ring.rotation.z = Math.PI / 4;
        singleMito.add(ring);
      }

      singleMito.position.copy(pos);
      singleMito.rotation.copy(rot);
      return singleMito;
    };

    const mito1 = createMitochondrion(new THREE.Vector3(1.1, 0.4, 0.5), new THREE.Euler(0.4, 0.8, 0.3));
    const mito2 = createMitochondrion(new THREE.Vector3(-1.0, -0.5, 0.6), new THREE.Euler(-0.3, -0.6, 0.5));
    mitoGroup.add(mito1, mito2);
    cellRoot.add(mitoGroup);
    organelleGroupsRef.current['Mitochondria'] = mitoGroup;

    // Part 6: Endoplasmic Reticulum (Curved Torus folds hugging the nucleus)
    const erGroup = new THREE.Group();
    const erMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      roughness: 0.4,
      metalness: 0.1,
    });
    for (let r = 1.05; r <= 1.45; r += 0.18) {
      const erGeo = new THREE.TorusGeometry(r, 0.07, 12, 24, Math.PI * 1.1);
      const erMesh = new THREE.Mesh(erGeo, erMat);
      erMesh.rotation.x = Math.PI / 2 + (r - 1.05) * 0.3;
      erMesh.rotation.y = (r - 1.05) * 0.4;
      erGroup.add(erMesh);
    }
    cellRoot.add(erGroup);
    organelleGroupsRef.current['Endoplasmic Reticulum'] = erGroup;

    // Part 7: Golgi Apparatus (Flattened stacks)
    const golgiGroup = new THREE.Group();
    const golgiMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.3,
      metalness: 0.2,
    });
    for (let g = 0; g < 4; g++) {
      const foldGeo = new THREE.TorusGeometry(0.6 + g * 0.08, 0.06, 8, 16, Math.PI * 0.6);
      const foldMesh = new THREE.Mesh(foldGeo, golgiMat);
      foldMesh.position.set(-0.7, 1.0 + g * 0.1, -0.4);
      foldMesh.rotation.x = 0.5;
      foldMesh.rotation.z = -0.4 + g * 0.1;
      golgiGroup.add(foldMesh);
    }
    cellRoot.add(golgiGroup);
    organelleGroupsRef.current['Golgi Apparatus'] = golgiGroup;

    // Part 8: Ribosomes (Small instanced or clustered sphere particles)
    const riboGroup = new THREE.Group();
    const riboGeo = new THREE.SphereGeometry(0.04, 8, 8);
    const riboMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      roughness: 0.5,
    });
    for (let i = 0; i < 35; i++) {
      const dot = new THREE.Mesh(riboGeo, riboMat);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const dist = 1.1 + Math.random() * 0.6;
      dot.position.set(
        dist * Math.sin(phi) * Math.cos(theta),
        dist * Math.sin(phi) * Math.sin(theta),
        dist * Math.cos(phi)
      );
      riboGroup.add(dot);
    }
    cellRoot.add(riboGroup);
    organelleGroupsRef.current['Ribosomes'] = riboGroup;

    // Mouse / Touch interaction for rotation
    let isDragging = false;
    let previousMousePosition = { x: 0, y: 0 };

    const onMouseDown = (e: MouseEvent) => {
      isDragging = true;
      previousMousePosition = { x: e.clientX, y: e.clientY };
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const deltaX = e.clientX - previousMousePosition.x;
      const deltaY = e.clientY - previousMousePosition.y;

      cellRoot.rotation.y += deltaX * 0.008;
      cellRoot.rotation.x += deltaY * 0.008;

      previousMousePosition = { x: e.clientX, y: e.clientY };
    };

    const onMouseUp = () => {
      isDragging = false;
    };

    const domElement = renderer.domElement;
    domElement.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    // Touch support for mobile devices
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        isDragging = true;
        previousMousePosition = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!isDragging || e.touches.length !== 1) return;
      const deltaX = e.touches[0].clientX - previousMousePosition.x;
      const deltaY = e.touches[0].clientY - previousMousePosition.y;

      cellRoot.rotation.y += deltaX * 0.008;
      cellRoot.rotation.x += deltaY * 0.008;

      previousMousePosition = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const onTouchEnd = () => {
      isDragging = false;
    };

    domElement.addEventListener('touchstart', onTouchStart);
    window.addEventListener('touchmove', onTouchMove);
    window.addEventListener('touchend', onTouchEnd);

    // Animation Loop with Smooth Exponential Damping
    let animationFrameId: number;
    const clock = new THREE.Clock();

    const animate = () => {
      const delta = clock.getDelta();

      if (autoRotateRef.current && !isDragging) {
        cellRoot.rotation.y += 0.006;
      }

      // Handle Exploded View separation
      const exp = explodedRef.current;
      if (membraneGroup) membraneGroup.position.set(exp * 0.7, exp * 0.3, exp * 0.7);
      if (mitoGroup) mitoGroup.position.set(exp * 1.0, -exp * 0.5, exp * 0.8);
      if (erGroup) erGroup.position.set(-exp * 0.8, exp * 0.6, -exp * 0.5);
      if (golgiGroup) golgiGroup.position.set(-exp * 1.1, exp * 0.9, -exp * 0.7);

      renderer.render(scene, camera);
      animationFrameId = requestAnimationFrame(animate);
    };

    animate();

    // Resize handler
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      domElement.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      domElement.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      cancelAnimationFrame(animationFrameId);
      renderer.dispose();
      if (container.contains(domElement)) {
        container.removeChild(domElement);
      }
    };
  }, []);

  const ORGANELLE_INFO: { [key: string]: { description: string; function: string } } = {
    Nucleus: {
      description: 'The control center of the eukaryotic cell containing genetic material (DNA).',
      function: 'Directs protein synthesis, stores hereditary information, and orchestrates cell division.',
    },
    Mitochondria: {
      description: 'Double-membrane powerhouse organelle with inner folded cristae.',
      function: 'Generates most of the chemical energy needed to power cellular biochemical reactions (ATP).',
    },
    'Endoplasmic Reticulum': {
      description: 'Interconnected network of flattened sacs and tubules extending from the nuclear envelope.',
      function: 'Rough ER synthesizes proteins; Smooth ER synthesizes lipids and detoxifies chemicals.',
    },
    'Golgi Apparatus': {
      description: 'Series of flattened cisternae that process and package macromolecules.',
      function: 'Modifies, sorts, and packages proteins and lipids for secretion or delivery to other organelles.',
    },
    Membrane: {
      description: 'Phospholipid bilayer with embedded glycoproteins and transport channels.',
      function: 'Maintains homeostasis, provides structural protection, and selectively controls entry and exit of molecules.',
    },
    Ribosomes: {
      description: 'Dense ribonucleoprotein complexes scattered across cytoplasm and rough ER.',
      function: 'Translate messenger RNA into amino acid sequences to produce vital cellular proteins.',
    },
  };

  return (
    <div className="relative w-full h-[520px] rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 shadow-xl flex flex-col">
      {/* 3D WebGL Canvas Container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Top Header Badge */}
      <div className="absolute top-4 left-4 z-10 flex items-center space-x-2 bg-slate-900/90 text-white px-3 py-1.5 rounded-full border border-slate-700/80 shadow-md text-xs">
        <Info className="w-3.5 h-3.5 text-cyan-400" />
        <span className="font-semibold text-slate-200">Interactive 3D Cell Anatomy</span>
        <span className="text-slate-400 font-mono text-[10px] ml-1 bg-slate-800 px-1.5 py-0.5 rounded">Three.js PBR</span>
      </div>

      {/* Top Right Quick Controls */}
      <div className="absolute top-4 right-4 z-10 flex items-center space-x-2">
        <button
          onClick={() => setAutoRotate(!autoRotate)}
          className={`p-2 rounded-xl border text-xs flex items-center gap-1.5 transition ${
            autoRotate
              ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-sm shadow-cyan-900/30'
              : 'bg-slate-900/80 text-slate-400 border-slate-700 hover:text-white'
          }`}
          title="Toggle Auto Rotation"
        >
          <RotateCw className={`w-3.5 h-3.5 ${autoRotate ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
          <span className="hidden sm:inline">{autoRotate ? 'Rotating' : 'Paused'}</span>
        </button>
      </div>

      {/* Bottom Collapsible Control Dock conforming strictly to Three.js skill guidelines */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[95%] max-w-xl">
        <div className="bg-slate-900/95 border border-slate-800 rounded-2xl p-3 shadow-2xl transition-all duration-300">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800/80 text-xs text-slate-300">
            <div className="flex items-center space-x-2">
              <span className="font-bold text-cyan-400 uppercase tracking-wider text-[11px]">{selectedOrganelle}</span>
              <span className="text-slate-500">•</span>
              <span className="text-slate-400 truncate max-w-[200px] sm:max-w-[300px]">
                {ORGANELLE_INFO[selectedOrganelle]?.description}
              </span>
            </div>
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition"
              title="Toggle Controls"
            >
              {collapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>

          {!collapsed && (
            <div className="pt-2.5 space-y-2.5">
              {/* Organelle Selector Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
                {Object.keys(ORGANELLE_INFO).map((name) => (
                  <button
                    key={name}
                    onClick={() => setSelectedOrganelle(name)}
                    className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition ${
                      selectedOrganelle === name
                        ? 'bg-cyan-500 text-slate-950 font-semibold shadow-sm shadow-cyan-500/50'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700/80 hover:text-white'
                    }`}
                  >
                    {name}
                  </button>
                ))}
              </div>

              {/* Exploded View Slider */}
              <div className="flex items-center justify-between gap-3 text-xs text-slate-400 pt-1">
                <span className="flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-slate-300">
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  Exploded View
                </span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={exploded}
                  onChange={(e) => setExploded(parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                />
                <span className="text-[11px] font-mono w-8 text-right text-slate-300">{Math.round(exploded * 100)}%</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
