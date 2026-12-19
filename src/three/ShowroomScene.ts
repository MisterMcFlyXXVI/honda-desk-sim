import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { applyPaint } from './naming';
import { buildPlaceholderCar } from './placeholderCar';

/**
 * COLOR MANAGEMENT (see CLAUDE.md): working space is linear, output is sRGB.
 * - Colors are given as sRGB hex to THREE.Color (auto-converted). Never convert by hand.
 * - Color textures: texture.colorSpace = SRGBColorSpace. Data textures (normal/rough/metal/AO): leave NoColorSpace.
 * - Tone mapping must preserve base colors: Khronos PBR Neutral only. No ACES / Filmic / AgX.
 */
THREE.ColorManagement.enabled = true;

export class ShowroomScene {
  readonly car: THREE.Group;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  private readonly turntable = new THREE.Group();
  private readonly ro: ResizeObserver;
  private yaw = -0.6;
  private dragging = false;
  private lastX = 0;
  private last = performance.now();
  private readonly abort = new AbortController();

  constructor(private readonly host: HTMLElement, paintHex: string) {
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
    this.scene.fog = new THREE.Fog(sky, 16, 34);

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

    // Showroom floor + back wall of glass panes
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(40, 48),
      new THREE.MeshStandardMaterial({ color: '#c9c6c0', roughness: 0.55 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const mullion = new THREE.MeshStandardMaterial({ color: '#2a2e33', roughness: 0.6 });
    for (let i = -4; i <= 4; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4, 0.12), mullion);
      m.position.set(i * 2.4, 2, -9);
      this.scene.add(m);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(22, 0.2, 0.2), mullion);
    header.position.set(0, 4, -9);
    this.scene.add(header);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.5, 0.08, 64),
      new THREE.MeshStandardMaterial({ color: '#e8e6e1', roughness: 0.3 }),
    );
    pedestal.position.y = 0.04;
    pedestal.receiveShadow = true;
    this.scene.add(pedestal);

    this.car = buildPlaceholderCar(paintHex);
    this.car.position.y = 0.08;
    this.turntable.add(this.car);
    this.scene.add(this.turntable);

    this.camera.position.set(0, 2.3, 8.2);
    this.camera.lookAt(0, 0.85, 0);

    // Drag to spin; idle auto-rotate otherwise.
    const el = renderer.domElement;
    const o = { signal: this.abort.signal };
    el.addEventListener(
      'pointerdown',
      (e) => {
        this.dragging = true;
        this.lastX = e.clientX;
        el.setPointerCapture(e.pointerId);
      },
      o,
    );
    el.addEventListener(
      'pointermove',
      (e) => {
        if (!this.dragging) return;
        this.yaw += (e.clientX - this.lastX) * 0.012;
        this.lastX = e.clientX;
      },
      o,
    );
    const end = () => (this.dragging = false);
    el.addEventListener('pointerup', end, o);
    el.addEventListener('pointercancel', end, o);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();

    renderer.setAnimationLoop(() => this.frame());
  }

  setPaint(hex: string): void {
    applyPaint(this.car, hex);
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
  }

  private firstFrame = true;
  private frame(): void {
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    if (!this.dragging) this.yaw += dt * 0.25;
    this.turntable.rotation.y = this.yaw;
    this.renderer.render(this.scene, this.camera);
    if (this.firstFrame) {
      this.firstFrame = false;
      this.host.dataset.ready = 'true'; // Playwright waits on this
    }
  }

  dispose(): void {
    this.abort.abort();
    this.ro.disconnect();
    this.renderer.setAnimationLoop(null);
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    delete this.host.dataset.ready;
  }
}
