import * as THREE from 'three';
import { clamp } from './world.js';

// ————————————————————————————————————————————————————————————————
//  Species data
// ————————————————————————————————————————————————————————————————

export const SPECIES = {
  trex: {
    id: 'trex', name: '霸王龙', en: 'TYRANNOSAURUS REX', diet: 'carnivore', mark: 'R',
    scale: 0.94, radius: 1.0, height: 3.9,
    bio: '山谷的顶级猎手。靠追逐与猎杀填饱肚子。',
    palette: { body: 0x658147, body2: 0x4d6338, belly: 0xd6c08c, accent: 0x9d5d35, accent2: 0xc47b45, dark: 0x3c5230, ivory: 0xf1e4bd, mouth: 0x6e2d28 },
  },
  trike: {
    id: 'trike', name: '三角龙', en: 'TRICERATOPS HORRIDUS', diet: 'herbivore', mark: 'T',
    scale: 0.94, radius: 1.15, height: 3.2,
    bio: '温顺的植食者。低头吃叶，抬头用三只角守护幼崽。',
    palette: { body: 0x997650, body2: 0x7c5e40, belly: 0xddc797, accent: 0xb54a30, accent2: 0xd17a43, dark: 0x5c442c, ivory: 0xf2e3bb, mouth: 0x64382c },
  },
  hadro: {
    id: 'hadro', name: '副栉龙', en: 'PARASAUROLOPHUS', diet: 'herbivore', mark: 'P',
    scale: 0.85, radius: 0.8, height: 3.1,
    bio: '群居的温顺猎物。受惊时会拔腿狂奔。',
    palette: { body: 0xb39869, body2: 0x927850, belly: 0xe3d4ad, accent: 0xa45236, accent2: 0xc67745, dark: 0x644d35, ivory: 0xf4e9cc, mouth: 0x5e3a2b },
  },
  raptor: {
    id: 'raptor', name: '迅猛龙', en: 'VELOCIRAPTOR', diet: 'carnivore', mark: 'V',
    scale: 0.8, radius: 0.72, height: 2.0,
    bio: '成群出没的狡诈猎手，专挑落单的幼崽下手。',
    palette: { body: 0x9e5f3a, body2: 0x7e472b, belly: 0xe0c891, accent: 0xd79048, accent2: 0xe6ad61, dark: 0x573727, ivory: 0xf1e7cd, mouth: 0x5c2921 },
  },
};

// ————————————————————————————————————————————————————————————————
//  Shared geometry
// ————————————————————————————————————————————————————————————————

const G = {
  sph: new THREE.SphereGeometry(1, 14, 10),
  sphLo: new THREE.SphereGeometry(1, 10, 7),
  cone: new THREE.ConeGeometry(1, 1, 8),
  cone6: new THREE.ConeGeometry(1, 1, 6),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
  ico: new THREE.IcosahedronGeometry(1, 1),
};

function shade(hex, dl = 0, hue = 0, dsat = 0) {
  return new THREE.Color(hex).offsetHSL(hue, dsat, dl);
}

function buildMaterials(spec, opts = {}) {
  const p = spec.palette;
  const v = (opts.variant ?? 0.5) - 0.5;
  const light = opts.juvenile ? 0.035 : 0;
  const mk = (hex, extra = {}) => new THREE.MeshStandardMaterial({
    color: shade(hex, v * 0.035 + light, v * 0.012, 0),
    roughness: 0.86,
    metalness: 0,
    ...extra,
  });
  const mats = {
    body: mk(p.body),
    body2: mk(p.body2),
    belly: mk(p.belly),
    accent: mk(p.accent),
    accent2: mk(p.accent2),
    dark: mk(p.dark),
    ivory: mk(p.ivory, { roughness: 0.58 }),
    mouth: mk(p.mouth, { roughness: 0.7 }),
    eye: new THREE.MeshStandardMaterial({ color: 0x100b07, roughness: 0.18, metalness: 0.05 }),
    glint: new THREE.MeshBasicMaterial({ color: 0xfff7d6 }),
  };
  mats.flash = [mats.body, mats.body2, mats.belly, mats.accent, mats.accent2, mats.dark, mats.ivory, mats.mouth];
  return mats;
}

function add(parent, geo, mat, pos, scale, rot, opts = {}) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = opts.shadow !== false;
  parent.add(m);
  return m;
}

function addEyes(head, mats, x, y, z, scale = 1) {
  for (const side of [-1, 1]) {
    add(head, G.sph, mats.eye, [side * x, y, z], [0.105 * scale, 0.12 * scale, 0.115 * scale], null, { shadow: false });
    add(head, G.sph, mats.glint, [side * (x + 0.038), y + 0.035 * scale, z + 0.055], [0.028 * scale, 0.028 * scale, 0.028 * scale], null, { shadow: false });
  }
}

function addTeeth(parent, mats, xs, ys, zs, pointingDown) {
  for (const sx of xs) {
    for (const z of zs) {
      const m = add(parent, G.cone6, mats.ivory, [sx, ys, z],
        [0.052, pointingDown ? 0.2 : 0.16, 0.052],
        [pointingDown ? Math.PI : 0, 0, 0], { shadow: false });
      m.rotation.z = sx * 0.2;
    }
  }
}

function addClaws(parent, mats, y, z, xs, size = 1, pointingZ = true) {
  for (const x of xs) {
    add(parent, G.cone6, mats.ivory, [x, y, z],
      [0.075 * size, 0.3 * size, 0.075 * size],
      [pointingZ ? Math.PI / 2 : 0, 0, 0], { shadow: false });
  }
}

// ————————————————————————————————————————————————————————————————
//  TYRANNOSAURUS REX
// ————————————————————————————————————————————————————————————————

function buildTrex(root, mats) {
  const rig = new THREE.Group();
  root.add(rig);
  add(rig, G.sph, mats.body, [0, 2.3, 0], [0.96, 1.08, 1.68]);
  add(rig, G.sph, mats.body, [0, 2.56, 0.95], [0.9, 0.92, 0.92]);
  add(rig, G.sph, mats.body, [0, 2.24, -1.12], [0.86, 0.92, 0.98]);
  add(rig, G.sph, mats.belly, [0, 1.98, 0.15], [0.82, 0.73, 1.34]);
  add(rig, G.sph, mats.dark, [0, 3.3, -0.1], [0.36, 0.16, 1.42]);
  // small dorsal spines
  for (const [z, h] of [[0.7, 0.28], [0.15, 0.36], [-0.45, 0.31], [-0.95, 0.24]]) {
    add(rig, G.cone6, mats.body2, [0, 3.4 + h * 0.35, z], [0.11, h, 0.13], [0.2, 0, 0], { shadow: false });
  }

  const neck = new THREE.Group();
  neck.position.set(0, 2.92, 1.22);
  neck.rotation.x = -0.32;
  rig.add(neck);
  add(neck, G.sph, mats.body, [0, 0.03, 0.45], [0.56, 0.68, 0.8]);
  add(neck, G.sph, mats.dark, [0, 0.59, 0.3], [0.24, 0.11, 0.5]);

  const head = new THREE.Group();
  head.position.set(0, 0.27, 1.0);
  neck.add(head);
  add(head, G.sph, mats.body, [0, 0, 0.14], [0.58, 0.55, 0.72]);
  add(head, G.sph, mats.body, [0, -0.07, 0.8], [0.47, 0.39, 0.62]);
  add(head, G.sph, mats.body2, [0.31, 0.28, 0.42], [0.3, 0.13, 0.46], [0, 0, -0.2]);
  add(head, G.sph, mats.body2, [-0.31, 0.28, 0.42], [0.3, 0.13, 0.46], [0, 0, 0.2]);
  addEyes(head, mats, 0.5, 0.16, 0.46, 1.0);
  add(head, G.sph, mats.dark, [0.16, -0.02, 1.31], [0.045, 0.035, 0.05], null, { shadow: false });
  add(head, G.sph, mats.dark, [-0.16, -0.02, 1.31], [0.045, 0.035, 0.05], null, { shadow: false });
  addTeeth(head, mats, [0.23, -0.23], -0.33, [0.64, 0.82, 1.0, 1.16], true);

  const jaw = new THREE.Group();
  jaw.position.set(0, -0.3, 0.22);
  head.add(jaw);
  add(jaw, G.sph, mats.belly, [0, -0.05, 0.6], [0.4, 0.14, 0.63]);
  add(jaw, G.sph, mats.mouth, [0, 0.04, 0.58], [0.34, 0.05, 0.55], null, { shadow: false });
  addTeeth(jaw, mats, [0.17, -0.17], 0.02, [0.58, 0.78, 0.96, 1.12], false);

  // tiny two-fingered arms
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.82, 2.5, 1.22);
    rig.add(arm);
    add(arm, G.sph, mats.body, [side * 0.04, -0.14, 0.09], [0.13, 0.28, 0.16], [0.45, 0, side * 0.18]);
    add(arm, G.sph, mats.body, [side * 0.04, -0.32, 0.24], [0.095, 0.2, 0.11], [0.85, 0, 0]);
    add(arm, G.cone6, mats.ivory, [side * 0.035, -0.42, 0.42], [0.04, 0.18, 0.04], [1.72, 0, 0], { shadow: false });
    add(arm, G.cone6, mats.ivory, [side * 0.09, -0.4, 0.4], [0.036, 0.15, 0.036], [1.72, 0, 0], { shadow: false });
    arms.push({ obj: arm, baseX: 0, phase: side });
  }

  // tail
  const tail = [];
  const t1 = new THREE.Group();
  t1.position.set(0, 2.45, -1.55);
  t1.rotation.x = -0.045;
  rig.add(t1);
  tail.push(t1);
  add(t1, G.sph, mats.body, [0, 0, -0.55], [0.67, 0.78, 0.97]);
  add(t1, G.sph, mats.dark, [0, 0.64, -0.42], [0.32, 0.13, 0.7]);
  const t2 = new THREE.Group();
  t2.position.set(0, 0, -1.42);
  t1.add(t2);
  tail.push(t2);
  add(t2, G.sph, mats.body, [0, 0, -0.45], [0.45, 0.54, 0.73]);
  add(t2, G.sph, mats.dark, [0, 0.44, -0.35], [0.2, 0.09, 0.5]);
  const t3 = new THREE.Group();
  t3.position.set(0, 0, -1.02);
  t2.add(t3);
  tail.push(t3);
  add(t3, G.sph, mats.body, [0, -0.01, -0.36], [0.28, 0.35, 0.55]);
  add(t3, G.cone6, mats.body, [0, -0.01, -0.91], [0.22, 0.85, 0.22], [-Math.PI / 2, 0, 0]);

  // hind legs
  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.64, 1.9, -0.55);
    rig.add(leg);
    add(leg, G.sph, mats.body, [0, -0.44, 0.08], [0.49, 0.7, 0.61]);
    add(leg, G.sph, mats.body, [0, -1.04, 0.16], [0.24, 0.52, 0.3]);
    add(leg, G.sph, mats.body, [0, -1.66, 0.32], [0.36, 0.2, 0.58]);
    add(leg, G.sph, mats.body2, [0, -0.57, 0.41], [0.19, 0.25, 0.22]);
    addClaws(leg, mats, -1.75, 0.84, [-0.22, 0, 0.22], 1.0);
    legs.push({ obj: leg, baseX: 0, phase: side < 0 ? 0 : Math.PI });
  }

  return {
    rig, neck, head, jaw, tail, legs, arms, species: 'trex',
    bases: {
      neckX: neck.rotation.x, headX: head.rotation.x, jawX: jaw.rotation.x,
      tailX: tail.map((t) => t.rotation.x), tailY: tail.map((t) => t.rotation.y),
      armX: arms.map((a) => a.obj.rotation.x),
    },
  };
}

// ————————————————————————————————————————————————————————————————
//  TRICERATOPS
// ————————————————————————————————————————————————————————————————

function buildTrike(root, mats) {
  const rig = new THREE.Group();
  root.add(rig);
  add(rig, G.sph, mats.body, [0, 1.92, 0], [1.26, 1.04, 1.68]);
  add(rig, G.sph, mats.body, [0, 2.04, 0.72], [1.06, 1.0, 1.0]);
  add(rig, G.sph, mats.body, [0, 1.9, -0.66], [1.05, 0.97, 1.1]);
  add(rig, G.sph, mats.belly, [0, 1.5, 0.05], [1.02, 0.66, 1.36]);
  add(rig, G.sph, mats.body2, [0, 2.35, 0.52], [0.88, 0.62, 0.85]);
  add(rig, G.sph, mats.dark, [0, 2.89, -0.05], [0.2, 0.14, 1.02]);
  for (const [z, s] of [[0.65, 0.16], [0.15, 0.2], [-0.38, 0.18], [-0.9, 0.14]]) {
    add(rig, G.cone6, mats.dark, [0, 2.9 + s * 0.4, z], [s, s * 1.5, s * 1.1], [0.15, 0, 0], { shadow: false });
  }

  // tail
  const tail = [];
  const t1 = new THREE.Group();
  t1.position.set(0, 1.9, -1.5);
  t1.rotation.x = -0.08;
  rig.add(t1);
  tail.push(t1);
  add(t1, G.sph, mats.body, [0, 0, -0.42], [0.5, 0.5, 0.76]);
  add(t1, G.sph, mats.dark, [0, 0.4, -0.3], [0.22, 0.1, 0.52]);
  const t2 = new THREE.Group();
  t2.position.set(0, 0, -1.0);
  t1.add(t2);
  tail.push(t2);
  add(t2, G.sph, mats.body, [0, -0.02, -0.28], [0.28, 0.3, 0.54]);
  add(t2, G.cone6, mats.body, [0, -0.03, -0.8], [0.2, 0.55, 0.2], [-Math.PI / 2, 0, 0]);

  // head & neck
  const neck = new THREE.Group();
  neck.position.set(0, 1.95, 1.22);
  neck.rotation.x = -0.05;
  rig.add(neck);
  add(neck, G.sph, mats.body, [0, 0.02, 0.25], [0.86, 0.8, 0.72]);
  const head = new THREE.Group();
  head.position.set(0, 0.06, 0.56);
  neck.add(head);
  add(head, G.sph, mats.body, [0, 0, 0.25], [0.56, 0.54, 0.68]);
  add(head, G.sph, mats.body, [0, -0.12, 0.8], [0.47, 0.37, 0.55]);
  add(head, G.sph, mats.belly, [0, -0.3, 0.63], [0.35, 0.14, 0.5]);
  add(head, G.cone, mats.accent, [0, -0.25, 1.27], [0.3, 0.46, 0.26], [Math.PI / 2, 0, 0]);
  addEyes(head, mats, 0.565, 0.1, 0.47, 0.82);

  // frill
  const frill = new THREE.Group();
  frill.position.set(0, 0.32, -0.08);
  frill.rotation.x = -0.38;
  head.add(frill);
  add(frill, G.sph, mats.accent, [0, 0, 0], [1.04, 0.9, 0.13]);
  add(frill, G.sph, mats.accent2, [0, 0, 0.08], [0.72, 0.61, 0.1]);
  for (let i = 0; i < 9; i++) {
    const a = -0.52 + (i / 8) * (Math.PI + 1.04);
    add(frill, G.cone6, mats.ivory,
      [Math.cos(a) * 1.06, Math.sin(a) * 0.92, 0],
      [0.125, 0.3, 0.125], [0, 0, a - Math.PI / 2], { shadow: false });
  }
  // horns & nose horn
  add(head, G.cone, mats.ivory, [0.39, 0.4, 0.79], [0.13, 0.98, 0.13], [0.98, 0, 0]);
  add(head, G.cone, mats.ivory, [-0.39, 0.4, 0.79], [0.13, 0.98, 0.13], [0.98, 0, 0]);
  add(head, G.cone, mats.ivory, [0, 0.15, 1.07], [0.15, 0.56, 0.15], [0.5, 0, 0]);
  add(head, G.sph, mats.dark, [0.16, -0.08, 1.22], [0.04, 0.035, 0.045], null, { shadow: false });
  add(head, G.sph, mats.dark, [-0.16, -0.08, 1.22], [0.04, 0.035, 0.045], null, { shadow: false });

  // four sturdy legs
  const legs = [];
  const legDefs = [
    [0.82, 0.84, 0], [-0.82, 0.84, Math.PI],
    [0.87, -0.86, Math.PI], [-0.87, -0.86, 0],
  ];
  legDefs.forEach(([x, z, phase]) => {
    const leg = new THREE.Group();
    leg.position.set(x, 1.32, z);
    rig.add(leg);
    add(leg, G.sph, mats.body, [0, -0.2, 0.02], [0.38, 0.5, 0.45]);
    add(leg, G.sph, mats.body, [0, -0.67, 0.05], [0.25, 0.38, 0.27]);
    add(leg, G.sph, mats.body, [0, -1.09, 0.14], [0.39, 0.16, 0.5]);
    addClaws(leg, mats, -1.17, 0.64, [-0.18, 0, 0.18], 0.65);
    legs.push({ obj: leg, baseX: 0, phase });
  });

  return {
    rig, neck, head, jaw: null, tail, legs, arms: [], species: 'trike',
    bases: {
      neckX: neck.rotation.x, headX: head.rotation.x, jawX: 0,
      tailX: tail.map((t) => t.rotation.x), tailY: tail.map((t) => t.rotation.y),
      armX: [],
    },
  };
}

// ————————————————————————————————————————————————————————————————
//  HADROSAUR (prey)
// ————————————————————————————————————————————————————————————————

function buildHadro(root, mats) {
  const rig = new THREE.Group();
  root.add(rig);
  add(rig, G.sph, mats.body, [0, 1.6, 0], [0.64, 0.72, 1.22]);
  add(rig, G.sph, mats.body, [0, 1.7, 0.62], [0.58, 0.68, 0.72]);
  add(rig, G.sph, mats.body, [0, 1.6, -0.58], [0.58, 0.68, 0.76]);
  add(rig, G.sph, mats.belly, [0, 1.3, 0.05], [0.52, 0.48, 0.98]);
  add(rig, G.sph, mats.dark, [0, 2.24, 0.05], [0.22, 0.13, 0.95]);
  for (const [z, h] of [[0.55, 0.24], [0.02, 0.3], [-0.5, 0.24]]) {
    add(rig, G.cone6, mats.dark, [0, 2.32 + h * 0.35, z], [0.09, h, 0.11], [0.18, 0, 0], { shadow: false });
  }

  const tail = [];
  const t1 = new THREE.Group();
  t1.position.set(0, 1.63, -1.1);
  t1.rotation.x = -0.07;
  rig.add(t1);
  tail.push(t1);
  add(t1, G.sph, mats.body, [0, 0, -0.55], [0.42, 0.48, 0.88]);
  add(t1, G.sph, mats.dark, [0, 0.4, -0.42], [0.19, 0.09, 0.55]);
  const t2 = new THREE.Group();
  t2.position.set(0, 0, -1.25);
  t1.add(t2);
  tail.push(t2);
  add(t2, G.sph, mats.body, [0, 0, -0.45], [0.28, 0.33, 0.72]);
  add(t2, G.sph, mats.dark, [0, 0.27, -0.36], [0.13, 0.07, 0.48]);
  const t3 = new THREE.Group();
  t3.position.set(0, 0, -1.05);
  t2.add(t3);
  tail.push(t3);
  add(t3, G.sph, mats.body, [0, -0.02, -0.36], [0.16, 0.2, 0.55]);
  add(t3, G.cone6, mats.body, [0, -0.02, -0.92], [0.15, 0.62, 0.15], [-Math.PI / 2, 0, 0]);

  const neck = new THREE.Group();
  neck.position.set(0, 1.97, 0.98);
  neck.rotation.x = -0.72;
  rig.add(neck);
  add(neck, G.sph, mats.body, [0, 0.25, 0.2], [0.32, 0.54, 0.36]);
  add(neck, G.sph, mats.body, [0, 0.57, 0.43], [0.25, 0.36, 0.3]);
  add(neck, G.sph, mats.dark, [0, 0.5, 0.34], [0.12, 0.34, 0.16], [0.6, 0, 0], { shadow: false });

  const head = new THREE.Group();
  head.position.set(0, 0.93, 0.62);
  neck.add(head);
  add(head, G.sph, mats.body, [0, 0, 0.14], [0.36, 0.34, 0.47]);
  add(head, G.sph, mats.body, [0, -0.05, 0.58], [0.3, 0.21, 0.48]);
  add(head, G.cone, mats.accent, [0, -0.11, 1.02], [0.2, 0.3, 0.16], [Math.PI / 2, 0, 0]);
  addEyes(head, mats, 0.32, 0.11, 0.32, 0.58);
  add(head, G.sph, mats.dark, [0.1, 0.0, 0.98], [0.035, 0.03, 0.04], null, { shadow: false });
  add(head, G.sph, mats.dark, [-0.1, 0.0, 0.98], [0.035, 0.03, 0.04], null, { shadow: false });
  // sweeping crest
  add(head, G.cone, mats.accent, [0, 0.45, -0.24], [0.16, 0.98, 0.19], [-1.02, 0, 0]);
  add(head, G.cone6, mats.accent2, [0, 0.54, -0.34], [0.08, 0.74, 0.09], [-1.02, 0, 0], { shadow: false });

  const legs = [];
  const legDefs = [
    [0.45, 0.72, 0], [-0.45, 0.72, Math.PI],
    [0.5, -0.78, Math.PI], [-0.5, -0.78, 0],
  ];
  legDefs.forEach(([x, z, phase]) => {
    const leg = new THREE.Group();
    leg.position.set(x, 1.28, z);
    rig.add(leg);
    add(leg, G.sph, mats.body, [0, -0.25, 0], [0.28, 0.46, 0.34]);
    add(leg, G.sph, mats.body, [0, -0.72, 0.05], [0.16, 0.34, 0.2]);
    add(leg, G.sph, mats.body, [0, -1.04, 0.17], [0.3, 0.14, 0.38]);
    addClaws(leg, mats, -1.1, 0.5, [-0.12, 0.12], 0.55);
    legs.push({ obj: leg, baseX: 0, phase });
  });

  return {
    rig, neck, head, jaw: null, tail, legs, arms: [], species: 'hadro',
    bases: {
      neckX: neck.rotation.x, headX: head.rotation.x, jawX: 0,
      tailX: tail.map((t) => t.rotation.x), tailY: tail.map((t) => t.rotation.y),
      armX: [],
    },
  };
}

// ————————————————————————————————————————————————————————————————
//  VELOCIRAPTOR
// ————————————————————————————————————————————————————————————————

function buildRaptor(root, mats) {
  const rig = new THREE.Group();
  root.add(rig);
  add(rig, G.sph, mats.body, [0, 1.22, 0], [0.42, 0.46, 0.8]);
  add(rig, G.sph, mats.body, [0, 1.3, 0.42], [0.38, 0.42, 0.48]);
  add(rig, G.sph, mats.body, [0, 1.22, -0.48], [0.36, 0.4, 0.44]);
  add(rig, G.sph, mats.belly, [0, 1.07, 0.02], [0.33, 0.26, 0.58]);
  add(rig, G.sph, mats.dark, [0, 1.64, -0.05], [0.15, 0.1, 0.62]);

  // feathery arms
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.34, 1.36, 0.34);
    rig.add(arm);
    add(arm, G.sph, mats.body, [0, -0.1, 0.12], [0.11, 0.25, 0.14], [0.6, 0, side * 0.15]);
    add(arm, G.sph, mats.body, [0, -0.25, 0.27], [0.08, 0.16, 0.09], [0.7, 0, 0]);
    for (let f = 0; f < 3; f++) {
      add(arm, G.cone6, f === 0 ? mats.accent2 : mats.accent,
        [side * (0.06 + f * 0.035), -0.29 - f * 0.015, 0.2 - f * 0.16],
        [0.06, 0.52 - f * 0.08, 0.035],
        [-1.75 - f * 0.12, 0, side * 0.34], { shadow: false });
    }
  }

  const tail = [];
  const t1 = new THREE.Group();
  t1.position.set(0, 1.36, -0.82);
  t1.rotation.x = -0.08;
  rig.add(t1);
  tail.push(t1);
  add(t1, G.sph, mats.body, [0, 0, -0.38], [0.3, 0.34, 0.66]);
  add(t1, G.sph, mats.dark, [0, 0.28, -0.28], [0.12, 0.07, 0.42]);
  const t2 = new THREE.Group();
  t2.position.set(0, 0, -0.95);
  t1.add(t2);
  tail.push(t2);
  add(t2, G.sph, mats.body, [0, 0, -0.36], [0.21, 0.24, 0.55]);
  const t3 = new THREE.Group();
  t3.position.set(0, 0, -0.8);
  t2.add(t3);
  tail.push(t3);
  add(t3, G.sph, mats.body, [0, 0, -0.27], [0.13, 0.15, 0.43]);
  // tail feather fan
  for (let i = -1; i <= 1; i++) {
    add(t3, G.cone6, i === 0 ? mats.accent2 : mats.accent,
      [i * 0.16, 0.05, -0.78], [0.08, 0.62, 0.04], [-Math.PI / 2 + 0.14, i * 0.23, 0], { shadow: false });
  }

  const neck = new THREE.Group();
  neck.position.set(0, 1.54, 0.6);
  neck.rotation.x = -0.5;
  rig.add(neck);
  add(neck, G.sph, mats.body, [0, 0.1, 0.22], [0.22, 0.38, 0.25]);
  add(neck, G.sph, mats.dark, [0, 0.2, 0.19], [0.08, 0.28, 0.14], [0.4, 0, 0], { shadow: false });
  const head = new THREE.Group();
  head.position.set(0, 0.34, 0.55);
  neck.add(head);
  add(head, G.sph, mats.body, [0, 0, 0.12], [0.28, 0.25, 0.4]);
  add(head, G.sph, mats.body, [0, -0.05, 0.47], [0.22, 0.17, 0.34]);
  add(head, G.sph, mats.body2, [0.2, 0.15, 0.23], [0.17, 0.08, 0.26], [0, 0, -0.2]);
  add(head, G.sph, mats.body2, [-0.2, 0.15, 0.23], [0.17, 0.08, 0.26], [0, 0, 0.2]);
  addEyes(head, mats, 0.25, 0.08, 0.27, 0.62);
  add(head, G.sph, mats.dark, [0.1, -0.02, 0.77], [0.03, 0.025, 0.035], null, { shadow: false });
  add(head, G.sph, mats.dark, [-0.1, -0.02, 0.77], [0.03, 0.025, 0.035], null, { shadow: false });
  for (const sx of [-0.12, 0.12]) {
    add(head, G.cone6, mats.ivory, [sx, -0.16, 0.56], [0.028, 0.11, 0.028], [Math.PI, 0, 0], { shadow: false });
    add(head, G.cone6, mats.ivory, [sx, -0.16, 0.7], [0.028, 0.11, 0.028], [Math.PI, 0, 0], { shadow: false });
  }
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.16, 0.12);
  head.add(jaw);
  add(jaw, G.sph, mats.belly, [0, -0.035, 0.36], [0.2, 0.07, 0.36]);
  for (const sx of [-0.1, 0.1]) {
    add(jaw, G.cone6, mats.ivory, [sx, 0.01, 0.48], [0.025, 0.09, 0.025], [0, 0, 0], { shadow: false });
  }
  // crest feathers
  for (let i = -1; i <= 1; i++) {
    add(head, G.cone6, mats.accent, [i * 0.1, 0.24, -0.1], [0.075, 0.46, 0.05], [-1.15, i * 0.2, 0], { shadow: false });
  }

  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.28, 1.08, -0.26);
    rig.add(leg);
    add(leg, G.sph, mats.body, [0, -0.25, 0.03], [0.24, 0.4, 0.3]);
    add(leg, G.sph, mats.body, [0, -0.62, 0.07], [0.13, 0.32, 0.16]);
    add(leg, G.sph, mats.body, [0, -0.93, 0.17], [0.21, 0.12, 0.36]);
    addClaws(leg, mats, -1.0, 0.46, [-0.14, 0.14], 0.8);
    add(leg, G.cone6, mats.ivory, [side * 0.12, -0.94, 0.42], [0.06, 0.22, 0.06], [1.15, 0, 0], { shadow: false });
    legs.push({ obj: leg, baseX: 0, phase: side < 0 ? 0 : Math.PI });
  }

  return {
    rig, neck, head, jaw, tail, legs, arms: [], species: 'raptor',
    bases: {
      neckX: neck.rotation.x, headX: head.rotation.x, jawX: jaw.rotation.x,
      tailX: tail.map((t) => t.rotation.x), tailY: tail.map((t) => t.rotation.y),
      armX: [],
    },
  };
}

// ————————————————————————————————————————————————————————————————
//  Public API
// ————————————————————————————————————————————————————————————————

const BUILDERS = { trex: buildTrex, trike: buildTrike, hadro: buildHadro, raptor: buildRaptor };

/**
 * Build a fully procedural, low-poly dinosaur.
 * @param {string} speciesId
 * @param {{variant?:number, juvenile?:boolean, scaleMul?:number}} opts
 */
export function createDinoModel(speciesId, opts = {}) {
  const spec = SPECIES[speciesId];
  if (!spec) throw new Error('Unknown dino species: ' + speciesId);
  const root = new THREE.Group();
  const mats = buildMaterials(spec, opts);
  const parts = BUILDERS[speciesId](root, mats);
  const scale = spec.scale * (opts.scaleMul ?? 1) * (opts.juvenile ? (speciesId === 'trex' ? 0.54 : 0.55) : 1);
  root.scale.setScalar(scale);
  root.userData.species = speciesId;
  root.userData.parts = parts;
  root.userData.mats = mats.flash;
  root.userData.allMats = mats;
  root.userData.anim = { t: Math.random() * 10, walk: Math.random() * 6, speed: 0 };
  root.userData.juvenile = !!opts.juvenile;
  root.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingSphere(); } });
  // Height is used for floating labels / health bars.
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  root.userData.height = box.max.y;
  root.userData.radius = spec.radius * (scale / spec.scale);
  return root;
}

/**
 * Procedural gait + bite + drink animation.
 * The function is additive over stored base rotations, so it can be called
 * every frame with the latest state.
 */
export function animateDino(model, dt, state = {}) {
  const p = model.userData.parts;
  if (!p) return;
  const a = model.userData.anim;
  const b = p.bases;
  const speed = clamp(state.speed ?? 0, 0, 1.6);
  const attackPhase = clamp(state.attack ?? 0, 0, 1);
  const drink = clamp(state.drink ?? 0, 0, 1);
  a.t += dt;
  a.walk += dt * (1.8 + speed * 8.2) * (speed > 0.02 ? 1 : 0.55);
  const amp = 0.52 * Math.min(1, speed);
  for (const leg of p.legs) {
    leg.obj.rotation.x = leg.baseX + Math.sin(a.walk + leg.phase) * amp;
  }
  for (const arm of p.arms) {
    arm.obj.rotation.x = arm.baseX + Math.sin(a.walk + 1.2) * amp * 0.25;
  }
  const curve = Math.sin(attackPhase * Math.PI);
  const bob = Math.abs(Math.sin(a.walk)) * 0.055 * Math.min(1, speed) + Math.sin(a.t * 1.4) * 0.006;
  p.rig.position.y = bob;
  p.rig.position.z = curve * 0.24;
  p.rig.rotation.x = Math.min(0.045, speed * 0.045) - drink * 0.045 + curve * 0.03;
  p.rig.scale.setScalar(1 + Math.sin(a.t * 1.6) * 0.004);

  p.neck.rotation.x = b.neckX + Math.sin(a.t * 1.05) * 0.012 + Math.sin(a.walk * 2) * 0.012 * speed
    + curve * 0.12 + drink * 0.30;
  p.head.rotation.x = b.headX + Math.sin(a.walk * 2 + 0.6) * 0.018 * speed
    + curve * 0.16 + drink * 0.24;
  if (p.jaw) p.jaw.rotation.x = b.jawX + curve * 0.56 + Math.sin(a.t * 0.9) * 0.018;

  for (let i = 0; i < p.tail.length; i++) {
    const t = p.tail[i];
    const k = i / Math.max(1, p.tail.length - 1);
    t.rotation.y = b.tailY[i] + Math.sin(a.t * 1.4 - i * 0.55) * (0.055 + k * 0.04)
      + Math.sin(a.walk - i * 0.5) * amp * (0.13 + k * 0.06);
    t.rotation.x = b.tailX[i] + Math.sin(a.t * 1.1 - i * 0.4) * 0.015
      - curve * 0.05 * (1 - k) + drink * 0.04;
  }
}

export function setDinoFlash(model, amount) {
  const mats = model.userData.mats;
  if (!mats) return;
  const k = clamp(amount, 0, 1);
  for (const m of mats) m.emissive.setRGB(k * 0.16, k * 0.024, k * 0.005);
}

export function disposeDinoModel(model) {
  const mats = model.userData.allMats;
  if (!mats) return;
  for (const k of Object.keys(mats)) {
    const m = mats[k];
    if (m && m.dispose) m.dispose();
  }
  if (mats.flash) for (const m of mats.flash) m.dispose?.();
}
