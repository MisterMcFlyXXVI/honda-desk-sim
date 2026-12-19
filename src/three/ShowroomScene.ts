import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { PaintOption, Vehicle } from '../data/catalog';
import { carFileFor, togglesFor, wheelPackFor } from './catalogModel';
import { CAMERA_PRESETS, presetGoal, type CameraGoal, type CameraPresetId, type CarBounds } from './cameraPresets';
import { MAT_GLASS, MOUNTS, PART, applyPaint, getMount, setPart } from './naming';

/**
 * COLOR MANAGEMENT (see CLAUDE.md): working space is linear, output is sRGB.
 * - Colors are given as sRGB hex to THREE.Color (auto-converted). Never convert by hand.
 * - Color textures: texture.colorSpace = SRGBColorSpace. Data textures (normal/rough/metal/AO): leave NoColorSpace.
 * - Tone mapping must preserve base colors: Khronos PBR Neutral only. No ACES / Filmic / AgX.
 * - Baked vertex AO lives in COLOR_0 (1.0 in open areas), never in the material base color.
 */
THREE.ColorManagement.enabled = true;

const MODEL_BASE = `${import.meta.env.BASE_URL}models/`;
/** Last-resort GLB if a mapped model is missing: keeps the turntable populated without console errors. */
const FALLBACK_CAR = 'crv_2027.glb';
/** Reference tire radius the wheel packs are modelled at (see bake_honda_fleet.py R_REF). */
const WHEEL_PACK_RADIUS = 0.36;
const TWEEN_SECONDS = 0.85;

export interface VehicleSelection {
  vehicle: Vehicle;
  paint: PaintOption;
}

interface Tween {
  t: number;
  from: CameraGoal;
  to: CameraGoal;
}

const shortestAngle = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export class ShowroomScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  private readonly controls: OrbitControls;
  private readonly turntable = new THREE.Group();
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<string, Promise<THREE.Object3D>>();
  private readonly ro: ResizeObserver;
  private readonly abort = new AbortController();
  private last = performance.now();
  private disposed = false;

  /** Files listed in public/models/imported.json; empty when the manifest is missing (fallback mapping). */
  private imported: Record<string, unknown> = {};
  private readonly importedReady: Promise<void>;
  private car: THREE.Object3D | null = null;
  private wheels: THREE.Object3D[] = [];
  private bounds: CarBounds | null = null;
  private preset: CameraPresetId = 'hero';
  private tween: Tween | null = null;
  private selection: VehicleSelection | null = null;
  private loadToken = 0;
  private baseY = 0.08;
  private firstFrame = true;

  constructor(private readonly host: HTMLElement) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace; // explicit, even though it is the default
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer = renderer;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';

    const sky = new THREE.Color('#bcd8f0');
    this.scene.background = sky;
    this.scene.fog = new THREE.Fog(sky, 13, 24);

    // Procedural image-based lighting: no HDR asset to download.
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    // Sun
    const sun = new THREE.DirectionalLight('#fff1dc', 3.2);
    sun.position.set(-6, 9, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -6;
    sc.right = 6;
    sc.top = 6;
    sc.bottom = -6;
    sc.near = 1;
    sc.far = 30;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun, new THREE.HemisphereLight('#dcecff', '#7a6f62', 0.5));
    this.scene.add(this.turntable);

    // Smooth orbit: one finger rotates, two fingers pinch-zoom, no pan, never below the floor.
    const c = new OrbitControls(this.camera, renderer.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.09;
    c.enablePan = false;
    c.rotateSpeed = 0.7;
    c.zoomSpeed = 0.8;
    c.maxPolarAngle = Math.PI / 2 - 0.03;
    c.minPolarAngle = 0.35;
    c.autoRotateSpeed = 0.9;
    c.autoRotate = true; // idle showroom spin until the first touch or preset tap
    c.addEventListener('start', () => {
      this.tween = null;
      c.autoRotate = false;
    });
    this.controls = c;
    this.camera.position.set(4, 2, 7);
    c.target.set(0, 0.8, 0);
    c.update();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();

    this.importedReady = this.loadImported();
    void this.buildStage();
    renderer.setAnimationLoop(() => this.frame());
  }

  // ---- public API -----------------------------------------------------------------------------
  /** Load/swap the car, wheels, paint and trim-dependent parts for a catalog vehicle. */
  async setVehicle(sel: VehicleSelection): Promise<void> {
    const prev = this.selection;
    this.selection = sel;
    const token = ++this.loadToken;
    await this.importedReady;
    if (this.disposed || token !== this.loadToken) return;
    const file = carFileFor(sel.vehicle, this.imported);
    if (!file) {
      this.clearCar();
      return;
    }
    const wheelPack = wheelPackFor(sel.vehicle).id;
    let carSrc: THREE.Object3D;
    try {
      carSrc = await this.asset(file);
    } catch {
      // Missing GLB: try the shared fallback mesh, otherwise show the stage alone.
      try {
        carSrc = await this.asset(FALLBACK_CAR);
      } catch {
        if (!this.disposed && token === this.loadToken) this.clearCar();
        return;
      }
    }
    // Imported (Sketchfab) cars have their own baked wheels and no mount nodes: only procedural cars swap packs.
    let wheelSrc: THREE.Object3D | null = null;
    if (getMount(carSrc, 'FL')) {
      try {
        wheelSrc = await this.asset(`${wheelPack}.glb`);
      } catch {
        wheelSrc = null; // keep the car's own wheels rather than failing the whole load
      }
    }
    if (this.disposed || token !== this.loadToken) return; // a newer selection superseded this one

    const swapped = this.car !== carSrc;
    if (swapped) {
      this.clearCar();
      this.car = carSrc;
      this.car.position.y = this.baseY;
      this.turntable.add(this.car);
      this.car.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = o.name !== PART.glass;
          o.receiveShadow = false;
        }
      });
      this.car.traverse((o) => {
        if (o instanceof THREE.Mesh && !Array.isArray(o.material) && o.material.name === MAT_GLASS) {
          o.material.depthWrite = false;
          o.renderOrder = 2;
        }
      });
    }
    if (wheelSrc) this.mountWheels(wheelSrc);
    if (swapped) this.measure();
    applyPaint(this.car!, { hex: sel.paint.hex, metallic: sel.paint.metallic, roughness: sel.paint.roughness });
    const t = togglesFor(sel.vehicle);
    setPart(this.car!, PART.roofRails, t.roof_rails);
    setPart(this.car!, PART.skidGarnish, t.skid_garnish);
    setPart(this.car!, PART.exhaust, t.exhaust);
    if (swapped) this.goTo(this.preset, prev === null);
  }

  /** Paint-only change (no reload). */
  setPaint(paint: PaintOption): void {
    if (this.selection) this.selection = { ...this.selection, paint };
    if (this.car) applyPaint(this.car, { hex: paint.hex, metallic: paint.metallic, roughness: paint.roughness });
  }

  setCameraPreset(id: CameraPresetId): void {
    if (!CAMERA_PRESETS.includes(id)) return;
    this.preset = id;
    this.controls.autoRotate = false;
    this.goTo(id, false);
  }

  // ---- internals ------------------------------------------------------------------------------
  /** Read the imported-model list so Wave 2 GLBs are chosen only when they exist. */
  private async loadImported(): Promise<void> {
    try {
      const res = await fetch(`${MODEL_BASE}imported.json`, { cache: 'no-cache' });
      if (!res.ok) return;
      const data: unknown = await res.json();
      if (data && typeof data === 'object' && !Array.isArray(data)) this.imported = data as Record<string, unknown>;
    } catch {
      // Missing manifest: keep the fallback mapping.
    }
  }

  private asset(file: string): Promise<THREE.Object3D> {
    let p = this.cache.get(file);
    if (!p) {
      p = this.loader.loadAsync(MODEL_BASE + file).then((g) => g.scene);
      // Callers handle the rejection (with a clean fallback); never log console errors for a missing asset.
      p.catch(() => {
        this.cache.delete(file);
      });
      this.cache.set(file, p);
    }
    return p;
  }

  private clearCar(): void {
    for (const w of this.wheels) w.removeFromParent();
    this.wheels = [];
    this.car?.removeFromParent();
    this.car = null;
    this.bounds = null;
  }

  private mountWheels(pack: THREE.Object3D): void {
    if (!this.car) return;
    for (const w of this.wheels) w.removeFromParent();
    this.wheels = [];
    for (const id of MOUNTS) {
      const mount = getMount(this.car, id);
      if (!mount) continue;
      const radius = Number(mount.userData.wheel_radius ?? WHEEL_PACK_RADIUS);
      const wheel = pack.clone(true);
      const s = radius / WHEEL_PACK_RADIUS; // uniform: keeps rim/tire proportions of each pack
      wheel.scale.setScalar(s);
      if (id === 'FR' || id === 'RR') wheel.rotation.y = Math.PI; // packs are modelled for the left (+X) side
      wheel.traverse((o) => {
        if (o instanceof THREE.Mesh) o.castShadow = true;
      });
      mount.add(wheel);
      this.wheels.push(wheel);
    }
  }

  private async buildStage(): Promise<void> {
    try {
      const stage = await this.asset('showroom_stage.glb');
      if (this.disposed) return;
      stage.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.receiveShadow = true;
        if (o.name === 'sun_patches') {
          o.receiveShadow = false;
          o.renderOrder = 1;
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.depthWrite = false;
        }
      });
      this.scene.add(stage);
      const top = stage.getObjectByName('turntable');
      if (top) {
        this.baseY = new THREE.Box3().setFromObject(top).max.y;
        if (this.car) {
          this.car.position.y = this.baseY;
          this.measure();
          this.goTo(this.preset, true);
        }
      }
    } catch {
      // asset() already logged; keep a plain floor so the car is never floating in the void.
      const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.MeshStandardMaterial({ color: '#c9c6c0', roughness: 0.55 }));
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      this.scene.add(floor);
    }
  }

  /** World-space bounds of the car (incl. wheels) as it sits on the turntable. */
  private measure(): void {
    if (!this.car) return;
    this.car.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.car, true);
    this.bounds = { box, size: box.getSize(new THREE.Vector3()) };
  }

  private goTo(id: CameraPresetId, snap: boolean): void {
    if (!this.bounds) return;
    const goal = presetGoal(id, this.bounds, this.camera.fov, this.camera.aspect);
    if (snap) {
      this.applyGoal(goal);
      this.tween = null;
      return;
    }
    const sph = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    this.tween = {
      t: 0,
      from: { target: this.controls.target.clone(), theta: sph.theta, phi: sph.phi, radius: sph.radius },
      to: goal,
    };
  }

  private applyGoal(g: CameraGoal): void {
    this.controls.target.copy(g.target);
    this.camera.position.setFromSpherical(new THREE.Spherical(g.radius, g.phi, g.theta)).add(g.target);
    this.controls.minDistance = g.radius * 0.45;
    this.controls.maxDistance = g.radius * 1.9;
    this.controls.update();
  }

  private resize(): void {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the whole car in frame on narrow portrait canvases by widening vertical FOV.
    this.camera.fov = w / h < 1.2 ? 44 : 36;
    this.camera.updateProjectionMatrix();
    if (this.bounds && !this.tween && !this.controls.autoRotate) this.goTo(this.preset, true);
  }

  private frame(): void {
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    const tw = this.tween;
    if (tw) {
      tw.t = Math.min(1, tw.t + dt / TWEEN_SECONDS);
      const e = tw.t * tw.t * (3 - 2 * tw.t); // smoothstep
      const theta = tw.from.theta + shortestAngle(tw.from.theta, tw.to.theta) * e;
      const phi = THREE.MathUtils.lerp(tw.from.phi, tw.to.phi, e);
      const radius = THREE.MathUtils.lerp(tw.from.radius, tw.to.radius, e);
      const target = tw.from.target.clone().lerp(tw.to.target, e);
      this.controls.target.copy(target);
      this.camera.position.setFromSpherical(new THREE.Spherical(radius, phi, theta)).add(target);
      this.controls.minDistance = tw.to.radius * 0.45;
      this.controls.maxDistance = tw.to.radius * 1.9;
      if (tw.t >= 1) this.tween = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    if (this.firstFrame) {
      this.firstFrame = false;
      this.host.dataset.ready = 'true'; // Playwright waits on this
    }
    if (this.car) this.host.dataset.vehicle = this.selection?.vehicle.id ?? '';
    else delete this.host.dataset.vehicle;
  }

  dispose(): void {
    this.disposed = true;
    this.abort.abort();
    this.ro.disconnect();
    this.controls.dispose();
    this.renderer.setAnimationLoop(null);
    const seen = new Set<THREE.Material | THREE.BufferGeometry>();
    const free = (o: THREE.Object3D) =>
      o.traverse((n) => {
        if (!(n instanceof THREE.Mesh)) return;
        if (!seen.has(n.geometry)) {
          seen.add(n.geometry);
          n.geometry.dispose();
        }
        for (const m of Array.isArray(n.material) ? n.material : [n.material]) {
          if (!seen.has(m)) {
            seen.add(m);
            m.dispose();
          }
        }
      });
    free(this.scene);
    for (const p of this.cache.values()) void p.then(free).catch(() => undefined);
    this.cache.clear();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    delete this.host.dataset.ready;
    delete this.host.dataset.vehicle;
  }
}
