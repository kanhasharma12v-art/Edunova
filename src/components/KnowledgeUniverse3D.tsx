import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sparkles, RotateCw, ZoomIn, Info, Eye, ChevronRight, Compass } from 'lucide-react';

interface KnowledgeUniverse3DProps {
  onSelectNode?: (nodeKey: string) => void;
  className?: string;
}

export interface NodeData {
  id: string;
  name: string;
  category: string;
  color: number;
  secondaryColor: number;
  orbitRadius: number;
  orbitSpeed: number;
  orbitInclination: number;
  description: string;
  targetTab?: 'home' | 'learn' | 'doubts' | 'ai' | 'profile';
  subjectId?: string;
}

export const UNIVERSE_NODES: NodeData[] = [
  {
    id: 'physics',
    name: 'Physics',
    category: 'STEM Core',
    color: 0x3b82f6, // Blue
    secondaryColor: 0x93c5fd,
    orbitRadius: 2.8,
    orbitSpeed: 0.35,
    orbitInclination: 0.25,
    description: 'Physics curriculum resources, notes & formulas',
    targetTab: 'learn',
    subjectId: 'physics',
  },
  {
    id: 'chemistry',
    name: 'Chemistry',
    category: 'STEM Core',
    color: 0x10b981, // Emerald
    secondaryColor: 0x6ee7b7,
    orbitRadius: 3.6,
    orbitSpeed: -0.28,
    orbitInclination: -0.35,
    description: 'Chemistry curriculum resources & notes',
    targetTab: 'learn',
    subjectId: 'chemistry',
  },
  {
    id: 'biology',
    name: 'Biology',
    category: 'Bioscience',
    color: 0xf43f5e, // Rose
    secondaryColor: 0xfca5a5,
    orbitRadius: 4.4,
    orbitSpeed: 0.22,
    orbitInclination: 0.45,
    description: 'Biology curriculum resources & study materials',
    targetTab: 'learn',
    subjectId: 'biology',
  },
  {
    id: 'mathematics',
    name: 'Mathematics',
    category: 'Quantitative',
    color: 0xf59e0b, // Amber
    secondaryColor: 0xfcd34d,
    orbitRadius: 5.1,
    orbitSpeed: -0.18,
    orbitInclination: -0.2,
    description: 'Mathematics curriculum resources & exercises',
    targetTab: 'learn',
    subjectId: 'mathematics',
  },
  {
    id: 'ai-tutor',
    name: 'AI Tutor',
    category: 'Intelligence',
    color: 0x8b5cf6, // Violet
    secondaryColor: 0xc4b5fd,
    orbitRadius: 2.2,
    orbitSpeed: 0.5,
    orbitInclination: -0.5,
    description: '24/7 Socratic reasoning, flashcards & quiz generation',
    targetTab: 'ai',
  },
  {
    id: 'doubts',
    name: 'Doubt Network',
    category: 'Teacher Solutions',
    color: 0x06b6d4, // Cyan
    secondaryColor: 0x67e8f9,
    orbitRadius: 3.2,
    orbitSpeed: -0.4,
    orbitInclination: 0.6,
    description: 'Student academic questions & teacher verified solutions',
    targetTab: 'doubts',
  },
];

export const KnowledgeUniverse3D: React.FC<KnowledgeUniverse3DProps> = ({
  onSelectNode,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [hoveredNode, setHoveredNode] = useState<NodeData | null>(null);
  const [selectedNode, setSelectedNode] = useState<NodeData>(UNIVERSE_NODES[0]);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);

  // References for animation state
  const autoRotateRef = useRef<boolean>(true);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Detect software WebGL per Three.js skill guidelines
    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 420;

    // 2. Scene setup with horizon-matched fog
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070d19); // Midnight deep slate
    scene.fog = new THREE.FogExp2(0x070d19, 0.045);

    // 3. Camera
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 4.2, 9.5);
    camera.lookAt(0, 0, 0);

    // 4. Renderer with ACESFilmicToneMapping and SRGBColorSpace
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // 5. Studio Environment map via RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 6. Balanced PBR Studio Lighting
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.8);
    keyLight.position.set(6, 9, 5);
    keyLight.castShadow = !isSoftwareGl;
    if (keyLight.shadow) {
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0x60a5fa, 0x070d19, 1.4);
    hemiLight.position.set(0, 10, 0);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.6);
    rimLight.position.set(-6, -2, -5);
    scene.add(rimLight);

    // Ground Contact Shadow plane
    const shadowGeo = new THREE.PlaneGeometry(14, 14);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sCtx = shadowCanvas.getContext('2d')!;
    const gradient = sCtx.createRadialGradient(64, 64, 10, 64, 64, 60);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.7)');
    gradient.addColorStop(0.5, 'rgba(0, 0, 0, 0.25)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    sCtx.fillStyle = gradient;
    sCtx.fillRect(0, 0, 128, 128);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.6,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -2.8;
    scene.add(shadowPlane);

    // Universe root container
    const universeRoot = new THREE.Group();
    scene.add(universeRoot);

    // -------------------------------------------------------------------------
    // 7. Central Core Learning Reactor (Composite 5-part Group)
    // -------------------------------------------------------------------------
    const coreGroup = new THREE.Group();
    universeRoot.add(coreGroup);

    // Central faceted crystal
    const coreGeo = new THREE.IcosahedronGeometry(1.1, 1);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x6366f1, // Indigo
      roughness: 0.15,
      metalness: 0.85,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreGroup.add(coreMesh);

    // Inner glowing sphere
    const innerGeo = new THREE.SphereGeometry(0.7, 16, 16);
    const innerMat = new THREE.MeshStandardMaterial({
      color: 0xa5b4fc,
      emissive: 0x4f46e5,
      emissiveIntensity: 0.6,
      roughness: 0.3,
    });
    const innerMesh = new THREE.Mesh(innerGeo, innerMat);
    coreGroup.add(innerMesh);

    // Dual gyro-stabilized orbital rings
    const ringMat1 = new THREE.MeshStandardMaterial({
      color: 0x818cf8,
      metalness: 0.9,
      roughness: 0.2,
    });
    const ringGeo1 = new THREE.TorusGeometry(1.48, 0.03, 12, 48);
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI / 3;
    coreGroup.add(ring1);

    const ringMat2 = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.8,
      roughness: 0.3,
    });
    const ringGeo2 = new THREE.TorusGeometry(1.68, 0.025, 12, 48);
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.x = -Math.PI / 4;
    ring2.rotation.y = Math.PI / 6;
    coreGroup.add(ring2);

    // -------------------------------------------------------------------------
    // 8. Orbiting Educational Nodes with Domain Procedural Assemblies
    // -------------------------------------------------------------------------
    const nodeMeshes: { mesh: THREE.Object3D; data: NodeData }[] = [];
    const orbitTracksGroup = new THREE.Group();
    universeRoot.add(orbitTracksGroup);

    // Build orbit guide rings
    UNIVERSE_NODES.forEach((node) => {
      const trackGeo = new THREE.RingGeometry(node.orbitRadius - 0.015, node.orbitRadius + 0.015, 64);
      const trackMat = new THREE.MeshBasicMaterial({
        color: node.color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.18,
      });
      const track = new THREE.Mesh(trackGeo, trackMat);
      track.rotation.x = Math.PI / 2 + node.orbitInclination;
      orbitTracksGroup.add(track);
    });

    // Satellites
    const satelliteGroups: { group: THREE.Group; data: NodeData; angle: number }[] = [];

    UNIVERSE_NODES.forEach((node, index) => {
      const satGroup = new THREE.Group();
      universeRoot.add(satGroup);

      if (node.id === 'physics') {
        // Physics Atom: Nucleus + 2 electron orbit rings
        const nucGeo = new THREE.SphereGeometry(0.24, 16, 16);
        const nucMat = new THREE.MeshStandardMaterial({
          color: node.color,
          metalness: 0.7,
          roughness: 0.2,
          emissive: 0x1d4ed8,
          emissiveIntensity: 0.3,
        });
        satGroup.add(new THREE.Mesh(nucGeo, nucMat));

        const electronRingGeo = new THREE.TorusGeometry(0.42, 0.02, 8, 24);
        const ringMat = new THREE.MeshBasicMaterial({ color: node.secondaryColor });
        const er1 = new THREE.Mesh(electronRingGeo, ringMat);
        er1.rotation.x = Math.PI / 3;
        satGroup.add(er1);
        const er2 = new THREE.Mesh(electronRingGeo, ringMat);
        er2.rotation.y = Math.PI / 3;
        satGroup.add(er2);
      } else if (node.id === 'chemistry') {
        // Chemistry Molecule: Central atom + 3 bonded valence spheres
        const centerGeo = new THREE.SphereGeometry(0.22, 16, 16);
        const centerMat = new THREE.MeshStandardMaterial({
          color: node.color,
          metalness: 0.4,
          roughness: 0.2,
        });
        satGroup.add(new THREE.Mesh(centerGeo, centerMat));

        for (let b = 0; b < 3; b++) {
          const angle = (b * Math.PI * 2) / 3;
          const bondGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.35, 8);
          const bondMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.5 });
          const bond = new THREE.Mesh(bondGeo, bondMat);
          bond.position.set(Math.cos(angle) * 0.22, Math.sin(angle) * 0.22, 0);
          bond.rotation.z = angle - Math.PI / 2;
          satGroup.add(bond);

          const subAtom = new THREE.Mesh(
            new THREE.SphereGeometry(0.12, 12, 12),
            new THREE.MeshStandardMaterial({ color: node.secondaryColor, roughness: 0.3 })
          );
          subAtom.position.set(Math.cos(angle) * 0.42, Math.sin(angle) * 0.42, 0);
          satGroup.add(subAtom);
        }
      } else if (node.id === 'biology') {
        // Biology Organelle: Capsule + mitochondria cristae
        const capGeo = new THREE.CapsuleGeometry(0.18, 0.38, 8, 16);
        const capMat = new THREE.MeshStandardMaterial({
          color: node.color,
          roughness: 0.3,
          metalness: 0.2,
        });
        satGroup.add(new THREE.Mesh(capGeo, capMat));

        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.32, 0.025, 8, 24),
          new THREE.MeshStandardMaterial({ color: node.secondaryColor, metalness: 0.6 })
        );
        ring.rotation.x = Math.PI / 2;
        satGroup.add(ring);
      } else if (node.id === 'mathematics') {
        // Mathematics: Octahedron + coordinate axes
        const octGeo = new THREE.OctahedronGeometry(0.28, 0);
        const octMat = new THREE.MeshStandardMaterial({
          color: node.color,
          metalness: 0.6,
          roughness: 0.2,
        });
        satGroup.add(new THREE.Mesh(octGeo, octMat));

        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(0.5, 0.5, 0.5),
          new THREE.MeshBasicMaterial({ color: node.secondaryColor, wireframe: true })
        );
        satGroup.add(frame);
      } else if (node.id === 'ai-tutor') {
        // AI Tutor: Neural geodesic node
        const aiGeo = new THREE.DodecahedronGeometry(0.26, 0);
        const aiMat = new THREE.MeshPhysicalMaterial({
          color: node.color,
          roughness: 0.1,
          metalness: 0.9,
          emissive: 0x7c3aed,
          emissiveIntensity: 0.4,
        });
        satGroup.add(new THREE.Mesh(aiGeo, aiMat));

        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(0.38, 0.02, 8, 24),
          new THREE.MeshBasicMaterial({ color: node.secondaryColor })
        );
        halo.rotation.y = Math.PI / 4;
        satGroup.add(halo);
      } else {
        // Doubts: Beacon diamond
        const diaGeo = new THREE.OctahedronGeometry(0.25, 1);
        const diaMat = new THREE.MeshStandardMaterial({
          color: node.color,
          roughness: 0.2,
          metalness: 0.7,
        });
        satGroup.add(new THREE.Mesh(diaGeo, diaMat));
      }

      // Invisible larger collision sphere for effortless mobile & mouse raycasting
      const hitGeo = new THREE.SphereGeometry(0.55, 8, 8);
      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      satGroup.add(hitMesh);

      nodeMeshes.push({ mesh: hitMesh, data: node });
      satelliteGroups.push({
        group: satGroup,
        data: node,
        angle: (index * Math.PI * 2) / UNIVERSE_NODES.length,
      });
    });

    // -------------------------------------------------------------------------
    // 9. Floating Ambient Space Particles (InstancedMesh)
    // -------------------------------------------------------------------------
    const particleCount = 85;
    const particleGeo = new THREE.SphereGeometry(0.03, 6, 6);
    const particleMat = new THREE.MeshBasicMaterial({
      color: 0xa5b4fc,
      transparent: true,
      opacity: 0.45,
    });
    const instancedParticles = new THREE.InstancedMesh(particleGeo, particleMat, particleCount);
    const dummy = new THREE.Object3D();

    for (let p = 0; p < particleCount; p++) {
      const radius = 2.5 + Math.random() * 5.8;
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * Math.PI * 0.8;
      dummy.position.set(
        radius * Math.cos(phi) * Math.sin(theta),
        radius * Math.sin(phi),
        radius * Math.cos(phi) * Math.cos(theta)
      );
      const scale = 0.5 + Math.random() * 1.2;
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      instancedParticles.setMatrixAt(p, dummy.matrix);
    }
    instancedParticles.instanceMatrix.needsUpdate = true;
    instancedParticles.computeBoundingSphere();
    universeRoot.add(instancedParticles);

    // -------------------------------------------------------------------------
    // 10. Mouse / Touch Parallax & Raycasting
    // -------------------------------------------------------------------------
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2(-100, -100);
    let targetRotationX = 0;
    let targetRotationY = 0;
    let isInteracting = false;
    let previousCoord = { x: 0, y: 0 };

    const updateMousePos = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (e: PointerEvent) => {
      updateMousePos(e.clientX, e.clientY);
      if (isInteracting) {
        const deltaX = e.clientX - previousCoord.x;
        const deltaY = e.clientY - previousCoord.y;
        targetRotationY += deltaX * 0.005;
        targetRotationX += deltaY * 0.005;
        previousCoord = { x: e.clientX, y: e.clientY };
      } else {
        targetRotationY = mouse.x * 0.25;
        targetRotationX = -mouse.y * 0.2;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      isInteracting = true;
      previousCoord = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = () => {
      isInteracting = false;
      raycaster.setFromCamera(mouse, camera);
      const hitCandidates = nodeMeshes.map((n) => n.mesh);
      const intersects = raycaster.intersectObjects(hitCandidates, false);

      if (intersects.length > 0) {
        const hit = nodeMeshes.find((n) => n.mesh === intersects[0].object);
        if (hit) {
          setSelectedNode(hit.data);
          if (onSelectNode) {
            onSelectNode(hit.data.id);
          }
        }
      }
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);

    // -------------------------------------------------------------------------
    // 11. Animation Loop with Smooth Exponential Damping
    // -------------------------------------------------------------------------
    let animationFrameId: number;
    const clock = new THREE.Clock();

    const animate = () => {
      const delta = clock.getDelta();
      const elapsedTime = clock.getElapsedTime();

      // Smooth camera / universe rotation damping
      universeRoot.rotation.y = THREE.MathUtils.damp(
        universeRoot.rotation.y,
        targetRotationY + (autoRotateRef.current ? elapsedTime * 0.12 : 0),
        4.0,
        delta
      );
      universeRoot.rotation.x = THREE.MathUtils.damp(universeRoot.rotation.x, targetRotationX, 4.0, delta);

      // Rotate core knowledge reactor
      coreMesh.rotation.y += 0.012;
      coreMesh.rotation.x += 0.008;
      ring1.rotation.z += 0.015;
      ring2.rotation.z -= 0.012;

      // Update orbiting positions
      satelliteGroups.forEach((sat) => {
        sat.angle += sat.data.orbitSpeed * delta * 0.8;
        const rad = sat.data.orbitRadius;
        const inc = sat.data.orbitInclination;

        const x = Math.cos(sat.angle) * rad;
        const z = Math.sin(sat.angle) * rad;
        const y = Math.sin(sat.angle) * Math.sin(inc) * (rad * 0.4);

        sat.group.position.set(x, y, z);
        sat.group.rotation.y += 0.02;
        sat.group.rotation.x += 0.01;
      });

      // Raycasting for hover highlights
      raycaster.setFromCamera(mouse, camera);
      const hitCandidates = nodeMeshes.map((n) => n.mesh);
      const intersects = raycaster.intersectObjects(hitCandidates, false);

      if (intersects.length > 0) {
        const found = nodeMeshes.find((n) => n.mesh === intersects[0].object);
        if (found) {
          setHoveredNode(found.data);
          dom.style.cursor = 'pointer';
        }
      } else {
        setHoveredNode(null);
        dom.style.cursor = 'grab';
      }

      renderer.render(scene, camera);
      animationFrameId = requestAnimationFrame(animate);
    };

    animate();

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
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      cancelAnimationFrame(animationFrameId);
      renderer.dispose();
      if (container.contains(dom)) {
        container.removeChild(dom);
      }
    };
  }, []);

  return (
    <div
      className={`relative w-full h-[380px] sm:h-[440px] rounded-3xl overflow-hidden bg-slate-950 border border-slate-800 shadow-2xl flex flex-col ${className}`}
    >
      {/* 3D Canvas Viewport */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Top Left Knowledge Universe Spec Badge */}
      <div className="absolute top-4 left-4 z-10 flex items-center space-x-2 bg-slate-900/90 text-white px-3.5 py-1.5 rounded-2xl border border-slate-700/80 shadow-lg text-xs backdrop-blur-md">
        <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
        <span className="font-extrabold text-slate-100">EduNova Knowledge Universe</span>
        <span className="text-slate-400 font-mono text-[10px] bg-slate-800 px-1.5 py-0.5 rounded">3D PBR</span>
      </div>

      {/* Top Right Auto Orbit Rotation Control */}
      <div className="absolute top-4 right-4 z-10 flex items-center space-x-2">
        <button
          onClick={() => setAutoRotate(!autoRotate)}
          className={`p-2 rounded-xl border text-xs flex items-center gap-1.5 transition ${
            autoRotate
              ? 'bg-indigo-600/30 text-indigo-300 border-indigo-500/40 shadow-sm'
              : 'bg-slate-900/90 text-slate-400 border-slate-700 hover:text-white'
          }`}
          title="Toggle Auto Orbit Rotation"
        >
          <RotateCw className={`w-3.5 h-3.5 ${autoRotate ? 'animate-spin' : ''}`} style={{ animationDuration: '8s' }} />
          <span className="text-[11px] font-semibold hidden sm:inline">{autoRotate ? 'Orbiting' : 'Paused'}</span>
        </button>
      </div>

      {/* Hovered / Active Node Callout Card */}
      {hoveredNode && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 pointer-events-none bg-slate-900/95 border border-indigo-500/40 px-4 py-2 rounded-2xl text-center shadow-2xl backdrop-blur-md animate-in fade-in">
          <p className="text-xs font-bold text-white flex items-center justify-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: `#${hoveredNode.color.toString(16).padStart(6, '0')}` }}
            />
            <span>{hoveredNode.name}</span>
            <span className="text-[10px] text-slate-400 font-normal">({hoveredNode.category})</span>
          </p>
          <p className="text-[10px] text-indigo-200 mt-0.5 max-w-xs truncate">{hoveredNode.description}</p>
        </div>
      )}

      {/* Bottom Compact Collapsible Dock conforming strictly to Three.js guidelines */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[94%] max-w-2xl">
        <div className="bg-slate-900/95 border border-slate-800 rounded-2xl p-3 shadow-2xl backdrop-blur-md transition-all">
          <div className="flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center space-x-2 min-w-0">
              <span className="font-bold text-indigo-400 text-[11px] uppercase tracking-wider shrink-0">
                {selectedNode.name}
              </span>
              <span className="text-slate-600 hidden sm:inline">|</span>
              <p className="text-slate-300 text-[11px] truncate hidden sm:block">{selectedNode.description}</p>
            </div>
            <button
              onClick={() => {
                if (onSelectNode) onSelectNode(selectedNode.id);
              }}
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs flex items-center gap-1 shadow shrink-0 transition"
            >
              <span>Explore {selectedNode.name}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Subject Pills Row */}
          <div className="flex items-center gap-1.5 mt-2.5 overflow-x-auto pb-0.5 scrollbar-none">
            {UNIVERSE_NODES.map((node) => {
              const isCurrent = selectedNode.id === node.id;
              return (
                <button
                  key={node.id}
                  onClick={() => {
                    setSelectedNode(node);
                    if (onSelectNode) onSelectNode(node.id);
                  }}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold whitespace-nowrap transition flex items-center gap-1.5 ${
                    isCurrent
                      ? 'bg-white text-slate-950 font-bold shadow-sm'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white'
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: `#${node.color.toString(16).padStart(6, '0')}` }}
                  />
                  <span>{node.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
