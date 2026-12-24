import { useEffect, useRef, useState } from 'react';
import {
  BufferAttribute, CanvasTexture, Color, DirectionalLight, ExtrudeGeometry, Group, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, Raycaster, Scene,
  Shape, Sprite, SpriteMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CONTRIBUTION_COLORS, type ContributionDay } from '../../lib/githubActivity';
import type { Theme } from '../../contexts/themeContextValue';

// A year of contributions as a 3D city: one bar per day, weeks along x, weekdays along z.
// Loaded lazily (three.js is large) and only once the visitor opens the activity view.

const SLAB_COLOR: Record<Theme, string> = { dark: '#0f1626', light: '#f1f5f9' };
const LABEL_COLOR: Record<Theme, string> = { dark: '#94a3b8', light: '#475569' };

const GROW_SECONDS = 1.4;
const MAX_HEIGHT = 10;
const TILE_HEIGHT = 0.18; // a day without contributions
const VIEW_DIRECTION = new Vector3(-0.3, 0.6, 0.85).normalize();
const NARROW_PX = 640;
const NARROW_WEEKS = 26;

const parseDay = (date: string) => new Date(`${date}T00:00:00`);
const formatDay = (date: string) =>
  parseDay(date).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// An upright block with rounded corners, standing on y = 0 and 1 tall, so an instance can be
// stretched to any height without distorting its corners.
function roundedBlock(width: number, depth: number, radius: number) {
  const x = width / 2;
  const y = depth / 2;
  const shape = new Shape();
  shape.moveTo(-x + radius, -y);
  shape.lineTo(x - radius, -y);
  shape.quadraticCurveTo(x, -y, x, -y + radius);
  shape.lineTo(x, y - radius);
  shape.quadraticCurveTo(x, y, x - radius, y);
  shape.lineTo(-x + radius, y);
  shape.quadraticCurveTo(-x, y, -x, y - radius);
  shape.lineTo(-x, -y + radius);
  shape.quadraticCurveTo(-x, -y, -x + radius, -y);
  return new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 4 }).rotateX(-Math.PI / 2);
}

function monthLabel(text: string, color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    context.font = '600 36px "JetBrains Mono", monospace';
    context.fillStyle = color;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 64, 32);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map, transparent: true, depthWrite: false }));
  sprite.scale.set(4, 2, 1);
  return sprite;
}

export default function ContributionSkyline({ days, theme }: { days: ContributionDay[]; theme: Theme }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<ContributionDay | null>(null);
  const [failure, setFailure] = useState<unknown>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true });
    } catch (error) {
      // Reported from a microtask so the effect itself doesn't set state.
      queueMicrotask(() => setFailure(error ?? new Error('WebGL is unavailable')));
      return;
    }
    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(canvas);

    // Phones get the last half year, so the bars stay big enough to read and tap.
    const shown = host.clientWidth < NARROW_PX ? days.slice(-NARROW_WEEKS * 7) : days;
    const firstWeekday = parseDay(shown[0].date).getDay();
    const cells = shown.map((day, i) => ({
      day,
      week: Math.floor((i + firstWeekday) / 7),
      weekday: (i + firstWeekday) % 7,
    }));
    const weeks = cells[cells.length - 1].week + 1;
    const busiest = Math.max(1, ...shown.map((day) => day.count));
    // Square root: one huge day shouldn't flatten all the others.
    const heights = shown.map(({ count }) => count > 0 ? 0.5 + Math.sqrt(count / busiest) * MAX_HEIGHT : TILE_HEIGHT);

    const scene = new Scene();
    const city = new Group();
    scene.add(city);
    scene.add(new HemisphereLight('#ffffff', theme === 'dark' ? '#1e293b' : '#cbd5e1', 1.7));
    const sun = new DirectionalLight('#ffffff', 2.4);
    sun.position.set(-18, 34, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 1024);
    sun.shadow.normalBias = 0.05;
    Object.assign(sun.shadow.camera, { left: -weeks / 2 - 4, right: weeks / 2 + 4, top: 16, bottom: -16, near: 1, far: 100 });
    scene.add(sun);

    const geometry = roundedBlock(0.84, 0.84, 0.16);
    // Shade each bar from dark at the foot to full colour at the top.
    const positions = geometry.getAttribute('position');
    const shades = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) shades.fill(positions.getY(i) > 0.5 ? 1 : 0.42, i * 3, i * 3 + 3);
    geometry.setAttribute('color', new BufferAttribute(shades, 3));
    const material = new MeshStandardMaterial({ roughness: 0.55, vertexColors: true });
    const bars = new InstancedMesh(geometry, material, cells.length);
    bars.castShadow = true;
    bars.receiveShadow = true;

    const slabGeometry = roundedBlock(weeks + 1.2, 8.2, 0.7);
    const slabMaterial = new MeshStandardMaterial({ color: SLAB_COLOR[theme], roughness: 0.8 });
    const slab = new Mesh(slabGeometry, slabMaterial);
    slab.scale.y = 0.7;
    slab.position.y = -0.7;
    slab.receiveShadow = true;
    city.add(slab);

    const palette = CONTRIBUTION_COLORS[theme].map((hex) => new Color(hex));
    cells.forEach(({ day }, i) => bars.setColorAt(i, palette[day.level]));
    city.add(bars);

    const labels: Sprite[] = [];
    let labelledWeek = -4;
    cells.forEach(({ day, week }) => {
      if (Number(day.date.slice(8)) > 7 || week - labelledWeek < 4) return;
      labelledWeek = week;
      const label = monthLabel(parseDay(day.date).toLocaleDateString('en', { month: 'short' }), LABEL_COLOR[theme]);
      label.position.set(week - weeks / 2 + 1, -0.3, 5.6);
      labels.push(label);
      city.add(label);
    });

    const matrix = new Matrix4();
    const growTo = (progress: number) => {
      cells.forEach(({ week, weekday }, i) => {
        // The wave runs from the oldest week to today.
        const local = Math.min(1, Math.max(0, progress * 1.6 - (week / weeks) * 0.6));
        const eased = 1 - (1 - local) ** 3;
        matrix.makeScale(1, Math.max(0.02, heights[i] * eased), 1);
        matrix.setPosition(week - (weeks - 1) / 2, 0, weekday - 3);
        bars.setMatrixAt(i, matrix);
      });
      bars.instanceMatrix.needsUpdate = true;
      bars.computeBoundingSphere(); // raycasting relies on it
    };

    const camera = new PerspectiveCamera(30, 1, 0.1, 500);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.enableZoom = false; // the wheel keeps scrolling the page
    controls.minPolarAngle = Math.PI * 0.15;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.target.set(0, 1.6, 0);
    // OrbitControls claims every touch; give vertical swipes back to the page.
    canvas.style.touchAction = 'pan-y';

    const corners = [-1, 1].flatMap((side) => [
      new Vector3(side * (weeks / 2 + 0.6), -0.7, 6.2),
      new Vector3(side * (weeks / 2 + 0.6), -0.7, -4.1),
      new Vector3(side * (weeks / 2 + 0.6), MAX_HEIGHT * 0.8, 0),
    ]);
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = host;
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      // First run: look down from the front left. Later ones keep the visitor's angle.
      const direction = camera.position.lengthSq() === 0
        ? VIEW_DIRECTION.clone()
        : camera.position.clone().sub(controls.target).normalize();
      // Step back until every corner of the city fits, so it fills the panel at any shape.
      let distance = 16;
      const fits = () => {
        camera.position.copy(direction).multiplyScalar(distance).add(controls.target);
        camera.lookAt(controls.target);
        camera.updateMatrixWorld();
        return corners.every((corner) => {
          const { x, y } = corner.clone().project(camera);
          return Math.abs(x) < 0.96 && Math.abs(y) < 0.86;
        });
      };
      while (!fits() && distance < 300) distance += 1;
      controls.update();
    };
    resize();

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let touched = false;
    controls.addEventListener('start', () => { touched = true; });

    const raycaster = new Raycaster();
    const pointer = new Vector2();
    let pointerInside = false;
    let hoveredIndex = -1;
    const onPointer = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1);
      pointerInside = true;
    };
    const onLeave = () => { pointerInside = false; };
    canvas.addEventListener('pointermove', onPointer);
    canvas.addEventListener('pointerdown', onPointer);
    canvas.addEventListener('pointerleave', onLeave);

    const highlight = new Color(theme === 'dark' ? '#ffffff' : '#0f172a');
    const updateHover = () => {
      let index = -1;
      if (pointerInside) {
        raycaster.setFromCamera(pointer, camera);
        index = raycaster.intersectObject(bars)[0]?.instanceId ?? -1;
      }
      if (index === hoveredIndex) return;
      if (hoveredIndex >= 0) bars.setColorAt(hoveredIndex, palette[cells[hoveredIndex].day.level]);
      if (index >= 0) bars.setColorAt(index, highlight);
      if (bars.instanceColor) bars.instanceColor.needsUpdate = true;
      hoveredIndex = index;
      setHovered(index >= 0 ? cells[index].day : null);
    };

    let grown = reducedMotion ? 1 : 0;
    let swayTime = 0;
    let last: number | null = null;
    growTo(grown);
    const frame = (time: number) => {
      const delta = last === null ? 0 : Math.min(0.1, (time - last) / 1000);
      last = time;
      if (grown < 1) {
        grown = Math.min(1, grown + delta / GROW_SECONDS);
        growTo(grown);
      }
      // A slow sway shows the depth until the visitor takes over.
      if (!reducedMotion && !touched && !pointerInside) {
        swayTime += delta;
        city.rotation.y = Math.sin(swayTime * 0.35) * 0.1;
      }
      controls.update();
      updateHover();
      renderer.render(scene, camera);
    };

    // Render only while on screen.
    const visibility = new IntersectionObserver(([entry]) => {
      last = null;
      renderer.setAnimationLoop(entry.isIntersecting ? frame : null);
    });
    visibility.observe(host);
    const sizing = new ResizeObserver(resize);
    sizing.observe(host);

    return () => {
      visibility.disconnect();
      sizing.disconnect();
      renderer.setAnimationLoop(null);
      canvas.removeEventListener('pointermove', onPointer);
      canvas.removeEventListener('pointerdown', onPointer);
      canvas.removeEventListener('pointerleave', onLeave);
      controls.dispose();
      labels.forEach(({ material: labelMaterial }) => { labelMaterial.map?.dispose(); labelMaterial.dispose(); });
      bars.dispose();
      geometry.dispose();
      slabGeometry.dispose();
      slabMaterial.dispose();
      sun.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // browsers cap live WebGL contexts, and the robot needs one
      canvas.remove();
    };
  }, [days, theme]);

  // GitHubActivity's error boundary swaps in the flat calendar.
  if (failure) throw failure;

  return (
    <div className="relative h-full w-full">
      <div ref={hostRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
      <p className="pointer-events-none absolute inset-x-0 top-3 text-center font-mono text-xs text-slate-600 dark:text-slate-300">
        {hovered
          ? `${hovered.count} ${hovered.count === 1 ? 'contribution' : 'contributions'} · ${formatDay(hovered.date)}`
          : 'Drag to rotate · point at a bar for its day'}
      </p>
    </div>
  );
}
