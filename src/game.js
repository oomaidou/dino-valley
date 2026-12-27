import * as THREE from 'three';
import { SPECIES, createDinoModel, animateDino, setDinoFlash, disposeDinoModel } from './dino.js';
import {
  heightAt, slopeAt, isDryLand, skyInfo, makeRng, clamp, lerp, angleDelta, TAU,
  WATER_LEVEL, LAKE, SPAWN, HERD_SPAWN, RAPTOR_ANCHORS, BOSS_HOME,
  DAY_LENGTH, SURVIVE_DAYS, START_TIME, BOUND_RADIUS,
} from './world.js';

export const TOTAL_SECONDS = DAY_LENGTH * SURVIVE_DAYS;

export const PLAYER_CFG = {
  trex: {
    maxHp: 110, speed: 7.9, sprintMult: 1.55, attack: 32, range: 4.55, arc: 1.02,
    cooldown: 0.62, knockback: 0.75, hungerRate: 0.40, thirstRate: 0.50, hpRegen: 0.75,
    radius: 0.95, diet: 'carnivore',
  },
  trike: {
    maxHp: 125, speed: 7.0, sprintMult: 1.42, attack: 36, range: 4.25, arc: 0.95,
    cooldown: 0.74, knockback: 3.2, hungerRate: 0.36, thirstRate: 0.50, hpRegen: 0.75,
    radius: 1.12, diet: 'herbivore',
  },
};

const PREY_CFG = {
  hp: 46, wanderSpeed: 2.35, fleeSpeed: 7.6, alertDay: 10, alertNight: 13,
};
const RAPTOR_CFG = {
  hp: 50, speed: 7.05, range: 2.6, damage: 6, cooldown: 1.05,
  aggroDay: 14, aggroNight: 26, leash: 32,
};
const BOSS_CFG = {
  hp: 240, speed: 6.5, range: 4.4, damage: 13, cooldown: 1.35,
  aggroDay: 17, aggroNight: 28, leash: 38,
};
const JUVENILE_HP = 64;

const pick = (rng, arr) => arr[Math.floor(rng.next() * arr.length)];

// ————————————————————————————————————————————————————————————————
//  Game
// ————————————————————————————————————————————————————————————————

export class Game {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.group = new THREE.Group();
    this.group.name = 'actors';
    scene.add(this.group);
    this.fxGroup = new THREE.Group();
    this.fxGroup.name = 'effects';
    scene.add(this.fxGroup);

    this.audio = null;
    this.onNotify = null;
    this.onEnd = null;
    this.mode = 'menu';
    this.species = 'trex';
    this.cfg = PLAYER_CFG.trex;
    this.player = null;
    this.actors = [];
    this.juveniles = [];
    this.floaters = [];
    this.input = { mx: 0, mz: 0, sprint: false, attack: false, interact: false };
    this.nextId = 1;
    this.rng = makeRng(0xd1a0);
    this.elapsed = 0;
    this.timeOfDay = START_TIME;
    this.day = 1;
    this.isNight = false;
    this.hunger = 100;
    this.thirst = 100;
    this.stamina = 100;
    this.stats = {};
    this.result = null;
    this.initParticles();
  }

  // ---------- messages / audio helpers ----------

  notify(text, tone = 'info') {
    if (this.onNotify) this.onNotify(text, tone);
  }

  sound(name, ...args) {
    const fn = this.audio && this.audio[name];
    if (typeof fn === 'function') fn.apply(this.audio, args);
  }

  // ---------- start / reset ----------

  start(speciesId) {
    if (!PLAYER_CFG[speciesId]) speciesId = 'trex';
    this.clearActors();
    this.clearParticles();
    this.species = speciesId;
    this.cfg = PLAYER_CFG[speciesId];
    this.rng = makeRng(0xd1a0);
    this.mode = 'playing';
    this.result = null;
    this.elapsed = 0;
    this.timeOfDay = START_TIME;
    this.day = 1;
    this.isNight = skyInfo(START_TIME).isNight;
    this.hunger = 100;
    this.thirst = 100;
    this.stamina = 100;
    this.exhausted = false;
    this.sprinting = false;
    this.stats = { kills: 0, preyKills: 0, meals: 0, drinks: 0, distance: 0, attacks: 0, hits: 0 };
    this.aimT = 0;
    this.aimX = SPAWN.x;
    this.aimZ = SPAWN.z - 3;
    this.interactCooldown = 0;
    this.pendingAttack = false;
    this.pendingInteract = false;
    this.hurtFlash = 0;
    this.shake = 0;
    this.lastPlayerHurt = -100;
    this.warnedHunger = false;
    this.warnedThirst = false;
    this.warnedRaptor = false;
    this.lastBossWarnAt = -100;
    this.herdCounter = 0;
    this.input = { mx: 0, mz: 0, sprint: false, attack: false, interact: false };
    this.floaters.length = 0;
    this.world.resetBushes();

    this.spawnFamily();
    this.spawnWorld();
    this.syncVisuals(0.016);
    return this.getSnapshot();
  }

  clearActors() {
    for (const a of this.actors) {
      this.group.remove(a.model);
      disposeDinoModel(a.model);
    }
    this.actors.length = 0;
    this.juveniles.length = 0;
    this.player = null;
  }

  spawnFamily() {
    const cfg = this.cfg;
    const p = this.makeDino({
      species: this.species, role: 'player', x: SPAWN.x, z: SPAWN.z, yaw: 0.32,
      hp: cfg.maxHp, variant: 0.5, name: SPECIES[this.species].name,
    });
    p.cfg = cfg;
    p.maxHp = cfg.maxHp;
    p.hp = cfg.maxHp;
    this.player = p;
    const offsets = [[-2.7, 1.5], [2.8, 1.3]];
    for (let i = 0; i < 2; i++) {
      const j = this.makeDino({
        species: this.species, role: 'juvenile',
        x: SPAWN.x + offsets[i][0], z: SPAWN.z + offsets[i][1], yaw: 0.32,
        hp: JUVENILE_HP, juvenile: true, variant: i === 0 ? 0.35 : 0.65, name: '幼崽',
      });
      j.followSide = i === 0 ? -1 : 1;
      j.followIndex = i;
      j.speed = cfg.speed * 0.95;
      j.cfg = cfg;
      this.juveniles.push(j);
    }
  }

  makeDino({ species, role, x, z, yaw = 0, hp, juvenile = false, scaleMul = 1, variant = 0.5, name }) {
    const model = createDinoModel(species, { juvenile, scaleMul, variant });
    const gy = heightAt(x, z);
    model.position.set(x, gy, z);
    model.rotation.y = yaw;
    this.group.add(model);
    const a = {
      id: this.nextId++, species, role, model, x, z, yaw, hp, maxHp: hp, alive: true,
      radius: model.userData.radius, height: model.userData.height,
      name: name || SPECIES[species].name,
      juvenile, boss: false,
      moving: false, speedNow: 0, speed: 0,
      attackT: 0, drink: 0, flash: 0, cooldown: 0, stepTimer: 0,
      state: 'idle', stateT: 0, idleT: 0, wanderT: 0, wanderX: x, wanderZ: z,
      fleeT: 0, threat: null, target: null,
      homeX: x, homeZ: z, herdId: -1, pack: -1,
      knockX: 0, knockZ: 0, knockT: 0,
      lastHurt: -100, deathT: 0, deathSide: 1, removeT: 0, bites: 0, decay: 0,
      cfg: null,
    };
    this.actors.push(a);
    return a;
  }

  findSpawnNear(cx, cz, minR, maxR, minPlayer = 12) {
    for (let i = 0; i < 60; i++) {
      const a = this.rng.range(0, TAU);
      const r = this.rng.range(minR, maxR);
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (!isDryLand(x, z) || heightAt(x, z) < WATER_LEVEL + 0.7) continue;
      if (this.world.waterDistance(x, z) < 2.5) continue;
      if (this.world.blocked(x, z, 0.6)) continue;
      if (this.actors.some((o) => Math.hypot(o.x - x, o.z - z) < 1.7)) continue;
      if (this.player && Math.hypot(x - this.player.x, z - this.player.z) < minPlayer) continue;
      return { x, z };
    }
    return null;
  }

  spawnPreyGroup(cx, cz, n, herdId) {
    const center = this.world.findLandNear(cx, cz, 7, 3, this.rng);
    let made = 0;
    for (let i = 0; i < n; i++) {
      const spot = this.findSpawnNear(center.x, center.z, 2.2, 8.5, 12) || {
        x: center.x + Math.cos(i * 2.1) * 2.5, z: center.z + Math.sin(i * 2.1) * 2.5,
      };
      const a = this.makeDino({
        species: 'hadro', role: 'prey', x: spot.x, z: spot.z, yaw: this.rng.range(0, TAU),
        hp: PREY_CFG.hp, variant: this.rng.range(0.1, 0.9), name: '副栉龙',
      });
      a.cfg = PREY_CFG;
      a.homeX = center.x; a.homeZ = center.z;
      a.herdId = herdId;
      a.wanderX = spot.x; a.wanderZ = spot.z;
      a.wanderT = this.rng.range(0.5, 3.5);
      made++;
    }
    return made;
  }

  spawnRaptorPack(anchor, packId) {
    const center = this.world.findLandNear(anchor.x, anchor.z, 7, 3, this.rng);
    for (let i = 0; i < anchor.n; i++) {
      const spot = this.findSpawnNear(center.x, center.z, 1.8, 5.5, 25) || center;
      const a = this.makeDino({
        species: 'raptor', role: 'predator', x: spot.x, z: spot.z,
        yaw: this.rng.range(0, TAU), hp: RAPTOR_CFG.hp,
        variant: this.rng.range(0.15, 0.85), name: '迅猛龙',
      });
      a.cfg = RAPTOR_CFG;
      a.homeX = center.x; a.homeZ = center.z;
      a.pack = packId;
      a.wanderX = spot.x; a.wanderZ = spot.z;
      a.wanderT = this.rng.range(0.5, 4);
    }
  }

  spawnBoss() {
    const spot = this.world.findLandNear(BOSS_HOME.x, BOSS_HOME.z, 7, 3, this.rng);
    const a = this.makeDino({
      species: 'trex', role: 'predator', x: spot.x, z: spot.z,
      yaw: this.rng.range(0, TAU), hp: BOSS_CFG.hp, scaleMul: 1.17,
      variant: 0.18, name: '成年霸王龙',
    });
    a.cfg = BOSS_CFG;
    a.boss = true;
    a.homeX = spot.x; a.homeZ = spot.z;
    a.wanderX = spot.x; a.wanderZ = spot.z;
    a.wanderT = 2;
    return a;
  }

  spawnWorld() {
    for (const anchor of HERD_SPAWN) {
      this.spawnPreyGroup(anchor.x, anchor.z, anchor.n, this.herdCounter++);
    }
    for (const anchor of RAPTOR_ANCHORS) this.spawnRaptorPack(anchor, anchor.pack);
    this.spawnBoss();
  }

  replenishPrey() {
    const alive = this.actors.filter((a) => a.role === 'prey' && a.alive).length;
    if (alive >= 5) return;
    let best = HERD_SPAWN[0], bestD = -1;
    for (const a of HERD_SPAWN) {
      const d = this.player ? Math.hypot(a.x - this.player.x, a.z - this.player.z) : 0;
      if (d > bestD) { bestD = d; best = a; }
    }
    this.spawnPreyGroup(best.x, best.z, 3, this.herdCounter++);
  }

  // ---------- particles ----------

  initParticles() {
    this.particles = [];
    this.pNext = 0;
    this.particleGeo = new THREE.IcosahedronGeometry(1, 0);
    for (let i = 0; i < 72; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false,
      });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.fxGroup.add(mesh);
      this.particles.push({ mesh, life: 0, maxLife: 1, size: 0.1, vx: 0, vy: 0, vz: 0, gravity: 4, growth: 1, opacity: 0.9 });
    }
  }

  clearParticles() {
    for (const p of this.particles) { p.life = 0; p.mesh.visible = false; }
  }

  spawnParticle({ x, y, z, vx = 0, vy = 1, vz = 0, life = 0.5, size = 0.12, color = 0xdcc79c, gravity = 4, growth = 1.6, opacity = 0.9 }) {
    const p = this.particles[this.pNext++ % this.particles.length];
    p.mesh.position.set(x, y, z);
    p.mesh.scale.setScalar(size);
    p.mesh.material.color.setHex(color);
    p.mesh.material.opacity = opacity;
    p.mesh.visible = true;
    p.life = life; p.maxLife = life; p.size = size; p.vx = vx; p.vy = vy; p.vz = vz;
    p.gravity = gravity; p.growth = growth; p.opacity = opacity;
    return p;
  }

  burst(x, y, z, { count = 4, colors = [0xdcc79c], speed = 1.2, up = 1.2, life = 0.55, size = 0.14, gravity = 4, spread = 1, growth = 1.6 } = {}) {
    for (let i = 0; i < count; i++) {
      const ang = this.rng.range(0, TAU);
      const sp = this.rng.range(0.25, speed);
      this.spawnParticle({
        x: x + this.rng.range(-0.15, 0.15), y: y + this.rng.range(0, 0.25), z: z + this.rng.range(-0.15, 0.15),
        vx: Math.cos(ang) * sp * spread, vz: Math.sin(ang) * sp * spread,
        vy: this.rng.range(0.4, up), life: life * this.rng.range(0.75, 1.15),
        size: size * this.rng.range(0.7, 1.35),
        color: pick(this.rng, colors), gravity, growth,
      });
    }
  }

  spawnDust(x, z, scale = 1) {
    this.burst(x, heightAt(x, z) + 0.1, z, {
      count: 2, colors: [0xcbb990, 0xb8a985], speed: 0.55 * scale, up: 0.55, life: 0.55,
      size: 0.16 * scale, gravity: 1.5, spread: 1, growth: 2.4,
    });
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.mesh.visible = false; continue; }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const k = p.life / p.maxLife;
      p.mesh.material.opacity = p.opacity * Math.min(1, k * 1.8);
      p.mesh.scale.setScalar(p.size * (1 + (1 - k) * (p.growth - 1)));
    }
  }

  // ---------- floaters (2D overlay reads these) ----------

  addFloater(text, x, z, color = '#ffe3a2', opts = {}) {
    this.floaters.push({
      text, color, x, z,
      y: heightAt(x, z) + (opts.y ?? 2.5),
      life: opts.life ?? 1.15, maxLife: opts.life ?? 1.15,
      size: opts.size ?? 16, rise: opts.rise ?? 0.7,
    });
  }

  updateFloaters(dt) {
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= dt;
      f.y += f.rise * dt;
      if (f.life <= 0) this.floaters.splice(i, 1);
    }
  }

  // ---------- collision & motion ----------

  /** Can this actor stand at (x,z)? */
  standable(x, z, radius = 0, useObstacles = false) {
    if (Math.hypot(x, z) > BOUND_RADIUS) return false;
    const h = heightAt(x, z);
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < 26 && h < WATER_LEVEL + 0.16) return false;
    if (h > 15 || slopeAt(x, z) > 1.7) return false;
    if (useObstacles && this.world.blocked(x, z, radius)) return false;
    return true;
  }

  tryMove(actor, dx, dz, useObstacles = false) {
    const r = actor.radius * 0.62;
    const nx = actor.x + dx, nz = actor.z + dz;
    if (this.standable(nx, nz, r, useObstacles)) { actor.x = nx; actor.z = nz; return true; }
    if (this.standable(nx, actor.z, r, useObstacles)) { actor.x = nx; return true; }
    if (this.standable(actor.x, nz, r, useObstacles)) { actor.z = nz; return true; }
    return false;
  }

  /** Rotate an actor toward a heading while staying on terrain. */
  steerAngle(actor, angle, distance, turnRate = 8, dt = 1 / 30) {
    actor.yaw += clamp(angleDelta(actor.yaw, angle), -turnRate * dt, turnRate * dt);
    let moved = this.tryMove(actor, Math.sin(angle) * distance, Math.cos(angle) * distance, false);
    if (!moved) {
      for (const off of [0.55, -0.55, 1.05, -1.05]) {
        if (this.tryMove(actor, Math.sin(angle + off) * distance, Math.cos(angle + off) * distance, false)) {
          moved = true;
          actor.yaw += clamp(angleDelta(actor.yaw, angle + off), -turnRate * dt, turnRate * dt);
          break;
        }
      }
    }
    if (moved) { actor.moving = true; }
    return moved;
  }

  steerToward(actor, tx, tz, speed, dt) {
    const dx = tx - actor.x, dz = tz - actor.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return false;
    const angle = Math.atan2(dx, dz);
    const step = Math.min(speed * dt, dist);
    const moved = this.steerAngle(actor, angle, step, 7, dt);
    if (moved) actor.speedNow = speed;
    return moved;
  }

  // ---------- clock & vitals ----------

  updateClock(dt) {
    const prevNight = this.isNight;
    this.elapsed += dt;
    this.timeOfDay = (START_TIME + this.elapsed / DAY_LENGTH) % 1;
    const info = skyInfo(this.timeOfDay);
    this.isNight = info.isNight;
    if (this.isNight !== prevNight) {
      if (this.isNight) {
        this.notify('夜幕降临 · 掠食者变得更具攻击性了', 'night');
        this.sound('nightfall');
      } else {
        this.sound('dawn');
      }
    }
    const newDay = Math.min(SURVIVE_DAYS, Math.floor(this.elapsed / DAY_LENGTH) + 1);
    if (newDay > this.day) {
      this.day = newDay;
      this.notify(`第 ${newDay} 天 · 天亮了，继续活下去`, 'banner');
      this.sound('dawn');
      this.replenishPrey();
    }
    if (this.elapsed >= TOTAL_SECONDS) {
      this.endGame('won');
      return true;
    }
    return false;
  }

  updateVitals(dt) {
    const p = this.player;
    if (!p || !p.alive) return;
    this.hunger = Math.max(0, this.hunger - this.cfg.hungerRate * dt);
    this.thirst = Math.max(0, this.thirst - this.cfg.thirstRate * dt);
    let drain = 0;
    if (this.hunger <= 0) drain += 2.4;
    if (this.thirst <= 0) drain += 3.0;
    if (drain > 0) {
      p.hp = Math.max(0, p.hp - drain * dt);
      if (p.hp <= 0) {
        this.killActor(p, null);
        return;
      }
    } else if (this.elapsed - this.lastPlayerHurt > 7 && this.hunger > 45 && this.thirst > 45) {
      p.hp = Math.min(p.maxHp, p.hp + this.cfg.hpRegen * dt);
    }
    if (this.hunger < 22 && !this.warnedHunger) {
      this.warnedHunger = true;
      this.notify(this.cfg.diet === 'carnivore' ? '肚子饿得发慌了 — 去追一只猎物吧' : '肚子饿得发慌了 — 去找一丛嫩叶吧', 'warn');
    } else if (this.hunger > 45) this.warnedHunger = false;
    if (this.thirst < 22 && !this.warnedThirst) {
      this.warnedThirst = true;
      this.notify('喉咙发干 — 去蓝湖岸边喝口水', 'warn');
    } else if (this.thirst > 45) this.warnedThirst = false;
  }

  // ---------- input actions ----------

  queueAttack() { this.pendingAttack = true; }
  queueInteract() { this.pendingInteract = true; }

  aimAt(x, z) {
    this.aimX = x; this.aimZ = z;
    this.aimT = 3.0;
  }

  // ---------- player ----------

  updatePlayer(dt) {
    const p = this.player;
    const inp = this.input;
    const ml = Math.hypot(inp.mx, inp.mz);
    const moving = ml > 0.08;
    if (this.aimT > 0) this.aimT = Math.max(0, this.aimT - dt);
    let dx = 0, dz = 0;
    if (moving) { dx = inp.mx / ml; dz = inp.mz / ml; }

    let wantYaw = null;
    if (this.aimT > 0) wantYaw = Math.atan2(this.aimX - p.x, this.aimZ - p.z);
    else if (moving) wantYaw = Math.atan2(dx, dz);
    if (wantYaw !== null) p.yaw += clamp(angleDelta(p.yaw, wantYaw), -12 * dt, 12 * dt);

    const canSprint = inp.sprint && moving && !this.exhausted && this.stamina > 0.5;
    this.sprinting = canSprint;
    if (canSprint) {
      this.stamina = Math.max(0, this.stamina - 23 * dt);
      if (this.stamina <= 0) this.exhausted = true;
    } else {
      this.stamina = Math.min(100, this.stamina + (moving ? 10 : 17) * dt);
      if (this.exhausted && this.stamina > 24) this.exhausted = false;
    }

    if (moving) {
      let speed = this.cfg.speed * (canSprint ? this.cfg.sprintMult : 1);
      if (p.attackT > 0.35) speed *= 0.84;
      const moved = this.tryMove(p, dx * speed * dt, dz * speed * dt, true);
      if (moved) {
        p.moving = true; p.speedNow = speed;
        this.stats.distance += speed * dt;
        p.stepTimer -= dt;
        if (p.stepTimer <= 0) {
          p.stepTimer = canSprint ? 0.19 : 0.30;
          this.spawnDust(p.x - dx * 0.7, p.z - dz * 0.7, canSprint ? 1.25 : 0.85);
          this.sound('step', canSprint);
        }
      }
    }

    if ((inp.attack || this.pendingAttack) && p.cooldown <= 0) {
      this.pendingAttack = false;
      this.playerAttack();
    }
    if ((inp.interact || this.pendingInteract) && this.interactCooldown <= 0) {
      this.pendingInteract = false;
      this.doInteract();
    }
  }

  playerAttack() {
    const p = this.player, cfg = this.cfg;
    p.cooldown = cfg.cooldown;
    p.attackT = 1;
    this.stats.attacks++;
    this.sound('playerAttack', this.species);
    let hitAny = false;
    for (const a of [...this.actors]) {
      if (!a.alive || a === p || a.role === 'juvenile') continue;
      if (a.role === 'prey' && cfg.diet !== 'carnivore') continue;
      if (a.role !== 'prey' && a.role !== 'predator') continue;
      const dx = a.x - p.x, dz = a.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > cfg.range + a.radius * 0.6) continue;
      const ang = angleDelta(p.yaw, Math.atan2(dx, dz));
      if (Math.abs(ang) > cfg.arc) continue;
      this.hitActor(a, cfg.attack, p);
      if (cfg.knockback && a.alive) {
        a.knockX = (dx / Math.max(0.01, dist)) * cfg.knockback;
        a.knockZ = (dz / Math.max(0.01, dist)) * cfg.knockback;
        a.knockT = 0.22;
      }
      hitAny = true;
    }
    if (hitAny) {
      this.shake = Math.max(this.shake, 0.35);
      this.sound('playerHit');
    }
  }

  hitActor(a, amount, from) {
    if (!a.alive) return;
    const dmg = Math.max(1, Math.round(amount * (0.92 + this.rng.next() * 0.16)));
    a.hp = Math.max(0, a.hp - dmg);
    a.flash = 1;
    a.lastHurt = this.elapsed;
    this.stats.hits++;
    const y = a.height ? Math.max(2.0, a.height * 0.9) : 2.2;
    this.addFloater(`-${dmg}`, a.x, a.z, '#ffe6a8', { y, size: 16, life: 0.85 });
    this.burst(a.x, heightAt(a.x, a.z) + a.height * 0.55, a.z, {
      count: 5, colors: [0xffc35a, 0xffe4a0, 0xc18a45], speed: 1.5, up: 1.5, life: 0.5, size: 0.12, gravity: 5,
    });
    this.sound('hit');

    if (a.role === 'predator') {
      // Being bitten makes a predator turn on the attacker.
      if (from === this.player) this.setTarget(a, this.player);
      this.alertPack(a, a.target || this.player);
    } else if (a.role === 'prey') {
      a.fleeT = 3.6;
      a.threat = from || this.player;
      a.state = 'flee';
      if (from === this.player) this.sound('preyAlarm');
    }
    if (a.hp <= 0) this.killActor(a, from);
  }

  damageActor(t, amount, source) {
    if (!t.alive) return;
    const dmg = Math.max(1, Math.round(amount * (0.92 + this.rng.next() * 0.16)));
    t.hp = Math.max(0, t.hp - dmg);
    t.flash = 1;
    t.lastHurt = this.elapsed;
    if (t.role === 'player') {
      this.lastPlayerHurt = this.elapsed;
      this.hurtFlash = 1;
      this.shake = Math.max(this.shake, 0.55);
      this.addFloater(`-${dmg}`, t.x, t.z, '#ff6b52', { y: t.height * 0.92, size: 18, life: 0.95 });
      this.sound('playerHurt');
      this.burst(t.x, heightAt(t.x, t.z) + t.height * 0.55, t.z, {
        count: 5, colors: [0xff7a55, 0xffd0a0, 0xbd5a3c], speed: 1.6, up: 1.5, life: 0.5, size: 0.12, gravity: 5,
      });
    } else if (t.role === 'juvenile') {
      this.addFloater(`-${dmg}`, t.x, t.z, '#ff8a70', { y: t.height * 0.95, size: 15, life: 0.9 });
      this.sound('hurtJuvenile');
    }
    if (t.hp <= 0) this.killActor(t, source);
  }

  killActor(a, by) {
    if (!a.alive) return;
    a.alive = false;
    a.hp = 0;
    a.moving = false;
    a.deathT = 0;
    a.deathSide = this.rng.next() < 0.5 ? -1 : 1;
    a.flash = 0;
    if (a.model) a.model.rotation.z = 0;
    this.burst(a.x, heightAt(a.x, a.z) + a.height * 0.4, a.z, {
      count: 9, colors: [0xd2bd95, 0xf0dfb8, 0x8a775b], speed: 2.1, up: 2.3, life: 0.8, size: 0.16, gravity: 4,
    });
    if (a.role === 'prey') {
      a.bites = 3;
      a.decay = 80;
      this.stats.preyKills++;
      if (by === this.player) {
        this.sound('preyDown');
        this.notify('猎物倒下了 · 靠近按住 E 进食', 'good');
      }
    } else if (a.role === 'predator') {
      a.removeT = 1.5;
      if (by === this.player) {
        this.stats.kills++;
        this.sound('killPredator');
        this.notify(a.boss ? '成年霸王龙被击退了！' : '击退了一只迅猛龙', 'good');
      }
    } else if (a.role === 'juvenile') {
      a.removeT = 1.7;
      this.sound('preyDown');
      this.notify('一只幼崽倒下了……', 'danger');
      const alive = this.juveniles.filter((j) => j.alive).length;
      if (alive === 0) {
        this.endGame('lost', '两只幼崽都倒下了……');
        return;
      }
    } else if (a.role === 'player') {
      this.endGame('lost', by ? '你倒在了捕食者的利齿下……' : '你没能熬过饥饿与干渴……');
      return;
    }
  }

  // ---------- interaction ----------

  getInteractable() {
    const p = this.player;
    if (!p || !p.alive) return null;
    const opts = [];
    const wd = this.world.waterDistance(p.x, p.z);
    if (this.thirst < 99.4 && wd <= 4.35) {
      opts.push({ type: 'water', label: '饮水', gain: '+40 水分', gap: 100 - this.thirst });
    }
    if (this.hunger < 99.4) {
      if (this.cfg.diet === 'carnivore') {
        let best = null, bestD = 4.9;
        for (const a of this.actors) {
          if (a.role !== 'prey' || a.alive || a.bites <= 0) continue;
          const d = Math.hypot(a.x - p.x, a.z - p.z);
          if (d < bestD) { bestD = d; best = a; }
        }
        if (best) {
          opts.push({
            type: 'carcass', label: '撕食猎物', gain: '+30 饱食', gap: 100 - this.hunger,
            target: best, hint: `还可吃 ${best.bites} 口`,
          });
        }
      } else {
        let best = null, bestD = 4.1;
        for (const b of this.world.bushes) {
          if (b.remaining <= 0) continue;
          const d = Math.hypot(b.x - p.x, b.z - p.z);
          if (d < bestD) { bestD = d; best = b; }
        }
        if (best) {
          opts.push({
            type: 'bush', label: '吃嫩叶', gain: '+28 饱食', gap: 100 - this.hunger,
            target: best, hint: `枝叶还剩 ${best.remaining} 簇`,
          });
        }
      }
    }
    if (!opts.length) return null;
    if (opts.length > 1) opts.sort((a, b) => b.gap - a.gap);
    return opts[0];
  }

  doInteract() {
    if (this.mode !== 'playing' || !this.player || !this.player.alive) return false;
    if (this.interactCooldown > 0) return false;
    const it = this.getInteractable();
    if (!it) return false;
    const p = this.player;
    this.interactCooldown = 0.48;
    if (it.type === 'water') {
      this.thirst = Math.min(100, this.thirst + 40);
      this.stats.drinks++;
      p.drink = 1;
      this.addFloater('+40 水分', p.x, p.z, '#8fe2f4', { y: p.height * 0.8, size: 17 });
      this.sound('drink');
      const ang = Math.atan2(p.z - LAKE.z, p.x - LAKE.x);
      const shore = this.world.shoreRadius(ang);
      const wx = LAKE.x + Math.cos(ang) * shore;
      const wz = LAKE.z + Math.sin(ang) * shore;
      this.burst(wx, WATER_LEVEL + 0.18, wz, {
        count: 7, colors: [0xbdefff, 0x6dcfe3, 0xe7fcff], speed: 1.1, up: 1.6, life: 0.65,
        size: 0.11, gravity: 4.5, spread: 1.2,
      });
    } else if (it.type === 'carcass') {
      const a = it.target;
      if (!a || a.alive) return false;
      a.bites = Math.max(0, a.bites - 1);
      this.hunger = Math.min(100, this.hunger + 30);
      this.stats.meals++;
      p.drink = 0;
      this.addFloater('+30 饱食', p.x, p.z, '#ffcf7d', { y: p.height * 0.8, size: 17 });
      this.sound('eat');
      this.burst(a.x, heightAt(a.x, a.z) + 1.3, a.z, {
        count: 5, colors: [0xc06b50, 0xe1a06e, 0x8f4b3e], speed: 1.2, up: 1.1, life: 0.55,
        size: 0.12, gravity: 5,
      });
      if (a.bites <= 0) this.removeActor(a);
    } else if (it.type === 'bush') {
      const b = it.target;
      if (!b || b.remaining <= 0) return false;
      b.remaining = Math.max(0, b.remaining - 1);
      this.hunger = Math.min(100, this.hunger + 28);
      this.stats.meals++;
      p.drink = 0;
      this.world.applyBushVisuals();
      this.addFloater('+28 饱食', p.x, p.z, '#c9eb83', { y: p.height * 0.8, size: 17 });
      this.sound('eat');
      this.burst(b.x, heightAt(b.x, b.z) + 0.9, b.z, {
        count: 6, colors: [0x9fc756, 0x6f9c3a, 0xd8e58a], speed: 1.25, up: 1.6, life: 0.8,
        size: 0.11, gravity: 2.5, spread: 1.3,
      });
    }
    return true;
  }

  // ---------- juveniles ----------

  updateJuveniles(dt) {
    const p = this.player;
    if (!p || !p.alive) return;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    for (const j of this.juveniles) {
      if (!j.alive) continue;
      const back = 3.0 + j.followIndex * 0.55;
      const side = j.followSide * (2.7 + (j.followIndex ? 0.3 : 0));
      let tx = p.x - fx * back + rx * side;
      let tz = p.z - fz * back + rz * side;
      if (!this.standable(tx, tz, 0, false)) { tx = p.x - fx * 1.2; tz = p.z - fz * 1.2; }
      const d = Math.hypot(tx - j.x, tz - j.z);
      const dp = Math.hypot(p.x - j.x, p.z - j.z);
      if (dp > 32) {
        j.x = p.x - fx * 2 + rx * side * 0.5;
        j.z = p.z - fz * 2 + rz * side * 0.5;
        j.moving = false;
        continue;
      }
      if (d > 0.85) {
        const catchUp = dp > 9;
        const sp = catchUp ? 11.2 : Math.max(2.6, Math.min(8.2, d * 2.8));
        this.steerToward(j, tx, tz, sp, dt);
        j.speedNow = sp;
        if (d > 1.2) j.state = 'follow';
      } else {
        j.yaw += clamp(angleDelta(j.yaw, p.yaw), -3 * dt, 3 * dt);
        j.state = 'idle';
      }
    }
  }

  familyAlive() {
    const out = [];
    if (this.player && this.player.alive) out.push(this.player);
    for (const j of this.juveniles) if (j.alive) out.push(j);
    return out;
  }

  // ---------- prey ----------

  updatePrey(a, dt) {
    const p = this.player;
    const cfg = a.cfg;
    a.stateT -= dt;
    let threatNearby = null;
    if (p && p.alive && this.cfg.diet === 'carnivore') {
      const d = Math.hypot(p.x - a.x, p.z - a.z);
      const range = (this.isNight ? cfg.alertNight : cfg.alertDay) + (this.sprinting ? 2 : 0);
      if (d < range) threatNearby = p;
    }
    if (a.fleeT > 0) {
      a.fleeT -= dt;
      a.state = 'flee';
      const threat = a.threat && a.threat.alive ? a.threat : (threatNearby || p);
      let ang = Math.atan2(a.x - (threat ? threat.x : a.x - 1), a.z - (threat ? threat.z : a.z - 1));
      ang += Math.sin(this.elapsed * 2.3 + a.id * 0.7) * 0.26;
      const step = cfg.fleeSpeed * dt;
      if (this.steerAngle(a, ang, step, 11, dt)) a.speedNow = cfg.fleeSpeed;
      if (a.fleeT <= 0) a.state = 'wander';
      return;
    }
    if (threatNearby) {
      a.fleeT = 2.6;
      a.threat = threatNearby;
      a.state = 'flee';
      this.sound('preyAlarm');
      return;
    }
    // calm wandering around the herd's home
    a.wanderT -= dt;
    if (a.wanderT <= 0) {
      const wa = this.rng.range(0, TAU), wr = this.rng.range(2, 10);
      const wx = a.homeX + Math.cos(wa) * wr, wz = a.homeZ + Math.sin(wa) * wr;
      if (isDryLand(wx, wz) && heightAt(wx, wz) > WATER_LEVEL + 0.5) {
        a.wanderX = wx; a.wanderZ = wz;
      }
      a.wanderT = this.rng.range(3.0, 6.5);
      a.idleT = this.rng.range(0.2, 2.2);
    }
    if (a.idleT > 0) {
      a.idleT -= dt;
      a.yaw += Math.sin(this.elapsed * 0.8 + a.id) * 0.15 * dt;
      return;
    }
    const d = Math.hypot(a.wanderX - a.x, a.wanderZ - a.z);
    if (d > 0.7) {
      this.steerToward(a, a.wanderX, a.wanderZ, cfg.wanderSpeed, dt);
      a.speedNow = cfg.wanderSpeed;
      a.state = 'wander';
    } else {
      a.idleT = 0.5;
    }
  }

  // ---------- predators ----------

  findThreatTarget(a, range) {
    let best = null, bestScore = Infinity;
    for (const t of this.familyAlive()) {
      const d = Math.hypot(t.x - a.x, t.z - a.z);
      if (d > range + t.radius) continue;
      let score = d;
      if (t.role === 'juvenile') score *= this.isNight ? 0.72 : 0.84;
      if (score < bestScore) { bestScore = score; best = t; }
    }
    return best;
  }

  setTarget(a, t) {
    if (!t || !t.alive) return;
    const was = a.target;
    a.target = t;
    if (a.species === 'raptor') this.alertPack(a, t);
    else if (a.boss) {
      if (was !== t && this.elapsed - this.lastBossWarnAt > 20) {
        this.lastBossWarnAt = this.elapsed;
        this.notify('成年霸王龙盯上你们了！', 'danger');
        this.sound('roar', true);
      }
    }
  }

  alertPack(a, t) {
    if (a.species !== 'raptor' || !t) return;
    if (a.pack >= 0) {
      for (const o of this.actors) {
        if (o === a || !o.alive || o.role !== 'predator' || o.species !== 'raptor' || o.pack !== a.pack) continue;
        if (Math.hypot(o.x - a.x, o.z - a.z) < 18 && !o.target) o.target = t;
      }
    }
    if (!this.warnedRaptor) {
      this.warnedRaptor = true;
      this.notify('迅猛龙群盯上你们了 · 别让幼崽落单', 'danger');
    }
  }

  updatePredator(a, dt) {
    const cfg = a.cfg;
    if (a.knockT > 0) {
      const step = Math.min(1, dt / a.knockT);
      this.tryMove(a, a.knockX * step, a.knockZ * step, false);
      a.knockX *= 1 - step; a.knockZ *= 1 - step;
      a.knockT -= dt;
    }
    if (a.cooldown > 0) a.cooldown = Math.max(0, a.cooldown - dt);
    // Keep pack mates from occupying the same spot while circling a target.
    let sx = 0, sz = 0;
    for (const o of this.actors) {
      if (o === a || !o.alive || o.role !== 'predator') continue;
      const ox = a.x - o.x, oz = a.z - o.z;
      const od = Math.hypot(ox, oz);
      if (od > 0.001 && od < 2.5) { sx += ox / od * (2.5 - od); sz += oz / od * (2.5 - od); }
    }
    if (sx || sz) this.tryMove(a, sx * dt * 1.4, sz * dt * 1.4, false);
    if (a.target && (!a.target.alive)) a.target = null;
    if (a.target) {
      const d = Math.hypot(a.target.x - a.x, a.target.z - a.z);
      if (d > cfg.leash) {
        a.target = null;
      }
    }
    if (!a.target) {
      const range = this.isNight ? cfg.aggroNight : cfg.aggroDay;
      const t = this.findThreatTarget(a, range);
      if (t) this.setTarget(a, t);
      else a.warned = false;
    }
    if (a.target) {
      const t = a.target;
      const dx = t.x - a.x, dz = t.z - a.z;
      const d = Math.hypot(dx, dz);
      const reach = cfg.range + t.radius * 0.6;
      if (d <= reach) {
        a.yaw += clamp(angleDelta(a.yaw, Math.atan2(dx, dz)), -9 * dt, 9 * dt);
        if (a.cooldown <= 0) this.predatorBite(a, t);
      } else {
        this.steerToward(a, t.x, t.z, cfg.speed, dt);
        a.speedNow = cfg.speed;
      }
      return;
    }
    // Patrol / wander around the home area.
    a.wanderT -= dt;
    if (a.wanderT <= 0) {
      const wa = this.rng.range(0, TAU), wr = this.rng.range(2, 11);
      const wx = a.homeX + Math.cos(wa) * wr, wz = a.homeZ + Math.sin(wa) * wr;
      if (isDryLand(wx, wz) && heightAt(wx, wz) > WATER_LEVEL + 0.6) {
        a.wanderX = wx; a.wanderZ = wz;
      }
      a.wanderT = this.rng.range(3.0, 6.0);
    }
    const dh = Math.hypot(a.homeX - a.x, a.homeZ - a.z);
    const tx = dh > 14 ? a.homeX : a.wanderX;
    const tz = dh > 14 ? a.homeZ : a.wanderZ;
    if (Math.hypot(tx - a.x, tz - a.z) > 0.9) {
      this.steerToward(a, tx, tz, dh > 14 ? 4.1 : 2.1, dt);
      a.speedNow = dh > 14 ? 4.1 : 2.1;
    }
  }

  predatorBite(a, t) {
    a.cooldown = a.cfg.cooldown;
    a.attackT = 1;
    if (!a.boss) this.sound('predatorHiss');
    this.damageActor(t, a.cfg.damage, a);
  }

  // ---------- cleanup & visuals ----------

  updateDead(dt) {
    for (const a of [...this.actors]) {
      if (a.alive) continue;
      a.deathT += dt;
      const k = clamp(a.deathT / 0.45, 0, 1);
      a.model.rotation.z = a.deathSide * (1 - Math.pow(1 - k, 3)) * 1.34;
      if (a.role === 'prey') {
        a.decay -= dt;
        if (a.decay <= 0) this.removeActor(a);
      } else if (a.role === 'predator' || a.role === 'juvenile') {
        a.removeT -= dt;
        if (a.removeT <= 0) this.removeActor(a);
      }
    }
  }

  removeActor(a) {
    const idx = this.actors.indexOf(a);
    if (idx >= 0) this.actors.splice(idx, 1);
    this.group.remove(a.model);
    disposeDinoModel(a.model);
  }

  syncVisuals(dt) {
    for (const a of this.actors) {
      const gy = heightAt(a.x, a.z);
      a.model.position.x = a.x;
      a.model.position.z = a.z;
      a.model.position.y = gy;
      if (a.alive) {
        a.model.rotation.y = a.yaw;
        animateDino(a.model, dt, {
          speed: a.moving ? clamp(a.speedNow / 6.5, 0, 1.45) : 0,
          attack: a.attackT,
          drink: a.drink || 0,
        });
        setDinoFlash(a.model, a.flash);
      } else {
        setDinoFlash(a.model, a.flash);
      }
    }
  }

  // ---------- main update ----------

  update(dt) {
    if (this.mode !== 'playing' || !this.player) return;
    dt = Math.min(dt, 0.05);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.1);
    this.shake = Math.max(0, this.shake - dt * 2.8);
    this.interactCooldown = Math.max(0, this.interactCooldown - dt);
    for (const a of this.actors) {
      if (a.flash > 0) a.flash = Math.max(0, a.flash - dt * 3.4);
      if (a.attackT > 0) a.attackT = Math.max(0, a.attackT - dt / 0.34);
      if (a.drink > 0) a.drink = Math.max(0, a.drink - dt / 0.65);
      if (a.cooldown > 0) a.cooldown = Math.max(0, a.cooldown - dt);
      a.moving = false;
      a.speedNow = 0;
    }
    if (this.updateClock(dt)) return;
    this.updateVitals(dt);
    if (this.mode !== 'playing') return;
    this.updatePlayer(dt);
    if (this.mode !== 'playing') return;
    this.updateJuveniles(dt);
    for (const a of [...this.actors]) if (a.alive && a.role === 'prey') this.updatePrey(a, dt);
    for (const a of [...this.actors]) if (a.alive && a.role === 'predator') this.updatePredator(a, dt);
    if (this.mode !== 'playing') return;
    this.updateDead(dt);
    this.updateFloaters(dt);
    this.updateParticles(dt);
    this.world.tickBushes(dt);
    this.syncVisuals(dt);
  }

  // ---------- result ----------

  endGame(outcome, reason = '') {
    if (this.mode !== 'playing') return;
    this.mode = 'ended';
    this.sound(outcome === 'won' ? 'win' : 'lose');
    const juvenilesAlive = this.juveniles.filter((j) => j.alive).length;
    this.result = {
      outcome, reason, species: this.species,
      elapsed: this.elapsed, day: this.day, isNight: this.isNight,
      kills: this.stats.kills, preyKills: this.stats.preyKills, meals: this.stats.meals,
      drinks: this.stats.drinks, distance: Math.round(this.stats.distance),
      juvenilesAlive, juvenilesTotal: this.juveniles.length,
      hp: this.player ? Math.round(this.player.hp) : 0,
      reasonText: reason,
    };
    if (this.onEnd) this.onEnd(this.result);
  }

  /** Used by tests and the screenshot harness. Runs the sim in fixed steps. */
  debugAdvance(seconds, step = 1 / 30) {
    let left = seconds;
    let guard = 0;
    while (left > 1e-6 && this.mode === 'playing' && guard++ < 30000) {
      const d = Math.min(step, left);
      this.update(d);
      left -= d;
    }
    return this.getSnapshot();
  }

  debugTeleport(x, z) {
    if (!this.player) return;
    this.player.x = x; this.player.z = z;
    this.player.yaw = 0;
    this.syncVisuals(0.001);
  }

  getSnapshot() {
    if (!this.player) return { mode: this.mode };
    return {
      mode: this.mode, species: this.species, elapsed: +this.elapsed.toFixed(2),
      day: this.day, timeOfDay: +this.timeOfDay.toFixed(3), isNight: this.isNight,
      hp: +this.player.hp.toFixed(1), maxHp: this.player.maxHp,
      hunger: +this.hunger.toFixed(1), thirst: +this.thirst.toFixed(1),
      stamina: +this.stamina.toFixed(1),
      juvenilesAlive: this.juveniles.filter((j) => j.alive).length,
      preyAlive: this.actors.filter((a) => a.role === 'prey' && a.alive).length,
      carcasses: this.actors.filter((a) => a.role === 'prey' && !a.alive && a.bites > 0).length,
      predatorsAlive: this.actors.filter((a) => a.role === 'predator' && a.alive).length,
      cursors: this.world.bushes.filter((b) => b.remaining > 0).length,
      kills: this.stats.kills, preyKills: this.stats.preyKills,
      meals: this.stats.meals, drinks: this.stats.drinks,
      distance: Math.round(this.stats.distance),
      result: this.result,
      player: { x: +this.player.x.toFixed(2), z: +this.player.z.toFixed(2), yaw: +this.player.yaw.toFixed(2) },
    };
  }
}
