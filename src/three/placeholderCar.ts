import * as THREE from 'three';
import { NAME, WHEEL_POSITIONS } from './naming';

/**
 * Procedural stand-in for a real GLB. It follows the exact naming contract so all the
 * runtime helpers (paint, wheel swap, trim toggles) work now and keep working when a real
 * model replaces it. Units: meters. Front faces +Z, +X is the car's LEFT, Y up (glTF).
 */
export function buildPlaceholderCar(paintHex: string): THREE.Group {
  const car = new THREE.Group();
  car.name = 'Car';

  const paint = new THREE.MeshPhysicalMaterial({
    name: NAME.matPaint,
    color: new THREE.Color(paintHex),
    metalness: 0.0,
    roughness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    name: 'MAT_Glass',
    color: new THREE.Color('#1a2430'),
    roughness: 0.05,
    metalness: 0,
    transmission: 0,
    opacity: 0.85,
    transparent: true,
  });
  const tire = new THREE.MeshStandardMaterial({ name: 'MAT_Tire', color: new THREE.Color('#101010'), roughness: 0.9 });
  const rimStock = new THREE.MeshStandardMaterial({
    name: 'MAT_RimStock',
    color: new THREE.Color('#b9bcc0'),
    metalness: 1,
    roughness: 0.3,
  });
  const rimSport = new THREE.MeshStandardMaterial({
    name: 'MAT_RimSport',
    color: new THREE.Color('#1b1b1d'),
    metalness: 1,
    roughness: 0.35,
  });
  const trimBlack = new THREE.MeshStandardMaterial({ name: 'MAT_TrimBlack', color: new THREE.Color('#0d0d0e'), roughness: 0.6 });
  const lamp = new THREE.MeshStandardMaterial({
    name: 'MAT_Lamp',
    color: new THREE.Color('#ffffff'),
    emissive: new THREE.Color('#fff3d6'),
    emissiveIntensity: 1.2,
  });

  const box = (name: string, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.name = name;
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    car.add(m);
    return m;
  };

  box(`${NAME.body}Lower`, 1.82, 0.62, 4.6, paint, 0, 0.66, 0);
  box(`${NAME.body}Hood`, 1.7, 0.08, 1.2, paint, 0, 1.0, 1.4);
  box(`${NAME.glass}Cabin`, 1.56, 0.5, 2.3, glass, 0, 1.22, -0.25);
  box(`${NAME.body}Roof`, 1.6, 0.07, 2.2, paint, 0, 1.5, -0.25);
  box(`${NAME.light}HeadL`, 0.4, 0.12, 0.06, lamp, 0.6, 0.78, 2.3);
  box(`${NAME.light}HeadR`, 0.4, 0.12, 0.06, lamp, -0.6, 0.78, 2.3);
  box('BODY_Grille', 0.8, 0.14, 0.05, trimBlack, 0, 0.62, 2.31);

  // Wheel sets: groups named WHEEL_SET_<Name>, each with WHEEL_FL/FR/RL/RR children.
  const makeSet = (setName: string, rim: THREE.Material, visible: boolean) => {
    const set = new THREE.Group();
    set.name = NAME.wheelSet + setName;
    set.visible = visible;
    for (const pos of WHEEL_POSITIONS) {
      const w = new THREE.Group();
      w.name = `${NAME.wheel}${pos}`;
      const x = pos.endsWith('L') ? 0.9 : -0.9;
      const z = pos.startsWith('F') ? 1.45 : -1.4;
      w.position.set(x, 0.34, z);
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 28), tire);
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.26, 20), rim);
      for (const m of [t, r]) {
        m.rotation.z = Math.PI / 2;
        m.castShadow = true;
        w.add(m);
      }
      set.add(w);
    }
    car.add(set);
  };
  makeSet('Stock', rimStock, true);
  makeSet('Sport', rimSport, false);

  // Trim toggles: nodes named TRIM_<Name>; hidden by default unless factory-standard.
  const trims = new THREE.Group();
  trims.name = 'TRIMS';
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.3), trimBlack);
  spoiler.name = `${NAME.trim}Spoiler`;
  spoiler.position.set(0, 1.12, -2.25);
  spoiler.visible = false;
  spoiler.castShadow = true;
  trims.add(spoiler);
  car.add(trims);

  return car;
}
