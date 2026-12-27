import * as THREE from 'three';

// ————————————————————————————————————————————————————————————————
//  World constants & pure terrain helpers
// ————————————————————————————————————————————————————————————————

export const DAY_LENGTH = 110; // seconds per in-game day
export const SURVIVE_DAYS = 3;
export const START_TIME = 0.30; // 07:12 in the morning
export const WATER_LEVEL = -0.62;
export const SPAWN = { x: 8, z: 20 };
export const LAKE = { x: -22, z: -12, r: 17 };
export const BOUND_RADIUS = 63;
export const MAP_RADIUS = 68;

export const HERD_ANCHORS = [
  { x: 26, z: 3 },
  { x: -35, z: 27 },
  { x: 40, z: -24 },
];
export const HERD_SPAWN = [
  { x: 24, z: 5, n: 4 },
  { x: -36, z: 25, n: 3 },
  { x: 42, z: -22, n: 3 },
];
export const RAPTOR_ANCHORS = [
  { x: -46, z: 43, n: 3, pack: 0 },
  { x: 45, z: 34, n: 3, pack: 1 },
];
export const BOSS_HOME = { x: -46, z: -36 };
export const BUSH_ANCHORS = [
  { x: 12, z: 15 }, { x: -2, z: 18 }, { x: 22, z: 14 }, { x: 5, z: 10 },
  { x: -8, z: 2 }, { x: 17, z: 28 }, { x: -3, z: -19 }, { x: 31, z: -9 },
  { x: 34, z: 27 }, { x: -39, z: 17 }, { x: -38, z: 40 }, { x: 4, z: 42 },
  { x: 44, z: 8 }, { x: 31, z: 43 }, { x: -15, z: 40 }, { x: 10, z: -35 },
];

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
export const TAU = Math.PI * 2;
export function angleDelta(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

export function makeRng(seed = 0x51f15e) {
  let a = seed >>> 0;
  const next = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * next()),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
  };
}

/** Rolling valley floor with a carved lake and a tall mountain rim. */
export function heightAt(x, z) {
  const rr = Math.hypot(x, z);
  let h =
    Math.sin(x * 0.061 + 1.2) * Math.cos(z * 0.071 - 0.4) * 0.95 +
    Math.sin(x * 0.127 + z * 0.09 + 0.7) * 0.34 +
    Math.sin(z * 0.19 - x * 0.08) * 0.18;

  // Carve the lake basin.
  const dLake = Math.hypot(x - LAKE.x, z - LAKE.z);
  const basin = 1 - smoothstep(7, 21, dLake);
  h -= basin * 4.0;

  // Flatten the starting meadow a little.
  const dSpawn = Math.hypot(x - SPAWN.x, z - SPAWN.z);
  const flat = 1 - smoothstep(3, 16, dSpawn);
  const meadow = 0.62 + 0.12 * Math.sin(x * 0.09 + z * 0.06);
  h = lerp(h, meadow, flat * 0.8);

  // Dry land beyond the lake should never dip below the water line.
  if (dLake > 23) h = Math.max(h, 0.02 + 0.08 * Math.sin(x * 0.05) * Math.cos(z * 0.06));

  // Ring of mountains enclosing the valley.
  const rim = smoothstep(53, 88, rr);
  h += rim * rim * 32;
  h += smoothstep(90, 108, rr) * 8;
  return h;
}

export function slopeAt(x, z) {
  const e = 0.75;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

export function isDryLand(x, z) {
  const h = heightAt(x, z);
  const dLake = Math.hypot(x - LAKE.x, z - LAKE.z);
  const wet = dLake < 24 && h < WATER_LEVEL + 0.22;
  return !wet && Math.hypot(x, z) < BOUND_RADIUS && h < 11;
}

/** Sun height / daylight factor for a 0..1 time-of-day value. */
export function skyInfo(t) {
  const phase = (t - 0.23) * Math.PI * 2;
  const sunElev = Math.sin(phase);
  const daylight = smoothstep(-0.12, 0.22, sunElev);
  return { phase, sunElev, daylight, isNight: daylight < 0.45 };
}

// ————————————————————————————————————————————————————————————————
//  World
// ————————————————————————————————————————————————————————————————

const C = (hex) => new THREE.Color(hex);
const PALETTE = {
  topDay: C('#3f86c9'),
  topDusk: C('#6f6d9e'),
  topNight: C('#07142a'),
  horizonDay: C('#c4e3ec'),
  horizonDusk: C('#ffad6e'),
  horizonNight: C('#1c2f49'),
  bottomDay: C('#a9bfa4'),
  bottomDusk: C('#c3966e'),
  bottomNight: C('#162a2d'),
  fogDay: C('#bfd9dc'),
  fogNight: C('#1c2e3a'),
  sunDay: C('#ffe7b6'),
  sunDusk: C('#ff9a55'),
  moon: C('#a9c2ea'),
  hemiSkyDay: C('#cbe6ff'),
  hemiSkyNight: C('#243a63'),
  hemiGroundDay: C('#7f8454'),
  hemiGroundNight: C('#101b1c'),
  waterDay: C('#2c94ac'),
  waterNight: C('#0e3248'),
  cloudDay: C('#fff6e2'),
  cloudDusk: C('#ffb280'),
  cloudNight: C('#273347'),
};

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.root = new THREE.Group();
    this.root.name = 'world';
    scene.add(this.root);
    this.rng = makeRng(0xd1a0);
    this.obstacles = [];
    this.treeSpots = [];
    this.bushSpots = [];
    this.bushes = [];
    this.clouds = null;
    this._cloudClock = 0;
    this._tempA = new THREE.Color();
    this._tempB = new THREE.Color();
    this._sunDir = new THREE.Vector3();
    this.daylight = 1;
    this.isNight = false;

    this.buildShoreRadii();
    this.buildSky();
    this.buildTerrain();
    this.buildWater();
    this.buildBushes();
    this.buildScenery();
    this.buildClouds();
    this.setLightForTime(START_TIME, new THREE.Vector3(0, 0, 0), null, 0);
  }

  // ---------- shoreline helpers ----------

  buildShoreRadii() {
    const N = 180;
    this.shoreRadii = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU;
      let found = 21;
      for (let r = 3; r <= 34; r += 0.25) {
        const h = heightAt(LAKE.x + Math.cos(a) * r, LAKE.z + Math.sin(a) * r);
        if (h > WATER_LEVEL + 0.12) { found = r; break; }
      }
      this.shoreRadii[i] = found;
    }
  }

  shoreRadius(angle) {
    const n = this.shoreRadii.length;
    let u = (angle / TAU) * n;
    u = ((u % n) + n) % n;
    const i0 = Math.floor(u), i1 = (i0 + 1) % n;
    return lerp(this.shoreRadii[i0], this.shoreRadii[i1], u - i0);
  }

  /** signed-ish distance from the lake shore (negative when in the lake) */
  waterDistance(x, z) {
    const dx = x - LAKE.x, dz = z - LAKE.z;
    const d = Math.hypot(dx, dz);
    if (d > 40) return Infinity;
    return d - this.shoreRadius(Math.atan2(dz, dx));
  }

  // ---------- sky ----------

  buildSky() {
    this.skyUniforms = {
      uTop: { value: PALETTE.topDay.clone() },
      uHorizon: { value: PALETTE.horizonDay.clone() },
      uBottom: { value: PALETTE.bottomDay.clone() },
    };
    const geo = new THREE.SphereGeometry(330, 32, 20);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: [
        'varying vec3 vDir;',
        'void main() {',
        '  vDir = position;',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        '  gl_Position = projectionMatrix * mv;',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom;',
        'varying vec3 vDir;',
        'void main() {',
        '  float y = normalize(vDir).y;',
        '  vec3 col = mix(uHorizon, uTop, pow(clamp(y, 0.0, 1.0), 0.52));',
        '  col = mix(col, uBottom, smoothstep(0.0, -0.30, y));',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}',
      ].join('\n'),
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -2;
    this.scene.add(this.sky);
    // Keep the dome centred on the viewer.
    this._skyCentre = new THREE.Vector3();

    // Stars
    const starGeo = new THREE.BufferGeometry();
    const srng = makeRng(0x57a25);
    const starPos = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const a = srng.range(0, TAU);
      const y = srng.range(0.05, 1);
      const r = Math.sqrt(1 - y * y);
      starPos[i * 3] = Math.cos(a) * r * 300;
      starPos[i * 3 + 1] = y * 300;
      starPos[i * 3 + 2] = Math.sin(a) * r * 300;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xeaf1ff, size: 1.8, sizeAttenuation: false, transparent: true,
      opacity: 0, depthWrite: false, fog: false, toneMapped: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -1;
    this.scene.add(this.stars);

    // Soft glow sprite texture
    const makeGlow = (stops) => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      for (const [p, col] of stops) grad.addColorStop(p, col);
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };
    const sunTex = makeGlow([[0, 'rgba(255,250,225,1)'], [0.18, 'rgba(255,238,180,.95)'], [0.42, 'rgba(255,191,104,.32)'], [1, 'rgba(255,160,60,0)']]);
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunTex, color: 0xffe2a6, transparent: true, opacity: 1, depthWrite: false,
      depthTest: true, fog: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    this.sunSprite.scale.setScalar(125);
    this.sunSprite.renderOrder = -1;
    this.scene.add(this.sunSprite);

    const moonTex = makeGlow([[0, 'rgba(245,248,255,1)'], [0.35, 'rgba(206,224,255,.9)'], [0.5, 'rgba(154,187,240,.2)'], [1, 'rgba(120,160,235,0)']]);
    this.moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: moonTex, color: 0xd8e6ff, transparent: true, opacity: 0, depthWrite: false,
      depthTest: true, fog: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    this.moonSprite.scale.setScalar(52);
    this.moonSprite.renderOrder = -1;
    this.scene.add(this.moonSprite);

    this.scene.fog = new THREE.FogExp2(PALETTE.fogDay.getHex(), 0.0042);

    this.hemi = new THREE.HemisphereLight(0xcbe6ff, 0x7f8454, 0.9);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xffe6b5, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 0.5;
    this.sun.shadow.camera.far = 170;
    this.sun.shadow.camera.left = -42;
    this.sun.shadow.camera.right = 42;
    this.sun.shadow.camera.top = 42;
    this.sun.shadow.camera.bottom = -42;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;
    this.scene.add(this.sun);

    // A soft cool fill light from the viewer's side lifts the heroes out of
    // tree shadows without flattening the sunny side of the valley.
    this.fill = new THREE.DirectionalLight(0xc8dcff, 0.36);
    this.fill.position.set(28, 36, 54);
    this.scene.add(this.fill);
  }

  // ---------- terrain ----------

  buildTerrain() {
    const seg = 140;
    const geo = new THREE.PlaneGeometry(220, 220, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const c2 = new THREE.Color();
    const c3 = new THREE.Color();
    const cGrassA = new THREE.Color(0x4c7534);
    const cGrassB = new THREE.Color(0x7f9c43);
    const cGrassDry = new THREE.Color(0x938b47);
    const cSand = new THREE.Color(0xc1a972);
    const cMud = new THREE.Color(0x6d6e4c);
    const cRockA = new THREE.Color(0x5b5e52);
    const cRockB = new THREE.Color(0x999b8d);
    const cSnow = new THREE.Color(0xd8dbce);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = heightAt(x, z);
      pos.setY(i, h);
      const sl = slopeAt(x, z);
      const n1 = Math.sin(x * 0.33 + z * 0.17) * 0.5 + Math.sin(x * 0.19 - z * 0.29) * 0.5;
      const n2 = Math.sin(x * 0.11 + 2.0) * Math.cos(z * 0.13 - 1.1);

      c.copy(cGrassA).lerp(cGrassB, clamp(0.5 + n1 * 0.42 + n2 * 0.22, 0, 1));
      if (h > 2.8) {
        c.lerp(cGrassDry, smoothstep(2.8, 6.5, h) * 0.7);
        c.lerp(cRockA, smoothstep(5.5, 12, h) * 0.7);
      }
      if (sl > 0.38) {
        c3.copy(cRockA).lerp(cRockB, clamp(n2 * 0.5 + 0.5, 0, 1));
        c.lerp(c3, smoothstep(0.38, 1.15, sl) * 0.9);
      }
      c.lerp(cSnow, smoothstep(15.5, 24, h) * 0.8);
      if (h < WATER_LEVEL + 0.32) {
        c2.copy(cMud).lerp(cSand, smoothstep(WATER_LEVEL - 0.9, WATER_LEVEL + 0.1, h) * 0.7);
        c.lerp(c2, smoothstep(WATER_LEVEL + 0.34, WATER_LEVEL - 0.1, h));
      } else if (h < WATER_LEVEL + 0.95) {
        c.lerp(cSand, (1 - smoothstep(WATER_LEVEL + 0.35, WATER_LEVEL + 0.95, h)) * 0.86);
      }
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.98, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    this.root.add(mesh);
    this.terrain = mesh;
  }

  buildWater() {
    const size = 52, seg = 30;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, 0);
    this.waterGeo = geo;
    this.waterBase = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      this.waterBase[i * 2] = pos.getX(i);
      this.waterBase[i * 2 + 1] = pos.getZ(i);
    }
    this.waterMat = new THREE.MeshStandardMaterial({
      color: PALETTE.waterDay.clone(), transparent: true, opacity: 0.82,
      roughness: 0.18, metalness: 0.12, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, this.waterMat);
    mesh.position.set(LAKE.x, WATER_LEVEL, LAKE.z);
    mesh.receiveShadow = true;
    mesh.name = 'water';
    this.root.add(mesh);
    this.water = mesh;
  }

  // ---------- bushes (herbivore food) ----------

  buildBushes() {
    this.bushMat = {
      leafA: new THREE.MeshStandardMaterial({ color: 0x59853a, roughness: 0.9, flatShading: true }),
      leafB: new THREE.MeshStandardMaterial({ color: 0x7fa346, roughness: 0.9, flatShading: true }),
      leafC: new THREE.MeshStandardMaterial({ color: 0xa5be58, roughness: 0.9, flatShading: true }),
      stem: new THREE.MeshStandardMaterial({ color: 0x5f4a2d, roughness: 1, flatShading: true }),
    };
    const ico = new THREE.IcosahedronGeometry(1, 1);
    const leafGeo = new THREE.ConeGeometry(0.16, 0.9, 5);

    for (const anchor of BUSH_ANCHORS) {
      const spot = this.findLandNear(anchor.x, anchor.z, 8, 3.2);
      const x = spot.x, z = spot.z;
      // avoid bushes too close to one another
      if (this.bushSpots.some((b) => Math.hypot(b.x - x, b.z - z) < 5)) continue;
      this.bushSpots.push({ x, z });
      const group = new THREE.Group();
      group.position.set(x, heightAt(x, z), z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.26, 0.65, 5), this.bushMat.stem);
      base.position.y = 0.24;
      base.castShadow = true;
      group.add(base);
      const clusters = [];
      const offs = [[0, 0.72, 0], [-0.55, 0.55, 0.2], [0.5, 0.58, -0.25]];
      for (let k = 0; k < 3; k++) {
        const cl = new THREE.Group();
        const [ox, oy, oz] = offs[k];
        cl.position.set(ox, oy, oz);
        const blobs = [
          [0, 0.1, 0, 0.55, 0.46, 0.53],
          [0.38, -0.08, 0.18, 0.4, 0.34, 0.4],
          [-0.34, -0.06, -0.2, 0.38, 0.36, 0.38],
        ];
        blobs.forEach(([bx, by, bz, sx, sy, sz], j) => {
          const m = new THREE.Mesh(ico, this.bushMat[j === 0 ? 'leafB' : j === 1 ? 'leafA' : 'leafC']);
          m.position.set(bx, by, bz);
          m.scale.set(sx, sy, sz);
          m.rotation.y = k * 1.1 + j;
          m.castShadow = true;
          cl.add(m);
        });
        for (let l = 0; l < 3; l++) {
          const leaf = new THREE.Mesh(leafGeo, this.bushMat.leafC);
          const ang = (l / 3) * TAU + k * 0.8;
          leaf.position.set(Math.cos(ang) * 0.34, 0.42, Math.sin(ang) * 0.34);
          leaf.rotation.set(0.95, ang, -0.45);
          leaf.scale.set(0.55, 0.8, 0.55);
          cl.add(leaf);
        }
        group.add(cl);
        clusters.push(cl);
      }
      group.scale.setScalar(1.05 + (this.rng.next() * 0.3));
      this.root.add(group);
      const bush = {
        id: this.bushes.length, x, z, group, clusters,
        remaining: 3, max: 3, regrow: 0,
      };
      this.bushes.push(bush);
    }
    this.applyBushVisuals();
  }

  applyBushVisuals() {
    for (const b of this.bushes) {
      for (let i = 0; i < b.clusters.length; i++) b.clusters[i].visible = i < b.remaining;
    }
  }

  resetBushes() {
    for (const b of this.bushes) { b.remaining = b.max; b.regrow = 0; }
    this.applyBushVisuals();
  }

  /** returns true when any bush changed state */
  tickBushes(dt) {
    let changed = false;
    for (const b of this.bushes) {
      if (b.remaining < b.max) {
        if (b.regrow <= 0) b.regrow = 26;
        b.regrow -= dt;
        if (b.regrow <= 0) {
          b.remaining++;
          b.regrow = b.remaining < b.max ? 26 : 0;
          changed = true;
        }
      }
    }
    if (changed) this.applyBushVisuals();
    return changed;
  }

  // ---------- scatter helpers ----------

  findLandNear(cx, cz, radius = 8, minLakeDist = 2.5, rng = this.rng) {
    for (let i = 0; i < 80; i++) {
      const a = rng.range(0, TAU);
      const r = Math.sqrt(rng.next()) * radius;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (!isDryLand(x, z)) continue;
      if (heightAt(x, z) < WATER_LEVEL + 0.75) continue;
      if (this.waterDistance(x, z) < minLakeDist) continue;
      if (slopeAt(x, z) > 0.55) continue;
      return { x, z };
    }
    return { x: cx, z: cz };
  }

  spotIsFree(x, z, minSpawn = 6, minBush = 2.7) {
    if (!isDryLand(x, z)) return false;
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < minSpawn) return false;
    if (heightAt(x, z) > 7.6) return false;
    if (slopeAt(x, z) > 0.55) return false;
    for (const b of this.bushSpots) if (Math.hypot(b.x - x, b.z - z) < minBush) return false;
    for (const a of HERD_ANCHORS) if (Math.hypot(a.x - x, a.z - z) < 5) return false;
    if (Math.hypot(BOSS_HOME.x - x, BOSS_HOME.z - z) < 6) return false;
    return true;
  }

  // ---------- scenery (trees, rocks, ferns, grass) ----------

  buildScenery() {
    const rng = this.rng;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // ---- Tree placement: clustered forests + scattered singles ----
    const clusters = [
      [30, 20, 8], [-30, 5, 8], [-32, -28, 8], [42, -40, 9], [-8, 36, 8],
      [20, 36, 7], [5, -34, 7], [-50, 15, 7], [48, 15, 6], [-6, -38, 6],
      [34, -8, 6], [-22, 41, 6], [12, 42, 5], [-43, -14, 6],
    ];
    const addTree = (x, z, minSpawn = 8) => {
      if (!this.spotIsFree(x, z, minSpawn, 2.4)) return false;
      if (this.treeSpots.some((t) => Math.hypot(t.x - x, t.z - z) < 2.4)) return false;
      const h = heightAt(x, z);
      const conifer = h > 3.6 || rng.next() < 0.34;
      const s = rng.range(0.8, 1.25) * (conifer ? 1 : 1.08);
      this.treeSpots.push({ x, z, type: conifer ? 'conifer' : 'broad', s, rot: rng.range(0, TAU), tone: rng.range(0, 1) });
      this.obstacles.push({ x, z, r: 0.62 * s });
      return true;
    };
    for (const [cx, cz, cr] of clusters) {
      const centre = this.findLandNear(cx, cz, 7, 4);
      let added = 0;
      for (let i = 0; i < 26 && added < 8; i++) {
        const a = rng.range(0, TAU), r = rng.range(1.5, cr);
        const x = centre.x + Math.cos(a) * r, z = centre.z + Math.sin(a) * r;
        if (addTree(x, z, 7)) added++;
      }
    }
    let singles = 0, tries = 0;
    while (singles < 64 && tries++ < 500) {
      const a = rng.range(0, TAU), r = Math.sqrt(rng.next()) * 61;
      if (addTree(Math.cos(a) * r, Math.sin(a) * r, 10)) singles++;
    }

    const conifers = this.treeSpots.filter((t) => t.type === 'conifer');
    const broads = this.treeSpots.filter((t) => t.type === 'broad');

    // ---- conifers: instanced trunks + 3 cone tiers ----
    {
      const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 1, 6);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a30, roughness: 1 });
      const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, conifers.length);
      trunk.castShadow = true; trunk.receiveShadow = true;
      const tiers = [
        { y: 3.85, h: 3.4, r: 1.85, shade: 0.72 },
        { y: 5.1, h: 2.8, r: 1.42, shade: 0.86 },
        { y: 6.25, h: 2.3, r: 0.98, shade: 1.0 },
      ];
      const coneGeo = new THREE.ConeGeometry(1, 1, 7);
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });
      const canopy = tiers.map((t) => {
        const m = new THREE.InstancedMesh(coneGeo, canopyMat, conifers.length);
        m.castShadow = true;
        return m;
      });
      conifers.forEach((t, i) => {
        const y = heightAt(t.x, t.z);
        dummy.position.set(t.x, y + 1.45 * t.s, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(t.s, 2.9 * t.s, t.s);
        dummy.updateMatrix(); trunk.setMatrixAt(i, dummy.matrix);
        tiers.forEach((tier, j) => {
          dummy.position.set(t.x, y + tier.y * t.s, t.z);
          dummy.rotation.set(0, t.rot + j * 0.45, 0);
          dummy.scale.set(tier.r * t.s, tier.h * t.s, tier.r * t.s);
          dummy.updateMatrix(); canopy[j].setMatrixAt(i, dummy.matrix);
          color.setHSL(0.31 + t.tone * 0.03, 0.27 + t.tone * 0.08, 0.255 * tier.shade + t.tone * 0.04);
          canopy[j].setColorAt(i, color);
        });
      });
      this.root.add(trunk, ...canopy);
      [trunk, ...canopy].forEach((m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
    }

    // ---- broadleaf trees: instanced trunks + leaf blobs ----
    {
      const trunkGeo = new THREE.CylinderGeometry(0.19, 0.36, 1, 6);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x715339, roughness: 1 });
      const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, broads.length);
      trunk.castShadow = true; trunk.receiveShadow = true;
      const blobGeo = new THREE.IcosahedronGeometry(1, 1);
      const blobMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
      const blobs = new THREE.InstancedMesh(blobGeo, blobMat, broads.length * 3);
      blobs.castShadow = true;
      const offs = [
        [0, 4.9, 0, 1.95, 1.35, 1.95, 0.0],
        [-1.05, 4.35, 0.25, 1.35, 1.15, 1.3, -0.05],
        [0.95, 4.45, -0.3, 1.35, 1.2, 1.3, 0.06],
      ];
      broads.forEach((t, i) => {
        const y = heightAt(t.x, t.z);
        dummy.position.set(t.x, y + 1.8 * t.s, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(t.s, 3.7 * t.s, t.s);
        dummy.updateMatrix(); trunk.setMatrixAt(i, dummy.matrix);
        offs.forEach((o, j) => {
          const cr = Math.cos(t.rot), sr = Math.sin(t.rot);
          dummy.position.set(t.x + (o[0] * cr + o[2] * sr) * t.s, y + o[1] * t.s, t.z + (-o[0] * sr + o[2] * cr) * t.s);
          dummy.rotation.set(o[6], t.rot, 0.12 * (j - 1));
          dummy.scale.set(o[3] * t.s, o[4] * t.s, o[5] * t.s);
          dummy.updateMatrix(); blobs.setMatrixAt(i * 3 + j, dummy.matrix);
          color.setHSL(0.25 + t.tone * 0.045, 0.32 + t.tone * 0.1, 0.3 + j * 0.018 + t.tone * 0.055);
          blobs.setColorAt(i * 3 + j, color);
        });
      });
      this.root.add(trunk, blobs);
      trunk.instanceMatrix.needsUpdate = true;
      blobs.instanceMatrix.needsUpdate = true;
      if (blobs.instanceColor) blobs.instanceColor.needsUpdate = true;
    }

    // ---- rocks ----
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98, flatShading: true });
    const rockList = [];
    let rt = 0;
    while (rockList.length < 76 && rt++ < 700) {
      const a = rng.range(0, TAU), r = Math.sqrt(rng.next()) * 62;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!this.spotIsFree(x, z, 6.5, 2.2)) continue;
      if (rockList.some((o) => Math.hypot(o.x - x, o.z - z) < 2.2)) continue;
      const s = rng.range(0.3, 1.35) * (rng.next() < 0.12 ? 2.1 : 1);
      rockList.push({ x, z, s, rot: rng.range(0, TAU), yaw: rng.range(0, TAU), tone: rng.range(0, 1) });
      if (s > 0.95) this.obstacles.push({ x, z, r: s * 0.78 });
    }
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockList.length);
    rocks.castShadow = true; rocks.receiveShadow = true;
    rockList.forEach((o, i) => {
      const y = heightAt(o.x, o.z);
      dummy.position.set(o.x, y + o.s * 0.42, o.z);
      dummy.rotation.set(o.rot, o.yaw, o.rot * 0.3);
      dummy.scale.set(o.s * 1.25, o.s * 0.78, o.s * 1.05);
      dummy.updateMatrix(); rocks.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.14 + o.tone * 0.03, 0.09 + o.tone * 0.04, 0.38 + o.tone * 0.13);
      rocks.setColorAt(i, color);
    });
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.root.add(rocks);

    // ---- ferns (5 instanced fronds per fern) ----
    const fernCount = 150;
    const frondGeo = new THREE.ConeGeometry(0.14, 1, 4);
    const frondMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, fernCount * 5);
    fronds.castShadow = false;
    let fi = 0, ft = 0;
    while (fi < fernCount && ft++ < 900) {
      const a = rng.range(0, TAU), r = Math.sqrt(rng.next()) * 58;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!isDryLand(x, z) || heightAt(x, z) < WATER_LEVEL + 0.7 || slopeAt(x, z) > 0.55) continue;
      if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 2.5) continue;
      const y = heightAt(x, z), s = rng.range(0.65, 1.2), baseRot = rng.range(0, TAU);
      for (let j = 0; j < 5; j++) {
        const ang = baseRot + (j / 5) * TAU;
        dummy.position.set(x + Math.cos(ang) * 0.36 * s, y + 0.32 * s, z + Math.sin(ang) * 0.36 * s);
        dummy.rotation.set(0.95, ang, 0.15);
        dummy.scale.set(0.8 * s, 0.95 * s, 0.55 * s);
        dummy.updateMatrix(); fronds.setMatrixAt(fi * 5 + j, dummy.matrix);
        color.setHSL(0.27 + rng.next() * 0.05, 0.43, 0.33 + rng.next() * 0.08);
        fronds.setColorAt(fi * 5 + j, color);
      }
      fi++;
    }
    fronds.count = fi * 5;
    fronds.instanceMatrix.needsUpdate = true;
    if (fronds.instanceColor) fronds.instanceColor.needsUpdate = true;
    this.root.add(fronds);

    // ---- grass tufts ----
    const grassGeo = new THREE.ConeGeometry(0.055, 0.62, 3);
    const grassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    const grassCount = 950;
    const grass = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
    grass.receiveShadow = true;
    let gi = 0, gt = 0;
    while (gi < grassCount && gt++ < 3000) {
      const a = rng.range(0, TAU), r = Math.sqrt(rng.next()) * 62;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = heightAt(x, z);
      if (y < WATER_LEVEL + 0.55 || !isDryLand(x, z)) continue;
      const s = rng.range(0.65, 1.5);
      dummy.position.set(x, y + 0.25 * s, z);
      dummy.rotation.set(rng.range(-0.25, 0.25), rng.range(0, TAU), rng.range(-0.25, 0.25));
      dummy.scale.set(s, s, s);
      dummy.updateMatrix(); grass.setMatrixAt(gi, dummy.matrix);
      color.setHSL(0.23 + rng.next() * 0.08, 0.4 + rng.next() * 0.15, 0.31 + rng.next() * 0.13);
      grass.setColorAt(gi, color);
      gi++;
    }
    grass.count = gi;
    grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    this.root.add(grass);

    // ---- little meadow flowers ----
    const flowerGeo = new THREE.IcosahedronGeometry(0.085, 0);
    const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
    const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, 200);
    const flowerCols = [0xf4e8bb, 0xffd26a, 0xd5b6e8, 0xf3b3a1, 0xe8e6da];
    let fli = 0, flt = 0;
    while (fli < 200 && flt++ < 800) {
      const a = rng.range(0, TAU), r = Math.sqrt(rng.next()) * 59;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = heightAt(x, z);
      if (y < WATER_LEVEL + 0.8 || !isDryLand(x, z) || slopeAt(x, z) > 0.5) continue;
      dummy.position.set(x, y + 0.32, z);
      dummy.rotation.set(0, rng.range(0, TAU), 0);
      const s = rng.range(0.6, 1.4);
      dummy.scale.set(s, s * 0.7, s);
      dummy.updateMatrix(); flowers.setMatrixAt(fli, dummy.matrix);
      color.set(flowerCols[Math.floor(rng.next() * flowerCols.length)]);
      flowers.setColorAt(fli, color);
      fli++;
    }
    flowers.count = fli;
    flowers.instanceMatrix.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    this.root.add(flowers);
  }

  // ---------- clouds ----------

  buildClouds() {
    const rng = makeRng(0xc10d);
    const group = new THREE.Group();
    this.cloudMat = new THREE.MeshStandardMaterial({ color: 0xfff4e0, roughness: 1, metalness: 0, transparent: true, opacity: 0.82, depthWrite: false });
    const geo = new THREE.SphereGeometry(1, 9, 6);
    this.cloudList = [];
    for (let i = 0; i < 9; i++) {
      const c = new THREE.Group();
      const n = 3 + (i % 2);
      for (let j = 0; j < n; j++) {
        const m = new THREE.Mesh(geo, this.cloudMat);
        m.position.set((j - (n - 1) / 2) * 5.4 + rng.range(-1, 1), rng.range(-0.6, 0.6), rng.range(-1, 1));
        const sc = rng.range(2.4, 4.6);
        m.scale.set(sc * 1.8, sc * 0.55, sc);
        c.add(m);
      }
      c.position.set(rng.range(-95, 95), rng.range(31, 46), rng.range(-100, 40));
      c.userData.speed = rng.range(0.3, 0.85);
      c.userData.span = 230;
      group.add(c);
      this.cloudList.push(c);
    }
    this.clouds = group;
    this.scene.add(group);
  }

  // ---------- day / night ----------

  setLightForTime(t, focus, camera, dt = 0) {
    const info = skyInfo(t);
    this.daylight = info.daylight;
    this.isNight = info.isNight;
    const { daylight, sunElev, phase } = info;
    const L = this;
    const mixc = (out, night, day, k = daylight) => out.copy(night).lerp(day, k);
    // Sunset warmth peaks near the horizon.
    const dusk = smoothstep(-0.18, 0.04, sunElev) * (1 - smoothstep(0.04, 0.36, sunElev));

    const top = L._tempA.copy(PALETTE.topNight).lerp(PALETTE.topDay, daylight).lerp(PALETTE.topDusk, dusk * 0.55);
    const horizon = L._tempB.copy(PALETTE.horizonNight).lerp(PALETTE.horizonDay, daylight).lerp(PALETTE.horizonDusk, dusk * 0.85);
    this.skyUniforms.uTop.value.copy(top);
    this.skyUniforms.uHorizon.value.copy(horizon);
    this.skyUniforms.uBottom.value.copy(PALETTE.bottomNight).lerp(PALETTE.bottomDay, daylight).lerp(PALETTE.bottomDusk, dusk * 0.7);
    this.scene.fog.color.copy(PALETTE.fogNight).lerp(PALETTE.fogDay, daylight).lerp(PALETTE.horizonDusk, dusk * 0.45);

    this.starMat.opacity = (1 - daylight) * 0.95;
    this.hemi.color.copy(PALETTE.hemiSkyNight).lerp(PALETTE.hemiSkyDay, daylight);
    this.hemi.groundColor.copy(PALETTE.hemiGroundNight).lerp(PALETTE.hemiGroundDay, daylight);
    this.hemi.intensity = lerp(0.68, 1.05, daylight);
    this.sun.color.copy(PALETTE.moon).lerp(PALETTE.sunDay, daylight).lerp(PALETTE.sunDusk, dusk * 0.65);
    this.sun.intensity = lerp(0.68, 2.55, daylight) + dusk * 0.3;
    this.fill.intensity = lerp(0.14, 0.38, daylight);
    this.waterMat.color.copy(PALETTE.waterNight).lerp(PALETTE.waterDay, daylight);
    this.cloudMat.color.copy(PALETTE.cloudNight).lerp(PALETTE.cloudDay, daylight).lerp(PALETTE.cloudDusk, dusk * 0.7);

    // Sun position: rises in +X, sets in -X. During night the directional light
    // becomes a cool moon light from above.
    const sunDir = this._sunDir;
    if (sunElev > -0.06) {
      sunDir.set(Math.cos(phase), Math.max(sunElev, 0.14), -0.45).normalize();
    } else {
      sunDir.set(-0.38, 0.72, 0.25).normalize();
    }
    const fx = focus ? focus.x : 0, fz = focus ? focus.z : 0;
    const fy = focus ? (focus.y || 0) : 0;
    this.sun.position.set(fx + sunDir.x * 72, fy + sunDir.y * 72 + 2, fz + sunDir.z * 72);
    this.sunTarget.position.set(fx, fy, fz);
    this.sunTarget.updateMatrixWorld();

    if (camera) {
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
      this.sky.position.set(cx, cy, cz);
      this.stars.position.set(cx, cy, cz);
      // Sun sprite appears on the sunrise→sunset arc.
      const sxp = cx + Math.cos(phase) * 290;
      const syp = cy + Math.sin(phase) * 230;
      this.sunSprite.position.set(sxp, syp, cz - 150);
      this.sunSprite.material.opacity = clamp(daylight * 1.15 + dusk * 0.45 - 0.05, 0, 1);
      this.sunSprite.visible = sunElev > -0.12;
      // Moon is roughly opposite the sun.
      this.moonSprite.position.set(cx - Math.cos(phase) * 220, cy - Math.sin(phase) * 170 + 95, cz - 190);
      this.moonSprite.material.opacity = clamp(1 - daylight * 1.4, 0, 0.95);
      this.moonSprite.visible = this.moonSprite.material.opacity > 0.01;
    }
  }

  /** Advance water & cloud animation. `t` is time-of-day, `focus` the camera target. */
  update(dt, t, focus, camera, elapsed) {
    this.setLightForTime(t, focus, camera, dt);
    // Water ripple
    const wp = this.waterGeo.attributes.position;
    const clock = elapsed || 0;
    for (let i = 0; i < wp.count; i++) {
      const bx = this.waterBase[i * 2], bz = this.waterBase[i * 2 + 1];
      wp.setY(i, Math.sin(bx * 0.55 + clock * 0.9) * 0.035 + Math.sin(bz * 0.75 - clock * 1.15) * 0.03);
    }
    wp.needsUpdate = true;
    // Clouds drift gently
    if (this.clouds) {
      for (const c of this.cloudList) {
        c.position.x += c.userData.speed * dt;
        if (c.position.x > 115) c.position.x = -115;
      }
      this._cloudClock += dt;
    }
  }

  // ---------- collision helpers ----------

  blocked(x, z, radius) {
    for (const o of this.obstacles) {
      const d = Math.hypot(x - o.x, z - o.z);
      if (d < o.r + radius) return o;
    }
    return null;
  }

  /** Terrain walkability: keeps actors out of the lake and inside the valley ring. */
  walkable(x, z, radius = 0) {
    if (Math.hypot(x, z) > BOUND_RADIUS) return false;
    if (this.blocked(x, z, radius)) return false;
    const h = heightAt(x, z);
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < 25 && h < WATER_LEVEL + 0.16) return false;
    if (slopeAt(x, z) > 1.5) return false;
    return true;
  }
}
